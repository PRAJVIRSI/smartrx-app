import json
import time
from google import genai
from google.genai import types
from google.genai.errors import APIError
from db import get_patient_medication_history

PRIMARY_MODEL = "gemini-2.5-flash"
FALLBACK_MODEL = "gemini-2.5-flash-lite"


def _call_model_with_retry(client, model_name, contents, config=None, max_retries=3):
    for attempt in range(max_retries):
        try:
            return client.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
        except APIError as exc:
            is_transient = exc.code in (429, 503) or any(
                tag in str(exc) for tag in ("503", "429", "UNAVAILABLE", "RESOURCE_EXHAUSTED")
            )
            if not is_transient or attempt == max_retries - 1:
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
        is_transient = exc.code in (429, 503) or any(
            tag in str(exc) for tag in ("503", "429", "UNAVAILABLE", "RESOURCE_EXHAUSTED")
        )
        if not is_transient:
            raise
        return _call_model_with_retry(
            client=client,
            model_name=FALLBACK_MODEL,
            contents=contents,
            config=config,
            max_retries=max_retries,
        )


def check_patient_dispense_history(patient_name: str, drug_name: str) -> dict:
    """Queries PostgreSQL for prior dispensations of the patient and medication to check recent fills or early refill risk.

    Args:
        patient_name: Full name of the patient.
        drug_name: Medication name and strength.
    """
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
    """Runs deterministic Python validation on quantities, day-supply caps, and SIG shorthand.

    Args:
        prescribed_quantity: Total quantity prescribed per fill.
        tx_quantity: Quantity being dispensed in this transaction.
        days_supply: Days supply for this fill.
        sig_shorthand: Raw SIG directions shorthand.
    """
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
    """Builds a draft HL7 FHIR R4 MedicationDispense resource dictionary for interoperability review.

    Args:
        patient_name: Patient full name.
        drug_name: Drug name and strength.
        sig_translated: Patient-facing translated dosage instruction.
        tx_quantity: Dispensed quantity.
        days_supply: Days supply dispensed.
        prescriber_name: Prescribing clinician name.
        date_service: Service/dispense date string.
    """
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


def run_dv_triage_agent(
    api_key: str,
    patient_dict: dict,
    rx_data: dict,
    image_obj=None,
) -> dict:
    """Runs the AI Triage Agent using PostgreSQL history lookup, deterministic Python checks, and FHIR drafting."""
    client = genai.Client(api_key=api_key)
    prescriber = rx_data.get("prescriber") or {}

    prompt = f"""
    You are a Clinical Pharmacy Data Verification (DV) Triage Assistant.
    A human pharmacist will make the final Accept or Decline decision.

    Use your tools to:
    1. Check patient medication history via `check_patient_dispense_history`.
    2. Validate quantities and day-supply rules via `verify_clinical_math_and_caps`.
    3. Generate a draft HL7 FHIR MedicationDispense resource via `generate_fhir_medication_dispense`.

    Patient Info:
    {json.dumps(patient_dict, indent=2)}

    Prescription Data:
    {json.dumps(rx_data, indent=2)}

    Prescriber Name: {prescriber.get("doctor_name", "")}

    After calling tools, provide a concise, structured Pharmacist Triage Brief covering:
    - Deterministic & History Findings
    - Recommended Pharmacist Focus Areas (or "No critical rule blockers detected")
    - Draft FHIR JSON (include the generated MedicationDispense JSON cleanly)
    """

    contents = [image_obj, prompt] if image_obj is not None else [prompt]

    response = call_gemini_with_fallback(
        client=client,
        contents=contents,
        config=types.GenerateContentConfig(
            tools=[
                check_patient_dispense_history,
                verify_clinical_math_and_caps,
                generate_fhir_medication_dispense,
            ],
            temperature=0.2,
        ),
    )

    triage_text = (response.text or "").strip()

    try:
        tx_q = float(str(rx_data.get("tx_quantity", 0)).strip())
    except ValueError:
        tx_q = 0.0
    try:
        d_sup = float(str(rx_data.get("days_supply", 0)).strip())
    except ValueError:
        d_sup = 0.0

    fhir_obj = generate_fhir_medication_dispense(
        patient_name=str(patient_dict.get("name", "Unknown")),
        drug_name=str(rx_data.get("drug_name", "")),
        sig_translated=str(rx_data.get("sig_translated", "")),
        tx_quantity=tx_q,
        days_supply=d_sup,
        prescriber_name=str(prescriber.get("doctor_name", "")),
        date_service=str(rx_data.get("date_service", "")),
    )

    return {
        "triage_brief": triage_text,
        "fhir_json": json.dumps(fhir_obj, indent=2),
    }