import { DAYS, SHOP_GROUPS, STATUS_ORDER, THEME_KEY } from './constants.js';
import { adaptRecipeToDiet, findExcludedHits } from './diet.js';
import { buildWeekSnapshot } from './nutrition.js';
import { buildRecipePrompt, buildWeekPrompt } from './prompts.js';
import {
  convertLegacyDailyMeal,
  formatIngredientLineWithGroup,
  normalizeIngredient,
  resolveMeal
} from './recipes.js';
import { formatShoppingText, syncShoppingFromPlanning } from './shopping.js';
import {
  UndoStack,
  createEmptyState,
  importGeminiPayload,
  loadLocalState,
  migrateLegacyState,
  normalizeState,
  saveLocalState
} from './state.js';
import { createSyncController } from './sync.js';
import { createTimerManager, createWakeLockManager } from './timers.js';
import {
  closeMealPanel,
  openBatchDialog,
  openImportDialog,
  openMealPanel,
  openRecipeDialog,
  openSettingsDialog,
  openShopItemDialog,
  readBatchDialogForm,
  readMealForm,
  readRecipeDialogForm,
  readShopItemDialogForm,
  updateMealPanelAlert,
  updateRecipeDialogAlert,
  updateRecipeMacroCheck
} from './panels.js';
import { createCookController } from './views/cook.js';
import { renderProfileResults, renderProfileView } from './views/profile.js';
import { renderRecipeCards, renderRecipesView } from './views/recipes.js';
import { renderShopView } from './views/shop.js';
import { renderTodayView } from './views/today.js';
import { renderTvView, updateTvClock, updateTvTimers } from './views/tv.js';
import { renderWeekView } from './views/week.js';
import { esc, isoToday, lsGet, lsSet, parseCsvList, todayIndex, uid } from './utils.js';

let S = createEmptyState();
let view = 'day';
let prevView = 'day';
let selectedDay = todayIndex();
let editingKey = null;
let armedDeleteId = null;
let armedBatchDeleteIdx = null;
let shopMode = false;
let recipeFilters = { query: '', storage: 'all' };
let toastTimer = null;
let syncStatusText = 'Local uniquement';
let profileSaveTimer = null;
let logSaveTimer = null;

const undoStack = new UndoStack(50);
const timers = createTimerManager('#tray');
const wakeLock = createWakeLockManager();

timers.onTick((active) => {
  if (view === 'tv') updateTvTimers(active);
});

const sync = createSyncController({
  getState: () => S,
  applyState: (next) => {
    S = next;
    saveLocalState(S);
    render();
  },
  isCooking: () => cook.isOpen(),
  onStatus: (text) => {
    syncStatusText = text;
    paintSync();
  },
  onToast: (msg) => showToast(msg, false)
});

const cook = createCookController({
  getState: () => S,
  timerManager: timers,
  wakeLock,
  onFinishBatch: (batchIdx) => {
    const batch = S.prepSessions?.[batchIdx];
    if (!batch) return;
    const today = isoToday();
    commit((draft) => {
      const target = draft.prepSessions[batchIdx];
      target.steps.forEach((st) => { st.done = true; });
      (target.linkedKeys || []).forEach((k) => {
        if (draft.meals[k]) {
          draft.meals[k].status = 'prepped';
          draft.meals[k].datePrep = today;
        }
      });
    }, `Batch terminé : ${(batch.linkedKeys || []).length} repas marqués Préparé`, true);
  },
  onClose: () => {
    render();
    sync.syncNow();
  }
});

/* ---------- Helpers UI ---------- */

function paintSync() {
  document.querySelectorAll('.sy').forEach((el) => {
    el.textContent = syncStatusText;
  });
}

function showToast(message, allowUndo = false) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.innerHTML = `<span>${esc(message)}</span>${allowUndo ? '<button type="button" data-act="undo">Annuler</button>' : ''}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

function commit(mutator, toastMessage = '', allowUndo = true) {
  undoStack.push(S);
  mutator(S);
  S.updatedAt = new Date().toISOString();
  saveLocalState(S);
  render();
  sync.schedulePush();
  if (toastMessage) showToast(toastMessage, allowUndo);
}

function doUndo() {
  const prev = undoStack.pop();
  if (!prev) {
    showToast('Rien à annuler');
    return;
  }
  S = prev;
  S.updatedAt = new Date().toISOString();
  saveLocalState(S);
  render();
  sync.schedulePush();
  showToast('Action annulée');
}

function ensureDailyLog(draft, isoDate) {
  if (!draft.dailyLogs || typeof draft.dailyLogs !== 'object') draft.dailyLogs = {};
  if (!draft.dailyLogs[isoDate]) {
    draft.dailyLogs[isoDate] = {
      date: isoDate,
      weightKg: null,
      sleepHours: null,
      energy: null,
      waterMl: 0,
      extras: [],
      updatedAt: new Date().toISOString()
    };
  }
  return draft.dailyLogs[isoDate];
}

function upsertWeekSnapshot(draft, snapshot) {
  const list = Array.isArray(draft.weekHistory) ? draft.weekHistory.filter((w) => w.weekId !== snapshot.weekId) : [];
  list.push(snapshot);
  draft.weekHistory = list
    .sort((a, b) => b.weekId.localeCompare(a.weekId))
    .slice(0, 52);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const btn = document.getElementById('btn-theme');
  if (btn) btn.textContent = theme === 'dark' ? '☀' : '☾';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0e1214' : '#f5f6f2');
}

function setView(nextView) {
  if (nextView === 'tv' && view !== 'tv') prevView = view;
  if (editingKey) {
    editingKey = null;
    closeMealPanel();
  }
  if (nextView !== 'shop' && shopMode) {
    shopMode = false;
    wakeLock.release('shop');
  }
  view = nextView;
  const isTv = view === 'tv';
  if (isTv) wakeLock.acquire('tv');
  else wakeLock.release('tv');
  sync.setTvMode(isTv);
  if (!isTv && document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => undefined);
  }
  render();
}

function render() {
  document.body.classList.toggle('tv', view === 'tv');
  document.body.classList.toggle('shop-mode', view === 'shop' && shopMode);
  document.querySelectorAll('#nav [data-v]').forEach((btn) => {
    btn.classList.toggle('on', btn.dataset.v === view);
  });

  const main = document.getElementById('main');
  if (!main) return;

  if (view === 'day') main.innerHTML = renderTodayView(S, selectedDay);
  else if (view === 'week') main.innerHTML = renderWeekView(S);
  else if (view === 'recipes') main.innerHTML = renderRecipesView(S, recipeFilters, armedDeleteId, armedBatchDeleteIdx);
  else if (view === 'shop') main.innerHTML = renderShopView(S, shopMode);
  else if (view === 'profile') main.innerHTML = renderProfileView(S);
  else if (view === 'tv') {
    main.innerHTML = renderTvView(S, syncStatusText, timers.getTimers());
    updateTvClock();
  }

  paintSync();
}

function copyText(text, successMsg) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast(successMsg),
      () => showToast('Copie impossible')
    );
  } else {
    showToast('Presse-papiers indisponible');
  }
}

function setMealStatus(meal, status) {
  if (!meal) return;
  meal.status = status;
  if (status === 'prepped' && !meal.datePrep) {
    meal.datePrep = isoToday();
  }
}

async function fetchDefaults() {
  try {
    const res = await fetch('./default-data.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return normalizeState(await res.json());
  } catch {
    return createEmptyState();
  }
}

/* ---------- Actions (délégation d'événements) ---------- */

const actions = {
  view: (el) => setView(el.dataset.v),
  day: (el) => { selectedDay = Number(el.dataset.i); render(); },
  today: () => { selectedDay = todayIndex(); render(); },
  undo: () => { document.getElementById('toast').hidden = true; doUndo(); },
  theme: () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    lsSet(THEME_KEY, next);
  },
  tv: () => setView(view === 'tv' ? prevView : 'tv'),
  fullscreen: () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.();
  },
  set: () => openSettingsDialog(S, sync.getConfig()),
  'close-dlg': () => document.getElementById('dlg')?.close(),
  'close-panel': () => { editingKey = null; closeMealPanel(); },

  /* Repas & Planning */
  'meal-status': (el) => {
    const { k, s } = el.dataset;
    commit((draft) => { setMealStatus(draft.meals[k], s); });
  },
  'cycle-status': (el) => {
    const { k } = el.dataset;
    commit((draft) => {
      const m = draft.meals[k];
      if (!m) return;
      const idx = STATUS_ORDER.indexOf(m.status);
      setMealStatus(m, STATUS_ORDER[(idx + 1) % STATUS_ORDER.length]);
    });
  },
  'edit-meal': (el) => {
    editingKey = el.dataset.k;
    openMealPanel(S, editingKey);
  },
  'save-meal': () => {
    if (!editingKey) return;
    const existing = S.meals[editingKey];
    const form = readMealForm(existing?.id);
    commit((draft) => { draft.meals[editingKey] = form; }, 'Repas enregistré', true);
    editingKey = null;
    closeMealPanel();
  },
  'clear-meal': () => {
    if (!editingKey) return;
    const k = editingKey;
    commit((draft) => { delete draft.meals[k]; }, 'Repas vidé', true);
    editingKey = null;
    closeMealPanel();
  },
  'dup-meal': (el) => {
    if (!editingKey) return;
    const [, slotIdx] = editingKey.split('_');
    const targetDay = Number(el.dataset.d);
    const targetKey = `${targetDay}_${slotIdx}`;
    const form = readMealForm();
    form.id = uid();
    form.status = 'todo';
    form.datePrep = null;
    commit((draft) => { draft.meals[targetKey] = form; }, `Copié vers ${DAYS[targetDay]}`, true);
  },
  'save-as-recipe': () => {
    if (!editingKey) return;
    const form = readMealForm();
    const resolved = form.recipeId ? resolveMeal(S, editingKey) : form;
    if (!resolved || !resolved.ingredients?.length) {
      showToast('Ajoutez au moins un ingrédient avant d’enregistrer');
      return;
    }
    try {
      const rec = convertLegacyDailyMeal({
        title: form.title || resolved.title,
        ingredients: resolved.ingredients,
        prepNote: form.prepNote || resolved.prepNote,
        storage: form.storage,
        nutritionPerPortion: resolved.nutrition
      });
      commit((draft) => {
        draft.recipes[rec.id] = rec;
        draft.deletedRecipes = draft.deletedRecipes.filter((id) => id !== rec.id);
        draft.meals[editingKey] = {
          id: uid(),
          recipeId: rec.id,
          portions: 1,
          storage: rec.storage,
          status: form.status,
          datePrep: form.datePrep
        };
      }, 'Recette ajoutée à la bibliothèque', true);
      editingKey = null;
      closeMealPanel();
    } catch (err) {
      showToast(err.message);
    }
  },

  /* Suivi quotidien & Extras (Lot B) */
  'water-add': (el) => {
    const dateKey = el.dataset.date;
    const delta = Number(el.dataset.ml) || 0;
    commit((draft) => {
      const log = ensureDailyLog(draft, dateKey);
      log.waterMl = Math.max(0, Math.min(10000, (Number(log.waterMl) || 0) + delta));
      log.updatedAt = new Date().toISOString();
    });
  },
  'apply-weight-profile': (el) => {
    const w = Number(el.dataset.w);
    if (!Number.isFinite(w) || w <= 0) return;
    commit((draft) => {
      draft.profile.weightKg = w;
    }, `Poids du profil mis à jour (${w} kg)`, true);
  },
  'extra-add': (el) => {
    const dateKey = el.dataset.date;
    const label = document.getElementById('extra-label')?.value.trim();
    if (!label) {
      showToast('Indiquez un libellé pour l’extra');
      return;
    }
    const p = Math.max(0, Number(document.getElementById('extra-p')?.value) || 0);
    const c = Math.max(0, Number(document.getElementById('extra-c')?.value) || 0);
    const f = Math.max(0, Number(document.getElementById('extra-f')?.value) || 0);
    const kcalInput = document.getElementById('extra-kcal')?.value;
    const kcal = kcalInput !== '' && Number(kcalInput) > 0
      ? Math.round(Number(kcalInput))
      : Math.round(4 * p + 4 * c + 9 * f);
    commit((draft) => {
      const log = ensureDailyLog(draft, dateKey);
      log.extras.push({ id: uid(), label, kcal, p, c, f });
      log.updatedAt = new Date().toISOString();
    }, `Extra ajouté (+${kcal} kcal)`, true);
  },
  'extra-del': (el) => {
    const dateKey = el.dataset.date;
    const id = el.dataset.id;
    commit((draft) => {
      const log = ensureDailyLog(draft, dateKey);
      log.extras = log.extras.filter((x) => x.id !== id);
      log.updatedAt = new Date().toISOString();
    }, 'Extra supprimé', true);
  },
  'archive-week': () => {
    const snap = buildWeekSnapshot(S, resolveMeal);
    commit((draft) => {
      upsertWeekSnapshot(draft, snap);
    }, `Semaine ${snap.weekId} archivée (${snap.avgKcal} kcal moy.)`, true);
  },

  /* Mode Cuisine & Batch-Prep */
  'cook-meal': (el) => {
    const meal = resolveMeal(S, el.dataset.k);
    if (!meal?.recipeId) {
      showToast('Liez ce repas à une recette pour lancer le mode cuisine');
      return;
    }
    cook.openRecipe(meal.recipeId, meal.portions);
  },
  'cook-recipe': (el) => cook.openRecipe(el.dataset.id),
  'cook-batch': (el) => cook.openBatch(Number(el.dataset.idx)),
  'cook-quit': () => cook.close(),
  'cook-go': (el) => cook.stepBy(Number(el.dataset.d)),
  'cook-portion': (el) => cook.adjustPortions(Number(el.dataset.d)),
  'cook-timer': (el) => cook.startTimerFromStep(Number(el.dataset.sec)),
  'cook-speak': () => cook.speakCurrentStep(),
  'cook-autospeak': () => cook.toggleAutoSpeak(),
  'cook-finish': () => cook.finish(),
  'stop-timer': (el) => timers.stop(Number(el.dataset.idx)),
  'extend-timer': (el) => timers.extend(Number(el.dataset.idx), Number(el.dataset.sec) || 60),

  /* Recettes & Adaptation allergènes */
  'recipe-storage': (el) => {
    recipeFilters.storage = el.dataset.val;
    render();
  },
  'new-recipe': () => openRecipeDialog(S, null),
  'edit-recipe': (el) => openRecipeDialog(S, el.dataset.id),
  'calc-recipe-kcal': () => {
    const p = Number(document.getElementById('rf-p')?.value) || 0;
    const c = Number(document.getElementById('rf-c')?.value) || 0;
    const f = Number(document.getElementById('rf-f')?.value) || 0;
    const kcalEl = document.getElementById('rf-kcal');
    if (kcalEl) kcalEl.value = String(Math.round(4 * p + 4 * c + 9 * f));
    updateRecipeMacroCheck();
  },
  'adapt-recipe-form': () => {
    const titleEl = document.getElementById('rf-title');
    const ingsEl = document.getElementById('rf-ings');
    const stepsEl = document.getElementById('rf-steps');
    if (!titleEl || !ingsEl || !stepsEl) return;
    const fakeRecipe = {
      title: titleEl.value,
      ingredients: ingsEl.value.split('\n').map(normalizeIngredient).filter(Boolean),
      steps: stepsEl.value.split('\n').map((t) => ({ text: t, ingredients: [] }))
    };
    const { recipe, replacements } = adaptRecipeToDiet(fakeRecipe, S.diet);
    if (!replacements.length) {
      showToast('Aucune substitution automatique disponible');
      return;
    }
    titleEl.value = recipe.title;
    ingsEl.value = recipe.ingredients.map(formatIngredientLineWithGroup).join('\n');
    stepsEl.value = recipe.steps.map((s) => s.text).join('\n');
    updateRecipeDialogAlert(S);
    showToast(`Adapté : ${replacements.map((r) => `${r.from} → ${r.to}`).join(', ')}`);
  },
  'adapt-recipe': (el) => {
    const id = el.dataset.id;
    const orig = S.recipes?.[id];
    if (!orig) return;
    const { recipe, replacements } = adaptRecipeToDiet(orig, S.diet);
    if (!replacements.length) {
      showToast('Aucune substitution automatique disponible');
      return;
    }
    commit((draft) => {
      draft.recipes[id] = { ...recipe, updatedAt: new Date().toISOString() };
    }, `Adapté : ${replacements.map((r) => `${r.from} → ${r.to}`).join(', ')}`, true);
  },
  'save-recipe': () => {
    try {
      const rec = readRecipeDialogForm(S);
      commit((draft) => {
        draft.recipes[rec.id] = rec;
        draft.deletedRecipes = draft.deletedRecipes.filter((id) => id !== rec.id);
      }, 'Recette enregistrée', true);
      document.getElementById('dlg')?.close();
    } catch (err) {
      showToast(err.message);
    }
  },
  'del-recipe': (el) => {
    const id = el.dataset.id;
    if (armedDeleteId !== id) {
      armedDeleteId = id;
      render();
      showToast('Cliquez une seconde fois pour supprimer');
      return;
    }
    armedDeleteId = null;
    commit((draft) => {
      delete draft.recipes[id];
      if (!draft.deletedRecipes.includes(id)) draft.deletedRecipes.push(id);
    }, 'Recette supprimée', true);
  },
  'plan-recipe': (el) => {
    const id = el.dataset.id;
    const rec = S.recipes[id];
    if (!rec) return;
    const d = Number(document.getElementById(`plan-d-${id}`)?.value ?? 0);
    const s = Number(document.getElementById(`plan-s-${id}`)?.value ?? 2);
    const key = `${d}_${s}`;
    commit((draft) => {
      draft.meals[key] = {
        id: uid(),
        recipeId: id,
        portions: 1,
        storage: rec.storage,
        status: 'todo',
        datePrep: null
      };
    }, `Ajouté : ${DAYS[d]} · ${S.slots[s]?.label || ''}`, true);
  },

  /* Batch-Prep CRUD (Lot A) */
  'new-batch': () => openBatchDialog(S, null),
  'edit-batch': (el) => openBatchDialog(S, Number(el.dataset.idx)),
  'save-batch': () => {
    try {
      const { idx, session } = readBatchDialogForm(S);
      commit((draft) => {
        if (idx !== null && draft.prepSessions[idx]) draft.prepSessions[idx] = session;
        else draft.prepSessions.push(session);
      }, idx !== null ? 'Session batch mise à jour' : 'Session batch créée', true);
      document.getElementById('dlg')?.close();
    } catch (err) {
      showToast(err.message);
    }
  },
  'del-batch': (el) => {
    const idx = Number(el.dataset.idx);
    if (armedBatchDeleteIdx !== idx) {
      armedBatchDeleteIdx = idx;
      render();
      showToast('Cliquez une seconde fois pour supprimer la session');
      return;
    }
    armedBatchDeleteIdx = null;
    commit((draft) => {
      draft.prepSessions.splice(idx, 1);
    }, 'Session batch supprimée', true);
  },
  'batch-chk': (el) => {
    const si = Number(el.dataset.session);
    const sti = Number(el.dataset.step);
    commit((draft) => {
      if (draft.prepSessions[si]?.steps?.[sti]) {
        draft.prepSessions[si].steps[sti].done = el.checked;
      }
    });
  },

  /* Courses, Garde-manger & Mode Magasin (Lots A & C) */
  'shop-mode': () => {
    shopMode = !shopMode;
    if (shopMode) wakeLock.acquire('shop');
    else wakeLock.release('shop');
    render();
  },
  'shop-add': () => {
    const nameEl = document.getElementById('shop-name');
    const qtyEl = document.getElementById('shop-qty');
    const groupEl = document.getElementById('shop-group');
    const name = nameEl?.value.trim();
    if (!name) return;
    const qty = qtyEl?.value.trim() || '';
    const group = groupEl?.value || 'Depuis le planning';
    const hits = findExcludedHits(name, S.diet);
    commit((draft) => {
      draft.shopping.push({
        id: uid(),
        group,
        name,
        qty,
        done: false,
        auto: false,
        updatedAt: new Date().toISOString()
      });
    }, hits.length ? `Ajouté (attention : ${hits.join(', ')})` : 'Article ajouté', true);
  },
  'shop-edit': (el) => openShopItemDialog(S, el.dataset.id),
  'shop-save-edit': () => {
    try {
      const { id, name, qty, group } = readShopItemDialogForm();
      commit((draft) => {
        const item = draft.shopping.find((i) => i.id === id);
        if (!item) return;
        item.name = name;
        item.qty = qty;
        item.group = group;
        item.auto = false;
        delete item.key;
        item.updatedAt = new Date().toISOString();
      }, 'Article modifié', true);
      document.getElementById('dlg')?.close();
    } catch (err) {
      showToast(err.message);
    }
  },
  'shop-group-move': (el) => {
    const group = el.dataset.g;
    const delta = Number(el.dataset.d);
    commit((draft) => {
      const currentOrder = [...new Set([
        ...(draft.shopGroupOrder || SHOP_GROUPS),
        ...draft.shopping.map((i) => i.group || 'Autres')
      ])];
      const idx = currentOrder.indexOf(group);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= currentOrder.length) return;
      [currentOrder[idx], currentOrder[nextIdx]] = [currentOrder[nextIdx], currentOrder[idx]];
      draft.shopGroupOrder = currentOrder;
    });
  },
  'shop-chk': (el) => {
    const id = el.dataset.id;
    commit((draft) => {
      const item = draft.shopping.find((i) => i.id === id);
      if (item) {
        item.done = el.checked;
        item.updatedAt = new Date().toISOString();
      }
    });
  },
  'shop-del': (el) => {
    const id = el.dataset.id;
    commit((draft) => {
      draft.shopping = draft.shopping.filter((i) => i.id !== id);
      if (!draft.deletedShopping.includes(id)) draft.deletedShopping.push(id);
    }, 'Article supprimé', true);
  },
  'shop-gen': () => {
    const res = syncShoppingFromPlanning(S, resolveMeal);
    commit((draft) => {
      draft.shopping = res.shopping;
      draft.deletedShopping = res.deletedShopping;
    }, `${res.added} ajouté(s), ${res.updated} màj${res.skippedPantry ? ` (${res.skippedPantry} en stock)` : ''}`, true);
  },
  'shop-copy': () => copyText(formatShoppingText(S.shopping, S.shopGroupOrder), 'Liste de courses copiée'),
  'shop-uncheck': () => {
    commit((draft) => {
      const now = new Date().toISOString();
      draft.shopping.forEach((i) => { i.done = false; i.updatedAt = now; });
    }, 'Cases décochées', true);
  },
  'pantry-add': () => {
    const val = document.getElementById('pantry-input')?.value.trim();
    if (!val) return;
    commit((draft) => {
      draft.pantry = [...new Set([...(draft.pantry || []), val])];
    }, `Ajouté au stock : ${val}`, true);
  },
  'pantry-del': (el) => {
    const val = el.dataset.val;
    commit((draft) => {
      draft.pantry = (draft.pantry || []).filter((x) => x !== val);
    }, `Retiré du stock : ${val}`, true);
  },

  /* Import Gemini / Prompts */
  'open-import': () => openImportDialog(S),
  'copy-prompt-recipe': () => copyText(buildRecipePrompt(S), 'Prompt Recette copié'),
  'copy-prompt-week': () => copyText(buildWeekPrompt(S), 'Prompt Semaine copié'),
  'run-import': () => {
    const text = document.getElementById('imp-json')?.value || '';
    const msgEl = document.getElementById('imp-msg');
    try {
      const res = importGeminiPayload(S, text);
      undoStack.push(S);
      S = res.state;
      saveLocalState(S);
      render();
      sync.schedulePush();
      document.getElementById('dlg')?.close();
      const s = res.summary;
      const parts = [
        s.recipes ? `${s.recipes} recette(s)` : '',
        s.week ? `${s.week} case(s)` : '',
        s.shop ? `${s.shop} article(s)` : ''
      ].filter(Boolean);
      const warn = s.allergenWarnings ? ` (${s.allergenWarnings} avec alerte)` : '';
      showToast(`Importé : ${parts.join(', ')}${warn}`, true);
    } catch (err) {
      if (msgEl) msgEl.textContent = `Import impossible : ${err.message}`;
    }
  },

  /* Paramètres, synchro & sauvegarde */
  'save-settings': () => {
    const slots = S.slots.map((s, i) => ({
      id: s.id,
      time: document.getElementById(`st-time-${i}`)?.value || s.time,
      label: document.getElementById(`st-label-${i}`)?.value.trim() || s.label
    }));
    const excl = parseCsvList(document.getElementById('set-excl')?.value || '');
    const white = parseCsvList(document.getElementById('set-white')?.value || '');
    commit((draft) => {
      draft.slots = slots;
      draft.diet = { excl, white };
    }, 'Paramètres enregistrés', true);
    document.getElementById('dlg')?.close();
  },
  'save-cloud': () => {
    const token = document.getElementById('set-token')?.value.trim() || '';
    const gistId = document.getElementById('set-gist')?.value.trim() || '';
    if (!token) {
      showToast('Collez d’abord un jeton GitHub');
      return;
    }
    sync.configure({ token, gistId });
    document.getElementById('dlg')?.close();
    showToast('Synchronisation lancée');
  },
  'logout-cloud': () => {
    sync.disconnect();
    document.getElementById('dlg')?.close();
    showToast('Appareil déconnecté (données conservées en local)');
  },
  'export-json': () => {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'daily-cuisine.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  'copy-json': () => copyText(JSON.stringify(S, null, 2), 'JSON copié'),
  'new-week': () => {
    const snap = buildWeekSnapshot(S, resolveMeal);
    commit((draft) => {
      upsertWeekSnapshot(draft, snap);
      Object.values(draft.meals).forEach((m) => {
        m.status = 'todo';
        m.datePrep = null;
      });
      draft.prepSessions.forEach((p) => p.steps.forEach((s) => { s.done = false; }));
    }, `Semaine ${snap.weekId} archivée et statuts remis à zéro`, true);
    document.getElementById('dlg')?.close();
  },
  'copy-tv-link': () => {
    const url = `${location.origin}${location.pathname}?mode=tv`;
    copyText(url, 'Lien TV copié');
  },
  'reset-all': async () => {
    const def = await fetchDefaults();
    commit((draft) => {
      Object.keys(draft).forEach((k) => delete draft[k]);
      Object.assign(draft, def);
    }, 'Données par défaut restaurées', true);
    document.getElementById('dlg')?.close();
  }
};

/* ---------- Événements globaux ---------- */

document.addEventListener('click', (e) => {
  const actEl = e.target.closest('[data-act]');
  if (!actEl) return;
  const act = actEl.dataset.act;
  if (act === 'cycle-status' || (act === 'cook-meal' && actEl.closest('.meal-card-head'))) {
    e.stopPropagation();
  }
  if (actEl.tagName === 'INPUT' && actEl.type === 'checkbox') return;
  if (actions[act]) actions[act](actEl);
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset?.act === 'cook-check') {
    cook.toggleMiseEnPlace(Number(t.dataset.idx), t.checked);
    return;
  }
  if (t.dataset?.act && actions[t.dataset.act] && t.type === 'checkbox') {
    actions[t.dataset.act](t);
    return;
  }
  if (t.id === 'mf-recipe') {
    const freeBlock = document.getElementById('mf-free-block');
    if (freeBlock) freeBlock.hidden = Boolean(t.value);
    const rec = t.value ? S.recipes[t.value] : null;
    if (rec) {
      const storageEl = document.getElementById('mf-storage');
      if (storageEl) storageEl.value = rec.storage;
    }
    updateMealPanelAlert(S);
    return;
  }
  if (t.id === 'set-file' && t.files?.[0]) {
    t.files[0].text().then((raw) => {
      try {
        const next = migrateLegacyState(JSON.parse(raw), S);
        undoStack.push(S);
        S = next;
        S.updatedAt = new Date().toISOString();
        saveLocalState(S);
        render();
        sync.schedulePush();
        document.getElementById('dlg')?.close();
        showToast('Sauvegarde importée', true);
      } catch (err) {
        showToast(`Import impossible : ${err.message}`);
      }
    });
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'recipe-search') {
    recipeFilters.query = t.value;
    const grid = document.getElementById('recipes-grid');
    if (grid) grid.innerHTML = renderRecipeCards(S, recipeFilters, armedDeleteId);
    return;
  }
  if (t.id === 'mf-title' || t.id === 'mf-ings') {
    updateMealPanelAlert(S);
    return;
  }
  if (t.id === 'rf-title' || t.id === 'rf-ings') {
    updateRecipeDialogAlert(S);
    return;
  }
  if (['rf-kcal', 'rf-p', 'rf-c', 'rf-f'].includes(t.id)) {
    updateRecipeMacroCheck();
    return;
  }
  if (t.dataset?.log && t.dataset?.date) {
    const dateKey = t.dataset.date;
    const field = t.dataset.log;
    const val = t.value === '' ? null : Number(t.value);
    const log = ensureDailyLog(S, dateKey);
    log[field] = val !== null && Number.isFinite(val) ? val : null;
    log.updatedAt = new Date().toISOString();
    S.updatedAt = log.updatedAt;
    saveLocalState(S);
    clearTimeout(logSaveTimer);
    logSaveTimer = setTimeout(() => sync.schedulePush(), 800);
    return;
  }
  if (t.dataset?.prof) {
    const key = t.dataset.prof;
    const val = ['age', 'heightCm', 'weightKg', 'pal', 'goal'].includes(key) ? Number(t.value) : t.value;
    S.profile[key] = val;
    if (key === 'sex') {
      const wrap = document.getElementById('prof-cycle-wrap');
      if (wrap) wrap.hidden = val !== 'f';
    }
    const res = document.getElementById('profile-results');
    if (res) res.innerHTML = renderProfileResults(S.profile);
    S.updatedAt = new Date().toISOString();
    saveLocalState(S);
    clearTimeout(profileSaveTimer);
    profileSaveTimer = setTimeout(() => sync.schedulePush(), 800);
  }
});

/* Drag & Drop dans la grille Semaine */
document.addEventListener('dragstart', (e) => {
  const td = e.target.closest?.('td[data-k]');
  if (td) e.dataTransfer.setData('text/plain', td.dataset.k);
});
document.addEventListener('dragover', (e) => {
  const td = e.target.closest?.('td[data-k]');
  if (td) {
    e.preventDefault();
    td.classList.add('drag-over');
  }
});
document.addEventListener('dragleave', (e) => {
  e.target.closest?.('td[data-k]')?.classList.remove('drag-over');
});
document.addEventListener('drop', (e) => {
  const td = e.target.closest?.('td[data-k]');
  if (!td) return;
  td.classList.remove('drag-over');
  const from = e.dataTransfer.getData('text/plain');
  const to = td.dataset.k;
  if (!from || from === to) return;
  e.preventDefault();
  commit((draft) => {
    const a = draft.meals[from];
    const b = draft.meals[to];
    if (b) draft.meals[from] = b;
    else delete draft.meals[from];
    if (a) draft.meals[to] = a;
    else delete draft.meals[to];
  }, 'Repas déplacé', true);
});

/* Raccourcis clavier */
document.addEventListener('keydown', (e) => {
  if (cook.isOpen()) {
    if (e.key === 'ArrowLeft') cook.stepBy(-1);
    else if (e.key === 'ArrowRight') cook.stepBy(1);
    else if (e.key === 'Escape') cook.close();
    return;
  }

  const typing = /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '');
  if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey) && !typing) {
    e.preventDefault();
    doUndo();
    return;
  }
  if (e.key === 'Escape') {
    if (document.getElementById('dlg')?.open) return;
    if (editingKey) {
      editingKey = null;
      closeMealPanel();
      return;
    }
    if (shopMode) {
      shopMode = false;
      wakeLock.release('shop');
      render();
      return;
    }
    if (view === 'tv') setView(prevView);
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || document.getElementById('dlg')?.open) return;

  const k = e.key.toLowerCase();
  if (k === 'j') setView('day');
  else if (k === 'w') setView('week');
  else if (k === 'r') setView('recipes');
  else if (k === 'c') setView('shop');
  else if (k === 'p') setView('profile');
  else if (k === 't') setView(view === 'tv' ? prevView : 'tv');
  else if (e.key === 'ArrowRight' && view === 'day') { selectedDay = (selectedDay + 1) % 7; render(); }
  else if (e.key === 'ArrowLeft' && view === 'day') { selectedDay = (selectedDay + 6) % 7; render(); }
  else if (e.key === 'Enter' && e.target?.dataset?.act === 'edit-meal') {
    editingKey = e.target.dataset.k;
    openMealPanel(S, editingKey);
  }
});

addEventListener('online', () => sync.syncNow());
addEventListener('focus', () => sync.syncNow());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    wakeLock.refresh();
    sync.syncNow();
  }
});

/* ---------- Bootstrap ---------- */

(async function init() {
  const savedTheme = lsGet(THEME_KEY, null);
  const initialTheme = savedTheme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  setTheme(initialTheme);

  cook.bindSwipe();

  S = loadLocalState() || (await fetchDefaults());
  saveLocalState(S);

  const wide = matchMedia('(min-width: 900px)').matches;
  prevView = wide ? 'week' : 'day';
  view = new URLSearchParams(location.search).get('mode') === 'tv' ? 'tv' : 'day';
  if (view === 'tv') {
    wakeLock.acquire('tv');
    sync.setTvMode(true);
  }

  render();
  if (sync.getConfig().token) {
    syncStatusText = 'Synchro configurée';
    paintSync();
    sync.restartPolling();
    sync.syncNow();
  }

  setInterval(() => {
    if (view === 'tv') updateTvClock();
    if (new Date().getSeconds() === 0 && (view === 'tv' || view === 'day')) {
      render();
    }
  }, 1000);

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
})();
