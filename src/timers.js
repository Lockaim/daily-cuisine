import { TIMERS_KEY } from './constants.js';
import { formatDurationClock } from './recipes.js';
import { lsGet, lsSet } from './utils.js';

const MAX_EXPIRED_AGE_MS = 10 * 60 * 1000;

/**
 * Minuteurs multi-instances persistants sans dérive (Date.now() + durée)
 * avec +1 min, bip WebAudio + vibration, et rendu DOM incrémental.
 */
export function createTimerManager(traySelector = '#tray') {
  let timers = [];
  let audioCtx = null;
  let intervalId = null;
  const listeners = new Set();

  function persist() {
    lsSet(TIMERS_KEY, timers.map(({ name, sec, end }) => ({ name, sec, end })));
  }

  function restore() {
    const saved = lsGet(TIMERS_KEY, []);
    if (!Array.isArray(saved)) return;
    const now = Date.now();
    timers = saved
      .filter((t) => t && Number.isFinite(Number(t.end)) && now - Number(t.end) < MAX_EXPIRED_AGE_MS)
      .map((t) => ({
        name: String(t.name || 'Minuteur'),
        sec: Math.max(1, Math.round(Number(t.sec) || 60)),
        end: Number(t.end)
      }));
    if (timers.length) ensureLoop();
  }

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
    try {
      navigator.vibrate?.([220, 100, 220, 100, 320]);
    } catch {
      // ignore
    }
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

  function getTimers() {
    const now = Date.now();
    return timers.map((t, idx) => ({
      idx,
      name: t.name,
      shortName: t.name.split(',')[0],
      sec: t.sec,
      end: t.end,
      left: Math.max(0, Math.ceil((t.end - now) / 1000))
    }));
  }

  function notify() {
    const snapshot = getTimers();
    listeners.forEach((fn) => fn(snapshot));
  }

  function draw() {
    const tray = document.querySelector(traySelector);
    if (!tray) return;

    while (tray.children.length > timers.length) {
      tray.lastChild.remove();
    }
    while (tray.children.length < timers.length) {
      const pill = document.createElement('div');
      pill.className = 'timer-pill';
      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.className = 'timer-stop';
      const extBtn = document.createElement('button');
      extBtn.type = 'button';
      extBtn.className = 'timer-ext';
      extBtn.textContent = '+1m';
      pill.appendChild(stopBtn);
      pill.appendChild(extBtn);
      tray.appendChild(pill);
    }

    const now = Date.now();
    timers.forEach((t, i) => {
      const left = Math.max(0, Math.ceil((t.end - now) / 1000));
      const pill = tray.children[i];
      pill.className = left === 0 ? 'timer-pill done' : 'timer-pill';
      const stopBtn = pill.children[0];
      const extBtn = pill.children[1];
      stopBtn.dataset.act = 'stop-timer';
      stopBtn.dataset.idx = String(i);
      const shortName = t.name.split(',')[0];
      stopBtn.textContent = `${formatDurationClock(left)} · ${shortName} · ${left === 0 ? 'arrêter' : 'annuler'}`;
      stopBtn.title = t.name;
      extBtn.dataset.act = 'extend-timer';
      extBtn.dataset.idx = String(i);
      extBtn.dataset.sec = '60';
      extBtn.setAttribute('aria-label', `Ajouter 1 minute à ${shortName}`);
    });
  }

  function start(seconds, name) {
    unlockAudio();
    const sec = Math.max(1, Math.round(Number(seconds) || 0));
    const label = String(name || 'Minuteur');
    const duplicate = timers.find((t) => t.name === label && t.sec === sec);
    if (!duplicate) {
      timers.push({ name: label, sec, end: Date.now() + sec * 1000 });
      persist();
    }
    ensureLoop();
    draw();
    notify();
  }

  function extend(index, deltaSeconds = 60) {
    unlockAudio();
    const t = timers[index];
    if (!t) return;
    const base = Math.max(Date.now(), t.end);
    t.end = base + deltaSeconds * 1000;
    persist();
    ensureLoop();
    draw();
    notify();
  }

  function stop(index) {
    if (index >= 0 && index < timers.length) {
      timers.splice(index, 1);
      persist();
      draw();
      notify();
    }
    if (!timers.length && intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  function onTick(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function ensureLoop() {
    if (intervalId) return;
    intervalId = setInterval(() => {
      draw();
      notify();
      if (timers.some((t) => t.end <= Date.now())) {
        beep();
      }
      if (!timers.length && intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    }, 1000);
  }

  restore();
  draw();

  return { start, extend, stop, draw, getTimers, onTick, count: () => timers.length };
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
