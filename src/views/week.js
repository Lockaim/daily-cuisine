import { DAYS, STATUS_LABELS } from '../constants.js';
import { getMealWarnings } from '../diet.js';
import { computeDayNutrition } from '../nutrition.js';
import { resolveMeal } from '../recipes.js';
import { esc, todayIndex } from '../utils.js';

export function renderWeekView(state) {
  const today = todayIndex();
  const dayTotals = DAYS.map((_, d) => computeDayNutrition(state, d, resolveMeal));

  const headerCells = DAYS.map((name, d) => {
    const t = dayTotals[d].planned;
    const sub = dayTotals[d].trackedCount
      ? `${Math.round(t.kcal)} kcal · ${Math.round(t.p)}g P`
      : '—';
    return `<th class="${d === today ? 'tdy' : ''}">${esc(name)}<small>${esc(sub)}</small></th>`;
  }).join('');

  const rows = (state.slots || []).map((slot, sIdx) => {
    const cells = DAYS.map((_, d) => {
      const key = `${d}_${sIdx}`;
      const meal = resolveMeal(state, key);
      if (!meal) {
        return `<td tabindex="0" class="${d === today ? 'tdy' : ''}" draggable="true" data-act="edit-meal" data-k="${esc(key)}"><span class="wk-empty">+ Ajouter</span></td>`;
      }
      const warnings = getMealWarnings(meal, state.diet);
      const warnBadges = warnings
        .map((w) => `<span class="badge ${esc(w.type)}">${esc(w.text)}</span>`)
        .join('');
      return `<td tabindex="0" class="${d === today ? 'tdy' : ''}" draggable="true" data-act="edit-meal" data-k="${esc(key)}">
        <div class="wk-cell-top">
          <button type="button" class="status-dot ${esc(meal.status)}" data-act="cycle-status" data-k="${esc(key)}" title="${esc(STATUS_LABELS[meal.status] || meal.status)} (cliquer pour changer)" aria-label="Statut : ${esc(STATUS_LABELS[meal.status] || meal.status)}"></button>
          ${meal.nutrition ? `<span class="muted num" style="font-size:0.74rem">${meal.nutrition.kcal} kcal</span>` : ''}
        </div>
        <div style="font-weight:550;line-height:1.25;margin-bottom:4px">${esc(meal.title)}</div>
        ${warnBadges ? `<div class="badges">${warnBadges}</div>` : ''}
      </td>`;
    }).join('');
    return `<tr><th>${esc(slot.time)}<br><small class="muted">${esc(slot.label)}</small></th>${cells}</tr>`;
  }).join('');

  return `<div class="view-head">
      <div>
        <h1>Planning de la semaine</h1>
        <p>Glissez une case sur une autre pour déplacer ou échanger. Cliquez sur la pastille pour faire tourner le statut.</p>
      </div>
    </div>
    <div class="wk-wrap">
      <table class="wk-table">
        <thead><tr><th>Créneau</th>${headerCells}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}
