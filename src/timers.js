import { formatDurationClock } from './recipes.js';

/**
 * Minuteurs multi-instances sans dérive (basés sur Date.now() + durée)
 * avec bip WebAudio et rendu DOM incrémental pour ne jamais perdre un clic.
 */
export function createTimerManager(traySelector = '#tray') {
  let timers = [];
  let audioCtx = null;
  let intervalId = null;

  function unlockAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      audioCtx.resume?.();
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  function beep() {
    if (!audioCtx) return;
    try {
      [0, 0.25, 0.5].forEach((offset) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const t = audioCtx.currentTime + offset;
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.32, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + 0.2);
      });
    } catch {
      // ignore
    }
  }

  function draw() {
    const tray = document.querySelector(traySelector);
    if (!tray) return;

    while (tray.children.length > timers.length) {
      tray.lastChild.remove();
    }
    while (tray.children.length < timers.length) {
      const btn = document.createElement('button');
      btn.type = 'button';
      tray.appendChild(btn);
    }

    const now = Date.now();
    timers.forEach((t, i) => {
      const left = Math.max(0, Math.ceil((t.end - now) / 1000));
      const btn = tray.children[i];
      btn.dataset.act = 'stop-timer';
      btn.dataset.idx = String(i);
      btn.className = left === 0 ? 'done' : '';
      const shortName = t.name.split(',')[0];
      btn.textContent = `${formatDurationClock(left)} · ${shortName} · ${left === 0 ? 'arrêter' : 'annuler'}`;
      btn.title = t.name;
    });
  }

  function start(seconds, name) {
    unlockAudio();
    const sec = Math.max(1, Math.round(Number(seconds) || 0));
    const label = String(name || 'Minuteur');
    const duplicate = timers.find((t) => t.name === label && t.sec === sec);
    if (!duplicate) {
      timers.push({ name: label, sec, end: Date.now() + sec * 1000, alerted: false });
    }
    ensureLoop();
    draw();
  }

  function stop(index) {
    if (index >= 0 && index < timers.length) {
      timers.splice(index, 1);
      draw();
    }
    if (!timers.length && intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  function ensureLoop() {
    if (intervalId) return;
    intervalId = setInterval(() => {
      draw();
      if (timers.some((t) => t.end <= Date.now())) {
        beep();
      }
      if (!timers.length && intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    }, 1000);
  }

  return { start, stop, draw, count: () => timers.length };
}

/**
 * Verrou d'écran (Wake Lock) partagé entre le Mode TV et le Mode Cuisine.
 */
export function createWakeLockManager() {
  let lock = null;
  const reasons = new Set();

  async function refresh() {
    try {
      if (reasons.size > 0) {
        if (!lock || lock.released) {
          if (navigator.wakeLock?.request) {
            lock = await navigator.wakeLock.request('screen');
          }
        }
      } else if (lock) {
        await lock.release();
        lock = null;
      }
    } catch {
      // Silencieux si refusé ou non pris en charge
    }
  }

  function acquire(reason) {
    reasons.add(reason);
    refresh();
  }

  function release(reason) {
    reasons.delete(reason);
    refresh();
  }

  return { acquire, release, refresh };
}
