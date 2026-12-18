// Optional screenshot gallery generator (not part of npm test).
// Usage: npm run build && npm run shots
import { existsSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) { console.error('No Chromium browser found. Set CHROME_PATH.'); process.exit(1); }
if (!existsSync('dist/index.html')) { console.error('Run npm run build first.'); process.exit(1); }

const server = await preview({ preview: { host: '127.0.0.1', port: 4174, strictPort: false, open: false }, logLevel: 'error' });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
const waitIdle = async () => { await page.waitForFunction(() => { const g = window.__trailforge?.game; const l = document.getElementById('loading'); return g && window.__trailforgeReady && !g._rebuildPending && l.classList.contains('hidden'); }, null, { timeout: 30000 }); await page.waitForTimeout(250); };
const shot = async (name, wait = 500) => { await page.waitForTimeout(wait); await page.screenshot({ path: `screenshots/${name}.jpg`, type: 'jpeg', quality: 86 }); console.log('  saved', name); };

await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__trailforgeReady === true, null, { timeout: 60000 });
await waitIdle();
await shot('camp-pine', 1500);
const terrains = ['canyon', 'dune', 'mire', 'cinder', 'stair', 'slough'];
for (const id of terrains) {
  await page.click(`.terrain-tile[data-terrain="${id}"]`);
  await page.waitForTimeout(280); await waitIdle();
  await shot(`camp-${id}`, 1300);
}

// Unlock everything for the garage + action gallery.
await page.evaluate(() => { const st = window.__trailforge.store; for (const id of ['pine', 'canyon', 'dune', 'mire', 'cinder', 'stair', 'slough']) st.recordRun(id, { stars: 3, time: 44, caches: 3 }); window.__trailforge.game.ui.syncMenu(); });
await page.evaluate(async () => { const g = window.__trailforge.game; await g.setTerrain('pine', { silent: true }); });
await waitIdle();
for (const vid of ['trailscout', 'raptor', 'bogtitan', 'kraken', 'apex']) {
  await page.evaluate(async (v) => { const g = window.__trailforge.game; g.ui.openModal('garage'); await g.setVehicle(v); g.ui._renderGarage(); }, vid);
  await shot(`garage-${vid}`, 1000);
  await page.click('#modal-root [data-action="close-modal"]');
  await page.waitForTimeout(300);
}

const combos = [['pine', 'trailscout'], ['canyon', 'apex'], ['dune', 'raptor'], ['mire', 'bogtitan'], ['cinder', 'kraken'], ['stair', 'bogtitan'], ['slough', 'kraken']];
for (const [tid, vid] of combos) {
  await page.evaluate(async ([t, v]) => { const g = window.__trailforge.game; if (g.state !== 'menu') g.quitToCamp(); await g.setTerrain(t, { silent: true }); await g.setVehicle(v); g.ui.mode = 'expedition'; await g.startRun('expedition'); }, [tid, vid]);
  await page.waitForTimeout(450);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(tid === 'cinder' ? 2900 : 2200);
  if (tid === 'dune' || tid === 'mire') { await page.keyboard.down('KeyD'); await page.waitForTimeout(450); await page.keyboard.up('KeyD'); }
  if (tid === 'stair' || tid === 'slough') { await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(900); await page.keyboard.up('ShiftLeft'); }
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(120);
  await shot(`action-${tid}`, 50);
  await page.keyboard.press('Escape'); await page.waitForTimeout(320);
  if (tid === 'pine') await shot('pause', 150);
  await page.click('#pause [data-action="quit"]'); await page.waitForTimeout(600);
}

// Settings + guide + results
await page.evaluate(async () => { const g = window.__trailforge.game; await g.setTerrain('pine', { silent: true }); });
await waitIdle();
await page.click('.topbar [data-action="settings"]'); await shot('settings-graphics', 500);
await page.click('#modal-root [data-action="close-modal"]'); await page.waitForTimeout(300);
await page.click('.topbar [data-action="guide"]'); await shot('guide', 450);
await page.click('#modal-root [data-action="close-modal"]'); await page.waitForTimeout(300);
await page.evaluate(async () => { const g = window.__trailforge.game; await g.setVehicle('trailscout'); g.ui.mode = 'expedition'; await g.startRun('expedition'); });
await page.waitForTimeout(500);
await page.evaluate(async () => {
  const tf = window.__trailforge, g = tf.game; g.session.timer = 15; g.session.started = true;
  for (let i = 0; i < 3; i++) { tf.gotoCache(i); await new Promise((r) => setTimeout(r, 140)); }
  for (let i = 0; i < 8; i++) { tf.gotoGate(i); await new Promise((r) => setTimeout(r, 160)); }
});
await shot('results', 2300);
await browser.close();
await server.close();
