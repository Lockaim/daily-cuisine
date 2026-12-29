import { DAYS, STATUS_LABELS, STATUS_ORDER } from '../constants.js';
import { getMealWarnings } from '../diet.js';
import { computeDayNutrition, computeNeeds } from '../nutrition.js';
import { formatIngredientLine, resolveMeal } from '../recipes.js';
import { esc, timeToMinutes, todayIndex } from '../utils.js';

export function getCurrentSlot(state) {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const slots = state.slots || [];
  let s = 0;
  slots.forEach((slot, idx) => {
    if (timeToMinutes(slot.time) <= nowMin) s = idx;
  });
  return {
    day: todayIndex(now),
    slot: s,
    isNow: slots[s] ? timeToMinutes(slots[s].time) <= nowMin : false
  };
}

function renderBadges(warnings) {
  if (!warnings.length) return '';
  return `<div class="badges">${warnings
    .map((w) => `<span class="badge ${esc(w.type)}">${esc(w.text)}</span>`)
    .join('')}</div>`;
}

function renderStatusButtons(key, status) {
  return `<div class="sts">${STATUS_ORDER.map(
    (s) =>
      `<button type="button" data-act="meal-status" data-k="${esc(key)}" data-s="${s}" class="${status === s ? 'on' : ''}">${esc(STATUS_LABELS[s])}</button>`
  ).join('')}</div>`;
}

function renderGauge(label, current, target, unit, cls) {
  const t = Math.max(1, target || 1);
  const pct = Math.min(100, Math.max(0, (current / t) * 100));
  const over = current > t * 1.05;
  return `<div class="gauge">
    <div class="gauge-top"><span>${esc(label)}</span><strong>${Math.round(current)} / ${Math.round(target)} ${esc(unit)}</strong></div>
    <div class="track"><div class="fill ${over ? 'over' : cls}" style="width:${pct.toFixed(1)}%"></div></div>
  </div>`;
}

export function renderTodayView(state, selectedDay) {
  const cur = getCurrentSlot(state);
  const needs = computeNeeds(state.profile);
  const dayStats = computeDayNutrition(state, selectedDay, resolveMeal);

  const dayTabs = `<div class="days" role="tablist" aria-label="Jours de la semaine">
    ${DAYS.map(
      (name, i) =>
        `<button type="button" role="tab" aria-selected="${i === selectedDay}" data-act="day" data-i="${i}" class="${i === selectedDay ? 'on' : ''} ${i === cur.day ? 'tdy' : ''}">${esc(name.slice(0, 3))}</button>`
    ).join('')}
    <button type="button" class="soft" data-act="today">Aujourd’hui</button>
  </div>`;

  let heroHtml = '';
  if (selectedDay === cur.day && state.slots[cur.slot]) {
    const key = `${cur.day}_${cur.slot}`;
    const slot = state.slots[cur.slot];
    const meal = resolveMeal(state, key);
    const warnings = getMealWarnings(meal, state.diet);
    const previewIngs = meal ? meal.ingredients.slice(0, 5).map(formatIngredientLine).join(' · ') : '';

    heroHtml = `<section class="hero" aria-label="Repas en cours">
      <div class="card-title-row">
        <div>
          <span class="hero-kicker">${cur.isNow ? 'En cours' : 'Prochain repas'} · ${esc(slot.time)} · ${esc(slot.label)}</span>
          <h2>${meal ? esc(meal.title) : 'Rien de prévu'}</h2>
        </div>
        ${meal?.nutrition ? `<span class="badge ok num">${meal.nutrition.kcal} kcal</span>` : ''}
      </div>
      ${meal ? `
        <p class="hero-meta">${esc(previewIngs)}${meal.ingredients.length > 5 ? '…' : ''}</p>
        ${meal.nutrition ? `<div class="macro-line">
          <span><i class="dot-c p"></i>${Math.round(meal.nutrition.p)} g prot.</span>
          <span><i class="dot-c c"></i>${Math.round(meal.nutrition.c)} g gluc.</span>
          <span><i class="dot-c f"></i>${Math.round(meal.nutrition.f)} g lip.</span>
          ${meal.portions !== 1 ? `<span>· ${meal.portions} portion(s)</span>` : ''}
        </div>` : ''}
        ${renderBadges(warnings)}
        <div class="hero-actions">
          ${meal.recipe ? `<button type="button" class="pri" data-act="cook-meal" data-k="${esc(key)}">Cuisiner pas à pas</button>` : ''}
          <button type="button" class="soft" data-act="edit-meal" data-k="${esc(key)}">Modifier le repas</button>
        </div>
        ${renderStatusButtons(key, meal.status)}
      ` : `
        <p class="hero-meta">Choisissez une recette ou saisissez un repas libre pour ce créneau.</p>
        <div class="hero-actions">
          <button type="button" class="pri" data-act="edit-meal" data-k="${esc(key)}">+ Ajouter un repas</button>
        </div>
      `}
    </section>`;
  }

  let gaugesHtml = '';
  if (needs) {
    gaugesHtml = `<section class="card" aria-label="Objectifs nutritionnels du jour">
      <div class="card-title-row">
        <div>
          <h3>Nutrition — ${esc(DAYS[selectedDay])}</h3>
          <p class="muted" style="font-size:0.84rem">Planifié hors sautés · Mangé : <strong class="num">${Math.round(dayStats.eaten.kcal)} kcal</strong> / ${Math.round(needs.target)} kcal${dayStats.untrackedCount ? ` · ${dayStats.untrackedCount} repas sans macros` : ''}</p>
        </div>
        <button type="button" class="soft" data-act="view" data-v="profile" style="min-height:36px;font-size:0.82rem">Ajuster</button>
      </div>
      <div class="macro-summary">
        ${renderGauge('Calories', dayStats.planned.kcal, needs.target, 'kcal', '')}
        ${renderGauge('Protéines', dayStats.planned.p, needs.p, 'g', 'p')}
        ${renderGauge('Glucides', dayStats.planned.c, needs.c, 'g', 'c')}
        ${renderGauge('Lipides', dayStats.planned.f, needs.f, 'g', 'f')}
      </div>
    </section>`;
  }

  const cardsHtml = `<section class="meal-list" aria-label="Créneaux de la journée">
    ${(state.slots || []).map((slot, sIdx) => {
      const key = `${selectedDay}_${sIdx}`;
      const meal = resolveMeal(state, key);
      const warnings = getMealWarnings(meal, state.diet);
      return `<article class="card meal-card st-${meal ? esc(meal.status) : 'todo'}">
        <div class="meal-card-head" data-act="edit-meal" data-k="${esc(key)}" role="button" tabindex="0">
          <div style="min-width:0;flex:1">
            <div class="meal-time">${esc(slot.time)} · ${esc(slot.label)}</div>
            <h3 class="meal-title">${meal ? esc(meal.title) : '+ Ajouter un repas'}</h3>
            ${meal?.nutrition ? `<div class="macro-line" style="margin-top:4px">
              <span>${meal.nutrition.kcal} kcal</span>
              <span><i class="dot-c p"></i>${Math.round(meal.nutrition.p)}g P</span>
              <span><i class="dot-c c"></i>${Math.round(meal.nutrition.c)}g G</span>
              <span><i class="dot-c f"></i>${Math.round(meal.nutrition.f)}g L</span>
            </div>` : ''}
            ${renderBadges(warnings)}
          </div>
          ${meal?.recipe ? `<button type="button" class="soft" data-act="cook-meal" data-k="${esc(key)}" style="min-height:38px;padding:6px 10px;font-size:0.82rem" title="Ouvrir en mode cuisine">Cuisiner</button>` : ''}
        </div>
        ${meal ? renderStatusButtons(key, meal.status) : ''}
      </article>`;
    }).join('')}
  </section>`;

  return `${dayTabs}${heroHtml}${gaugesHtml}${cardsHtml}`;
}
