// End-to-end browser test. Serves the production build, drives it in the
// locally installed Chrome/Chromium (no browser download) and verifies the
// core game loop: menu, garage, settings, driving, pause, recovery, results,
// progression + persistence. Run: npm test
import { existsSync } from 'node:fs';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) {
  console.error('No Chromium-based browser found. Set CHROME_PATH and re-run.');
  process.exit(1);
}
if (!existsSync('dist/index.html')) {
  console.error('dist/ not found. Run "npm run build" first (npm test does this for you).');
  process.exit(1);
}

const server = await preview({ preview: { host: '127.0.0.1', port: 4173, strictPort: false, open: false }, logLevel: 'error' });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));

const results = [];
const check = (name, cond, info = '') => { results.push({ name, ok: !!cond }); console.log(`${cond ? '  ✓' : '  ✗ FAIL'} ${name}${info ? ' — ' + info : ''}`); };
const waitIdle = async () => {
  await page.waitForFunction(() => {
    const g = window.__trailforge?.game; const l = document.getElementById('loading');
    return g && window.__trailforgeReady && !g._rebuildPending && l.classList.contains('hidden');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(140);
};
const snap = () => page.evaluate(() => window.__trailforge.snapshot());

console.log('\nTRAILFORGE browser E2E');
console.log('─────────────────────────────────────────────────────────────────────────');

// ── 1. Boot + camp menu ─────────────────────────────────────────────────────
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__trailforgeReady === true, null, { timeout: 60000 });
await waitIdle();
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/e2e-01-camp.jpg', type: 'jpeg', quality: 86 });
let s = await snap();
check('boots to camp on Pine Ridge with Trail Scout', s.state === 'menu' && s.terrain === 'pine' && s.vehicle === 'trailscout', `world built in ${s.worldMs} ms`);
check('camp UI renders 5 biomes + 5 rigs', await page.locator('.terrain-tile').count() === 5 && await page.locator('#menu-terrain-name').textContent() === 'Pine Ridge');
check('goal panel lists 3 star objectives', await page.locator('.menu-obj').count() === 3);

// keyboard nav
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250); await waitIdle();
check('ArrowRight switches biome', (await snap()).terrain === 'canyon');
await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(250); await waitIdle();
check('ArrowLeft returns to Pine Ridge', (await snap()).terrain === 'pine');
// new route (variant)
const seedBefore = await page.textContent('#menu-route-meta');
await page.click('[data-action="new-route"]'); await page.waitForTimeout(300); await waitIdle();
s = await snap();
check('New Route regenerates the course (variant 2/4)', s.variant === 1 && (await page.textContent('#menu-route-meta')) !== seedBefore, await page.textContent('#menu-route-meta'));
await page.evaluate(async () => { const g = window.__trailforge.game; g.store.setVariant('pine', 0); await g.setTerrain('pine', { silent: true }); });
await waitIdle();

// ── 2. Garage: locks, selection, livery locks ────────────────────────────────
await page.click('.rig-card [data-action="garage"]');
await page.waitForTimeout(500);
check('garage lists all five rigs', await page.locator('.garage-item').count() === 5);
await page.screenshot({ path: 'screenshots/e2e-04-garage.jpg', type: 'jpeg', quality: 86 });
await page.click('.garage-item[data-vehicle="apex"]'); await page.waitForTimeout(250);
check('locked Apex Predator cannot be selected', (await snap()).vehicle === 'trailscout');
await page.click('.garage-item[data-vehicle="raptor"]'); await page.waitForTimeout(500);
check('selecting Dune Raptor swaps the live showcase rig', (await snap()).vehicle === 'raptor');
await page.click('.livery-chip[data-livery="sunburst"]'); await page.waitForTimeout(200);
check('locked Sunburst livery is refused', (await page.evaluate(() => window.__trailforge.store.liveryFor('raptor'))) === 'factory');
await page.click('#modal-root [data-action="close-modal"]'); await page.waitForTimeout(350);
await page.click('[data-action="prev-vehicle"]'); await page.waitForTimeout(450);
check('rig carousel returns to Trail Scout', (await snap()).vehicle === 'trailscout');

// ── 3. Settings: quality presets rebuild, custom, guide ──────────────────────
await page.click('.topbar [data-action="settings"]'); await page.waitForTimeout(300);
await page.click('[data-action="set-quality"][data-quality="low"]'); await page.waitForTimeout(320); await waitIdle();
let q = await page.evaluate(() => { const g = window.__trailforge.game; return { quality: g.store.settings.quality, segs: g.world.terrain.geometry.index.count / 6, shadows: g.store.settings.shadows, post: g.renderer.shadowMap.enabled, bloom: g.bloomPass.enabled, trees: g.world.decor.stats.trees, particles: g.world.particles.max }; });
check('Low preset rebuilds world (mesh, shadows, flora, particles)', q.quality === 'low' && q.segs === 16384 && q.shadows === 'off' && !q.post && !q.bloom && q.trees === 162 && q.particles === 320, JSON.stringify(q));
await page.click('[data-action="set-quality"][data-quality="high"]'); await page.waitForTimeout(320); await waitIdle();
q = await page.evaluate(() => { const g = window.__trailforge.game; return { quality: g.store.settings.quality, segs: g.world.terrain.geometry.index.count / 6, bloom: g.bloomPass.enabled, smaa: g.smaaPass.enabled }; });
check('High preset restores full detail', q.quality === 'high' && q.segs === 50176 && q.bloom && q.smaa, JSON.stringify(q));
await page.click('[data-action="toggle-setting"][data-key="postprocess"]'); await page.waitForTimeout(250);
check('tweaking a graphics option marks preset Custom', await page.evaluate(() => window.__trailforge.store.settings.quality) === 'custom');
await page.click('[data-action="set-quality"][data-quality="high"]'); await page.waitForTimeout(320); await waitIdle();
for (const tab of ['audio', 'driving', 'system']) { await page.click(`[data-action="settings-tab"][data-tab="${tab}"]`); await page.waitForTimeout(120); }
check('settings exposes Audio, Driving and System tabs', await page.locator('[data-action="reset-settings"]').count() === 1);
await page.click('#modal-root [data-action="close-modal"]'); await page.waitForTimeout(300);
await page.click('.topbar [data-action="guide"]'); await page.waitForTimeout(350);
check('field guide opens', await page.locator('.guide-card').count() === 4);
await page.click('#modal-root [data-action="close-modal"]'); await page.waitForTimeout(300);

// ── 4. Start expedition and drive ────────────────────────────────────────────
await page.click('[data-action="start"]'); await page.waitForTimeout(700);
let run = await page.evaluate(() => { const g = window.__trailforge.game; return { state: g.state, started: g.session.started, audio: g.audio.ctx?.state, driving: g.audio.driving, visible: g.world.routeVisuals.group.visible }; });
check('expedition starts with audio unlocked, clock waiting', run.state === 'playing' && !run.started && run.audio === 'running' && run.driving && run.visible, JSON.stringify(run));
await page.keyboard.down('KeyW'); await page.waitForTimeout(1900);
s = await snap();
check('W accelerates the rig and starts the clock', s.kmh > 20 && s.started && s.timer > 0.9, `${s.kmh.toFixed(0)} km/h · timer ${s.timer.toFixed(2)} s`);
await page.screenshot({ path: 'screenshots/e2e-02-gameplay.jpg', type: 'jpeg', quality: 86 });
await page.keyboard.press('KeyC'); await page.waitForTimeout(250);
check('C cycles camera mode', (await page.evaluate(() => window.__trailforge.store.settings.cameraMode)) === 'close');
await page.keyboard.press('KeyC'); await page.waitForTimeout(200); await page.keyboard.press('KeyC'); await page.waitForTimeout(200);
check('camera cycles back to chase', (await page.evaluate(() => window.__trailforge.store.settings.cameraMode)) === 'chase');
await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(350);
check('Shift engages low range', await page.evaluate(() => window.__trailforge.game.physics.telemetry.lowRange));
await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW'); await page.waitForTimeout(500);

// ── 5. Pause, live world rebuild, resume, reset, rollover recovery ───────────
await page.keyboard.press('Escape'); await page.waitForTimeout(350);
check('Escape pauses the session', await page.evaluate(() => window.__trailforge.game.state === 'paused' && !document.getElementById('pause').classList.contains('hidden')));
await page.click('#pause [data-action="pause-settings"]'); await page.waitForTimeout(280);
await page.click('[data-action="settings-tab"][data-tab="graphics"]');
await page.click('[data-action="set-seg"][data-key="terrainDetail"][data-value="medium"]'); await page.waitForTimeout(320); await waitIdle();
let pr = await page.evaluate(() => { const g = window.__trailforge.game; return { state: g.state, segs: g.world.terrain.geometry.index.count / 6, gates: g.session.route.gates.length, modal: g.ui.modal }; });
check('graphics rebuild while paused preserves the run', pr.state === 'paused' && pr.segs === 176 * 176 && pr.gates === 8 && pr.modal === 'settings', JSON.stringify(pr));
await page.click('#modal-root [data-action="close-modal"]'); await page.waitForTimeout(250);
await page.keyboard.press('Escape'); await page.waitForTimeout(350);
check('Escape resumes the run', await page.evaluate(() => window.__trailforge.game.state === 'playing'));
await page.evaluate(() => window.__trailforge.game.updateSettings({ units: 'mph', showFps: true })); await page.waitForTimeout(250);
const hud = await page.evaluate(() => ({ unit: document.getElementById('hud-unit').textContent, fps: !document.getElementById('fps').classList.contains('hidden') }));
check('unit + FPS settings apply live to HUD', hud.unit === 'MPH' && hud.fps, JSON.stringify(hud));
await page.evaluate(() => window.__trailforge.game.updateSettings({ units: 'kmh' }));
const beforeReset = await page.evaluate(() => ({ ...window.__trailforge.game.physics.pos }));
await page.keyboard.press('KeyR'); await page.waitForTimeout(400);
let rr = await page.evaluate(() => { const g = window.__trailforge.game; return { resets: g.session.resets, pos: { ...g.physics.pos } }; });
check('R recovers the vehicle', rr.resets === 1 && Math.hypot(rr.pos.x - beforeReset.x, rr.pos.z - beforeReset.z) > 3);
// rollover auto-recovery
await page.evaluate(() => { const g = window.__trailforge.game; g.physics.quat = { x: 1, y: 0, z: 0, w: 0 }; g.physics.vel.x = g.physics.vel.y = g.physics.vel.z = 0; g.physics.pos.y += 1.6; });
await page.waitForTimeout(2800);
rr = await page.evaluate(() => { const g = window.__trailforge.game; return { resets: g.session.resets, up: g.physics.rotationMatrix()[4], state: g.state }; });
check('rollover auto-recovers (auto-recover enabled)', rr.resets === 2 && rr.up > 0.7 && rr.state === 'playing', JSON.stringify(rr));

// ── 6. Complete a run with 3 caches & time under gold via debug hooks ────────
const fin = await page.evaluate(async () => {
  const tf = window.__trailforge, g = tf.game;
  g.session.timer = 15; g.session.started = true;
  for (let i = 0; i < 3; i++) { tf.gotoCache(i); await new Promise((r) => setTimeout(r, 140)); }
  for (let i = 0; i < 8; i++) { tf.gotoGate(i); await new Promise((r) => setTimeout(r, 160)); }
  await new Promise((r) => setTimeout(r, 500));
  return { state: g.state, stars: g.session.stars, best: g.store.bestFor('pine'), total: g.store.totalStars(), visible: !document.getElementById('results').classList.contains('hidden') };
});
check('finish + 3 caches under gold = 3 stars saved', fin.state === 'results' && fin.stars === 3 && fin.best.stars === 3 && fin.visible && fin.total === 3, `best ${fin.best.bestTime}s`);
await page.waitForTimeout(1900);
await page.screenshot({ path: 'screenshots/e2e-03-results.jpg', type: 'jpeg', quality: 86 });

// ── 7. Next expedition, camp, persistence & unlocks ──────────────────────────
await page.click('#results [data-action="next"]'); await page.waitForTimeout(420); await waitIdle(); await page.waitForTimeout(500);
run = await page.evaluate(() => { const g = window.__trailforge.game; return { terrain: g.world.def.id, state: g.state, started: g.session.started, mode: g.session.mode }; });
check('Next Expedition loads Copper Canyon and starts fresh', run.terrain === 'canyon' && run.state === 'playing' && run.mode === 'expedition' && !run.started, JSON.stringify(run));
await page.keyboard.press('Escape'); await page.waitForTimeout(280);
await page.click('#pause [data-action="quit"]'); await page.waitForTimeout(700);
check('Quit to Camp returns to menu', await page.evaluate(() => window.__trailforge.game.state === 'menu' && !document.getElementById('menu').classList.contains('hidden')));
await page.screenshot({ path: 'screenshots/e2e-05-canyon-camp.jpg', type: 'jpeg', quality: 86 });

await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => window.__trailforgeReady === true, null, { timeout: 60000 });
await waitIdle(); await page.waitForTimeout(500);
const persisted = await page.evaluate(() => { const g = window.__trailforge.game; return { terrain: g.world.def.id, stars: g.store.totalStars(), pine: g.store.bestFor('pine')?.stars, chip: document.getElementById('menu-stars').textContent, guideDone: document.querySelectorAll('.menu-obj.done').length }; });
check('progress & last biome survive a reload', persisted.terrain === 'canyon' && persisted.stars === 3 && persisted.pine === 3 && persisted.chip === '3', JSON.stringify(persisted));

const unlock = await page.evaluate(async () => {
  const g = window.__trailforge.game, st = window.__trailforge.store;
  const r = st.recordRun('canyon', { stars: 3, time: 44, caches: 3, style: 100, topSpeed: 100 });
  g.ui.syncMenu();
  const ok = await g.setVehicle('apex');
  return { unlocked: r.unlockedVehicle, livs: r.unlockedLiveries, ok, vehicle: g.physics.spec.id, total: st.totalStars() };
});
check('6 stars unlocks Apex Predator + Sunburst livery', unlock.unlocked === 'apex' && unlock.ok && unlock.vehicle === 'apex' && unlock.livs.includes('sunburst') && unlock.total === 6, JSON.stringify(unlock));
await page.waitForTimeout(300);
check('no console errors or warnings during full run', problems.length === 0, problems.slice(0, 4).join(' | '));

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} browser checks passed`);
await browser.close();
await server.close();
process.exit(passed === results.length ? 0 : 1);
