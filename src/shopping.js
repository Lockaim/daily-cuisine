import { norm, uid } from './utils.js';

const FIXED_UNITS = ['g', 'kg', 'ml', 'cl', 'l', 'c. à c.', 'c. à s.'];
const STOPWORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'ou', 'au', 'aux', 'd', 'l', 'et', 'en']);

export function stemName(s) {
  return norm(s)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9œ]+/g, ' ')
    .split(' ')
    .filter((w) => w && !STOPWORDS.has(w))
    .map((w) => (w.length > 2 && w.endsWith('s') ? w.slice(0, -1) : w))
    .join(' ');
}

export function sameStem(a, b) {
  if (!a || !b) return false;
  const x = new Set(a.split(' '));
  const y = new Set(b.split(' '));
  return [...x].every((w) => y.has(w)) || [...y].every((w) => x.has(w));
}

export function normalizeUnit(q, u) {
  let qty = Number(q);
  let unit = String(u || '').trim().toLowerCase();
  if (!Number.isFinite(qty)) return { q: null, u: unit };
  if (unit === 'kg') { qty *= 1000; unit = 'g'; }
  else if (unit === 'l') { qty *= 1000; unit = 'ml'; }
  else if (unit === 'cl') { qty *= 10; unit = 'ml'; }
  else if (unit && !FIXED_UNITS.includes(unit) && unit.length > 2 && unit.endsWith('s')) {
    unit = unit.slice(0, -1);
  }
  return { q: qty, u: unit };
}

function fmtQtyNumber(v) {
  return String(Math.round(v * 100) / 100).replace('.', ',');
}

export function formatTotalQty(total) {
  const parts = Object.entries(total.units).map(([u, rawQ]) => {
    let q = rawQ;
    let unit = u;
    if (unit === 'g' && q >= 1000) { q /= 1000; unit = 'kg'; }
    else if (unit === 'ml' && q >= 1000) { q /= 1000; unit = 'l'; }
    if (!unit) return fmtQtyNumber(q);
    const label = FIXED_UNITS.includes(unit) || q <= 1 ? unit : `${unit}s`;
    return `${fmtQtyNumber(q)} ${label}`;
  });
  if (total.unquantifiedCount > 0) {
    parts.push(`${total.unquantifiedCount} repas`);
  }
  return parts.join(' + ');
}

/**
 * Agrège tous les ingrédients structurés des repas non mangés ni sautés.
 */
export function computePlanningTotals(state, resolveMealFn) {
  const totals = new Map();
  const mealKeys = Object.keys(state?.meals || {});
  for (const key of mealKeys) {
    const meal = resolveMealFn(state, key);
    if (!meal || meal.status === 'eaten' || meal.status === 'skipped') continue;
    for (const ing of meal.ingredients || []) {
      if (!ing || !ing.name || /^topping\b/i.test(ing.name)) continue;
      const stem = stemName(ing.name);
      if (!stem) continue;
      const existing = totals.get(stem) || {
        name: ing.name,
        group: ing.group || '',
        units: {},
        unquantifiedCount: 0
      };
      if (!existing.group && ing.group) existing.group = ing.group;
      if (ing.q === null || ing.q === undefined) {
        existing.unquantifiedCount += 1;
      } else {
        const nu = normalizeUnit(ing.q, ing.u);
        if (nu.q !== null) {
          existing.units[nu.u] = (existing.units[nu.u] || 0) + nu.q;
        }
      }
      totals.set(stem, existing);
    }
  }
  return totals;
}

export function isInPantry(name, pantry) {
  const target = stemName(name);
  if (!target || !Array.isArray(pantry) || !pantry.length) return false;
  return pantry.some((p) => {
    const ps = stemName(p);
    return Boolean(ps) && sameStem(target, ps);
  });
}

export function sortShoppingItems(items) {
  return [...(items || [])].sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)));
}

/**
 * Synchronise la liste de courses depuis le planning sans jamais écraser
 * les quantités saisies à la main ni re-suggérer les basiques du garde-manger.
 */
export function syncShoppingFromPlanning(state, resolveMealFn, nowIso = new Date().toISOString()) {
  const totals = computePlanningTotals(state, resolveMealFn);
  const current = Array.isArray(state.shopping) ? [...state.shopping] : [];
  const deleted = Array.isArray(state.deletedShopping) ? [...state.deletedShopping] : [];
  const pantry = Array.isArray(state.pantry) ? state.pantry : [];
  const kept = [];
  let added = 0;
  let updated = 0;
  let skippedPantry = 0;

  for (const item of current) {
    if (item.auto && !totals.has(item.key)) {
      if (item.group === 'Depuis le planning' || item.createdByGen) {
        deleted.push(item.id);
        continue;
      }
      const next = { ...item, qty: '', auto: false, updatedAt: nowIso };
      delete next.key;
      kept.push(next);
      continue;
    }
    kept.push({ ...item });
  }

  for (const [key, total] of totals.entries()) {
    const qty = formatTotalQty(total);
    const autoHit = kept.find((i) => i.auto && i.key === key);
    if (autoHit) {
      if (autoHit.qty !== qty) {
        autoHit.qty = qty;
        autoHit.updatedAt = nowIso;
        updated++;
      }
      continue;
    }
    const manualMatch = kept.find((i) => !i.auto && !i.key && sameStem(stemName(i.name), key));
    if (manualMatch) {
      if (!manualMatch.qty) {
        manualMatch.qty = qty;
        manualMatch.auto = true;
        manualMatch.key = key;
        manualMatch.updatedAt = nowIso;
        updated++;
      }
      continue;
    }
    if (isInPantry(total.name, pantry)) {
      skippedPantry++;
      continue;
    }
    const displayName = total.name.charAt(0).toUpperCase() + total.name.slice(1);
    kept.push({
      id: uid(),
      group: total.group || 'Depuis le planning',
      name: displayName,
      qty,
      done: false,
      auto: true,
      createdByGen: true,
      key,
      updatedAt: nowIso
    });
    added++;
  }

  return { shopping: kept, deletedShopping: [...new Set(deleted)], added, updated, skippedPantry };
}

export function formatShoppingText(shopping, groupOrder = []) {
  const list = Array.isArray(shopping) ? shopping : [];
  const groups = [...new Set([...(groupOrder || []), ...list.map((i) => i.group || 'Autres')])];
  return groups
    .map((group) => {
      const items = sortShoppingItems(list.filter((i) => (i.group || 'Autres') === group));
      if (!items.length) return '';
      const lines = items.map(
        (i) => `${i.done ? '[x]' : '[ ]'} ${i.name}${i.qty ? ` (${i.qty})` : ''}`
      );
      return `${group}\n${lines.join('\n')}`;
    })
    .filter(Boolean)
    .join('\n\n');
}
