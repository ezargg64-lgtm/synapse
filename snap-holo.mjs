import { chromium } from 'playwright';
const browser = await chromium.launch({
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => console.log('[console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('http://localhost:3000/preview', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(4000);
const info = await page.evaluate(() => ({
  ready: window.__synapse3DReady,
  perf: window.__synapsePerf,
  canvases: [...document.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight })),
  labels: document.querySelectorAll('.brain-label').length,
  visibleLabels: [...document.querySelectorAll('.brain-label')].filter((e) => e.style.opacity === '1' || e.style.opacity === '0.82').length,
  webgl: (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } })(),
}));
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: '/tmp/synapse-holo.png', fullPage: false });
await browser.close();
