import { test, expect } from './helpers/fixtures.mjs';

// Sprachbedienung: Standard an, Schalter in „Info & Recht“, Wahl bleibt über einen Neuladen erhalten (assistant/voice-setting.js)
test('Sprachbedienung lässt sich in „Info & Recht“ ab- und wieder einschalten und merkt sich die Wahl', async ({ page }) => {
    await page.goto('/?lang=de#16/49.555/11.35/voyager');
    const root = page.locator('#ofm-voice-root');
    await expect(root).toHaveCount(1);

    await page.locator('#btn-legal-trigger').click();
    const toggle = page.locator('#btn-voice');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(root).toHaveCount(0);

    await page.reload();
    await page.waitForFunction(() => window.State && window.State.map);
    await page.waitForTimeout(500);
    await expect(root).toHaveCount(0);

    await page.locator('#btn-legal-trigger').click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(root).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
});

test('?voice=0 lässt die Sprachbedienung für diesen Aufruf aus, ohne die Wahl zu ändern', async ({ page }) => {
    await page.goto('/?lang=de&voice=0#16/49.555/11.35/voyager');
    await page.waitForFunction(() => window.State && window.State.map);
    await page.waitForTimeout(500);
    await expect(page.locator('#ofm-voice-root')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('ofm_voice'))).toBeNull();
});
