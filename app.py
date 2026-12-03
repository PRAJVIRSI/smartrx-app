import json
import time
from PIL import Image
import streamlit as st
from google import genai
from google.genai.errors import APIError

from agent import _is_transient_error, call_gemini_with_fallback, run_dv_triage_agent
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


def prepare_image_for_vision(img: Image.Image | None, max_side: int = 1280) -> Image.Image | None:
    if img is None:
        return None
    processed = img.copy()
    if processed.mode not in ("RGB", "L"):
        processed = processed.convert("RGB")
    width, height = processed.size
    largest_side = max(width, height)
    if largest_side > max_side:
        scale = max_side / float(largest_side)
        new_size = (max(1, int(width * scale)), max(1, int(height * scale)))
        processed = processed.resize(new_size, Image.Resampling.LANCZOS)
    return processed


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


@st.cache_resource
def get_gemini_client(api_key: str) -> genai.Client:
    return genai.Client(api_key=api_key)


client = get_gemini_client(GEMINI_API_KEY)

# -----------------------------------------------------------------
# 3. HELPER FUNCTIONS & CLINICAL LOGIC
# -----------------------------------------------------------------
def translate_sig_shorthand(shorthand_text: str) -> str:
    if not shorthand_text or not str(shorthand_text).strip():
        return ""

    prompt = f"""
    You are an expert clinical pharmacy data engine. Translate the following medical SIG shorthand
    into clear, professional, patient-ready instructions suitable for a medication print label.
    Rules:
    - Expand abbreviations accurately (e.g., 'bid' -> 'twice daily', 'po' -> 'by mouth').
    - Maintain whole units for tablets and capsules.
    - Use precise milliliter (mL) notation for liquid formulations.

    Shorthand: {shorthand_text}

    Return ONLY the final translated instruction text as a plain string, with no extra quotes, formatting, or explanation.
    """

    try:
        response = call_gemini_with_fallback(client=client, contents=[prompt])
        return (response.text or "").strip()
    except APIError:
        return str(shorthand_text)


def handle_sig_change():
    new_shorthand = str(st.session_state.get("sig_shorthand_widget", ""))
    st.session_state.extracted_rx["sig_shorthand"] = new_shorthand
    if new_shorthand.strip():
        translated = translate_sig_shorthand(new_shorthand)
        st.session_state.extracted_rx["sig_translated"] = translated
        st.session_state["sig_translated_widget"] = translated
    else:
        st.session_state.extracted_rx["sig_translated"] = ""
        st.session_state["sig_translated_widget"] = ""


def sync_entry_widgets_from_rx(rx_obj: dict):
    p_info = rx_obj.get("prescriber", {}) or {}
    st.session_state["entry_doc_name"] = str(p_info.get("doctor_name", ""))
    st.session_state["entry_license"] = str(p_info.get("cpso_number", ""))
    st.session_state["entry_phone"] = str(p_info.get("phone", ""))
    st.session_state["entry_clinic_addr"] = str(p_info.get("clinic_address", ""))
    st.session_state["entry_fax"] = str(p_info.get("fax", ""))
    st.session_state["entry_drug_name"] = str(rx_obj.get("drug_name", ""))
    st.session_state["sig_shorthand_widget"] = str(rx_obj.get("sig_shorthand", ""))
    st.session_state["sig_translated_widget"] = str(rx_obj.get("sig_translated", ""))
    st.session_state["entry_presb_qty"] = str(rx_obj.get("prescribed_quantity", ""))
    st.session_state["entry_refills"] = str(rx_obj.get("refills", ""))
    st.session_state["entry_tx_qty"] = str(rx_obj.get("tx_quantity", ""))
    st.session_state["entry_days_supply"] = str(rx_obj.get("days_supply", ""))
    st.session_state["entry_tot_qty"] = str(rx_obj.get("total_prescribed_qty", ""))
    st.session_state["entry_ref_rem"] = str(rx_obj.get("refills_remaining", ""))
    st.session_state["entry_qty_rem"] = str(rx_obj.get("qty_remaining", ""))
    st.session_state["entry_interval"] = str(rx_obj.get("interval", ""))
    st.session_state["entry_date_written"] = str(rx_obj.get("date_written", ""))
    st.session_state["entry_date_service"] = str(rx_obj.get("date_service", ""))
    st.session_state["entry_date_expiry"] = str(rx_obj.get("date_expiry", ""))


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

        extract_clicked = False
        if uploaded_file is not None:
            if (
                st.session_state.uploaded_image_obj is None
                or st.session_state.uploaded_image_name != uploaded_file.name
            ):
                st.session_state.uploaded_image_obj = Image.open(uploaded_file)
                st.session_state.uploaded_image_name = uploaded_file.name
            st.image(st.session_state.uploaded_image_obj, caption="Active Script View (Page 1 of 1)", use_container_width=True)
            extract_clicked = st.button("🚀 AI Parse & Intelligent Translate", type="primary", use_container_width=True)
        elif st.session_state.uploaded_image_obj is not None:
            st.image(st.session_state.uploaded_image_obj, caption="Active Script View (Cached)", use_container_width=True)
            extract_clicked = st.button("🚀 Re-run AI Parse", type="secondary", use_container_width=True)
        else:
            st.info("Upload a prescription image to load document view and trigger intelligent extraction.")

        image_to_process = prepare_image_for_vision(st.session_state.uploaded_image_obj, max_side=1280)

        if extract_clicked and image_to_process is not None:
            with st.spinner("AI parsing script, enforcing 100-day supply caps, and calculating quantities..."):
                prompt = """
                Analyze this prescription image and extract data into a strict JSON object with exact keys:
                - "patient_name" (string)
                - "patient_dob" (string)
                - "patient_address" (string)
                - "gender" (string)
                - "prescriber": {"doctor_name", "cpso_number", "phone", "clinic_address", "fax"}
                - "drug_name" (string)
                - "sig_shorthand" (string)
                - "sig_translated" (string)
                - "prescribed_quantity" (string, total quantity prescribed per fill)
                - "refills" (string)
                - "tx_quantity" (string, quantity dispensing now, max 100 days supply per fill calculation)
                - "days_supply" (string, max 100 days)
                - "total_prescribed_qty" (string)
                - "refills_remaining" (string)
                - "qty_remaining" (string, accurately calculated remaining quantity after dispensing TX)
                - "interval" (string)
                - "date_written" (string)
                - "date_service" (string)
                - "date_expiry" (string)

                Return ONLY valid raw JSON without any markdown formatting or backticks.
                """

                success = False
                raw_response_text = ""
                try:
                    response = call_gemini_with_fallback(
                        client=client,
                        contents=[image_to_process, prompt],
                    )
                    raw_response_text = (response.text or "").strip()
                    success = True
                except APIError as e:
                    if _is_transient_error(e):
                        st.warning("AI service is temporarily busy after retries. Please try again in a few seconds.")
                    else:
                        st.error(f"Gemini API Error: {e}")
                except Exception as e:
                    st.error(f"Unexpected error: {e}")

                if success:
                    st.session_state.raw_ai_response = raw_response_text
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
                        st.session_state.background_patient = {
                            "name": str(rx_data.get("patient_name", "Not Detected")),
                            "dob": str(rx_data.get("patient_dob", "Not Detected")),
                            "address": str(rx_data.get("patient_address", "Not Detected")),
                            "gender": str(rx_data.get("gender", "Not Detected")),
                        }
                        st.session_state.extracted_rx = rx_data
                        sync_entry_widgets_from_rx(rx_data)
                        st.session_state.assistant_flagged_fields = []
                        st.success("Prescription parsed and populated successfully!")
                        st.rerun()
                    except json.JSONDecodeError:
                        st.error("Failed to parse JSON structure from model response.")

    with right_col:
        st.markdown("#### 📝 Assistant Data Entry Form")
        pat = st.session_state.background_patient
        if pat.get("name"):
            st.markdown(f"""
            <div class="patient-banner">
                <b>Patient:</b> {pat.get('name', 'N/A')} &nbsp;|&nbsp;
                <b>Gender:</b> {pat.get('gender', 'N/A')} &nbsp;|&nbsp;
                <b>DOB:</b> {pat.get('dob', 'N/A')} <br>
                <b>Address:</b> {pat.get('address', 'N/A')}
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
            st.text_input("Service Date", key="entry_date_service")
        with col_d3:
            st.text_input("Expiry Date", key="entry_date_expiry")

        st.markdown("---")
        if st.button("Submit to Dispense Queue", type="primary", use_container_width=True, key="submit_queue_btn"):
            val_doc = str(st.session_state.get("entry_doc_name", "")).strip()
            val_lic = str(st.session_state.get("entry_license", "")).strip()
            val_phone = str(st.session_state.get("entry_phone", "")).strip()
            val_addr = str(st.session_state.get("entry_clinic_addr", "")).strip()
            val_fax = str(st.session_state.get("entry_fax", "")).strip()
            val_drug = str(st.session_state.get("entry_drug_name", "")).strip()
            val_sig_short = str(st.session_state.get("sig_shorthand_widget", "")).strip()
            val_sig_trans = str(st.session_state.get("sig_translated_widget", "")).strip()
            val_p_qty = str(st.session_state.get("entry_presb_qty", "")).strip()
            val_tx_qty = str(st.session_state.get("entry_tx_qty", "")).strip()
            val_days = str(st.session_state.get("entry_days_supply", "")).strip()
            val_tot = str(st.session_state.get("entry_tot_qty", "")).strip()
            val_ref_rem = str(st.session_state.get("entry_ref_rem", "")).strip()
            val_qty_rem = str(st.session_state.get("entry_qty_rem", "")).strip()
            val_w_date = str(st.session_state.get("entry_date_written", "")).strip()
            val_s_date = str(st.session_state.get("entry_date_service", "")).strip()
            val_e_date = str(st.session_state.get("entry_date_expiry", "")).strip()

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
                    "refills": str(st.session_state.get("entry_refills", "")),
                    "tx_quantity": val_tx_qty,
                    "days_supply": val_days,
                    "total_prescribed_qty": val_tot,
                    "refills_remaining": val_ref_rem,
                    "qty_remaining": val_qty_rem,
                    "interval": str(st.session_state.get("entry_interval", "")),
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

                patient_payload = st.session_state.background_patient.copy()
                if not patient_payload.get("name"):
                    patient_payload["name"] = "Walk-In Patient"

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
            f"Rx #{i+1} - {item['patient'].get('name', 'Unknown')} ({item['timestamp']})"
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
            **Patient Profile:** {pat.get('name', 'N/A')} | DOB: {pat.get('dob', 'N/A')} | Gender: {pat.get('gender', 'N/A')}  
            **Address:** {pat.get('address', 'N/A')}
            """)
            st.markdown("---")

            current_rph_flags = []

            def render_dv_clickable_field(label, val, field_key):
                flag_state_key = f"rph_flag_state_{field_key}"
                if flag_state_key not in st.session_state:
                    st.session_state[flag_state_key] = False

                is_flagged = st.session_state[flag_state_key]
                if is_flagged:
                    current_rph_flags.append(field_key)
                    st.markdown(f"""
                    <div style="background-color: #fff3e0; border: 2px solid #ef6c00; padding: 8px 12px; border-radius: 6px; margin-bottom: 2px; color: #d84315;">
                        <b>{label}:</b> {val if val else '(Empty)'} <br>
                        <span style="font-size: 11px; font-weight: bold;">⚠️ MARKED INCORRECT BY RPH</span>
                    </div>
                    """, unsafe_allow_html=True)
                    if st.button(f"↩️ Unflag {label}", key=f"dv_btn_{field_key}", use_container_width=True):
                        st.session_state[flag_state_key] = False
                        st.rerun()
                else:
                    if st.button(f"{label}: {val if val else '(Empty)'}", key=f"dv_btn_{field_key}", use_container_width=True):
                        st.session_state[flag_state_key] = True
                        st.rerun()

                status = discrepancies.get(field_key)
                if status and status.get("is_mismatch"):
                    st.markdown(
                        f'<p style="color: #d84315; font-size: 12px; margin-top: -2px; margin-bottom: 8px;">🤖 Auto-DV Audit Mismatch: {status.get("reason")}</p>',
                        unsafe_allow_html=True,
                    )

            def render_readonly_display(label, val):
                st.markdown(f"""
                <div style="background-color: #f8f9fa; border: 1px solid #ced4da; padding: 8px 12px; border-radius: 6px; margin-bottom: 10px; color: #495057;">
                    <b>{label}:</b> {val if val else '(Empty)'}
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
                render_dv_clickable_field("Prescribed Qty", rx.get("prescribed_quantity", ""), "prescribed_quantity")
                render_dv_clickable_field("Refills Authorized", rx.get("refills", ""), "refills")
                render_dv_clickable_field("Dispensing Now (Tx Qty)", rx.get("tx_quantity", ""), "tx_quantity")
                render_dv_clickable_field("Days Supply", rx.get("days_supply", ""), "days_supply")
            with dv_q2:
                render_readonly_display("Total Prescribed Qty", rx.get("total_prescribed_qty", ""))
                render_readonly_display("Refills Remaining", rx.get("refills_remaining", ""))
                render_readonly_display("Qty Remaining", rx.get("qty_remaining", ""))
                render_readonly_display("Interval", rx.get("interval", ""))

            st.markdown("---")
            st.markdown("##### AI Triage Agent & Pharmacist Authorization")

            if st.button("🧠 Run AI Triage Agent (History + Rules)", use_container_width=True, key="run_agent_btn"):
                with st.spinner("Agent checking Postgres history, clinical math, and preparing triage brief..."):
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
                            st.warning("AI Triage Agent is temporarily busy after retries. Please try again in a few seconds.")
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
                    vision_img = prepare_image_for_vision(active_packet.get("image"), max_side=1280)
                    if vision_img is None:
                        st.session_state.audit_notification = ("warning", "Source image missing for auto-audit.")
                        st.rerun()
                    else:
                        with st.spinner("Running comprehensive AI audit against source image and clinical rules..."):
                            audit_prompt = f"""
                            You are an independent Senior Pharmacist QA Auditor. Compare the assistant-entered data below against the attached source prescription image.
                            Verify all fields including quantities, refills, and ensure the 100-day supply cap per fill rule with correct transaction quantity calculations based on the SIG.

                            Assistant Entered Data:
                            {json.dumps(rx, indent=2)}

                            Perform an audit check on key fields: "doctor_name", "cpso_number", "drug_name", "sig_translated", "prescribed_quantity", "refills", "tx_quantity", "days_supply".
                            Return ONLY a JSON object with this exact structure:
                            {{
                              "discrepancies": {{
                                "doctor_name": {{"is_mismatch": boolean, "reason": "string or empty if correct"}},
                                "cpso_number": {{"is_mismatch": boolean, "reason": "string or empty if correct"}},
                                "drug_name": {{"is_mismatch": boolean, "reason": "string or empty if correct"}},
                                "sig_translated": {{"is_mismatch": boolean, "reason": "string or empty if correct"}},
                                "prescribed_quantity": {{"is_mismatch": boolean, "reason": "string or empty if correct"}},
                                "refills": {{"is_mismatch": boolean, "reason": "string or empty if correct"}},
                                "tx_quantity": {{"is_mismatch": boolean, "reason": "string or empty if correct"}},
                                "days_supply": {{"is_mismatch": boolean, "reason": "string or empty if correct"}}
                              }}
                            }}
                            Return ONLY valid raw JSON without markdown backticks.
                            """
                            try:
                                audit_res = call_gemini_with_fallback(
                                    client=client,
                                    contents=[vision_img, audit_prompt],
                                )
                                audit_text = (audit_res.text or "").strip()
                                if audit_text.startswith("```json"):
                                    audit_text = audit_text[7:]
                                if audit_text.startswith("```"):
                                    audit_text = audit_text[3:]
                                if audit_text.endswith("```"):
                                    audit_text = audit_text[:-3]

                                parsed_audit = json.loads(audit_text.strip())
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
                st.image(active_packet["image"], caption=f"Original Script for {pat.get('name', 'Patient')}", use_container_width=True)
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