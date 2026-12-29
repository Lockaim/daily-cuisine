export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

export function norm(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function uid() {
  return Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 7);
}

export function slugify(text) {
  const s = norm(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'recette-' + uid();
}

export function timeToMinutes(timeStr) {
  const [h, m] = String(timeStr || '00:00').split(':');
  return (+h || 0) * 60 + (+m || 0);
}

export function todayIndex(date = new Date()) {
  return (date.getDay() + 6) % 7;
}

export function isoToday(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function parseCsvList(text) {
  return String(text ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

export function safeJsonParse(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function lsGet(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function lsSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
