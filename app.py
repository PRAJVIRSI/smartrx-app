"""Legacy Streamlit v1 redirect page pointing visitors to SmartRx v2 on Vercel."""

import streamlit as st

st.set_page_config(
    page_title="SmartRx v2 — Now Live",
    page_icon="💊",
    layout="centered",
    initial_sidebar_state="collapsed",
)

NEW_URL = "https://smartrx-one.vercel.app"
REPO_URL = "https://github.com/prajvirsi/smartrx-app"

st.markdown(
    f"""
    <style>
        /* Hide default Streamlit chrome */
        #MainMenu, footer, header, [data-testid="stToolbar"] {{
            visibility: hidden;
            height: 0;
        }}
        .stApp {{
            background-color: #f3f6f4;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }}
        .block-container {{
            padding-top: 10vh;
            max-width: 600px;
        }}
        .card {{
            background: #ffffff;
            border: 1px solid #d7e2dc;
            border-radius: 16px;
            overflow: hidden;
            box-shadow: 0 12px 32px rgba(13, 40, 32, 0.08);
        }}
        .card-header {{
            background: #0f2922;
            padding: 28px 32px;
            color: #ffffff;
        }}
        .badge {{
            display: inline-block;
            background: rgba(52, 211, 153, 0.16);
            color: #6ee7b7;
            border: 1px solid rgba(52, 211, 153, 0.35);
            font-size: 12px;
            font-weight: 600;
            letter-spacing: 0.06em;
            text-transform: uppercase;
            padding: 4px 10px;
            border-radius: 999px;
            margin-bottom: 12px;
        }}
        .card-header h1 {{
            margin: 0;
            font-size: 26px;
            font-weight: 700;
            letter-spacing: -0.02em;
            color: #ffffff;
        }}
        .card-header p {{
            margin: 8px 0 0;
            font-size: 14px;
            color: #cbd5e1;
        }}
        .card-body {{
            padding: 28px 32px 32px;
            color: #1f2937;
        }}
        .desc {{
            font-size: 15px;
            line-height: 1.6;
            color: #374151;
            margin: 0 0 20px;
        }}
        .stack-row {{
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin-bottom: 24px;
        }}
        .pill {{
            background: #f0f5f2;
            color: #0f2922;
            border: 1px solid #d1dfd7;
            font-size: 12px;
            font-weight: 600;
            padding: 5px 11px;
            border-radius: 8px;
        }}
        .actions {{
            display: flex;
            gap: 12px;
            flex-wrap: wrap;
        }}
        .btn-primary {{
            display: inline-block;
            background: #115e59;
            color: #ffffff !important;
            text-decoration: none !important;
            font-weight: 600;
            font-size: 14px;
            padding: 12px 22px;
            border-radius: 10px;
        }}
        .btn-primary:hover {{
            background: #0f4c48;
        }}
        .btn-secondary {{
            display: inline-block;
            background: #ffffff;
            color: #0f2922 !important;
            text-decoration: none !important;
            border: 1px solid #cbd5e1;
            font-weight: 600;
            font-size: 14px;
            padding: 12px 20px;
            border-radius: 10px;
        }}
        .btn-secondary:hover {{
            background: #f8fafc;
        }}
        .footnote {{
            margin-top: 22px;
            padding-top: 16px;
            border-top: 1px solid #eef2f0;
            font-size: 12px;
            color: #6b7280;
        }}
        .footnote a {{
            color: #115e59;
            text-decoration: none;
            font-weight: 500;
        }}
    </style>

    <div class="card">
        <div class="card-header">
            <div class="badge">Platform Upgrade</div>
            <h1>SmartRx has moved to v2</h1>
            <p>Legacy Streamlit prototype (v1) has been retired.</p>
        </div>
        <div class="card-body">
            <p class="desc">
                SmartRx has been re-architected into a full pharmacy workflow console with
                role-based queues, automated intake and data-entry verification, and audit
                logging—now deployed on Vercel.
            </p>
            <div class="stack-row">
                <span class="pill">React</span>
                <span class="pill">TypeScript</span>
                <span class="pill">Tailwind CSS</span>
                <span class="pill">Vercel</span>
            </div>
            <div class="actions">
                <a class="btn-primary" href="{NEW_URL}" target="_blank" rel="noopener noreferrer">
                    Launch SmartRx v2 &rarr;
                </a>
                <a class="btn-secondary" href="{REPO_URL}" target="_blank" rel="noopener noreferrer">
                    View GitHub Repo
                </a>
            </div>
            <div class="footnote">
                Direct URL: <a href="{NEW_URL}" target="_blank" rel="noopener noreferrer">{NEW_URL}</a>
            </div>
        </div>
    </div>
    """,
    unsafe_allow_html=True,
)
