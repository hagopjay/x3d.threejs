import { expect, test, type Page } from '@playwright/test';
import { gzipSync, zipSync, strToU8 } from 'fflate';

const errors: string[] = [];

async function boot(page: Page, query = '') {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./' + query);
  await expect(page).toHaveTitle(/x3d\.threejs/);
  await page.waitForTimeout(800);
}

/** spread of pixel brightness on a 64x64 copy of the canvas: 0 means one flat colour */
const contrast = (page: Page) => page.evaluate(() => {
  const c = document.querySelector('.canvas-host canvas') as HTMLCanvasElement;
  const g = document.createElement('canvas'); g.width = 64; g.height = 64;
  const x = g.getContext('2d')!; x.drawImage(c, 0, 0, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data; let mn = 999, mx = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
  return mx - mn;
});

const BOX = `<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Interchange" version="4.0"><Scene>
  <WorldInfo title="Test Box"/><Viewpoint position="0 0 6"/>
  <Shape><Appearance><Material diffuseColor="0.9 0.4 0.1"/></Appearance><Box/></Shape>
</Scene></X3D>`;

async function openBytes(page: Page, name: string, bytes: Uint8Array | string) {
  const buffer = Buffer.from(typeof bytes === 'string' ? strToU8(bytes) : bytes);
  await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
}

test('every built-in sample draws without page errors', async ({ page }) => {
  await boot(page);
  const ids = await page.$$eval('select[aria-label="Sample Scene Switcher"] option', (os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  expect(ids.length).toBeGreaterThanOrEqual(6);
  for (const id of ids) {
    await page.selectOption('select[aria-label="Sample Scene Switcher"]', id);
    await page.waitForTimeout(1500);
    await expect.poll(() => contrast(page), { message: id }).toBeGreaterThan(60);
  }
  // replaced worlds are released: their event graphs do not pile up
  expect(await page.evaluate(() => (window as any).__bridge.worlds.length)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('opens .x3d, .x3dz, X3D JSON and a .zip with a texture', async ({ page }) => {
  await boot(page);
  await openBytes(page, 'box.x3d', BOX);
  await expect(page.locator('.scene-title-pill')).toContainText('Test Box');
  await openBytes(page, 'box.x3dz', gzipSync(strToU8(BOX.replace('Test Box', 'Zipped Box'))));
  await expect(page.locator('.scene-title-pill')).toContainText('Zipped Box');
  const json = { X3D: { '@version': '4.0', Scene: { '-children': [{ WorldInfo: { '@title': 'JSON Box' } }, { Viewpoint: { '@position': [0, 0, 6] } }, { Shape: { '-geometry': [{ Sphere: {} }] } }] } } };
  await openBytes(page, 'box.x3dj', JSON.stringify(json));
  await expect(page.locator('.scene-title-pill')).toContainText('JSON Box');
  // 4x4 checker PNG referenced by a relative path inside a folder of the zip
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAGklEQVR4nGOQizrx4cMHCMkAZ8lFnWDAKQMASBEggSGZgt8AAAAASUVORK5CYII=', 'base64'));
  const scene = BOX.replace('Test Box', 'Zip Box').replace('<Material diffuseColor="0.9 0.4 0.1"/>', '<Material/><ImageTexture url=\'"../tex/checker.png"\'/>');
  await openBytes(page, 'pack.zip', zipSync({ 'pack/scenes/main.x3d': strToU8(scene), 'pack/tex/checker.png': png }));
  await expect(page.locator('.scene-title-pill')).toContainText('Zip Box');
  await page.waitForTimeout(1000);
  await expect.poll(() => contrast(page)).toBeGreaterThan(30);
  expect(errors).toEqual([]);
});

test('a broken file reports an error and keeps the previous scene', async ({ page }) => {
  await boot(page);
  await openBytes(page, 'box.x3d', BOX);
  await expect(page.locator('.scene-title-pill')).toContainText('Test Box');
  await openBytes(page, 'bad.x3d', '<X3D><Scene><Shape></X3D>');
  await expect(page.locator('.toast-err')).toBeVisible();
  await expect(page.locator('.scene-title-pill')).toContainText('Test Box');
  await openBytes(page, 'bomb.x3d', '<!DOCTYPE X3D [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]><X3D><Scene/></X3D>');
  await expect(page.locator('.toast-err')).toContainText('entities');
  await openBytes(page, 'world.wrl', '#VRML V2.0 utf8\nShape { geometry Nonsense { } }');   // ClassicVRML is read now; a broken one names its line
  await expect(page.locator('.toast-err')).toContainText('ClassicVRML line 2');
  expect(errors).toEqual([]);
});

test('scripts stay off until the user allows them', async ({ page }) => {
  await boot(page);
  const scripted = `<X3D version="4.0"><Scene><WorldInfo title="Scripted"/>
    <Script DEF="S"><field name="out" type="SFString" accessType="outputOnly"/><![CDATA[ecmascript: function initialize() { window.__ran = (window.__ran || 0) + 1; }]]></Script>
  </Scene></X3D>`;
  await openBytes(page, 'scripted.x3d', scripted);
  await expect(page.locator('.script-banner')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__ran)).toBeUndefined();
  await page.getByRole('button', { name: 'Run scripts' }).click();
  await expect(page.locator('.script-banner')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__ran)).toBe(1);
});

test('exports GLB, USDZ, STL, X3D JSON and a PNG, and the GLB re-imports as X3D', async ({ page }) => {
  await boot(page, '?sample=cornell-gi');
  await page.waitForTimeout(1200);
  const formats: Array<[string, RegExp]> = [['glb', /\.glb$/], ['usdz', /\.usdz$/], ['stl', /\.stl$/], ['x3dj', /\.x3dj$/]];
  let glb: Buffer | null = null;
  for (const [fmt, re] of formats) {
    const dl = page.waitForEvent('download');
    await page.evaluate((a) => (window as any).__x3dStudio.action(a), 'export-' + fmt);
    const d = await dl;
    expect(d.suggestedFilename()).toMatch(re);
    const path = await d.path();
    const buf = (await import('node:fs')).readFileSync(path!);
    expect(buf.length, fmt).toBeGreaterThan(500);
    if (fmt === 'glb') glb = buf;
  }
  const dl = page.waitForEvent('download');
  await page.keyboard.press('p');
  const shot = await dl;
  expect(shot.suggestedFilename()).toMatch(/\.png$/);
  await openBytes(page, 'cornell.glb', glb!);
  await expect(page.locator('.toast')).toContainText('GLB');
  await page.waitForTimeout(1200);
  await expect.poll(() => contrast(page)).toBeGreaterThan(40);
  expect(errors).toEqual([]);
});

test('Node Zoo opens scenes and survives a lost WebGL context', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('z');
  await page.locator('.zoo-search input').fill('Extrusion');
  await page.locator('.zoo-card').first().click();
  await expect(page.locator('.scene-title-pill')).toContainText('Extrusion');
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const c = document.querySelector('.canvas-host canvas') as HTMLCanvasElement;
    const ext = (c.getContext('webgl2') as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 500);
  });
  await page.waitForTimeout(3000);
  await expect(page.locator('.scene-title-pill')).toContainText('Extrusion');
  await expect.poll(() => contrast(page)).toBeGreaterThan(30);
});

test('a scene that throws every frame keeps the viewer alive', async ({ page }) => {
  await boot(page);
  await openBytes(page, 'box.x3d', BOX);
  await page.waitForTimeout(500);
  const frames0 = await page.evaluate(() => {
    const b = (window as any).__bridge.body;
    const orig = b.updateView.bind(b);
    let n = 0;
    b.updateView = () => { if (n++ < 50) throw new Error('planted fault'); orig(); };
    return b.stats.frames;
  });
  // a machine without a graphics card may draw only two frames a second
  await expect.poll(() => page.evaluate(() => (window as any).__bridge.body._frameErrors), { timeout: 60_000 }).toBeGreaterThanOrEqual(50);
  await expect.poll(() => page.evaluate(() => (window as any).__bridge.body.stats.frames), { timeout: 60_000 }).toBeGreaterThan(frames0 + 5);
});
