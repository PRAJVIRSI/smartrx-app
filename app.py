from datetime import date
import hashlib
import io
import json
import time
from PIL import Image
import streamlit as st
from google import genai
from google.genai.errors import APIError

from agent import (
    _fast_config,
    _is_transient_error,
    add_years_safe,
    call_gemini_with_fallback,
    clean_empty_str,
    extract_numeric_str,
    normalize_rx_data,
    run_auto_verify_audit,
    run_dv_triage_agent,
)
from db import (
    create_dispensation,
    get_recent_audit_rows,
    init_db,
    update_dispensation_status,
)

# -----------------------------------------------------------------
# 1. PAGE CONFIGURATION & ENTERPRISE CSS
# -----------------------------------------------------------------
st.set_page_config(page_title="SmartRx - Enterprise Pharmacy Workflow", layout="wide")

st.markdown("""
    <style>
    .main-header {
        background-color: #2b1b4e;
        color: white;
        padding: 10px 15px;
        font-weight: bold;
        border-radius: 4px;
        margin-bottom: 10px;
    }
    .patient-banner {
        background-color: #e8ecf2;
        border-left: 5px solid #2b1b4e;
        padding: 10px;
        font-size: 14px;
        color: #000;
        margin-bottom: 15px;
    }
    .dv-banner {
        background-color: #e3f2fd;
        border-left: 5px solid #1565c0;
        padding: 10px;
        font-size: 14px;
        color: #000;
        margin-bottom: 15px;
    }
    .assistant-flagged-box {
        background-color: #fff3e0;
        border-left: 4px solid #ef6c00;
        padding: 10px;
        margin-bottom: 10px;
        border-radius: 4px;
        color: #bf360c;
    }
    </style>
""", unsafe_allow_html=True)

st.markdown(
    '<div class="main-header">SMARTRX &nbsp;|&nbsp; Dispensary Queue &nbsp;|&nbsp; Data Entry &nbsp;|&nbsp; Data Verification (DV) &nbsp;|&nbsp; Audit Log</div>',
    unsafe_allow_html=True,
)


@st.cache_resource
def init_db_cached() -> tuple[bool, str]:
    try:
        init_db()
        return True, ""
    except Exception as db_err:
        return False, str(db_err)


@st.cache_data(show_spinner=False)
def _prepare_jpeg_cached(raw_bytes: bytes, max_side: int = 1024, quality: int = 78) -> bytes:
    with Image.open(io.BytesIO(raw_bytes)) as img:
        processed = img.convert("RGB")
        width, height = processed.size
        largest_side = max(width, height)
        if largest_side > max_side:
            scale = max_side / float(largest_side)
            new_size = (max(1, int(width * scale)), max(1, int(height * scale)))
            processed = processed.resize(new_size, Image.Resampling.LANCZOS)
        out = io.BytesIO()
        processed.save(out, format="JPEG", quality=quality, optimize=True)
        return out.getvalue()


def prepare_image_for_vision(img: Image.Image | None, max_side: int = 1024) -> Image.Image | None:
    if img is None:
        return None
    buf = io.BytesIO()
    base = img.convert("RGB") if img.mode not in ("RGB", "L") else img
    base.save(buf, format="JPEG", quality=85)
    jpeg_bytes = _prepare_jpeg_cached(buf.getvalue(), max_side=max_side, quality=78)
    return Image.open(io.BytesIO(jpeg_bytes))


# -----------------------------------------------------------------
# 2. SECRETS, DB INIT & STATE INITIALIZATION
# -----------------------------------------------------------------
GEMINI_API_KEY = st.secrets.get("GEMINI_API_KEY", "")
if not GEMINI_API_KEY:
    st.error("Missing GEMINI_API_KEY in .streamlit/secrets.toml or Streamlit Cloud Secrets.")
    st.stop()

db_ready, db_err_msg = init_db_cached()
if not db_ready:
    st.warning(f"PostgreSQL connection issue (check DATABASE_URL): {db_err_msg}")

if "app_mode" not in st.session_state:
    st.session_state.app_mode = "Data Entry"

if "background_patient" not in st.session_state:
    st.session_state.background_patient = {"name": "", "dob": "", "gender": "", "address": ""}

if "extracted_rx" not in st.session_state:
    st.session_state.extracted_rx = {}

if "raw_ai_response" not in st.session_state:
    st.session_state.raw_ai_response = ""

if "dispense_queue" not in st.session_state:
    st.session_state.dispense_queue = []

if "uploaded_image_obj" not in st.session_state:
    st.session_state.uploaded_image_obj = None

if "uploaded_image_name" not in st.session_state:
    st.session_state.uploaded_image_name = None

if "return_notes" not in st.session_state:
    st.session_state.return_notes = ""

if "assistant_flagged_fields" not in st.session_state:
    st.session_state.assistant_flagged_fields = []

if "audit_notification" not in st.session_state:
    st.session_state.audit_notification = None

if "parse_cache" not in st.session_state:
    st.session_state.parse_cache = {}

_today_iso = date.today().isoformat()
_default_expiry_iso = add_years_safe(date.today(), 2).isoformat()

for _d_key, _d_default in [
    ("entry_date_written", _today_iso),
    ("entry_date_service", _today_iso),
    ("entry_date_expiry", _default_expiry_iso),
]:
    if _d_key not in st.session_state:
        st.session_state[_d_key] = _d_default
    else:
        st.session_state[_d_key] = clean_empty_str(st.session_state[_d_key])


@st.cache_resource
def get_gemini_client(api_key: str) -> genai.Client:
    return genai.Client(api_key=api_key)


client = get_gemini_client(GEMINI_API_KEY)


# -----------------------------------------------------------------
# 3. HELPER FUNCTIONS & CLINICAL LOGIC
# -----------------------------------------------------------------
def translate_sig_shorthand(shorthand_text: str) -> str:
    cleaned_short = clean_empty_str(shorthand_text)
    if not cleaned_short:
        return ""

    prompt = (
        "Translate medical SIG shorthand into concise patient label text "
        "(e.g., 'bid' -> 'twice daily', 'po' -> 'by mouth', whole units for tabs/caps, mL for liquids). "
        f"Shorthand: {cleaned_short}\nReturn plain text only."
    )

    try:
        response = call_gemini_with_fallback(
            client=client,
            contents=[prompt],
            config=_fast_config(max_output_tokens=120, temperature=0.1),
            max_retries=2,
            prefer_fast_model=True,
        )
        return clean_empty_str(response.text)
    except APIError:
        return cleaned_short


def handle_sig_change():
    new_shorthand = clean_empty_str(st.session_state.get("sig_shorthand_widget", ""))
    st.session_state.extracted_rx["sig_shorthand"] = new_shorthand
    if new_shorthand:
        translated = translate_sig_shorthand(new_shorthand)
        st.session_state.extracted_rx["sig_translated"] = translated
        st.session_state["sig_translated_widget"] = translated
    else:
        st.session_state.extracted_rx["sig_translated"] = ""
        st.session_state["sig_translated_widget"] = ""


def handle_service_date_change():
    """Updates expiry date to +2 years from service date whenever service date is edited."""
    svc_str = clean_empty_str(st.session_state.get("entry_date_service", ""))
    st.session_state.extracted_rx["date_service"] = svc_str
    from datetime import datetime
    parsed_svc = None
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%m/%d/%Y", "%d/%m/%Y"):
        try:
            parsed_svc = datetime.strptime(svc_str, fmt).date()
            break
        except ValueError:
            continue
    base_d = parsed_svc or date.today()
    new_exp_iso = add_years_safe(base_d, 2).isoformat()
    st.session_state["entry_date_expiry"] = new_exp_iso
    st.session_state.extracted_rx["date_expiry"] = new_exp_iso


def sync_entry_widgets_from_rx(rx_obj: dict):
    normalized = normalize_rx_data(rx_obj, processing_date=date.today())
    p_info = normalized.get("prescriber", {}) or {}

    st.session_state["entry_doc_name"] = clean_empty_str(p_info.get("doctor_name", ""))
    st.session_state["entry_license"] = clean_empty_str(p_info.get("cpso_number", ""))
    st.session_state["entry_phone"] = clean_empty_str(p_info.get("phone", ""))
    st.session_state["entry_clinic_addr"] = clean_empty_str(p_info.get("clinic_address", ""))
    st.session_state["entry_fax"] = clean_empty_str(p_info.get("fax", ""))
    st.session_state["entry_drug_name"] = clean_empty_str(normalized.get("drug_name", ""))
    st.session_state["sig_shorthand_widget"] = clean_empty_str(normalized.get("sig_shorthand", ""))
    st.session_state["sig_translated_widget"] = clean_empty_str(normalized.get("sig_translated", ""))
    st.session_state["entry_presb_qty"] = extract_numeric_str(normalized.get("prescribed_quantity", ""))
    st.session_state["entry_refills"] = extract_numeric_str(normalized.get("refills", ""))
    st.session_state["entry_tx_qty"] = extract_numeric_str(normalized.get("tx_quantity", ""))
    st.session_state["entry_days_supply"] = extract_numeric_str(normalized.get("days_supply", ""))
    st.session_state["entry_tot_qty"] = extract_numeric_str(normalized.get("total_prescribed_qty", ""))
    st.session_state["entry_ref_rem"] = extract_numeric_str(normalized.get("refills_remaining", ""))
    st.session_state["entry_qty_rem"] = extract_numeric_str(normalized.get("qty_remaining", ""))
    st.session_state["entry_interval"] = clean_empty_str(normalized.get("interval", ""))
    st.session_state["entry_date_written"] = clean_empty_str(normalized.get("date_written", "")) or date.today().isoformat()
    svc_val = clean_empty_str(normalized.get("date_service", "")) or date.today().isoformat()
    st.session_state["entry_date_service"] = svc_val
    exp_val = clean_empty_str(normalized.get("date_expiry", ""))
    if not exp_val:
        from datetime import datetime
        parsed_s = None
        for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%m/%d/%Y", "%d/%m/%Y"):
            try:
                parsed_s = datetime.strptime(svc_val, fmt).date()
                break
            except ValueError:
                continue
        exp_val = add_years_safe(parsed_s or date.today(), 2).isoformat()
    st.session_state["entry_date_expiry"] = exp_val


def _apply_parsed_rx_to_session(rx_data: dict, raw_text: str):
    normalized = normalize_rx_data(rx_data, processing_date=date.today())
    st.session_state.raw_ai_response = raw_text
    st.session_state.background_patient = {
        "name": clean_empty_str(normalized.get("patient_name", "")),
        "dob": clean_empty_str(normalized.get("patient_dob", "")),
        "address": clean_empty_str(normalized.get("patient_address", "")),
        "gender": clean_empty_str(normalized.get("gender", "")),
    }
    st.session_state.extracted_rx = normalized
    sync_entry_widgets_from_rx(normalized)
    st.session_state.assistant_flagged_fields = []


# Navigation switcher header buttons
nav_col1, nav_col2, nav_col3 = st.columns([2, 2, 2])
with nav_col1:
    if st.button("📝 Data Entry", use_container_width=True):
        st.session_state.app_mode = "Data Entry"
        st.rerun()
with nav_col2:
    queue_count = len(st.session_state.dispense_queue)
    if st.button(
        f"🔍 DV Queue ({queue_count} pending)",
        use_container_width=True,
        type="primary" if queue_count > 0 else "secondary",
    ):
        st.session_state.app_mode = "Data Verification"
        st.rerun()
with nav_col3:
    if st.button("📊 Audit Log (Postgres)", use_container_width=True):
        st.session_state.app_mode = "Audit Log"
        st.rerun()

st.markdown("---")

# =================================================================
# STAGE 1: DATA ENTRY SCREEN
# =================================================================
if st.session_state.app_mode == "Data Entry":
    st.subheader("Phase 1: Pharmacy Assistant Data Entry")

    if st.session_state.return_notes:
        st.markdown(f"""
        <div class="assistant-flagged-box">
            <h4>⚠️ Returned from Pharmacist DV (Action Required)</h4>
            <p><b>Pharmacist Decline Notes:</b> {st.session_state.return_notes}</p>
            <p><i>Fields highlighted below were flagged by the pharmacist and require correction.</i></p>
        </div>
        """, unsafe_allow_html=True)

    left_col, right_col = st.columns([1, 1.2], gap="medium")

    with left_col:
        st.markdown("#### 📄 Prescription Document Viewer")
        uploaded_file = st.file_uploader(
            "Upload scanned physical script (PNG, JPG, JPEG):",
            type=["png", "jpg", "jpeg"],
            key="data_entry_uploader",
        )

        if st.button("🧪 Load Demo Prescription", use_container_width=True, key="load_demo_rx_btn"):
            try:
                with Image.open("Demo_Prescription.jpeg") as demo_img:
                    st.session_state.uploaded_image_obj = demo_img.copy()
                st.session_state.uploaded_image_name = "Demo_Prescription.jpeg"
                st.rerun()
            except FileNotFoundError:
                st.warning("Demo_Prescription.jpeg not found in repository root.")

        extract_clicked = False
        if uploaded_file is not None:
            if (
                st.session_state.uploaded_image_obj is None
                or st.session_state.uploaded_image_name != uploaded_file.name
            ):
                with Image.open(uploaded_file) as up_img:
                    st.session_state.uploaded_image_obj = up_img.copy()
                st.session_state.uploaded_image_name = uploaded_file.name
            st.image(st.session_state.uploaded_image_obj, caption="Active Script View (Page 1 of 1)", use_container_width=True)
            extract_clicked = st.button("🚀 AI Parse & Intelligent Translate", type="primary", use_container_width=True)
        elif st.session_state.uploaded_image_obj is not None:
            st.image(
                st.session_state.uploaded_image_obj,
                caption=f"Active Script View ({st.session_state.uploaded_image_name or 'Loaded'})",
                use_container_width=True,
            )
            extract_clicked = st.button("🚀 Re-run AI Parse", type="secondary", use_container_width=True)
        else:
            st.info("Upload a prescription image or click Load Demo Prescription to trigger intelligent extraction.")

        if extract_clicked and st.session_state.uploaded_image_obj is not None:
            image_to_process = prepare_image_for_vision(st.session_state.uploaded_image_obj, max_side=1024)
            img_buf = io.BytesIO()
            image_to_process.save(img_buf, format="JPEG", quality=78)
            img_digest = hashlib.sha256(img_buf.getvalue()).hexdigest()

            if img_digest in st.session_state.parse_cache:
                cached_rx, cached_raw = st.session_state.parse_cache[img_digest]
                _apply_parsed_rx_to_session(cached_rx, cached_raw)
                st.success("Prescription loaded from fast session cache!")
                st.rerun()
            else:
                with st.spinner("Fast AI parsing script..."):
                    prompt = (
                        "Extract prescription fields as compact JSON with exact keys: "
                        'patient_name, patient_dob, patient_address, gender, '
                        'prescriber ({"doctor_name":"","cpso_number":"","phone":"","clinic_address":"","fax":""}), '
                        "drug_name, sig_shorthand, sig_translated, prescribed_quantity, refills, "
                        "tx_quantity, days_supply, total_prescribed_qty, refills_remaining, "
                        "qty_remaining, interval, date_written, date_service, date_expiry. "
                        "Rules: If a field is missing or not present on the prescription, return \"\" (empty string), NEVER \"None\" or \"null\". "
                        "For prescribed_quantity, refills, tx_quantity, days_supply, total_prescribed_qty, refills_remaining, and qty_remaining, "
                        "return strictly numbers only (e.g. \"20\" instead of \"20 tablets\" or \"20 capsules\", and \"10\" instead of \"10 days\"). "
                        "Return raw JSON only."
                    )

                    success = False
                    raw_response_text = ""
                    try:
                        response = call_gemini_with_fallback(
                            client=client,
                            contents=[image_to_process, prompt],
                            config=_fast_config(
                                max_output_tokens=650,
                                response_mime_type="application/json",
                                temperature=0.1,
                            ),
                            max_retries=3,
                            prefer_fast_model=True,
                        )
                        raw_response_text = (response.text or "").strip()
                        success = True
                    except APIError as e:
                        if _is_transient_error(e):
                            st.warning("AI service is temporarily busy. Please try again.")
                        else:
                            st.error(f"Gemini API Error: {e}")
                    except Exception as e:
                        st.error(f"Unexpected error: {e}")

                    if success:
                        cleaned = raw_response_text
                        if cleaned.startswith("```json"):
                            cleaned = cleaned[7:]
                        if cleaned.startswith("```"):
                            cleaned = cleaned[3:]
                        if cleaned.endswith("```"):
                            cleaned = cleaned[:-3]
                        cleaned = cleaned.strip()

                        try:
                            rx_data = json.loads(cleaned)
                            normalized_rx = normalize_rx_data(rx_data, processing_date=date.today())
                            st.session_state.parse_cache[img_digest] = (normalized_rx, raw_response_text)
                            _apply_parsed_rx_to_session(normalized_rx, raw_response_text)
                            st.success("Prescription parsed and populated successfully!")
                            st.rerun()
                        except json.JSONDecodeError:
                            st.error("Failed to parse JSON structure from model response.")

    with right_col:
        st.markdown("#### 📝 Assistant Data Entry Form")
        pat = st.session_state.background_patient
        p_name = clean_empty_str(pat.get("name", ""))
        p_gender = clean_empty_str(pat.get("gender", ""))
        p_dob = clean_empty_str(pat.get("dob", ""))
        p_addr = clean_empty_str(pat.get("address", ""))

        if any([p_name, p_gender, p_dob, p_addr]):
            st.markdown(f"""
            <div class="patient-banner">
                <b>Patient:</b> {p_name} &nbsp;|&nbsp;
                <b>Gender:</b> {p_gender} &nbsp;|&nbsp;
                <b>DOB:</b> {p_dob} <br>
                <b>Address:</b> {p_addr}
            </div>
            """, unsafe_allow_html=True)
        else:
            st.markdown("""
            <div class="patient-banner">
                <i>No patient loaded. Upload and parse a prescription to populate profile info.</i>
            </div>
            """, unsafe_allow_html=True)

        flagged = st.session_state.get("assistant_flagged_fields", [])

        def render_entry_field_wrapper(field_key, label, key_name, **kwargs):
            if field_key in flagged:
                st.markdown(
                    '<p style="color: #d84315; font-weight: bold; font-size: 12px; margin-bottom: 2px;">⚠️ Flagged by Pharmacist: Needs Correction</p>',
                    unsafe_allow_html=True,
                )
            return st.text_input(label, key=key_name, **kwargs)

        st.markdown("##### Prescriber Information")
        render_entry_field_wrapper("doctor_name", "Prescriber Name", "entry_doc_name")

        col_doc1, col_doc2 = st.columns(2)
        with col_doc1:
            render_entry_field_wrapper("cpso_number", "License # (CPSO)", "entry_license")
            st.text_input("Phone", key="entry_phone")
        with col_doc2:
            st.text_input("Clinic Address", key="entry_clinic_addr")
            st.text_input("Fax", key="entry_fax")

        st.markdown("##### Rx & SIG Details")
        render_entry_field_wrapper("drug_name", "Drug Name & Strength", "entry_drug_name")

        sig_col1, sig_col2 = st.columns([1.2, 1.5])
        with sig_col1:
            st.text_input("SIG Shorthand / Code", key="sig_shorthand_widget", on_change=handle_sig_change)
        with sig_col2:
            if "sig_translated" in flagged:
                st.markdown(
                    '<p style="color: #d84315; font-weight: bold; font-size: 12px; margin-bottom: 2px;">⚠️ Flagged by Pharmacist</p>',
                    unsafe_allow_html=True,
                )
            st.text_input("Translated Label Instruction", key="sig_translated_widget")

        st.markdown("##### Quantity & Transaction Parameters (Max 100 Days/Fill Rule)")
        col_q1, col_q2 = st.columns(2)
        with col_q1:
            render_entry_field_wrapper("prescribed_quantity", "Presb. Qty", "entry_presb_qty")
            render_entry_field_wrapper("refills", "No. Refills", "entry_refills")
            render_entry_field_wrapper("tx_quantity", "Tx Qty (Dispensing Now)", "entry_tx_qty")
            render_entry_field_wrapper("days_supply", "D. Supply (Max 100 Days)", "entry_days_supply")
        with col_q2:
            st.text_input("Total Presc. Qty", key="entry_tot_qty")
            st.text_input("Refills Remaining", key="entry_ref_rem")
            st.text_input("Qty Remaining", key="entry_qty_rem")
            st.text_input("D. Interval", key="entry_interval")

        st.markdown("##### Dates")
        col_d1, col_d2, col_d3 = st.columns(3)
        with col_d1:
            st.text_input("Written Date", key="entry_date_written")
        with col_d2:
            st.text_input("Service Date", key="entry_date_service", on_change=handle_service_date_change)
        with col_d3:
            st.text_input("Expiry Date", key="entry_date_expiry")

        st.markdown("---")
        if st.button("Submit to Dispense Queue", type="primary", use_container_width=True, key="submit_queue_btn"):
            val_doc = clean_empty_str(st.session_state.get("entry_doc_name", ""))
            val_lic = clean_empty_str(st.session_state.get("entry_license", ""))
            val_phone = clean_empty_str(st.session_state.get("entry_phone", ""))
            val_addr = clean_empty_str(st.session_state.get("entry_clinic_addr", ""))
            val_fax = clean_empty_str(st.session_state.get("entry_fax", ""))
            val_drug = clean_empty_str(st.session_state.get("entry_drug_name", ""))
            val_sig_short = clean_empty_str(st.session_state.get("sig_shorthand_widget", ""))
            val_sig_trans = clean_empty_str(st.session_state.get("sig_translated_widget", ""))
            val_p_qty = extract_numeric_str(st.session_state.get("entry_presb_qty", ""))
            val_tx_qty = extract_numeric_str(st.session_state.get("entry_tx_qty", ""))
            val_days = extract_numeric_str(st.session_state.get("entry_days_supply", ""))
            val_tot = extract_numeric_str(st.session_state.get("entry_tot_qty", ""))
            val_ref_rem = extract_numeric_str(st.session_state.get("entry_ref_rem", ""))
            val_qty_rem = extract_numeric_str(st.session_state.get("entry_qty_rem", ""))
            val_w_date = clean_empty_str(st.session_state.get("entry_date_written", "")) or date.today().isoformat()
            val_s_date = clean_empty_str(st.session_state.get("entry_date_service", "")) or date.today().isoformat()
            val_e_date = clean_empty_str(st.session_state.get("entry_date_expiry", ""))

            missing_or_zero = False
            error_message = ""

            if not all([
                val_doc, val_lic, val_phone, val_addr, val_fax, val_drug,
                val_sig_short, val_sig_trans, val_p_qty, val_tx_qty, val_days,
                val_tot, val_w_date, val_s_date, val_e_date,
            ]):
                missing_or_zero = True
                error_message = "All required fields (except Interval, Refills, Refills Remaining, and Qty Remaining) must be filled."
            else:
                try:
                    num_p_qty = float(val_p_qty)
                    num_tx_qty = float(val_tx_qty)
                    num_days = float(val_days)
                    num_tot = float(val_tot)

                    num_qty_rem = float(val_qty_rem) if val_qty_rem else 0.0
                    if val_ref_rem:
                        float(val_ref_rem)

                    if num_p_qty <= 0 or num_tx_qty <= 0 or num_days <= 0 or num_tot <= 0 or num_qty_rem < 0:
                        missing_or_zero = True
                        error_message = "Prescribed quantity, transaction quantity, days supply, and total quantity must be greater than 0."
                    elif num_tx_qty > num_p_qty:
                        missing_or_zero = True
                        error_message = "Dispensing quantity (Tx Qty) must be less than or equal to prescribing quantity."
                except ValueError:
                    missing_or_zero = True
                    error_message = "Quantity and Days Supply fields must be valid numbers."

            if missing_or_zero:
                st.error(f"Validation Error: {error_message}")
            else:
                if not st.session_state.extracted_rx:
                    st.session_state.extracted_rx = {}

                st.session_state.extracted_rx.update({
                    "drug_name": val_drug,
                    "sig_translated": val_sig_trans,
                    "sig_shorthand": val_sig_short,
                    "prescribed_quantity": val_p_qty,
                    "refills": extract_numeric_str(st.session_state.get("entry_refills", "")),
                    "tx_quantity": val_tx_qty,
                    "days_supply": val_days,
                    "total_prescribed_qty": val_tot,
                    "refills_remaining": val_ref_rem,
                    "qty_remaining": val_qty_rem,
                    "interval": clean_empty_str(st.session_state.get("entry_interval", "")),
                    "date_written": val_w_date,
                    "date_service": val_s_date,
                    "date_expiry": val_e_date,
                })
                st.session_state.extracted_rx["prescriber"] = {
                    "doctor_name": val_doc,
                    "cpso_number": val_lic,
                    "phone": val_phone,
                    "clinic_address": val_addr,
                    "fax": val_fax,
                }

                patient_payload = {
                    "name": clean_empty_str(st.session_state.background_patient.get("name", "")) or "Walk-In Patient",
                    "dob": clean_empty_str(st.session_state.background_patient.get("dob", "")),
                    "gender": clean_empty_str(st.session_state.background_patient.get("gender", "")),
                    "address": clean_empty_str(st.session_state.background_patient.get("address", "")),
                }

                disp_id = None
                if db_ready:
                    try:
                        disp_id = create_dispensation(
                            patient_dict=patient_payload,
                            rx_data=st.session_state.extracted_rx,
                            status="QUEUED_FOR_DV",
                        )
                    except Exception as exc:
                        st.warning(f"Saved to session queue, but DB insert failed: {exc}")

                payload = {
                    "dispensation_id": disp_id,
                    "patient": patient_payload,
                    "rx_data": st.session_state.extracted_rx.copy(),
                    "image": st.session_state.uploaded_image_obj,
                    "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
                    "audit_results": None,
                    "agent_output": None,
                }
                st.session_state.dispense_queue.append(payload)
                st.session_state.return_notes = ""
                st.session_state.assistant_flagged_fields = []
                st.session_state.audit_notification = None
                st.success("Prescription committed and transferred to Data Verification (DV) Queue.")
                st.session_state.app_mode = "Data Verification"
                st.rerun()


# =================================================================
# STAGE 2: DATA VERIFICATION (DV) SCREEN
# =================================================================
elif st.session_state.app_mode == "Data Verification":
    st.subheader("Phase 2: Pharmacist Data Verification (DV) Stage")

    if not st.session_state.dispense_queue:
        st.info("The Dispense Queue is currently empty. Please submit a prescription from the Data Entry screen first.")
    else:
        queue_options = [
            f"Rx #{i+1} - {clean_empty_str(item['patient'].get('name', '')) or 'Unknown'} ({item['timestamp']})"
            for i, item in enumerate(st.session_state.dispense_queue)
        ]
        selected_queue_idx = st.selectbox(
            "Select Pending Script in DV Queue:",
            range(len(queue_options)),
            format_func=lambda x: queue_options[x],
        )

        active_packet = st.session_state.dispense_queue[selected_queue_idx]
        pat = active_packet["patient"]
        rx = active_packet["rx_data"]
        prescriber = rx.get("prescriber", {}) or {}
        disp_id = active_packet.get("dispensation_id")

        st.markdown("""
        <div class="dv-banner">
            <b>Independent Pharmacist Verification Workspace</b> | Inspect source document on the right, run AI Triage or Auto-Verify, and click fields on the left to flag discrepancies.
        </div>
        """, unsafe_allow_html=True)

        if st.session_state.get("audit_notification"):
            notif_type, notif_msg = st.session_state.audit_notification
            if notif_type == "success":
                st.success(notif_msg)
            else:
                st.warning(notif_msg)

        dv_left_col, dv_right_col = st.columns([1.1, 1], gap="large")
        audit_data = active_packet.get("audit_results") or {}
        discrepancies = audit_data.get("discrepancies", {})

        with dv_left_col:
            st.markdown("#### 📋 Transferred Prescription Data (Click Field to Flag/Unflag)")
            st.markdown(f"""
            **Patient Profile:** {clean_empty_str(pat.get('name', ''))} | DOB: {clean_empty_str(pat.get('dob', ''))} | Gender: {clean_empty_str(pat.get('gender', ''))}  
            **Address:** {clean_empty_str(pat.get('address', ''))}
            """)
            st.markdown("---")

            current_rph_flags = []

            def render_dv_clickable_field(label, val, field_key):
                cleaned_val = clean_empty_str(val)
                flag_state_key = f"rph_flag_state_{field_key}"
                if flag_state_key not in st.session_state:
                    st.session_state[flag_state_key] = False

                is_flagged = st.session_state[flag_state_key]
                if is_flagged:
                    current_rph_flags.append(field_key)
                    st.markdown(f"""
                    <div style="background-color: #fff3e0; border: 2px solid #ef6c00; padding: 8px 12px; border-radius: 6px; margin-bottom: 2px; color: #d84315;">
                        <b>{label}:</b> {cleaned_val} <br>
                        <span style="font-size: 11px; font-weight: bold;">⚠️ MARKED INCORRECT BY RPH</span>
                    </div>
                    """, unsafe_allow_html=True)
                    if st.button(f"↩️ Unflag {label}", key=f"dv_btn_{field_key}", use_container_width=True):
                        st.session_state[flag_state_key] = False
                        st.rerun()
                else:
                    if st.button(f"{label}: {cleaned_val}", key=f"dv_btn_{field_key}", use_container_width=True):
                        st.session_state[flag_state_key] = True
                        st.rerun()

                status = discrepancies.get(field_key)
                if status and status.get("is_mismatch"):
                    st.markdown(
                        f'<p style="color: #d84315; font-size: 12px; margin-top: -2px; margin-bottom: 8px;">🤖 Auto-DV Audit Mismatch: {clean_empty_str(status.get("reason"))}</p>',
                        unsafe_allow_html=True,
                    )

            def render_readonly_display(label, val):
                cleaned_val = clean_empty_str(val)
                st.markdown(f"""
                <div style="background-color: #f8f9fa; border: 1px solid #ced4da; padding: 8px 12px; border-radius: 6px; margin-bottom: 10px; color: #495057;">
                    <b>{label}:</b> {cleaned_val}
                </div>
                """, unsafe_allow_html=True)

            st.markdown("##### Prescriber Details")
            render_dv_clickable_field("Prescriber Name", prescriber.get("doctor_name", ""), "doctor_name")

            dv_col1, dv_col2 = st.columns(2)
            with dv_col1:
                render_dv_clickable_field("License # (CPSO)", prescriber.get("cpso_number", ""), "cpso_number")
                render_readonly_display("Phone", prescriber.get("phone", ""))
            with dv_col2:
                render_readonly_display("Clinic Address", prescriber.get("clinic_address", ""))
                render_readonly_display("Fax", prescriber.get("fax", ""))

            st.markdown("##### Drug & Label Instructions")
            render_dv_clickable_field("Drug Name & Strength", rx.get("drug_name", ""), "drug_name")
            render_dv_clickable_field("Translated Label Instruction (SIG)", rx.get("sig_translated", ""), "sig_translated")

            st.markdown("##### Quantity & Refill Parameters (Max 100 Days/Fill Enforcement)")
            dv_q1, dv_q2 = st.columns(2)
            with dv_q1:
                render_dv_clickable_field("Prescribed Qty", extract_numeric_str(rx.get("prescribed_quantity", "")), "prescribed_quantity")
                render_dv_clickable_field("Refills Authorized", extract_numeric_str(rx.get("refills", "")), "refills")
                render_dv_clickable_field("Dispensing Now (Tx Qty)", extract_numeric_str(rx.get("tx_quantity", "")), "tx_quantity")
                render_dv_clickable_field("Days Supply", extract_numeric_str(rx.get("days_supply", "")), "days_supply")
            with dv_q2:
                render_readonly_display("Total Prescribed Qty", extract_numeric_str(rx.get("total_prescribed_qty", "")))
                render_readonly_display("Refills Remaining", extract_numeric_str(rx.get("refills_remaining", "")))
                render_readonly_display("Qty Remaining", extract_numeric_str(rx.get("qty_remaining", "")))
                render_readonly_display("Interval", rx.get("interval", ""))

            st.markdown("---")
            st.markdown("##### AI Triage Agent & Pharmacist Authorization")

            if st.button("🧠 Run AI Triage Agent (History + Rules)", use_container_width=True, key="run_agent_btn"):
                with st.spinner("Fast AI Triage running..."):
                    try:
                        agent_res = run_dv_triage_agent(
                            api_key=GEMINI_API_KEY,
                            patient_dict=pat,
                            rx_data=rx,
                            image_obj=None,
                        )
                        st.session_state.dispense_queue[selected_queue_idx]["agent_output"] = agent_res
                        if db_ready:
                            update_dispensation_status(
                                dispensation_id=disp_id,
                                new_status="QUEUED_FOR_DV",
                                action_type="AI_TRIAGE_AGENT",
                                notes="Ran DB history, deterministic rules, and FHIR draft.",
                                agent_summary=agent_res.get("triage_brief", ""),
                                fhir_json=agent_res.get("fhir_json", ""),
                            )
                        st.rerun()
                    except APIError as agent_api_err:
                        if _is_transient_error(agent_api_err):
                            st.warning("AI Triage Agent is temporarily busy. Please try again.")
                        else:
                            st.error(f"Gemini API Error in AI Triage Agent: {agent_api_err}")
                    except Exception as agent_err:
                        st.error(f"AI Triage Agent failed: {agent_err}")

            agent_out = active_packet.get("agent_output")
            if agent_out:
                with st.expander("🧠 AI Triage Brief", expanded=True):
                    st.markdown(agent_out.get("triage_brief", ""))

            decline_reason = st.text_input("Decline Reason / Correction Notes (Required if declining)", key="rph_decline_notes")

            btn_col1, btn_col2, btn_col3 = st.columns(3)
            with btn_col1:
                if st.button("✅ Accept", type="primary", use_container_width=True, key="accept_rx_btn"):
                    if db_ready:
                        try:
                            update_dispensation_status(
                                dispensation_id=disp_id,
                                new_status="DV_ACCEPTED",
                                action_type="ACCEPTED",
                                notes="Authorized by pharmacist in DV.",
                            )
                        except Exception as exc:
                            st.warning(f"DB update warning: {exc}")
                    st.success("Prescription authorized and advanced to Clinical Verification queue!")
                    st.session_state.audit_notification = None
                    st.session_state.dispense_queue.pop(selected_queue_idx)
                    st.rerun()

            with btn_col2:
                if st.button("🤖 Auto-Verify", type="secondary", use_container_width=True, key="auto_dv_btn"):
                    vision_img = prepare_image_for_vision(active_packet.get("image"), max_side=1024)
                    if vision_img is None:
                        st.session_state.audit_notification = ("warning", "Source image missing for auto-audit.")
                        st.rerun()
                    else:
                        with st.spinner("Fast Auto-Verify audit running..."):
                            try:
                                parsed_audit = run_auto_verify_audit(
                                    client=client,
                                    rx_data=rx,
                                    vision_img=vision_img,
                                )
                                st.session_state.dispense_queue[selected_queue_idx]["audit_results"] = parsed_audit

                                disc_dict = parsed_audit.get("discrepancies", {})
                                has_mismatches = any(v.get("is_mismatch") for v in disc_dict.values())

                                if db_ready:
                                    update_dispensation_status(
                                        dispensation_id=disp_id,
                                        new_status="QUEUED_FOR_DV",
                                        action_type="AUTO_VERIFY",
                                        notes="Mismatches detected" if has_mismatches else "All audited fields matched.",
                                    )

                                if has_mismatches:
                                    st.session_state.audit_notification = (
                                        "warning",
                                        "⚠️ Auto-DV Audit Completed: Mismatches were detected and highlighted below.",
                                    )
                                else:
                                    st.session_state.audit_notification = (
                                        "success",
                                        "✅ Auto-DV Audit Completed Successfully: All fields match the source prescription perfectly!",
                                    )
                                st.rerun()
                            except Exception as ex:
                                st.session_state.audit_notification = ("warning", f"Auto-DV audit failed: {ex}")
                                st.rerun()

            with btn_col3:
                if st.button("❌ Decline", type="secondary", use_container_width=True, key="decline_rx_btn"):
                    if not decline_reason.strip():
                        st.error("Please enter a correction note before declining.")
                    else:
                        if db_ready:
                            try:
                                update_dispensation_status(
                                    dispensation_id=disp_id,
                                    new_status="RETURNED_TO_ENTRY",
                                    action_type="DECLINED",
                                    flagged_fields=current_rph_flags,
                                    notes=decline_reason.strip(),
                                )
                            except Exception as exc:
                                st.warning(f"DB update warning: {exc}")

                        st.session_state.return_notes = decline_reason.strip()
                        st.session_state.assistant_flagged_fields = current_rph_flags
                        st.session_state.extracted_rx = rx
                        st.session_state.background_patient = pat
                        st.session_state.uploaded_image_obj = active_packet["image"]
                        st.session_state.audit_notification = None
                        sync_entry_widgets_from_rx(rx)

                        st.session_state.dispense_queue.pop(selected_queue_idx)
                        st.warning("Prescription declined and returned to Data Entry queue with flagged fields highlighted.")
                        st.session_state.app_mode = "Data Entry"
                        st.rerun()

        with dv_right_col:
            st.markdown("#### 📄 Source Prescription Document (Sticky View)")
            if active_packet["image"] is not None:
                st.image(active_packet["image"], caption=f"Original Script for {clean_empty_str(pat.get('name', '')) or 'Patient'}", use_container_width=True)
            else:
                st.warning("No image attachment found in transfer payload.")


# =================================================================
# STAGE 3: POSTGRES AUDIT LOG SCREEN
# =================================================================
elif st.session_state.app_mode == "Audit Log":
    st.subheader("Phase 3: PostgreSQL Verification & Agent Audit Trail")
    if not db_ready:
        st.warning("PostgreSQL is not connected. Add `DATABASE_URL` to secrets to view persisted audit logs.")
    else:
        try:
            rows = get_recent_audit_rows(limit=30)
            if rows:
                st.dataframe(rows, use_container_width=True)
            else:
                st.info("No audit logs recorded yet. Submit or verify a prescription to populate PostgreSQL.")
        except Exception as exc:
            st.error(f"Could not query audit logs: {exc}")