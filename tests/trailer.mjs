// Gameplay trailer recorder (optional dev tool).
// Records real-time gameplay video via Playwright, captures the game's live
// audio via MediaRecorder, then muxes both with ffmpeg into media/.
// Usage: npm run build && node tests/trailer.mjs
import { existsSync, mkdirSync, writeFileSync, readdirSync, rmSync, copyFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { preview } from 'vite';
import { chromium } from 'playwright-core';

const CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].filter(Boolean).find((p) => existsSync(p));
if (!CHROME) { console.error('No Chromium browser found (set CHROME_PATH).'); process.exit(1); }
if (!existsSync('dist/index.html')) { console.error('Run npm run build first.'); process.exit(1); }

const REC = 'media/.rec';
rmSync(REC, { recursive: true, force: true });
mkdirSync(REC, { recursive: true });

const server = await preview({ preview: { host: '127.0.0.1', port: 4178, strictPort: false, open: false }, logLevel: 'error' });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath: CHROME, headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=metal', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1,
  recordVideo: { dir: REC, size: { width: 1280, height: 720 } },
});
const page = await context.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push('[pageerror] ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') problems.push('[error] ' + m.text()); });
const tPage = Date.now();
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__trailforgeReady === true, null, { timeout: 60000 });
await page.waitForTimeout(1300);
console.log('booted');

// ── Start capturing the game's live audio ────────────────────────────────────
const audioStart = Date.now();
const audioInfo = await page.evaluate(() => {
  const g = window.__trailforge.game, a = g.audio;
  a.resume();
  if (!a.ctx) return { ok: false, reason: 'no AudioContext' };
  const ctx = a.ctx;
  const dest = ctx.createMediaStreamDestination();
  a.master.connect(dest);
  const chunks = [];
  let rec;
  try { rec = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 160000 }); }
  catch (e) { rec = new MediaRecorder(dest.stream); }
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  window.__rec = { rec, chunks };
  rec.start(250);
  return { ok: true, state: ctx.state, mime: rec.mimeType };
});
console.log('audio recorder:', JSON.stringify(audioInfo));

const wait = (ms) => page.waitForTimeout(ms);
const key = (code, down) => down ? page.keyboard.down(code) : page.keyboard.up(code);

// ── 1. Camp showcase: Pine Ridge & Trail Scout ──────────────────────────────
await wait(2400);

// Seed 8 stars (Pine 3, Canyon 3, Dune 2) so Apex is unlocked and a later 3★ Cinder run crosses 9★ for the Midnight livery.
await page.evaluate(() => {
  const g = window.__trailforge.game, st = g.store;
  st.recordRun('pine', { stars: 3, time: 46, caches: 3, topSpeed: 96 });
  st.recordRun('canyon', { stars: 3, time: 47, caches: 3, topSpeed: 101 });
  st.recordRun('dune', { stars: 2, time: 63, caches: 3, topSpeed: 110 });
  g.ui.syncMenu();
});
await wait(700);

// ── 2. Garage: cycle the fleet ───────────────────────────────────────────────
await page.click('.rig-card [data-action="garage"]');
await wait(1700);
for (const vid of ['raptor', 'bogtitan', 'kraken', 'apex']) {
  await page.click(`.garage-item[data-vehicle="${vid}"]`);
  await wait(1850);
}
await page.screenshot({ path: 'media/.rec/poster-garage.jpg', type: 'jpeg', quality: 90 });
await page.click('#modal-root [data-action="close-modal"]');
await wait(900);

// ── 3. Action footage on four biomes ─────────────────────────────────────────
async function switchRun(terrain, vehicle) {
  await page.evaluate(async ([t, v]) => {
    const g = window.__trailforge.game;
    if (g.state !== 'menu') g.quitToCamp();
    await g.setTerrain(t, { silent: true });
    await g.setVehicle(v);
    await g.startRun('expedition');
  }, [terrain, vehicle]);
  await wait(600);
}

// Cinder Peak × Rock Kraken — airtime over basalt crests
await switchRun('cinder', 'kraken');
await key('KeyW', true);
await wait(3600);
await page.screenshot({ path: 'media/.rec/poster-cinder.jpg', type: 'jpeg', quality: 90 });
await wait(1200);
await key('KeyW', false);

// Dune Sea × Dune Raptor — sand drift
await switchRun('dune', 'raptor');
await key('KeyW', true);
await wait(1300);
await key('KeyD', true);
await wait(500);
await key('Space', true);
await wait(800);
await key('Space', false);
await wait(900);
await key('KeyD', false);
await page.screenshot({ path: 'media/.rec/poster-dune.jpg', type: 'jpeg', quality: 90 });
await wait(150);
await key('KeyW', false);

// Copper Canyon × Apex Predator — trophy truck charge
await switchRun('canyon', 'apex');
await key('KeyW', true);
await wait(2800);
await key('KeyW', false);

// Mirefen × Bog Titan 6×6 — wading through the bog
await switchRun('mire', 'bogtitan');
await key('KeyW', true);
await wait(2700);
await key('KeyW', false);

// ── 4. Result sheet: 3★ on Cinder Peak unlocks Midnight livery (11★) ─────────
await switchRun('cinder', 'kraken');
await page.evaluate(async () => {
  const tf = window.__trailforge, g = tf.game;
  g.session.timer = 16; g.session.started = true;
  for (let i = 0; i < 3; i++) { tf.gotoCache(i); await new Promise((r) => setTimeout(r, 170)); }
  for (let i = 0; i < 8; i++) { tf.gotoGate(i); await new Promise((r) => setTimeout(r, 190)); }
});
await wait(3600);
await page.screenshot({ path: 'media/.rec/poster-results.jpg', type: 'jpeg', quality: 90 });
await wait(500);

// ── Stop audio + finish video ────────────────────────────────────────────────
const audioB64 = await page.evaluate(async () => {
  const { rec, chunks } = window.__rec;
  await new Promise((resolve) => { rec.onstop = resolve; rec.stop(); });
  const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
});
const audioEnd = Date.now();
writeFileSync(`${REC}/audio.webm`, Buffer.from(audioB64, 'base64'));
console.log('audio captured:', (Buffer.from(audioB64, 'base64').length / 1024).toFixed(0), 'KiB', 'duration ~', ((audioEnd - audioStart) / 1000).toFixed(1), 's');
await context.close();
await browser.close();
await server.close();
// Playwright writes its own page@*.webm into REC; pick the newest one.
const rawName = readdirSync(REC).filter((f) => f.startsWith('page@') && f.endsWith('.webm')).sort((a, b) => statSync(`${REC}/${b}`).mtimeMs - statSync(`${REC}/${a}`).mtimeMs)[0];
if (!rawName) throw new Error('Playwright did not produce a video file.');
const rawVideo = `${REC}/raw.webm`;
copyFileSync(`${REC}/${rawName}`, rawVideo);
const probe = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { encoding: 'utf8' }).trim());
// Decode the recorded Opus stream to WAV so we can measure it and trim the video to match.
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', `${REC}/audio.webm`, '-ar', '48000', '-ac', '2', `${REC}/audio.wav`]);
const videoDur = probe(rawVideo), audioDur = probe(`${REC}/audio.wav`);
const offset = Math.max(0, videoDur - audioDur);
writeFileSync(`${REC}/timing.json`, JSON.stringify({ videoDur, audioDur, offset, pageToAudioMs: audioStart - tPage, durationMs: audioEnd - audioStart, problems }, null, 2));
console.log(`raw video ${videoDur.toFixed(2)}s + audio ${audioDur.toFixed(2)}s → offset ${offset.toFixed(2)}s`);
if (problems.length) console.log('PAGE PROBLEMS:\n' + problems.join('\n'));

// Final 720p H.264 MP4 with stereo AAC audio (live game capture, +7.5 dB with limiter).
execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(offset), '-t', String(audioDur), '-i', rawVideo, '-i', `${REC}/audio.wav`,
  '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '160k', '-af', 'volume=7.5dB,alimiter=limit=0.92:level=disabled', '-shortest', '-movflags', '+faststart', 'media/trailforge-gameplay.mp4'], { stdio: 'inherit' });
// Looping GIF preview: Cinder Peak launch + Dune Sea drift window.
execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '12.35', '-t', '9.2', '-i', 'media/trailforge-gameplay.mp4',
  '-vf', 'fps=12,scale=640:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=96:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', '-loop', '0', 'media/trailforge-gameplay.gif'], { stdio: 'inherit' });
copyFileSync(`${REC}/poster-dune.jpg`, 'media/trailer-poster.jpg');
rmSync(REC, { recursive: true, force: true });
console.log('✓ media/trailforge-gameplay.mp4, media/trailforge-gameplay.gif, media/trailer-poster.jpg');
