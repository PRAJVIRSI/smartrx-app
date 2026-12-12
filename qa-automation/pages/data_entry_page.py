from playwright.sync_api import Page, expect


class DataEntryPage:
    def __init__(self, page: Page, base_url: str = "http://localhost:8501", timeout_ms: int = 15000):
        self.page = page
        self.base_url = base_url
        self.timeout_ms = timeout_ms

    def open(self):
        self.page.goto(self.base_url, wait_until="networkidle")
        expect(self.page.get_by_text("Phase 1: Pharmacy Assistant Data Entry")).to_be_visible(timeout=self.timeout_ms)

    def click_submit_to_queue(self):
        self.page.get_by_role("button", name="Submit to Dispense Queue").click()

    def expect_validation_error(self, text_snippet: str):
        expect(self.page.get_by_text(text_snippet, exact=False)).to_be_visible(timeout=self.timeout_ms)