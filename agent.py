import hashlib
import io
import json
import re
import time
from PIL import Image
from google import genai
from google.genai import types
from google.genai.errors import APIError
from db import get_patient_medication_history

PRIMARY_MODEL = "gemini-3.8-flash"
FALLBACK_MODEL = "gemini-3.5-flash-lite"

_RESPONSE_CACHE: dict[str, object] = {}


def _is_transient_error(exc: APIError) -> bool:
    code = getattr(exc, "code", None)
    if code in (429, 500, 502, 503, 504):
        return True
    msg = str(exc).upper()
    return any(
        token in msg
        for token in (
            "503",
            "429",
            "504",
            "500",
            "UNAVAILABLE",
            "RESOURCE_EXHAUSTED",
            "DEADLINE_EXCEEDED",
            "TIMEOUT",
            "HIGH DEMAND",
        )
    )


def _fast_config(
    max_output_tokens: int = 512,
    response_mime_type: str | None = None,
    temperature: float = 0.1,
) -> types.GenerateContentConfig:
    kwargs: dict = {
        "temperature": temperature,
        "max_output_tokens": max_output_tokens,
    }
    if response_mime_type:
        kwargs["response_mime_type"] = response_mime_type
    try:
        kwargs["thinking_config"] = types.ThinkingConfig(thinking_level="MINIMAL")
    except Exception:
        pass
    return types.GenerateContentConfig(**kwargs)


def _serialize_contents_for_cache(contents) -> str:
    parts: list[str] = []
    if not isinstance(contents, list):
        contents = [contents]
    for item in contents:
        if isinstance(item, Image.Image):
            buf = io.BytesIO()
            item.save(buf, format="JPEG", quality=78)
            parts.append("img:" + hashlib.sha256(buf.getvalue()).hexdigest())
        elif isinstance(item, (bytes, bytearray)):
            parts.append("bytes:" + hashlib.sha256(bytes(item)).hexdigest())
        else:
            parts.append(str(item))
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()


def _call_model_with_retry(
    client: genai.Client,
    model_name: str,
    contents,
    config=None,
    max_retries: int = 1,
    backoff_sec: float = 0.25,
):
    last_err: Exception | None = None
    for attempt in range(max_retries + 1):
        try:
            return client.models.generate_content(
                model=model_name,
                contents=contents,
                config=config,
            )
        except APIError as exc:
            code = getattr(exc, "code", None)
            if code in (400, 401, 403, 404) or not _is_transient_error(exc):
                raise
            last_err = exc
        except Exception as exc:
            last_err = exc

        if attempt < max_retries:
            time.sleep(backoff_sec * (attempt + 1))

    if last_err is not None:
        raise last_err


def call_gemini_with_fallback(
    client: genai.Client,
    contents,
    config=None,
    max_retries: int = 1,
    use_cache: bool = True,
    prefer_fast_model: bool = False,
):
    cfg = config if config is not None else _fast_config(max_output_tokens=512)
    cache_key = None
    if use_cache:
        cfg_sig = f"{getattr(cfg, 'response_mime_type', '')}:{getattr(cfg, 'max_output_tokens', '')}:{prefer_fast_model}"
        cache_key = f"{cfg_sig}:{_serialize_contents_for_cache(contents)}"
        if cache_key in _RESPONSE_CACHE:
            return _RESPONSE_CACHE[cache_key]

    first_model = FALLBACK_MODEL if prefer_fast_model else PRIMARY_MODEL
    second_model = PRIMARY_MODEL if prefer_fast_model else FALLBACK_MODEL

    try:
        resp = _call_model_with_retry(
            client=client,
            model_name=first_model,
            contents=contents,
            config=cfg,
            max_retries=max_retries,
        )
    except APIError as exc:
        code = getattr(exc, "code", None)
        if code in (400, 401, 403, 404) or not _is_transient_error(exc):
            raise
        resp = _call_model_with_retry(
            client=client,
            model_name=second_model,
            contents=contents,
            config=cfg,
            max_retries=0,
        )
    except Exception:
        resp = _call_model_with_retry(
            client=client,
            model_name=second_model,
            contents=contents,
            config=cfg,
            max_retries=0,
        )

    if cache_key and resp is not None:
        _RESPONSE_CACHE[cache_key] = resp
    return resp


def _safe_float(val, default: float = 0.0) -> float:
    try:
        cleaned = re.sub(r"[^0-9.\-]", "", str(val).strip())
        return float(cleaned) if cleaned else default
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
    """Runs fast single-pass AI Triage after pre-fetching PostgreSQL history and deterministic math/cap checks in Python."""
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=4500),
    )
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
        "prescriber_name": prescriber_name,
    }

    prompt = (
        "You are a Clinical Pharmacy DV Triage Assistant. No JSON, FHIR, or code blocks.\n"
        f"Patient: {json.dumps(patient_dict, separators=(',', ':'))}\n"
        f"Rx: {json.dumps(compact_rx, separators=(',', ':'))}\n"
        f"MathCheck: {json.dumps(math_result, separators=(',', ':'))}\n"
        f"History: {json.dumps(history_result, separators=(',', ':'))}\n"
        "Output a brief bullet summary:\n"
        "- Deterministic & History Findings\n"
        "- Recommended Pharmacist Focus Areas (or 'No critical rule blockers detected')"
    )

    response = call_gemini_with_fallback(
        client=client,
        contents=[prompt],
        config=_fast_config(max_output_tokens=320, temperature=0.1),
        max_retries=1,
        prefer_fast_model=True,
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


def run_auto_verify_audit(
    client: genai.Client,
    rx_data: dict,
    vision_img: Image.Image | None,
) -> dict:
    """Runs deterministic rule checks first, then a fast structured discrepancy audit against the script image."""
    audited_keys = [
        "doctor_name",
        "cpso_number",
        "drug_name",
        "sig_translated",
        "prescribed_quantity",
        "refills",
        "tx_quantity",
        "days_supply",
    ]
    discrepancies = {
        k: {"is_mismatch": False, "reason": ""} for k in audited_keys
    }

    prescriber = rx_data.get("prescriber") or {}
    p_qty = _safe_float(rx_data.get("prescribed_quantity"), 0.0)
    tx_q = _safe_float(rx_data.get("tx_quantity"), 0.0)
    d_sup = _safe_float(rx_data.get("days_supply"), 0.0)

    math_check = verify_clinical_math_and_caps(
        prescribed_quantity=p_qty,
        tx_quantity=tx_q,
        days_supply=d_sup,
        sig_shorthand=str(rx_data.get("sig_shorthand", "")),
    )

    if d_sup > 100 or d_sup <= 0:
        discrepancies["days_supply"] = {
            "is_mismatch": True,
            "reason": f"Days supply ({d_sup}) must be > 0 and <= 100.",
        }
    if p_qty > 0 and tx_q > p_qty:
        discrepancies["tx_quantity"] = {
            "is_mismatch": True,
            "reason": f"Tx Qty ({tx_q}) exceeds Prescribed Qty ({p_qty}).",
        }
    if not str(prescriber.get("doctor_name", "")).strip():
        discrepancies["doctor_name"] = {
            "is_mismatch": True,
            "reason": "Missing prescriber name.",
        }
    if not str(rx_data.get("drug_name", "")).strip():
        discrepancies["drug_name"] = {
            "is_mismatch": True,
            "reason": "Missing drug name.",
        }

    compact_entered = {
        "doctor_name": prescriber.get("doctor_name", ""),
        "cpso_number": prescriber.get("cpso_number", ""),
        "drug_name": rx_data.get("drug_name", ""),
        "sig_shorthand": rx_data.get("sig_shorthand", ""),
        "sig_translated": rx_data.get("sig_translated", ""),
        "prescribed_quantity": rx_data.get("prescribed_quantity", ""),
        "refills": rx_data.get("refills", ""),
        "tx_quantity": rx_data.get("tx_quantity", ""),
        "days_supply": rx_data.get("days_supply", ""),
        "daily_rate": math_check["average_daily_units"],
    }

    audit_prompt = (
        "Audit entered Rx data vs source image and 100-day cap rule. Return compact JSON ONLY:\n"
        '{"mismatches":{"doctor_name":"","cpso_number":"","drug_name":"","sig_translated":"",'
        '"prescribed_quantity":"","refills":"","tx_quantity":"","days_supply":""}}\n'
        "Put a short reason string ONLY where there is a clear mismatch; use empty string \"\" otherwise.\n"
        f"Entered: {json.dumps(compact_entered, separators=(',', ':'))}"
    )

    contents = [vision_img, audit_prompt] if vision_img is not None else [audit_prompt]
    resp = call_gemini_with_fallback(
        client=client,
        contents=contents,
        config=_fast_config(
            max_output_tokens=360,
            response_mime_type="application/json",
            temperature=0.1,
        ),
        max_retries=1,
        prefer_fast_model=True,
    )

    raw_text = (resp.text or "").strip()
    if raw_text.startswith("```json"):
        raw_text = raw_text[7:]
    if raw_text.startswith("```"):
        raw_text = raw_text[3:]
    if raw_text.endswith("```"):
        raw_text = raw_text[:-3]

    parsed = json.loads(raw_text.strip())
    ai_mismatches = parsed.get("mismatches") or parsed.get("discrepancies") or {}

    for key in audited_keys:
        val = ai_mismatches.get(key)
        if isinstance(val, dict):
            if val.get("is_mismatch") and str(val.get("reason", "")).strip():
                discrepancies[key] = {
                    "is_mismatch": True,
                    "reason": str(val.get("reason", "")).strip(),
                }
        elif isinstance(val, str) and val.strip():
            discrepancies[key] = {
                "is_mismatch": True,
                "reason": val.strip(),
            }

    return {"discrepancies": discrepancies}