import {
  DAYS,
  DEFAULT_EXCL,
  DEFAULT_PANTRY,
  DEFAULT_PROFILE,
  DEFAULT_SLOTS,
  DEFAULT_WHITE,
  SCHEMA_VERSION,
  SHOP_GROUPS,
  STORAGE_KEY,
  VALID_STORAGES
} from './constants.js';
import { checkRecipeAllergens } from './diet.js';
import {
  convertLegacyCookLiveRecipe,
  convertLegacyDailyMeal,
  normalizeIngredient,
  sanitizeNutrition,
  validateRecipe
} from './recipes.js';
import { clone, lsGet, lsSet, norm, slugify, uid } from './utils.js';

export function createEmptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: '1970-01-01T00:00:00.000Z',
    profile: clone(DEFAULT_PROFILE),
    diet: {
      excl: [...DEFAULT_EXCL],
      white: [...DEFAULT_WHITE]
    },
    slots: clone(DEFAULT_SLOTS),
    recipes: {},
    deletedRecipes: [],
    meals: {},
    prepSessions: [],
    shopping: [],
    deletedShopping: [],
    dailyLogs: {},
    weekHistory: [],
    pantry: [...DEFAULT_PANTRY],
    shopGroupOrder: [...SHOP_GROUPS]
  };
}

export function normalizeState(raw) {
  const base = createEmptyState();
  if (!raw || typeof raw !== 'object') return base;

  base.schemaVersion = SCHEMA_VERSION;
  base.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt;
  if (raw.profile && typeof raw.profile === 'object') {
    base.profile = { ...base.profile, ...raw.profile };
  }
  if (raw.diet && typeof raw.diet === 'object') {
    base.diet = {
      excl: Array.isArray(raw.diet.excl) ? raw.diet.excl.map(String) : [...DEFAULT_EXCL],
      white: Array.isArray(raw.diet.white) ? raw.diet.white.map(String) : [...DEFAULT_WHITE]
    };
  }
  if (Array.isArray(raw.slots) && raw.slots.length) {
    base.slots = raw.slots.map((s, idx) => ({
      id: String(s.id || slugify(s.label || `slot-${idx}`)),
      time: String(s.time || '12:00'),
      label: String(s.label || `Créneau ${idx + 1}`)
    }));
  }
  if (raw.recipes && typeof raw.recipes === 'object' && !Array.isArray(raw.recipes)) {
    for (const [id, r] of Object.entries(raw.recipes)) {
      try {
        const clean = validateRecipe({ ...r, id: r.id || id });
        base.recipes[clean.id] = clean;
      } catch {
        // Ignore invalid persisted entries safely
      }
    }
  }
  base.deletedRecipes = Array.isArray(raw.deletedRecipes)
    ? [...new Set(raw.deletedRecipes.map(String))]
    : [];
  if (raw.meals && typeof raw.meals === 'object') {
    base.meals = clone(raw.meals);
  }
  if (Array.isArray(raw.prepSessions)) {
    base.prepSessions = clone(raw.prepSessions);
  }
  if (Array.isArray(raw.shopping)) {
    base.shopping = raw.shopping.map((i) => ({
      id: String(i.id || uid()),
      group: String(i.group || 'Depuis le planning'),
      name: String(i.name || '').trim(),
      qty: String(i.qty || ''),
      done: Boolean(i.done),
      auto: Boolean(i.auto),
      ...(i.createdByGen ? { createdByGen: true } : {}),
      ...(i.key ? { key: String(i.key) } : {}),
      updatedAt: typeof i.updatedAt === 'string' ? i.updatedAt : base.updatedAt
    })).filter((i) => i.name);
  }
  base.deletedShopping = Array.isArray(raw.deletedShopping)
    ? [...new Set(raw.deletedShopping.map(String))]
    : [];

  if (raw.dailyLogs && typeof raw.dailyLogs === 'object' && !Array.isArray(raw.dailyLogs)) {
    for (const [dateKey, entry] of Object.entries(raw.dailyLogs)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !entry || typeof entry !== 'object') continue;
      base.dailyLogs[dateKey] = {
        date: dateKey,
        weightKg: Number.isFinite(Number(entry.weightKg)) && entry.weightKg !== '' && entry.weightKg !== null ? Number(entry.weightKg) : null,
        sleepHours: Number.isFinite(Number(entry.sleepHours)) && entry.sleepHours !== '' && entry.sleepHours !== null ? Number(entry.sleepHours) : null,
        energy: Number.isFinite(Number(entry.energy)) && entry.energy !== '' && entry.energy !== null ? Number(entry.energy) : null,
        waterMl: Math.max(0, Math.round(Number(entry.waterMl) || 0)),
        extras: Array.isArray(entry.extras)
          ? entry.extras
              .filter((x) => x && typeof x === 'object' && String(x.label || '').trim())
              .map((x) => ({
                id: String(x.id || uid()),
                label: String(x.label).trim(),
                kcal: Math.max(0, Math.round(Number(x.kcal) || 0)),
                p: Math.max(0, Math.round((Number(x.p) || 0) * 10) / 10),
                c: Math.max(0, Math.round((Number(x.c) || 0) * 10) / 10),
                f: Math.max(0, Math.round((Number(x.f) || 0) * 10) / 10)
              }))
          : [],
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : base.updatedAt
      };
    }
  }

  if (Array.isArray(raw.weekHistory)) {
    base.weekHistory = raw.weekHistory
      .filter((w) => w && typeof w === 'object' && w.weekId)
      .map((w) => ({
        weekId: String(w.weekId),
        archivedAt: typeof w.archivedAt === 'string' ? w.archivedAt : base.updatedAt,
        avgKcal: Number(w.avgKcal) || 0,
        avgP: Number(w.avgP) || 0,
        avgC: Number(w.avgC) || 0,
        avgF: Number(w.avgF) || 0,
        targetKcal: Number(w.targetKcal) || 0,
        mealsTotal: Number(w.mealsTotal) || 0,
        mealsEaten: Number(w.mealsEaten) || 0,
        mealsPrepped: Number(w.mealsPrepped) || 0,
        adherencePct: Number(w.adherencePct) || 0,
        avgWeightKg: w.avgWeightKg !== null && w.avgWeightKg !== undefined && w.avgWeightKg !== '' && Number.isFinite(Number(w.avgWeightKg)) ? Number(w.avgWeightKg) : null,
        avgSleepHours: w.avgSleepHours !== null && w.avgSleepHours !== undefined && w.avgSleepHours !== '' && Number.isFinite(Number(w.avgSleepHours)) ? Number(w.avgSleepHours) : null
      }))
      .sort((a, b) => b.weekId.localeCompare(a.weekId))
      .slice(0, 52);
  }

  if (Array.isArray(raw.pantry)) {
    base.pantry = [...new Set(raw.pantry.map((x) => String(x || '').trim()).filter(Boolean))];
  }

  if (Array.isArray(raw.shopGroupOrder) && raw.shopGroupOrder.length) {
    const clean = [...new Set(raw.shopGroupOrder.map((x) => String(x || '').trim()).filter(Boolean))];
    for (const g of SHOP_GROUPS) {
      if (!clean.includes(g)) clean.push(g);
    }
    base.shopGroupOrder = clean;
  }

  return base;
}

export function loadLocalState() {
  const stored = lsGet(STORAGE_KEY, null);
  if (stored && stored.schemaVersion === SCHEMA_VERSION && Array.isArray(stored.slots)) {
    return normalizeState(stored);
  }
  return null;
}

export function saveLocalState(state) {
  return lsSet(STORAGE_KEY, state);
}

export class UndoStack {
  constructor(limit = 50) {
    this.limit = limit;
    this.stack = [];
  }
  push(state) {
    this.stack.push(JSON.stringify(state));
    if (this.stack.length > this.limit) this.stack.shift();
  }
  pop() {
    const raw = this.stack.pop();
    return raw ? normalizeState(JSON.parse(raw)) : null;
  }
  clear() {
    this.stack = [];
  }
  get size() {
    return this.stack.length;
  }
}

export function dayIndexFromName(value) {
  const key = norm(String(value ?? '')).slice(0, 3);
  return DAYS.findIndex((d) => norm(d).slice(0, 3) === key);
}

export function slotIndexFromValue(value, slots = DEFAULT_SLOTS) {
  const key = norm(String(value ?? '')).trim();
  const byId = slots.findIndex((s) => norm(s.id) === key);
  if (byId >= 0) return byId;
  const byTime = slots.findIndex((s) => s.time === key);
  if (byTime >= 0) return byTime;
  if (/petit/.test(key)) return 0;
  if (/collation|matin/.test(key)) return Math.min(1, slots.length - 1);
  if (/gouter/.test(key)) return Math.min(3, slots.length - 1);
  if (/soir|diner/.test(key)) return slots.length - 1;
  if (/midi|dejeuner/.test(key)) return Math.min(2, slots.length - 1);
  return -1;
}

function stripMarkdownFences(text) {
  return String(text ?? '')
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();
}

/**
 * Importe un payload JSON Gemini ou legacy :
 * - Format unifié : { recipes?, week?, shop? }
 * - Format CookLive : { titre, preparation, cuisson, portions, ingredients, etapes } ou { recettes: [...] }
 * - Format Daily : { meals?, week?, shop? } ou tableau de repas
 */
export function importGeminiPayload(state, rawText, nowIso = new Date().toISOString()) {
  const clean = stripMarkdownFences(rawText);
  const parsed = JSON.parse(clean);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('JSON invalide.');
  }

  const next = clone(state);
  const addedRecipes = [];
  let placedMeals = 0;
  let addedShop = 0;
  let allergenCount = 0;

  const registerRecipe = (recipeObj) => {
    const r = { ...recipeObj, updatedAt: nowIso };
    next.recipes[r.id] = r;
    next.deletedRecipes = next.deletedRecipes.filter((id) => id !== r.id);
    addedRecipes.push(r);
    if (checkRecipeAllergens(r, next.diet).length) allergenCount++;
    return r;
  };

  // Cas 1 : objet unique CookLive
  if (parsed.titre && Array.isArray(parsed.etapes)) {
    registerRecipe(convertLegacyCookLiveRecipe(parsed));
  }
  // Cas 2 : export Gist CookLive { recettes: [...], supprimees?: [...] }
  else if (Array.isArray(parsed.recettes)) {
    for (const r of parsed.recettes) {
      if (r && (r.titre || r.title)) {
        registerRecipe(convertLegacyCookLiveRecipe(r));
      }
    }
    if (Array.isArray(parsed.supprimees)) {
      next.deletedRecipes = [...new Set([...next.deletedRecipes, ...parsed.supprimees.map(String)])];
    }
  }
  // Cas 3 : tableau brut de recettes/repas
  else if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      if (item.titre && Array.isArray(item.etapes)) {
        registerRecipe(convertLegacyCookLiveRecipe(item));
      } else if (item.title && Array.isArray(item.steps)) {
        registerRecipe(validateRecipe(item));
      } else if (item.title && Array.isArray(item.ingredients)) {
        registerRecipe(convertLegacyDailyMeal(item));
      }
    }
  }
  // Cas 4 : objet unifié ou Daily { recipes?, meals?, week?, shop? }
  else {
    if (parsed.title && Array.isArray(parsed.steps)) {
      registerRecipe(validateRecipe(parsed));
    }

    if (Array.isArray(parsed.recipes)) {
      for (const r of parsed.recipes) {
        if (!r || typeof r !== 'object') continue;
        const normalized = r.titre && Array.isArray(r.etapes)
          ? convertLegacyCookLiveRecipe(r)
          : validateRecipe(r);
        registerRecipe(normalized);
      }
    }

    if (Array.isArray(parsed.meals)) {
      for (const m of parsed.meals) {
        if (!m || !m.title || !Array.isArray(m.ingredients)) continue;
        registerRecipe(convertLegacyDailyMeal(m));
      }
    }

    if (Array.isArray(parsed.week)) {
      for (const w of parsed.week) {
        if (!w || typeof w !== 'object') continue;
        const d = typeof w.day === 'number' ? w.day : dayIndexFromName(w.day);
        const s = typeof w.slot === 'number' ? w.slot : slotIndexFromValue(w.slot, next.slots);
        if (d < 0 || d >= 7 || s < 0 || s >= next.slots.length) continue;
        const key = `${d}_${s}`;
        const storage = VALID_STORAGES.includes(w.storage) ? w.storage : 'minute';

        if (w.recipeId && next.recipes[w.recipeId]) {
          next.meals[key] = {
            id: uid(),
            recipeId: w.recipeId,
            portions: Number(w.portions) > 0 ? Number(w.portions) : 1,
            storage,
            status: 'todo',
            datePrep: null
          };
          placedMeals++;
        } else if (w.title && Array.isArray(w.ingredients)) {
          const rec = registerRecipe(convertLegacyDailyMeal(w));
          next.meals[key] = {
            id: uid(),
            recipeId: rec.id,
            portions: Number(w.portions) > 0 ? Number(w.portions) : 1,
            storage: rec.storage,
            status: 'todo',
            datePrep: null
          };
          placedMeals++;
        }
      }
    }

    if (Array.isArray(parsed.shop)) {
      for (const item of parsed.shop) {
        const name = String(item?.name ?? item?.n ?? '').trim();
        if (!name) continue;
        next.shopping.push({
          id: uid(),
          group: String(item.group ?? item.g ?? 'Depuis le planning'),
          name,
          qty: String(item.qty ?? item.q ?? ''),
          done: Boolean(item.done),
          auto: false,
          updatedAt: nowIso
        });
        addedShop++;
      }
    }
  }

  if (!addedRecipes.length && !placedMeals && !addedShop) {
    throw new Error('Aucune recette, case de planning ou article reconnu.');
  }

  next.updatedAt = nowIso;
  return {
    state: next,
    summary: {
      recipes: addedRecipes.length,
      week: placedMeals,
      shop: addedShop,
      allergenWarnings: allergenCount
    }
  };
}

/**
 * Migre un export complet legacy (Daily `planning-repas.json` ou CookLive `mode-cuisine.json`)
 * ou un export unifié Daily Cuisine.
 */
export function migrateLegacyState(raw, currentState = createEmptyState(), nowIso = new Date().toISOString()) {
  if (!raw || typeof raw !== 'object') throw new Error('JSON invalide.');

  if (raw.schemaVersion === SCHEMA_VERSION && raw.recipes && !Array.isArray(raw.recipes)) {
    return normalizeState(raw);
  }

  // Export CookLive
  if (Array.isArray(raw.recettes)) {
    const res = importGeminiPayload(currentState, JSON.stringify(raw), nowIso);
    return res.state;
  }

  // Export Daily (`slots`, `meals`, `templates`, `shop`, `prep`, `settings`)
  if (Array.isArray(raw.slots) && raw.meals && typeof raw.meals === 'object') {
    const next = clone(currentState);
    next.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso;
    next.slots = raw.slots.map((s, idx) => ({
      id: String(s.id || slugify(s.label || `slot-${idx}`)),
      time: String(s.time || '12:00'),
      label: String(s.label || `Créneau ${idx + 1}`)
    }));
    if (raw.settings) {
      next.diet = {
        excl: Array.isArray(raw.settings.excl) ? raw.settings.excl.map(String) : next.diet.excl,
        white: Array.isArray(raw.settings.white) ? raw.settings.white.map(String) : next.diet.white
      };
    }
    const titleToId = new Map();
    if (Array.isArray(raw.templates)) {
      for (const t of raw.templates) {
        if (!t?.title || !Array.isArray(t.ingredients)) continue;
        try {
          const rec = convertLegacyDailyMeal({ ...t, updatedAt: next.updatedAt });
          next.recipes[rec.id] = rec;
          titleToId.set(norm(rec.title), rec.id);
        } catch {
          // ignore malformed legacy template
        }
      }
    }
    next.meals = {};
    for (const [key, m] of Object.entries(raw.meals)) {
      if (!m || !m.title) continue;
      const matchedId = titleToId.get(norm(m.title));
      if (matchedId) {
        next.meals[key] = {
          id: m.id || uid(),
          recipeId: matchedId,
          portions: 1,
          storage: VALID_STORAGES.includes(m.storage) ? m.storage : next.recipes[matchedId].storage,
          status: m.status || 'todo',
          datePrep: m.datePrep || null,
          prepNote: m.prepNote || ''
        };
      } else {
        next.meals[key] = {
          id: m.id || uid(),
          recipeId: null,
          title: m.title,
          portions: 1,
          ingredients: (Array.isArray(m.ingredients) ? m.ingredients : []).map(normalizeIngredient).filter(Boolean),
          prepNote: m.prepNote || '',
          storage: VALID_STORAGES.includes(m.storage) ? m.storage : 'minute',
          status: m.status || 'todo',
          prepTimeMin: Number(m.prepTimeMin) || 0,
          datePrep: m.datePrep || null,
          nutrition: sanitizeNutrition(m.nutrition)
        };
      }
    }
    if (Array.isArray(raw.shop)) {
      next.shopping = raw.shop.map((i) => ({
        id: i.id || uid(),
        group: i.g || i.group || 'Depuis le planning',
        name: i.n || i.name || '',
        qty: i.q || i.qty || '',
        done: Boolean(i.done),
        auto: Boolean(i.auto),
        ...(i.key ? { key: i.key } : {}),
        updatedAt: next.updatedAt
      })).filter((i) => i.name);
    }
    if (Array.isArray(raw.prep)) {
      next.prepSessions = raw.prep.map((p, idx) => ({
        id: p.id || `batch-${idx + 1}`,
        title: p.title || `Batch ${idx + 1}`,
        steps: (p.steps || []).map((s) =>
          typeof s === 'string'
            ? { text: s, done: false }
            : { text: s.t || s.text || '', done: Boolean(s.d ?? s.done) }
        ),
        linkedKeys: Array.isArray(p.linkedKeys) ? p.linkedKeys : []
      }));
    }
    return normalizeState(next);
  }

  throw new Error('Format de sauvegarde non reconnu.');
}
