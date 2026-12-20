import { test, expect } from '@playwright/test';

const UI_URL = process.env.SMARTRX_UI_URL || 'http://localhost:5173';

test.describe('SmartRx Pharmacy Workflow', () => {
  test('renders workflow console and displays Intake stage', async ({ page }) => {
    await page.goto(UI_URL);
    await expect(page.locator('h1')).toContainText('Enterprise Pharmacy Workflow Console');
    await expect(page.locator('text=Intake').first()).toBeVisible();
  });
});