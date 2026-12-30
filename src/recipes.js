import { VALID_STORAGES } from './constants.js';
import { norm, slugify, uid } from './utils.js';

const FIXED_UNITS = ['g', 'kg', 'ml', 'cl', 'l', 'c. à c.', 'c. à s.', 'c. à café', 'c. à soupe', 'pincée'];

/**
 * Parse une ligne texte d'ingrédient (format Daily) vers un objet structuré :
 * "150 g poulet (dés)" -> { name: "poulet (dés)", q: 150, u: "g" }
 * "1/2 avocat"         -> { name: "avocat", q: 0.5, u: "" }
 * "1–2 œufs"           -> { name: "œufs", q: 2, u: "" }
 * "porc (2 tranches)"  -> { name: "porc", q: 2, u: "tranche" }
 */
export function parseIngredientLine(line) {
  const full = String(line ?? '').trim();
  if (!full) return null;

  let group = '';
  let raw = full;
  if (full.includes('|')) {
    const [left, ...rest] = full.split('|');
    raw = left.trim();
    group = rest.join('|').trim();
  }
  if (!raw) return null;

  const parseNum = (v) => {
    const clean = String(v).replace(',', '.');
    if (clean.includes('/')) {
      const [a, b] = clean.split('/');
      const num = parseFloat(a) / parseFloat(b);
      return Number.isFinite(num) ? num : 0;
    }
    const num = parseFloat(clean);
    return Number.isFinite(num) ? num : 0;
  };

  let q = null;
  let u = '';
  let name = raw;
  let m;

  if ((m = raw.match(/^(\d+(?:[.,]\d+)?\/\d+|\d+(?:[.,]\d+)?)(?:\s*[–-]\s*(\d+(?:[.,]\d+)?))?\s*(kg|g|ml|cl|l|c\.\s*à\s*(?:café|soupe|[sc]\.)|tranches?|boîtes?|boites?|sachets?|pincées?|pincees?)?\s+(.+)$/i))) {
    q = parseNum(m[2] || m[1]);
    u = (m[3] || '').trim().toLowerCase().replace(/\s+/g, ' ');
    name = m[4].replace(/^(de |d'|d’)/i, '');
  } else if ((m = raw.match(/^(.*?)\s*\((\d+(?:[.,]\d+)?)\s*([^\d)]+?)\)\s*$/))) {
    name = m[1];
    q = parseNum(m[2]);
    u = m[3].trim().toLowerCase();
  }

  if (u === 'c. à café') u = 'c. à c.';
  else if (u === 'c. à soupe') u = 'c. à s.';
  else if (u && !FIXED_UNITS.includes(u) && u.endsWith('s')) u = u.slice(0, -1);

  return {
    name: name.trim(),
    q,
    u,
    ...(group ? { group } : {})
  };
}

export function normalizeIngredient(item) {
  if (typeof item === 'string') {
    const parsed = parseIngredientLine(item);
    if (!parsed || !parsed.name) return null;
    return { name: parsed.name, q: parsed.q, u: parsed.u || '', group: parsed.group || '' };
  }
  if (!item || typeof item !== 'object') return null;
  const name = String(item.name ?? item.nom ?? '').trim();
  if (!name) return null;
  const rawQ = item.q ?? item.qty;
  const q = rawQ === null || rawQ === undefined || rawQ === '' ? null : Number(rawQ);
  const u = String(item.u ?? item.unit ?? '').trim();
  const group = String(item.group ?? item.rayon ?? '').trim();
  return {
    name,
    q: q !== null && Number.isFinite(q) && q >= 0 ? q : null,
    u,
    group
  };
}

export function formatIngredientLine(ing) {
  if (typeof ing === 'string') return ing;
  if (!ing) return '';
  if (ing.q === null || ing.q === undefined) return ing.name;
  const qStr = formatNumberFr(ing.q);
  return `${qStr}${ing.u ? ' ' + ing.u : ''} ${ing.name}`.trim();
}

export function formatIngredientLineWithGroup(ing) {
  const base = formatIngredientLine(ing);
  if (!base) return '';
  return ing && ing.group ? `${base} | ${ing.group}` : base;
}

const MATCH_STOPWORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'ou', 'au', 'aux', 'et', 'en', 'd', 'l', 'un', 'une', 'sans', 'nature', 'mure', 'mûre', 'rapees', 'râpées', 'surgele', 'surgelé', 'surgelees', 'des']);

/**
 * Conserve les ingrédients déjà liés à une étape (si toujours présents) et
 * auto-détecte ceux mentionnés dans le texte de l'étape.
 */
export function matchStepIngredients(stepText, ingredients, existingStepIngredients = []) {
  const validByNorm = new Map();
  for (const ing of ingredients || []) {
    if (ing?.name) validByNorm.set(norm(ing.name).trim(), ing.name);
  }
  const chosen = [];
  const chosenNorm = new Set();

  for (const ref of existingStepIngredients || []) {
    const key = norm(ref).trim();
    const canonical = validByNorm.get(key);
    if (canonical && !chosenNorm.has(key)) {
      chosen.push(canonical);
      chosenNorm.add(key);
    }
  }

  const hay = norm(stepText || '').replace(/[^a-z0-9œ]+/g, ' ');
  for (const [key, canonical] of validByNorm.entries()) {
    if (chosenNorm.has(key)) continue;
    const cleanName = key.replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9œ]+/g, ' ').trim();
    if (!cleanName) continue;
    if (hay.includes(cleanName)) {
      chosen.push(canonical);
      chosenNorm.add(key);
      continue;
    }
    const tokens = cleanName.split(' ').filter((w) => w.length >= 4 && !MATCH_STOPWORDS.has(w));
    const head = tokens[0];
    if (head) {
      const stem = head.endsWith('s') ? head.slice(0, -1) : head;
      if (stem.length >= 4 && new RegExp(`(^| )${stem}s?( |$)`).test(hay)) {
        chosen.push(canonical);
        chosenNorm.add(key);
      }
    }
  }

  return chosen;
}

export function formatNumberFr(v) {
  if (!Number.isFinite(v)) return '';
  return v.toLocaleString('fr-FR', { maximumFractionDigits: v >= 10 ? 0 : 2 });
}

export function scaleQuantity(ing, targetPortions, basePortions) {
  if (!ing || ing.q === null || ing.q === undefined) return null;
  const base = Number(basePortions) || 1;
  const target = Number(targetPortions) || 1;
  return (ing.q * target) / base;
}

export function formatScaledQuantity(ing, targetPortions, basePortions) {
  const val = scaleQuantity(ing, targetPortions, basePortions);
  if (val === null) return '';
  return `${formatNumberFr(val)}${ing.u ? ' ' + ing.u : ''}`;
}

/**
 * Détecte « 6 min », « 1 heure », « 30 secondes », « 1,5 min » et renvoie des secondes.
 */
export function extractDurations(text) {
  const str = String(text ?? '');
  const re = /(\d+(?:[.,]\d+)?)\s*(heures?|h|minutes?|min|secondes?|sec|s)(?![a-zà-ÿ])/gi;
  const unitFactor = { h: 3600, m: 60, s: 1 };
  const results = [];
  for (const m of str.matchAll(re)) {
    const val = parseFloat(m[1].replace(',', '.'));
    const mult = unitFactor[m[2][0].toLowerCase()];
    if (Number.isFinite(val) && val > 0 && mult) {
      results.push(Math.round(val * mult));
    }
  }
  return results;
}

export function formatDurationClock(totalSeconds) {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export function sanitizeNutrition(n) {
  if (!n || typeof n !== 'object') return null;
  const kcal = Number(n.kcal);
  const p = Number(n.p);
  const c = Number(n.c);
  const f = Number(n.f);
  if ([kcal, p, c, f].every((v) => !Number.isFinite(v) || v <= 0)) return null;
  return {
    kcal: Math.max(0, Math.round(Number.isFinite(kcal) ? kcal : 0)),
    p: Math.max(0, Math.round((Number.isFinite(p) ? p : 0) * 10) / 10),
    c: Math.max(0, Math.round((Number.isFinite(c) ? c : 0) * 10) / 10),
    f: Math.max(0, Math.round((Number.isFinite(f) ? f : 0) * 10) / 10)
  };
}

/**
 * Valide une recette au schéma unifié (retourne la recette normalisée ou lève une Error).
 */
export function validateRecipe(raw) {
  const fail = (msg) => { throw new Error(msg); };
  if (!raw || typeof raw !== 'object') fail('Recette invalide.');

  const title = String(raw.title ?? raw.titre ?? '').trim();
  if (!title) fail('« title » manquant.');

  const portions = Number(raw.portions ?? 1);
  if (!Number.isFinite(portions) || portions < 1) {
    fail('« portions » doit être un nombre supérieur ou égal à 1.');
  }

  const prepMin = Number(raw.prepMin ?? raw.preparation ?? raw.prepTimeMin ?? 0);
  const cookMin = Number(raw.cookMin ?? raw.cuisson ?? 0);
  if (!Number.isFinite(prepMin) || prepMin < 0 || !Number.isFinite(cookMin) || cookMin < 0) {
    fail('« prepMin » et « cookMin » doivent être des nombres positifs ou nuls.');
  }

  const storage = VALID_STORAGES.includes(raw.storage) ? raw.storage : 'minute';

  const rawIngs = Array.isArray(raw.ingredients) ? raw.ingredients : [];
  if (!rawIngs.length) fail('Ajoutez au moins un ingrédient.');
  const ingredients = rawIngs.map((item, idx) => {
    const ing = normalizeIngredient(item);
    if (!ing) fail(`Ingrédient #${idx + 1} invalide.`);
    if (ing.q !== null && (!Number.isFinite(ing.q) || ing.q < 0)) {
      fail(`Quantité invalide pour « ${ing.name} ».`);
    }
    return ing;
  });

  const ingNamesNorm = new Set(ingredients.map((i) => norm(i.name).trim()));

  const rawSteps = Array.isArray(raw.steps ?? raw.etapes) ? (raw.steps ?? raw.etapes) : [];
  if (!rawSteps.length) fail('Ajoutez au moins une étape.');
  const steps = rawSteps.map((step, idx) => {
    const text = typeof step === 'string' ? step.trim() : String(step?.text ?? step?.texte ?? '').trim();
    if (!text) fail(`Étape ${idx + 1} : « text » manquant.`);
    const stepIngs = Array.isArray(step?.ingredients) ? step.ingredients.map((x) => String(x).trim()).filter(Boolean) : [];
    for (const ref of stepIngs) {
      if (!ingNamesNorm.has(norm(ref).trim())) {
        fail(`Étape ${idx + 1} : ingrédient inconnu « ${ref} ».`);
      }
    }
    return { text, ingredients: stepIngs };
  });

  return {
    id: String(raw.id || slugify(title)),
    title,
    portions,
    prepMin: Math.round(prepMin),
    cookMin: Math.round(cookMin),
    storage,
    ingredients,
    steps,
    prepNote: String(raw.prepNote ?? '').trim(),
    nutritionPerPortion: sanitizeNutrition(raw.nutritionPerPortion ?? raw.nutrition),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString()
  };
}

/**
 * Convertit une recette du format legacy CookLive (`titre`, `preparation`, `cuisson`, `etapes`).
 */
export function convertLegacyCookLiveRecipe(raw) {
  return validateRecipe({
    id: raw.id,
    title: raw.titre ?? raw.title,
    portions: raw.portions ?? 1,
    prepMin: raw.preparation ?? raw.prepMin ?? 0,
    cookMin: raw.cuisson ?? raw.cookMin ?? 0,
    storage: raw.storage || 'minute',
    ingredients: (raw.ingredients || []).map((i) => ({
      name: i.nom ?? i.name,
      q: i.q,
      u: i.u || '',
      group: i.group || ''
    })),
    steps: (raw.etapes || raw.steps || []).map((e) => ({
      text: e.texte ?? e.text,
      ingredients: e.ingredients || []
    })),
    prepNote: raw.prepNote || '',
    nutritionPerPortion: raw.nutritionPerPortion || null,
    updatedAt: raw.updatedAt || new Date().toISOString()
  });
}

/**
 * Convertit un repas legacy Daily (sans étapes structurées) en recette unifiée valide.
 */
export function convertLegacyDailyMeal(raw) {
  const title = String(raw?.title ?? '').trim();
  if (!title) throw new Error('Titre de repas manquant.');
  const ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : [])
    .map(normalizeIngredient)
    .filter(Boolean);
  if (!ingredients.length) throw new Error(`Aucun ingrédient pour « ${title} ».`);
  const prepNote = String(raw.prepNote ?? '').trim();
  const steps = prepNote
    ? [{ text: prepNote, ingredients: [] }]
    : [{ text: `Préparer et assembler : ${title}.`, ingredients: [] }];

  return validateRecipe({
    id: raw.id || slugify(title) + '-' + uid().slice(0, 4),
    title,
    portions: Number(raw.portions) || 1,
    prepMin: Number(raw.prepTimeMin ?? raw.prepMin) || 0,
    cookMin: Number(raw.cookMin) || 0,
    storage: VALID_STORAGES.includes(raw.storage) ? raw.storage : 'minute',
    ingredients,
    steps,
    prepNote,
    nutritionPerPortion: raw.nutritionPerPortion || raw.nutrition || null,
    updatedAt: raw.updatedAt || new Date().toISOString()
  });
}

/**
 * Résout une case du planning (`state.meals[key]`) en fusionnant la recette liée
 * (avec scaling de portions et macros) et les éventuelles surcharges du créneau.
 */
export function resolveMeal(state, key) {
  const entry = state?.meals?.[key];
  if (!entry) return null;

  const recipe = entry.recipeId ? state.recipes?.[entry.recipeId] : null;
  const portions = Number(entry.portions) > 0 ? Number(entry.portions) : 1;

  if (recipe) {
    const basePortions = Number(recipe.portions) > 0 ? Number(recipe.portions) : 1;
    const ratio = portions / basePortions;
    const ingredients = (recipe.ingredients || []).map((ing) => ({
      name: ing.name,
      q: ing.q === null || ing.q === undefined ? null : ing.q * ratio,
      u: ing.u || '',
      group: ing.group || ''
    }));

    const baseN = entry.nutrition || recipe.nutritionPerPortion;
    const nutrition = baseN
      ? entry.nutrition
        ? sanitizeNutrition(entry.nutrition)
        : sanitizeNutrition({
            kcal: (Number(baseN.kcal) || 0) * portions,
            p: (Number(baseN.p) || 0) * portions,
            c: (Number(baseN.c) || 0) * portions,
            f: (Number(baseN.f) || 0) * portions
          })
      : null;

    return {
      key,
      id: entry.id || key,
      recipeId: recipe.id,
      recipe,
      title: entry.title || recipe.title,
      portions,
      ingredients,
      prepNote: entry.prepNote ?? recipe.prepNote ?? '',
      storage: entry.storage || recipe.storage || 'minute',
      status: entry.status || 'todo',
      prepTimeMin: Number(entry.prepTimeMin ?? (recipe.prepMin + recipe.cookMin)) || 0,
      datePrep: entry.datePrep || null,
      nutrition
    };
  }

  // Repas libre (non rattaché à une recette de la bibliothèque)
  const ingredients = (Array.isArray(entry.ingredients) ? entry.ingredients : [])
    .map(normalizeIngredient)
    .filter(Boolean);
  return {
    key,
    id: entry.id || key,
    recipeId: null,
    recipe: null,
    title: entry.title || 'Repas libre',
    portions,
    ingredients,
    prepNote: entry.prepNote || '',
    storage: entry.storage || 'minute',
    status: entry.status || 'todo',
    prepTimeMin: Number(entry.prepTimeMin) || 0,
    datePrep: entry.datePrep || null,
    nutrition: sanitizeNutrition(entry.nutrition)
  };
}
