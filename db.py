import json
import os
import re
import psycopg
from psycopg.rows import dict_row
import streamlit as st

_EMPTY_TOKENS = {"", "none", "null", "nil", "n/a", "na", "not detected", "unknown", "undefined"}


def _clean_str(val) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    return "" if s.lower() in _EMPTY_TOKENS else s


def get_db_url() -> str:
    env_url = os.environ.get("DATABASE_URL", "").strip()
    if env_url:
        return env_url
    try:
        if "DATABASE_URL" in st.secrets:
            return str(st.secrets["DATABASE_URL"]).strip()
    except Exception:
        pass
    raise RuntimeError("Missing DATABASE_URL in st.secrets or environment variables.")


def get_connection():
    return psycopg.connect(get_db_url(), row_factory=dict_row, connect_timeout=5)


def init_db() -> None:
    sql = """
    CREATE TABLE IF NOT EXISTS patients (
        patient_id SERIAL PRIMARY KEY,
        full_name TEXT NOT NULL,
        dob TEXT NOT NULL DEFAULT '',
        gender TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        UNIQUE (full_name, dob)
    );

    CREATE TABLE IF NOT EXISTS dispensations (
        dispensation_id SERIAL PRIMARY KEY,
        patient_id INTEGER NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
        prescriber_name TEXT NOT NULL DEFAULT '',
        cpso_number TEXT NOT NULL DEFAULT '',
        drug_name TEXT NOT NULL DEFAULT '',
        sig_shorthand TEXT NOT NULL DEFAULT '',
        sig_translated TEXT NOT NULL DEFAULT '',
        prescribed_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
        refills TEXT NOT NULL DEFAULT '',
        tx_quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
        days_supply DOUBLE PRECISION NOT NULL DEFAULT 0,
        total_prescribed_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
        refills_remaining TEXT NOT NULL DEFAULT '',
        qty_remaining DOUBLE PRECISION NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'QUEUED_FOR_DV',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS verification_logs (
        log_id SERIAL PRIMARY KEY,
        dispensation_id INTEGER REFERENCES dispensations(dispensation_id) ON DELETE SET NULL,
        action_type TEXT NOT NULL,
        flagged_fields_json TEXT NOT NULL DEFAULT '[]',
        notes TEXT NOT NULL DEFAULT '',
        agent_summary TEXT NOT NULL DEFAULT '',
        fhir_json TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    """
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql)
        conn.commit()


def upsert_patient(patient_dict: dict) -> int:
    name = _clean_str(patient_dict.get("name")) or "Unknown Patient"
    dob = _clean_str(patient_dict.get("dob"))
    gender = _clean_str(patient_dict.get("gender"))
    address = _clean_str(patient_dict.get("address"))

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO patients (full_name, dob, gender, address)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (full_name, dob)
                DO UPDATE SET
                    gender = COALESCE(NULLIF(EXCLUDED.gender, ''), patients.gender),
                    address = COALESCE(NULLIF(EXCLUDED.address, ''), patients.address)
                RETURNING patient_id;
                """,
                (name, dob, gender, address),
            )
            row = cur.fetchone()
        conn.commit()
    return int(row["patient_id"])


def _safe_float(val, default: float = 0.0) -> float:
    cleaned_str = _clean_str(val)
    if not cleaned_str:
        return default
    match = re.search(r"-?\d+(?:\.\d+)?", cleaned_str.replace(",", ""))
    if not match:
        return default
    try:
        return float(match.group(0))
    except (TypeError, ValueError):
        return default


def create_dispensation(patient_dict: dict, rx_data: dict, status: str = "QUEUED_FOR_DV") -> int:
    patient_id = upsert_patient(patient_dict)
    prescriber = rx_data.get("prescriber") or {}

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO dispensations (
                    patient_id, prescriber_name, cpso_number, drug_name,
                    sig_shorthand, sig_translated, prescribed_quantity, refills,
                    tx_quantity, days_supply, total_prescribed_qty,
                    refills_remaining, qty_remaining, status
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING dispensation_id;
                """,
                (
                    patient_id,
                    _clean_str(prescriber.get("doctor_name")),
                    _clean_str(prescriber.get("cpso_number")),
                    _clean_str(rx_data.get("drug_name")),
                    _clean_str(rx_data.get("sig_shorthand")),
                    _clean_str(rx_data.get("sig_translated")),
                    _safe_float(rx_data.get("prescribed_quantity")),
                    _clean_str(rx_data.get("refills")),
                    _safe_float(rx_data.get("tx_quantity")),
                    _safe_float(rx_data.get("days_supply")),
                    _safe_float(rx_data.get("total_prescribed_qty")),
                    _clean_str(rx_data.get("refills_remaining")),
                    _safe_float(rx_data.get("qty_remaining")),
                    status,
                ),
            )
            disp_id = int(cur.fetchone()["dispensation_id"])

            cur.execute(
                """
                INSERT INTO verification_logs (dispensation_id, action_type, notes)
                VALUES (%s, %s, %s);
                """,
                (disp_id, "SUBMITTED_TO_DV", "Assistant submitted script to DV queue."),
            )
        conn.commit()
    return disp_id


def update_dispensation_status(
    dispensation_id: int | None,
    new_status: str,
    action_type: str,
    flagged_fields: list[str] | None = None,
    notes: str = "",
    agent_summary: str = "",
    fhir_json: str = "",
) -> None:
    flagged_json = json.dumps(flagged_fields or [])
    with get_connection() as conn:
        with conn.cursor() as cur:
            if dispensation_id is not None:
                cur.execute(
                    """
                    UPDATE dispensations
                    SET status = %s
                    WHERE dispensation_id = %s;
                    """,
                    (new_status, dispensation_id),
                )
            cur.execute(
                """
                INSERT INTO verification_logs (
                    dispensation_id, action_type, flagged_fields_json,
                    notes, agent_summary, fhir_json
                )
                VALUES (%s, %s, %s, %s, %s, %s);
                """,
                (dispensation_id, action_type, flagged_json, notes, agent_summary, fhir_json),
            )
        conn.commit()


def get_patient_medication_history(patient_name: str, drug_name: str) -> list[dict]:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    d.dispensation_id,
                    p.full_name,
                    d.drug_name,
                    d.tx_quantity,
                    d.days_supply,
                    d.status,
                    d.created_at::text AS created_at
                FROM dispensations d
                JOIN patients p ON p.patient_id = d.patient_id
                WHERE LOWER(p.full_name) = LOWER(%s)
                  AND LOWER(d.drug_name) LIKE LOWER(%s)
                ORDER BY d.created_at DESC
                LIMIT 10;
                """,
                (_clean_str(patient_name), f"%{_clean_str(drug_name)}%"),
            )
            return list(cur.fetchall())


def get_recent_audit_rows(limit: int = 25) -> list[dict]:
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    vl.log_id,
                    vl.dispensation_id,
                    COALESCE(p.full_name, 'N/A') AS patient_name,
                    COALESCE(d.drug_name, 'N/A') AS drug_name,
                    COALESCE(d.status, 'N/A') AS rx_status,
                    vl.action_type,
                    vl.flagged_fields_json,
                    vl.notes,
                    vl.created_at::text AS logged_at
                FROM verification_logs vl
                LEFT JOIN dispensations d ON d.dispensation_id = vl.dispensation_id
                LEFT JOIN patients p ON p.patient_id = d.patient_id
                ORDER BY vl.log_id DESC
                LIMIT %s;
                """,
                (limit,),
            )
            return list(cur.fetchall())