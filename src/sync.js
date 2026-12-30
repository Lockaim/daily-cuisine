import { CLOUD_KEY, GIST_FILE } from './constants.js';
import { normalizeState } from './state.js';
import { clone, lsGet, lsSet } from './utils.js';

function pickNewer(a, b) {
  const ta = String(a?.updatedAt || '');
  const tb = String(b?.updatedAt || '');
  return tb > ta ? b : a;
}

/**
 * Fusion pure multi-appareils :
 * - Recettes & courses : union par ID (version la plus récente gagnante) + tombstones.
 * - Profil, règles alimentaires, créneaux, planning & batch-prep : côté le plus récent selon updatedAt.
 */
export function mergeStates(localRaw, remoteRaw) {
  if (!remoteRaw) return normalizeState(localRaw);
  if (!localRaw) return normalizeState(remoteRaw);

  const local = normalizeState(localRaw);
  const remote = normalizeState(remoteRaw);
  const remoteIsNewer = String(remote.updatedAt || '') > String(local.updatedAt || '');
  const base = clone(remoteIsNewer ? remote : local);

  const deletedRecipes = new Set([
    ...(local.deletedRecipes || []),
    ...(remote.deletedRecipes || [])
  ]);

  const recipes = {};
  const recipeIds = new Set([
    ...Object.keys(local.recipes || {}),
    ...Object.keys(remote.recipes || {})
  ]);
  for (const id of recipeIds) {
    if (deletedRecipes.has(id)) continue;
    const lr = local.recipes?.[id];
    const rr = remote.recipes?.[id];
    if (lr && rr) recipes[id] = clone(pickNewer(lr, rr));
    else recipes[id] = clone(lr || rr);
  }

  const deletedShopping = new Set([
    ...(local.deletedShopping || []),
    ...(remote.deletedShopping || [])
  ]);

  const shopMap = new Map();
  for (const item of [...(local.shopping || []), ...(remote.shopping || [])]) {
    if (!item || !item.id || deletedShopping.has(item.id)) continue;
    const prev = shopMap.get(item.id);
    if (!prev) {
      shopMap.set(item.id, clone(item));
    } else {
      shopMap.set(item.id, clone(pickNewer(prev, item)));
    }
  }

  const dailyLogs = {};
  const logDates = new Set([
    ...Object.keys(local.dailyLogs || {}),
    ...Object.keys(remote.dailyLogs || {})
  ]);
  for (const dateKey of logDates) {
    const la = local.dailyLogs?.[dateKey];
    const rb = remote.dailyLogs?.[dateKey];
    if (la && rb) dailyLogs[dateKey] = clone(pickNewer(la, rb));
    else dailyLogs[dateKey] = clone(la || rb);
  }

  const historyMap = new Map();
  for (const entry of [...(local.weekHistory || []), ...(remote.weekHistory || [])]) {
    if (!entry || !entry.weekId) continue;
    const prev = historyMap.get(entry.weekId);
    if (!prev || String(entry.archivedAt || '') > String(prev.archivedAt || '')) {
      historyMap.set(entry.weekId, clone(entry));
    }
  }
  const weekHistory = [...historyMap.values()]
    .sort((a, b) => b.weekId.localeCompare(a.weekId))
    .slice(0, 52);

  base.recipes = recipes;
  base.deletedRecipes = [...deletedRecipes];
  base.shopping = [...shopMap.values()];
  base.deletedShopping = [...deletedShopping];
  base.dailyLogs = dailyLogs;
  base.weekHistory = weekHistory;
  base.updatedAt = remoteIsNewer ? remote.updatedAt : local.updatedAt;
  return base;
}

export function loadCloudConfig() {
  return lsGet(CLOUD_KEY, null) || { token: '', gistId: '' };
}

export function saveCloudConfig(cfg) {
  if (!cfg || (!cfg.token && !cfg.gistId)) {
    try { localStorage.removeItem(CLOUD_KEY); } catch {}
    return;
  }
  lsSet(CLOUD_KEY, {
    token: String(cfg.token || '').trim(),
    gistId: String(cfg.gistId || '').trim()
  });
}

/**
 * Contrôleur de synchronisation GitHub Gist unifié :
 * - auto-découverte du gist `daily-cuisine.json` si aucun ID n'est fourni,
 * - file séquentielle, debounce 1,5 s, polling 60 s (15 s en TV),
 * - aucune écriture UI destructive pendant que le Mode Cuisine est ouvert.
 */
export function createSyncController({ getState, applyState, isCooking, onStatus, onToast }) {
  let cfg = loadCloudConfig();
  let queue = Promise.resolve();
  let pushTimer = null;
  let pollTimer = null;
  let tvMode = false;

  const setStatus = (text) => onStatus?.(text);

  async function api(path, method = 'GET', body = null) {
    const res = await fetch('https://api.github.com' + path, {
      method,
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + cfg.token,
        Accept: 'application/vnd.github+json',
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) {
      const msg = res.status === 401
        ? 'Jeton refusé ou expiré.'
        : `GitHub répond ${res.status}.`;
      throw Object.assign(new Error(msg), { status: res.status });
    }
    return res.json();
  }

  async function findGist() {
    for (let page = 1; page <= 10; page++) {
      const list = await api(`/gists?per_page=100&page=${page}`);
      const hit = list.find((g) => g.files && g.files[GIST_FILE]);
      if (hit) return hit.id;
      if (list.length < 100) return '';
    }
    return '';
  }

  async function runSync() {
    if (!cfg?.token) {
      setStatus('Local uniquement');
      return;
    }
    setStatus('Sync en cours…');

    if (!cfg.gistId) {
      cfg.gistId = await findGist();
    }

    let remoteText = '';
    let remoteState = null;

    if (cfg.gistId) {
      const gist = await api(`/gists/${encodeURIComponent(cfg.gistId)}`);
      const file = gist.files?.[GIST_FILE];
      if (file) {
        remoteText = file.truncated
          ? await (await fetch(file.raw_url)).text()
          : file.content || '';
        if (remoteText.trim()) {
          remoteState = normalizeState(JSON.parse(remoteText));
        }
      }
    }

    if (isCooking?.()) {
      setStatus('Sync en pause (cuisson)');
      return;
    }

    const localState = getState();
    const merged = remoteState ? mergeStates(localState, remoteState) : localState;
    const localChanged = JSON.stringify(merged) !== JSON.stringify(localState);
    if (localChanged) {
      applyState(merged);
      if (remoteState && remoteState.updatedAt > localState.updatedAt) {
        onToast?.('Données synchronisées depuis le cloud');
      }
    }

    const serialized = JSON.stringify(merged, null, 2);
    const files = { [GIST_FILE]: { content: serialized } };

    if (!cfg.gistId) {
      const created = await api('/gists', 'POST', {
        description: 'Daily Cuisine — Nutrition, planning et recettes',
        public: false,
        files
      });
      cfg.gistId = created.id;
      saveCloudConfig(cfg);
    } else if (serialized !== remoteText) {
      await api(`/gists/${encodeURIComponent(cfg.gistId)}`, 'PATCH', { files });
      saveCloudConfig(cfg);
    }

    const hhmm = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    setStatus(`Synchronisé à ${hhmm}`);
  }

  function syncNow() {
    if (!cfg?.token) return Promise.resolve();
    queue = queue.then(runSync).catch((err) => {
      if (err?.status === 404 && cfg) {
        cfg.gistId = '';
        saveCloudConfig(cfg);
      }
      setStatus(`Erreur sync : ${err?.message || 'inconnue'}`);
    });
    return queue;
  }

  function schedulePush() {
    if (!cfg?.token) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => syncNow(), 1500);
  }

  function configure(nextCfg) {
    cfg = {
      token: String(nextCfg?.token || '').trim(),
      gistId: String(nextCfg?.gistId || '').trim()
    };
    saveCloudConfig(cfg);
    restartPolling();
    if (cfg.token) {
      setStatus('Synchro configurée');
      syncNow();
    } else {
      setStatus('Local uniquement');
    }
  }

  function disconnect() {
    clearTimeout(pushTimer);
    cfg = { token: '', gistId: '' };
    saveCloudConfig(null);
    restartPolling();
    setStatus('Local uniquement');
  }

  function setTvMode(enabled) {
    tvMode = Boolean(enabled);
    restartPolling();
  }

  function restartPolling() {
    clearInterval(pollTimer);
    if (!cfg?.token) return;
    pollTimer = setInterval(() => syncNow(), (tvMode ? 15 : 60) * 1000);
  }

  function getConfig() {
    return { ...cfg };
  }

  return { syncNow, schedulePush, configure, disconnect, setTvMode, restartPolling, getConfig };
}
