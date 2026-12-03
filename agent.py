import json
import re
import time
from google import genai
from google.genai.errors import APIError
from db import get_patient_medication_history

PRIMARY_MODEL = "gemini-3.8-flash"
FALLBACK_MODEL = "gemini-3.5-flash-lite"


def _is_transient_error(exc: APIError) -> bool:
    code = getattr(exc, "code", None)
    if code in (429, 503):
        return True
    msg = str(exc)
    return any(
        token in msg
        for token in ("503", "429", "UNAVAILABLE", "RESOURCE_EXHAUSTED", "high demand")
    )


def _call_model_with_retry(client, model_name, contents, config=None, max_retries=3):
    for attempt in range(max_retries):
        try:
            return client.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
        except APIError as exc:
            if not _is_transient_error(exc) or attempt == max_retries - 1:
                raise
            time.sleep(2 ** attempt)


def call_gemini_with_fallback(client, contents, config=None, max_retries=3):
    try:
        return _call_model_with_retry(
            client=client,
            model_name=PRIMARY_MODEL,
            contents=contents,
            config=config,
            max_retries=max_retries,
        )
    except APIError as exc:
        if not _is_transient_error(exc):
            raise
        return _call_model_with_retry(
            client=client,
            model_name=FALLBACK_MODEL,
            contents=contents,
            config=config,
            max_retries=max_retries,
        )


def _safe_float(val, default: float = 0.0) -> float:
    try:
        return float(str(val).strip())
    except (TypeError, ValueError):
        return default


def check_patient_dispense_history(patient_name: str, drug_name: str) -> dict:
    """Queries PostgreSQL for prior dispensations of the patient and medication to check recent fills or early refill risk."""
    try:
        rows = get_patient_medication_history(patient_name=patient_name, drug_name=drug_name)
        return {
            "patient_name": patient_name,
            "drug_name": drug_name,
            "prior_records_found": len(rows),
            "history": rows,
        }
    except Exception as exc:
        return {
            "patient_name": patient_name,
            "drug_name": drug_name,
            "prior_records_found": 0,
            "history": [],
            "db_note": f"History lookup unavailable: {exc}",
        }


def verify_clinical_math_and_caps(
    prescribed_quantity: float,
    tx_quantity: float,
    days_supply: float,
    sig_shorthand: str = "",
) -> dict:
    """Runs deterministic Python validation on quantities, day-supply caps, and SIG shorthand."""
    issues = []
    if prescribed_quantity <= 0:
        issues.append("Prescribed quantity must be > 0.")
    if tx_quantity <= 0:
        issues.append("Transaction quantity (Tx Qty) must be > 0.")
    if days_supply <= 0:
        issues.append("Days supply must be > 0.")
    if days_supply > 100:
        issues.append(f"Days supply ({days_supply}) exceeds the 100-day per-fill cap.")
    if prescribed_quantity > 0 and tx_quantity > prescribed_quantity:
        issues.append(f"Tx Qty ({tx_quantity}) exceeds prescribed quantity ({prescribed_quantity}).")

    daily_rate = round(tx_quantity / days_supply, 2) if days_supply > 0 else 0.0
    if daily_rate > 12:
        issues.append(f"Calculated average daily unit rate ({daily_rate}/day) is unusually high; verify SIG.")

    return {
        "passed_deterministic_checks": len(issues) == 0,
        "average_daily_units": daily_rate,
        "sig_shorthand": sig_shorthand,
        "issues": issues,
    }


def generate_fhir_medication_dispense(
    patient_name: str,
    drug_name: str,
    sig_translated: str,
    tx_quantity: float,
    days_supply: float,
    prescriber_name: str = "",
    date_service: str = "",
) -> dict:
    """Builds a draft HL7 FHIR R4 MedicationDispense resource dictionary for interoperability review."""
    return {
        "resourceType": "MedicationDispense",
        "status": "in-progress",
        "subject": {"display": patient_name},
        "medicationCodeableConcept": {"text": drug_name},
        "performer": [{"actor": {"display": prescriber_name or "Pharmacist DV"}}],
        "quantity": {"value": tx_quantity, "unit": "units"},
        "daysSupply": {"value": days_supply, "unit": "days"},
        "whenHandedOver": date_service or "pending",
        "dosageInstruction": [{"text": sig_translated}],
    }


def _strip_fhir_from_brief(text: str) -> str:
    cleaned = re.sub(
        r"```(?:json)?\s*\{[\s\S]*?\"MedicationDispense\"[\s\S]*?\}\s*```",
        "",
        text,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\{\s*\"resourceType\"\s*:\s*\"MedicationDispense\"[\s\S]*?\n\s*\}",
        "",
        cleaned,
    )
    cleaned = re.sub(r"(?im)^.*(?:Draft FHIR|FHIR JSON|MedicationDispense).*$\n?", "", cleaned)
    return re.sub(r"\n{3,}", "\n\n", cleaned).strip()


def run_dv_triage_agent(
    api_key: str,
    patient_dict: dict,
    rx_data: dict,
    image_obj=None,
) -> dict:
    """Runs single-pass AI Triage after pre-fetching PostgreSQL history and deterministic math/cap checks in Python."""
    client = genai.Client(api_key=api_key)
    prescriber = rx_data.get("prescriber") or {}

    patient_name = str(patient_dict.get("name", "Unknown")).strip()
    drug_name = str(rx_data.get("drug_name", "")).strip()
    sig_shorthand = str(rx_data.get("sig_shorthand", "")).strip()
    sig_translated = str(rx_data.get("sig_translated", "")).strip()
    prescriber_name = str(prescriber.get("doctor_name", "")).strip()
    date_service = str(rx_data.get("date_service", "")).strip()

    p_qty = _safe_float(rx_data.get("prescribed_quantity"), 0.0)
    tx_q = _safe_float(rx_data.get("tx_quantity"), 0.0)
    d_sup = _safe_float(rx_data.get("days_supply"), 0.0)

    history_result = check_patient_dispense_history(
        patient_name=patient_name,
        drug_name=drug_name,
    )
    math_result = verify_clinical_math_and_caps(
        prescribed_quantity=p_qty,
        tx_quantity=tx_q,
        days_supply=d_sup,
        sig_shorthand=sig_shorthand,
    )

    compact_rx = {
        "drug_name": drug_name,
        "sig_shorthand": sig_shorthand,
        "sig_translated": sig_translated,
        "prescribed_quantity": rx_data.get("prescribed_quantity", ""),
        "refills": rx_data.get("refills", ""),
        "tx_quantity": rx_data.get("tx_quantity", ""),
        "days_supply": rx_data.get("days_supply", ""),
        "total_prescribed_qty": rx_data.get("total_prescribed_qty", ""),
        "refills_remaining": rx_data.get("refills_remaining", ""),
        "qty_remaining": rx_data.get("qty_remaining", ""),
        "interval": rx_data.get("interval", ""),
        "prescriber_name": prescriber_name,
    }

    prompt = f"""
    You are a Clinical Pharmacy Data Verification (DV) Triage Assistant.
    A human pharmacist will make the final Accept or Decline decision.

    Do NOT output JSON, FHIR resources, or code blocks.

    Patient:
    {json.dumps(patient_dict, separators=(",", ":"))}

    Prescription:
    {json.dumps(compact_rx, separators=(",", ":"))}

    Deterministic Math & Cap Check:
    {json.dumps(math_result, separators=(",", ":"))}

    Patient Medication History:
    {json.dumps(history_result, separators=(",", ":"))}

    Provide a concise, pharmacist-friendly Triage Brief covering:
    - Deterministic & History Findings
    - Recommended Pharmacist Focus Areas (or "No critical rule blockers detected")
    """

    response = call_gemini_with_fallback(
        client=client,
        contents=[prompt],
        max_retries=3,
    )

    triage_text = _strip_fhir_from_brief((response.text or "").strip())
    
    fhir_obj = generate_fhir_medication_dispense(
        patient_name=patient_name,
        drug_name=drug_name,
        sig_translated=sig_translated,
        tx_quantity=tx_q,
        days_supply=d_sup,
        prescriber_name=prescriber_name,
        date_service=date_service,
    )

    return {
        "triage_brief": triage_text,
        "fhir_json": json.dumps(fhir_obj, indent=2),
    }