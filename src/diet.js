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
