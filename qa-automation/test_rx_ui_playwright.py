import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright
from pytest_bdd import given, scenario, then, when

from config import load_config
from pages.data_entry_page import DataEntryPage

ROOT_DIR = Path(__file__).resolve().parent.parent
CFG = load_config()


def _wait_for_server(url: str, timeout_sec: float = 20.0):
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.4)
    raise RuntimeError(f"Streamlit app did not become ready at {url} within {timeout_sec}s")


@pytest.fixture(scope="module")
def app_server():
    env = os.environ.copy()
    env.setdefault("GEMINI_API_KEY", "test-key-for-ui-validation")
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "streamlit",
            "run",
            str(ROOT_DIR / "app.py"),
            "--server.headless",
            "true",
            "--server.port",
            "8501",
        ],
        cwd=str(ROOT_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        _wait_for_server(CFG.app_url)
        yield CFG.app_url
    finally:
        proc.terminate()
        proc.wait(timeout=10)


@pytest.fixture
def ui_context(app_server):
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=CFG.headless)
        page = browser.new_page()
        page.set_default_timeout(CFG.default_timeout_ms)
        ctx = {
            "page": page,
            "entry": DataEntryPage(page, app_server, timeout_ms=CFG.default_timeout_ms),
        }
        yield ctx
        browser.close()


@pytest.mark.e2e
@pytest.mark.regression
@scenario("features/rx_entry_workflow.feature", "Blank form submission is blocked with a clear validation message")
def test_blank_form_validation():
    pass


@given("the SmartRx Data Entry screen is open")
def open_entry_screen(ui_context):
    ui_context["entry"].open()


@when("the assistant clicks Submit to Dispense Queue with empty required fields")
def submit_empty_form(ui_context):
    ui_context["entry"].click_submit_to_queue()


@then("a validation error message is displayed on screen")
def check_validation_error(ui_context):
    ui_context["entry"].expect_validation_error("Validation Error:")