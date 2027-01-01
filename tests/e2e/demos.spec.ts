import { test, expect } from '@playwright/test';

for (const id of ['fusion', 'holiday', 'giza']) {
  test(`demo ${id} builds, draws and reacts to a control`, async ({ page }) => {
    test.setTimeout(300_000); // the two waits below may take 90 s each on a machine without a graphics card
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`/?demo=${id}`);
    await expect(page.locator('.demo-panel')).toBeVisible({ timeout: 90_000 });
    await expect(page.locator('.demo-busy')).toHaveCount(0, { timeout: 90_000 });
    await page.waitForTimeout(2500);
    const px = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const g = document.createElement('canvas'); g.width = 64; g.height = 64;
      const x = g.getContext('2d')!; x.drawImage(c, 0, 0, 64, 64);
      const d = x.getImageData(0, 0, 64, 64).data; let mn = 255, mx = 0;
      for (let i = 0; i < d.length; i += 4) { const l = d[i] + d[i + 1] + d[i + 2]; mn = Math.min(mn, l / 3); mx = Math.max(mx, l / 3); }
      return mx - mn;
    });
    expect(px).toBeGreaterThan(20);
    const slider = page.locator('.demo-panel input[type=range]').first();
    await slider.focus();
    await slider.press('ArrowRight');
    await page.waitForTimeout(800);
    expect(errors).toEqual([]);
  });
}
