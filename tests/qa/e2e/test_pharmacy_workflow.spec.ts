import { test, expect } from '@playwright/test';

const UI_URL = process.env.UI_URL || 'https://smartrx-one.vercel.app';

test.describe('SmartRx Pharmacy Workflow', () => {
  test('renders workflow console and displays Intake stage', async ({ page }) => {
    await page.goto(UI_URL);

    const roleHeading = page.locator('h1');
    if (await roleHeading.isVisible() && (await roleHeading.textContent())?.includes('Select Demo Staff Role')) {
      const demoRoleBtn = page.getByRole('button', { name: /pharmacy manager|pharmacist|demo/i }).first();
      if (await demoRoleBtn.isVisible()) {
        await demoRoleBtn.click();
      }
    }

    await expect(page.locator('text=Intake').first()).toBeVisible();
  });
});
