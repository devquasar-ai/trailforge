import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import './styles.css';

import { SaveStore } from './core/SaveStore.js';
import { Game } from './game/Game.js';
import { UI } from './ui/UI.js';

function showBootError(message) {
  const el = document.getElementById('boot-error');
  const ui = document.querySelector('#ui #fatal');
  if (ui) {
    ui.innerHTML = `<div class="fatal-card"><div class="eyebrow">TRAILFORGE</div><h2>Could not start the engine.</h2><p>${message}</p><button class="btn btn-primary" onclick="location.reload()"><span>RELOAD</span></button></div>`;
    ui.classList.remove('hidden');
    document.getElementById('loading')?.classList.add('hidden');
    return;
  }
  if (el) {
    el.innerHTML = `<div><h2>TRAILFORGE could not start</h2><p>${message}</p></div>`;
    el.classList.remove('hidden');
  }
}

async function boot() {
  try {
    const store = new SaveStore();
    let game;
    try {
      game = new Game(store);
    } catch (e) {
      console.error(e);
      showBootError('WebGL 2 is required to run TRAILFORGE. Please enable hardware acceleration or try a recent version of Chrome, Firefox, Edge or Safari.');
      return;
    }
    const ui = new UI(store, game);
    game.attachUI(ui);
    try {
      await document.fonts?.ready;
    } catch (e) { /* fonts still fall back gracefully */ }
    await game.boot();
    window.__trailforgeReady = true;
  } catch (e) {
    console.error('Boot failed', e);
    showBootError((e && e.message ? e.message : 'Unexpected error') + ' — check the browser console for details.');
  }
}

boot();
