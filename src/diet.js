import { DEFAULT_SUBSTITUTIONS } from './constants.js';
import { escapeRegex, norm } from './utils.js';

/**
 * Détecte les termes exclus présents dans un texte libre après avoir masqué
 * les exceptions de la liste blanche (triées de la plus longue à la plus courte).
 */
export function findExcludedHits(text, diet) {
  const excl = Array.isArray(diet?.excl) ? diet.excl : [];
  const white = Array.isArray(diet?.white) ? diet.white : [];
  if (!text || !excl.length) return [];

  let cleaned = ' ' + norm(text).replace(/['’]/g, "'") + ' ';

  const sortedWhite = [...white]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  for (const w of sortedWhite) {
    const nw = norm(w).replace(/['’]/g, "'");
    if (!nw) continue;
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegex(nw)}(s|x)?(?=$|[^a-z0-9])`, 'g');
    cleaned = cleaned.replace(re, '$1 ');
  }

  const hits = [];
  for (const e of excl) {
    const ne = norm(e).replace(/['’]/g, "'");
    if (!ne) continue;
    const re = new RegExp(`[^a-z0-9]${escapeRegex(ne)}(s|x)?(?=$|[^a-z0-9])`);
    if (re.test(cleaned)) hits.push(e);
  }
  return hits;
}

export function checkRecipeAllergens(recipe, diet) {
  if (!recipe) return [];
  const ingText = (recipe.ingredients || [])
    .map((i) => (typeof i === 'string' ? i : i?.name || ''))
    .join('\n');
  return findExcludedHits(`${recipe.title || ''}\n${ingText}`, diet);
}

/**
 * Renvoie les alertes d'affichage (allergène, conservation frigo > 3 j, congélo)
 * pour un repas résolu.
 */
export function getMealWarnings(mealResolved, diet, nowMs = Date.now()) {
  if (!mealResolved) return [];
  const warnings = [];
  const ingText = (mealResolved.ingredients || [])
    .map((i) => (typeof i === 'string' ? i : i?.name || ''))
    .join('\n');
  const hits = findExcludedHits(`${mealResolved.title || ''}\n${ingText}`, diet);
  if (hits.length) {
    warnings.push({ type: 'err', text: `⚠ Exclu : ${hits.join(', ')}` });
  }
  if (
    mealResolved.storage === 'frigo' &&
    mealResolved.datePrep &&
    mealResolved.status !== 'eaten' &&
    mealResolved.status !== 'skipped'
  ) {
    const ageDays = (nowMs - new Date(mealResolved.datePrep).getTime()) / 864e5;
    if (Number.isFinite(ageDays) && ageDays > 3) {
      warnings.push({ type: 'warn', text: '⚠ +3 j au frigo' });
    }
  }
  if (mealResolved.storage === 'congelo' && mealResolved.status !== 'eaten' && mealResolved.status !== 'skipped') {
    warnings.push({ type: 'info', text: 'Sortir la veille' });
  }
  return warnings;
}

function replaceTermsPreservingWhite(text, diet, substitutions) {
  const hits = findExcludedHits(text, diet);
  if (!hits.length) return { text, applied: [] };

  let out = String(text ?? '');
  const white = Array.isArray(diet?.white) ? [...diet.white].filter(Boolean).sort((a, b) => b.length - a.length) : [];
  const shields = [];

  for (const w of white) {
    const pattern = new RegExp(`(^|[^\\p{L}0-9])(${escapeRegex(w)}(?:s|x)?)(?=$|[^\\p{L}0-9])`, 'giu');
    out = out.replace(pattern, (full, prefix, matched) => {
      // Handle normalized accents separately if exact regex didn't catch curly apostrophes
      const key = `__DCW${shields.length}__`;
      shields.push([key, matched]);
      return `${prefix}${key}`;
    });
  }

  // Also shield apostrophe variants (straight vs curly)
  out = out.replace(/(__DCW\d+__)/g, '$1');
  const normSubMap = new Map(
    Object.entries(substitutions || {}).map(([k, v]) => [norm(k), v])
  );
  const applied = [];

  for (const term of [...hits].sort((a, b) => b.length - a.length)) {
    const nt = norm(term);
    const replacement = normSubMap.get(nt);
    if (!replacement) continue;

    // Build accent-insensitive regex over original text (handles é/e, è/e, etc.)
    const accentCharMap = {
      a: '[aàâä]', e: '[eéèêë]', i: '[iîï]', o: '[oôö]', u: '[uùûü]', c: '[cç]', n: '[nñ]'
    };
    const fuzzy = [...nt]
      .map((ch) => accentCharMap[ch] || escapeRegex(ch))
      .join('');
    const re = new RegExp(`(^|[^\\p{L}0-9])(${fuzzy}(?:s|x)?)(?=$|[^\\p{L}0-9])`, 'giu');
    let replacedHere = false;
    out = out.replace(re, (full, prefix, matched) => {
      replacedHere = true;
      const isCap = matched[0] === matched[0].toUpperCase() && matched[0] !== matched[0].toLowerCase();
      const rep = isCap ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
      return `${prefix}${rep}`;
    });
    if (replacedHere) applied.push({ from: term, to: replacement });
  }

  for (const [key, orig] of shields) {
    out = out.replaceAll(key, orig);
  }
  if (applied.length) {
    out = out.replace(/(^|[^\p{L}0-9])([lL])[ea]\s+(huile\b)/gu, "$1$2'$3");
  }
  return { text: out, applied };
}

/**
 * Adapte automatiquement une recette au garde-fou alimentaire sans toucher
 * aux ingrédients validés par la liste blanche.
 */
export function adaptRecipeToDiet(recipe, diet, substitutions = DEFAULT_SUBSTITUTIONS) {
  if (!recipe || typeof recipe !== 'object') {
    return { recipe, replacements: [] };
  }
  const replacementMap = new Map();
  const record = (items) => {
    for (const r of items) {
      replacementMap.set(`${norm(r.from)}=>${norm(r.to)}`, r);
    }
  };

  const titleRes = replaceTermsPreservingWhite(recipe.title || '', diet, substitutions);
  record(titleRes.applied);

  const nameRemap = new Map();
  const ingredients = (recipe.ingredients || []).map((ing) => {
    if (!ing || typeof ing !== 'object') return ing;
    const res = replaceTermsPreservingWhite(ing.name || '', diet, substitutions);
    record(res.applied);
    if (res.text !== ing.name) {
      nameRemap.set(norm(ing.name), res.text);
    }
    return { ...ing, name: res.text };
  });

  const steps = (recipe.steps || []).map((st) => {
    if (!st || typeof st !== 'object') return st;
    const textRes = replaceTermsPreservingWhite(st.text || '', diet, substitutions);
    record(textRes.applied);
    const stepIngs = (st.ingredients || []).map((ref) => {
      const remapped = nameRemap.get(norm(ref));
      if (remapped) return remapped;
      const r2 = replaceTermsPreservingWhite(ref, diet, substitutions);
      record(r2.applied);
      return r2.text;
    });
    return { ...st, text: textRes.text, ingredients: stepIngs };
  });

  return {
    recipe: {
      ...recipe,
      title: titleRes.text,
      ingredients,
      steps
    },
    replacements: [...replacementMap.values()]
  };
}
