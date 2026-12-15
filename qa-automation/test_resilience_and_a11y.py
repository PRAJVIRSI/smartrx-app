import json
import pytest
from playwright.sync_api import sync_playwright

try:
    from axe_playwright_python.sync_playwright import Axe

    HAS_AXE = True
except ImportError:
    HAS_AXE = False

HARNESS_URL = "http://127.0.0.1:8012/rx-harness"

HARNESS_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>SmartRx Resilience & A11y Harness</title>
</head>
<body>
  <main>
    <h1>SmartRx Prescription Verification</h1>
    <label for="rx-input">Prescription Payload</label>
    <input id="rx-input" name="rx-input" type="text" value='{"drug_name":"Atorvastatin 20 mg"}' />
    <button id="parse-btn" type="button" onclick="runParse()">AI Parse</button>
    <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=" alt="Synthetic demo prescription preview" />
    <div id="status-banner" role="status" aria-live="polite">Ready</div>
  </main>
  <script>
    async function runParse() {
      const banner = document.getElementById("status-banner");
      banner.textContent = "Parsing prescription...";
      try {
        const resp = await fetch("/mock-api/parse", { method: "POST" });
        if (!resp.ok) {
          banner.textContent = `Error ${resp.status}: Upstream service failed. Retry or enter manually.`;
          return;
        }
        const rawText = await resp.text();
        const parsed = JSON.parse(rawText);
        if (!parsed.drug_name) {
          banner.textContent = "Malformed response: missing required drug_name field.";
          return;
        }
        banner.textContent = `Parsed drug: ${parsed.drug_name}`;
      } catch (err) {
        banner.textContent = "Request timed out or network aborted. Please retry.";
      }
    }
  </script>
</body>
</html>"""


def _run_basic_a11y_audit(page) -> list[str]:
    """Fallback WCAG-oriented DOM checks if axe-playwright-python is not installed."""
    issues: list[str] = []

    missing_alt = page.eval_on_selector_all(
        "img",
        """imgs => imgs
            .filter(img => !img.alt || !img.alt.trim())
            .map(img => img.getAttribute('src') || img.getAttribute('aria-label') || 'unnamed-img')""",
    )
    if missing_alt:
        issues.append(f"Images missing alt text: {missing_alt}")

    unlabeled_inputs = page.eval_on_selector_all(
        "input, select, textarea",
        """els => els
            .filter(el => {
                if (el.type === 'hidden') return false;
                const id = el.id;
                const hasForLabel = id && document.querySelector(`label[for="${CSS.escape(id)}"]`);
                const ariaLabel = el.getAttribute('aria-label');
                const ariaLabelledBy = el.getAttribute('aria-labelledby');
                return !hasForLabel && !ariaLabel && !ariaLabelledBy;
            })
            .map(el => el.name || el.id || el.type || 'input')""",
    )
    if unlabeled_inputs:
        issues.append(f"Form controls missing accessible labels: {unlabeled_inputs}")

    return issues


def _open_harness(page) -> None:
    page.unroute(HARNESS_URL)
    page.route(
        HARNESS_URL,
        lambda route: route.fulfill(
            status=200,
            content_type="text/html; charset=utf-8",
            body=HARNESS_HTML,
        ),
    )
    page.goto(HARNESS_URL, wait_until="domcontentloaded")


def test_route_injection_500_timeout_and_malformed_json():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context()
        page = context.new_page()

        try:
            # 1. Inject HTTP 500 Internal Server Error
            _open_harness(page)
            page.route(
                "**/mock-api/parse",
                lambda route: route.fulfill(
                    status=500,
                    content_type="application/json",
                    body=json.dumps({"error": "Internal Server Error"}),
                ),
            )
            page.click("#parse-btn")
            page.wait_for_function(
                "() => document.getElementById('status-banner').textContent.includes('Error 500')",
                timeout=5000,
            )
            assert "Retry or enter manually" in page.inner_text("#status-banner")

            # 2. Inject network abort / timeout
            _open_harness(page)
            page.unroute("**/mock-api/parse")
            page.route(
                "**/mock-api/parse",
                lambda route: route.abort("timedout"),
            )
            page.click("#parse-btn")
            page.wait_for_function(
                "() => document.getElementById('status-banner').textContent.includes('timed out')",
                timeout=5000,
            )
            assert "Please retry" in page.inner_text("#status-banner")

            # 3. Inject malformed JSON body with HTTP 200
            _open_harness(page)
            page.unroute("**/mock-api/parse")
            page.route(
                "**/mock-api/parse",
                lambda route: route.fulfill(
                    status=200,
                    content_type="text/plain",
                    body="{not-valid-json:::broken",
                ),
            )
            page.click("#parse-btn")
            page.wait_for_function(
                "() => document.getElementById('status-banner').textContent.includes('timed out or network aborted')",
                timeout=5000,
            )
        finally:
            context.close()
            browser.close()


def test_wcag_accessibility_scan():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context()
        page = context.new_page()

        try:
            _open_harness(page)
            if HAS_AXE:
                results = Axe().run(page)
                critical_or_serious = [
                    v
                    for v in results.response.get("violations", [])
                    if v.get("impact") in ("critical", "serious")
                ]
                assert not critical_or_serious, f"Axe violations found: {critical_or_serious}"
            else:
                issues = _run_basic_a11y_audit(page)
                assert not issues, f"Accessibility issues found: {issues}"
        finally:
            context.close()
            browser.close()