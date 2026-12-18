import { BALL_R, Game, LEVELS, PADDLE_H, PADDLE_W, STEP, W } from './engine.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const canvas = $('field');
const ctx = canvas.getContext('2d');

const COLORS = { top: '#ff7a6b', bottom: '#4fd8c4', ball: '#f4f7fa', line: '#26313d', score: '#33414f' };
const MIN_RATIO = 1.5; // на широком экране поле остаётся вертикальным
const MAX_RATIO = 2.3;
const RESUME_DELAY = 0.8;
const KEY_SPEED = 560;

// ---------- Настройки ----------

const settings = { level: 'medium', sound: true };
try {
  const saved = JSON.parse(localStorage.getItem('pong') ?? '{}');
  if (saved.level in LEVELS) settings.level = saved.level;
  if (typeof saved.sound === 'boolean') settings.sound = saved.sound;
} catch { /* хранилище недоступно или испорчено — играем с настройками по умолчанию */ }

function saveSettings() {
  try { localStorage.setItem('pong', JSON.stringify(settings)); } catch { /* не критично */ }
}

// ---------- Звук ----------

let audio = null;

/** iOS разрешает звук только из обработчика касания, поэтому зовём это из нажатий. */
function unlockAudio() {
  if (!settings.sound) return;
  try {
    // ambient: не глушить музыку пользователя и слушаться беззвучного режима.
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    audio ??= new AudioContext();
    // Помимо suspended в Safari бывает interrupted — после звонка или сворачивания.
    if (audio.state !== 'running') audio.resume().catch(() => {});
  } catch (error) {
    console.warn('Звук недоступен:', error); // играть можно и без него
  }
}

function tone(freq, length, at = 0) {
  if (!settings.sound || audio?.state !== 'running') return;
  const start = audio.currentTime + at;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.08, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(start + length);
}

const sounds = {
  hit: () => tone(460, 0.07),
  wall: () => tone(230, 0.05),
  score: () => tone(150, 0.3),
  win: () => [392, 494, 587, 784].forEach((f, i) => tone(f, 0.18, i * 0.12)),
};

// ---------- Состояние ----------

let state = 'menu'; // menu | playing | paused | over
let mode = 'demo';
let fieldHeight = 700;
let scale = 1;
let game;
let hold = 0; // пауза перед продолжением, чтобы успеть вернуть палец на место
let wakeLock = null;

function setState(next) {
  state = next;
  for (const id of ['menu', 'paused', 'over']) $(id).hidden = id !== next;
  $('pause').hidden = next !== 'playing';
  if (next === 'playing') keepAwake();
  else releaseAwake();
}

function start(newMode) {
  mode = newMode;
  game = new Game({ mode, level: mode === 'demo' ? 'hard' : settings.level, height: fieldHeight });
  hold = 0;
  setState(mode === 'demo' ? 'menu' : 'playing');
}

function pause() {
  if (state === 'playing') setState('paused');
}

function resume() {
  hold = RESUME_DELAY;
  setState('playing');
}

function finish() {
  const [top, bottom] = game.score;
  if (mode === 'solo') $('result').textContent = game.winner === 1 ? 'Победа!' : 'Поражение';
  else $('result').textContent = game.winner === 1 ? 'Победил нижний' : 'Победил верхний';
  $('final').textContent = `${bottom} : ${top}`;
  setState('over');
}

async function keepAwake() {
  if (!navigator.wakeLock || wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (state !== 'playing') { lock.release(); return; }
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch { /* система отказала (например, режим энергосбережения) */ }
}

function releaseAwake() {
  wakeLock?.release();
  wakeLock = null;
}

// ---------- Управление ----------

const pointers = new Map(); // pointerId -> сторона
const keys = new Set();

const toField = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
};

stage.addEventListener('pointerdown', (e) => {
  unlockAudio();
  if (state !== 'playing') return;
  const { x, y } = toField(e);
  const side = mode === 'duo' && y < fieldHeight / 2 ? 0 : 1;
  pointers.set(e.pointerId, side);
  stage.setPointerCapture(e.pointerId);
  game.setTarget(side, x);
});

stage.addEventListener('pointermove', (e) => {
  if (state !== 'playing' || !pointers.has(e.pointerId)) return;
  game.setTarget(pointers.get(e.pointerId), toField(e).x);
});

for (const type of ['pointerup', 'pointercancel']) {
  stage.addEventListener(type, (e) => {
    pointers.delete(e.pointerId);
    unlockAudio();
  });
}

// Убирает лупу, выделение и зум по двойному касанию в Safari.
stage.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !e.repeat) {
    if (state === 'playing') pause();
    else if (state === 'paused') resume();
  }
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

function applyKeys(dt) {
  const move = (side, left, right) => {
    const dir = keys.has(right) - keys.has(left);
    if (dir) game.setTarget(side, game.paddles[side].target + dir * KEY_SPEED * dt);
  };
  move(1, 'ArrowLeft', 'ArrowRight');
  if (mode === 'duo') move(0, 'KeyA', 'KeyD');
}

// ---------- Кнопки ----------

const onClick = (id, action) => $(id).addEventListener('click', () => { unlockAudio(); action(); });

onClick('play-solo', () => start('solo'));
onClick('play-duo', () => start('duo'));
onClick('pause', pause);
onClick('resume', resume);
onClick('again', () => start(mode));
onClick('paused-menu', () => start('demo'));
onClick('over-menu', () => start('demo'));
onClick('sound', () => {
  settings.sound = !settings.sound;
  saveSettings();
  showSettings();
  unlockAudio();
});

for (const input of document.querySelectorAll('input[name=level]')) {
  input.addEventListener('change', () => {
    settings.level = input.value;
    saveSettings();
  });
}

function showSettings() {
  document.querySelector(`input[name=level][value=${settings.level}]`).checked = true;
  $('sound').textContent = settings.sound ? 'Звук включён' : 'Звук выключен';
}

// ---------- Отрисовка ----------

function layout() {
  const sw = stage.clientWidth;
  const sh = stage.clientHeight;
  if (!sw || !sh) return;
  const ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, sh / sw));
  const width = Math.min(sw, sh / ratio);
  const height = width * ratio;
  const dpr = devicePixelRatio || 1;

  scale = width / W;
  fieldHeight = W * ratio;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.classList.toggle('framed', sw - width > 1 || sh - height > 1);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / fieldHeight, 0, 0);
  game?.resize(fieldHeight);
}

function drawPaddle(side, color) {
  const face = game.faceY(side);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(game.paddles[side].x - PADDLE_W / 2, side === 0 ? face - PADDLE_H : face, PADDLE_W, PADDLE_H, 6);
  ctx.fill();
}

function drawScore(side, flipped) {
  ctx.save();
  ctx.translate(W / 2, fieldHeight / 2 + (side === 0 ? -80 : 80));
  if (flipped) ctx.rotate(Math.PI);
  ctx.fillText(game.score[side], 0, 0);
  ctx.restore();
}

function draw(ahead) {
  ctx.clearRect(0, 0, W, fieldHeight);

  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(5, fieldHeight / 2);
  ctx.lineTo(W, fieldHeight / 2);
  ctx.stroke();

  if (mode !== 'demo') {
    ctx.fillStyle = COLORS.score;
    ctx.font = '700 84px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    drawScore(0, mode === 'duo');
    drawScore(1, false);
  }

  drawPaddle(0, COLORS.top);
  drawPaddle(1, COLORS.bottom);

  if (game.winner === null) {
    const { x, y, vx, vy } = game.ball;
    const t = game.delay > 0 ? 0 : ahead;
    ctx.fillStyle = COLORS.ball;
    ctx.beginPath();
    ctx.arc(x + vx * t, y + vy * t, BALL_R, 0, Math.PI * 2);
    ctx.fill();
  }
}

let last = performance.now();
let backlog = 0;

function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;

  if (state === 'playing' || state === 'menu') {
    if (state === 'playing') applyKeys(dt);
    if (hold > 0) {
      hold -= dt;
    } else {
      backlog += dt;
      while (backlog >= STEP) {
        backlog -= STEP;
        const events = game.step();
        if (mode !== 'demo') for (const name of events) sounds[name]();
      }
      if (game.winner !== null) {
        if (mode === 'demo') start('demo');
        else finish();
      }
    }
  }
  draw(state === 'playing' || state === 'menu' ? backlog : 0);
  requestAnimationFrame(frame);
}

// ---------- Установка и офлайн ----------

const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
$('install').hidden = standalone || !/iPhone|iPad|iPod/.test(navigator.userAgent);

async function setupOffline() {
  const status = $('status');
  if (!navigator.serviceWorker) {
    status.textContent = 'Без офлайна: нужен HTTPS';
    return;
  }
  // Пришла новая версия: перезагружаемся, но не посреди партии.
  let updating = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating && state === 'menu') location.reload();
    updating = true;
  });
  try {
    const registration = await navigator.serviceWorker.register('./sw.js');
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {});
    });
    await navigator.serviceWorker.ready;
    const versions = (await caches.keys()).filter((k) => k.startsWith('pong-'));
    status.textContent = `${versions.at(-1)?.replace('pong-', '') ?? ''} · работает без сети`;
  } catch (error) {
    console.error(error);
    status.textContent = 'Офлайн-режим не включился';
  }
}

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

showSettings();
layout();
new ResizeObserver(layout).observe(stage);
start('demo');
requestAnimationFrame(frame);
setupOffline();
