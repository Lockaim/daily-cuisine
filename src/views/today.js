import { DAYS, STATUS_LABELS, STATUS_ORDER } from '../constants.js';
import { getMealWarnings } from '../diet.js';
import { computeDayNutrition, computeNeeds, dateForWeekDay, getDailyLog } from '../nutrition.js';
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
  const isoDate = dateForWeekDay(selectedDay);
  const log = getDailyLog(state, isoDate);
  const dayStats = computeDayNutrition(state, selectedDay, resolveMeal, isoDate);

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
    const waterTargetMl = Math.round(needs.waterL * 1000);
    const waterPct = Math.min(100, Math.max(0, (log.waterMl / Math.max(1, waterTargetMl)) * 100));
    gaugesHtml = `<section class="card stack" aria-label="Objectifs nutritionnels du jour">
      <div class="card-title-row">
        <div>
          <h3>Nutrition — ${esc(DAYS[selectedDay])} <span class="muted num" style="font-weight:400;font-size:0.82rem">(${esc(isoDate)})</span></h3>
          <p class="muted" style="font-size:0.84rem">Planifié + extras · Mangé : <strong class="num">${Math.round(dayStats.eaten.kcal)} kcal</strong> / ${Math.round(needs.target)} kcal${dayStats.extrasCount ? ` · ${dayStats.extrasCount} extra(s) (+${Math.round(dayStats.extrasTotal.kcal)} kcal)` : ''}${dayStats.untrackedCount ? ` · ${dayStats.untrackedCount} repas sans macros` : ''}</p>
        </div>
        <button type="button" class="soft" data-act="view" data-v="profile" style="min-height:36px;font-size:0.82rem">Ajuster</button>
      </div>
      <div class="macro-summary">
        ${renderGauge('Calories', dayStats.planned.kcal, needs.target, 'kcal', '')}
        ${renderGauge('Protéines', dayStats.planned.p, needs.p, 'g', 'p')}
        ${renderGauge('Glucides', dayStats.planned.c, needs.c, 'g', 'c')}
        ${renderGauge('Lipides', dayStats.planned.f, needs.f, 'g', 'f')}
      </div>
      <div class="water-row">
        <div class="gauge" style="flex:1 1 200px">
          <div class="gauge-top"><span>Hydratation</span><strong>${(log.waterMl / 1000).toFixed(2)} / ${needs.waterL.toFixed(1)} L</strong></div>
          <div class="track"><div class="fill c" style="width:${waterPct.toFixed(1)}%"></div></div>
        </div>
        <div class="water-btns">
          <button type="button" class="soft" data-act="water-add" data-date="${esc(isoDate)}" data-ml="-250">−250 ml</button>
          <button type="button" class="soft" data-act="water-add" data-date="${esc(isoDate)}" data-ml="250">+250 ml</button>
          <button type="button" class="pri" data-act="water-add" data-date="${esc(isoDate)}" data-ml="500">+500 ml</button>
        </div>
      </div>
    </section>`;
  }

  const showApplyWeight = log.weightKg !== null && Number(log.weightKg) !== Number(state.profile?.weightKg);
  const extrasList = log.extras.length
    ? `<div class="extras-list">${log.extras
        .map(
          (ex) => `<div class="chk-row">
            <div>
              <strong>${esc(ex.label)}</strong>
              <span class="chk-qty">${ex.kcal} kcal · P ${ex.p}g · G ${ex.c}g · L ${ex.f}g</span>
            </div>
            <button type="button" class="icon-btn soft" data-act="extra-del" data-date="${esc(isoDate)}" data-id="${esc(ex.id)}" aria-label="Supprimer ${esc(ex.label)}" style="width:36px;min-height:36px">×</button>
          </div>`
        )
        .join('')}</div>`
    : `<p class="muted" style="font-size:0.84rem">Aucun extra hors-planning ce jour.</p>`;

  const logHtml = `<section class="card stack" aria-label="Suivi du jour et extras">
    <div class="card-title-row">
      <div>
        <h3>Suivi du jour & Extras</h3>
        <p class="muted" style="font-size:0.82rem">Synchronisé avec Obsidian via <code>daily-cuisine.json</code>.</p>
      </div>
      ${showApplyWeight ? `<button type="button" class="soft" data-act="apply-weight-profile" data-w="${esc(log.weightKg)}" style="min-height:36px;font-size:0.8rem">Appliquer ${esc(log.weightKg)} kg au profil</button>` : ''}
    </div>
    <div class="three-col">
      <label class="field">Poids matin (kg)
        <input type="number" step="0.1" min="35" max="250" data-log="weightKg" data-date="${esc(isoDate)}" value="${esc(log.weightKg ?? '')}" placeholder="Ex. 73.5">
      </label>
      <label class="field">Sommeil (h)
        <input type="number" step="0.25" min="0" max="24" data-log="sleepHours" data-date="${esc(isoDate)}" value="${esc(log.sleepHours ?? '')}" placeholder="Ex. 7.5">
      </label>
      <label class="field">Énergie (/10)
        <input type="number" step="0.5" min="0" max="10" data-log="energy" data-date="${esc(isoDate)}" value="${esc(log.energy ?? '')}" placeholder="Ex. 8">
      </label>
    </div>
    ${extrasList}
    <div class="extra-form">
      <input type="text" id="extra-label" placeholder="Extra (ex. Shaker whey, fruit…)" aria-label="Libellé de l'extra">
      <input type="number" id="extra-kcal" min="0" placeholder="kcal" aria-label="Calories">
      <input type="number" id="extra-p" min="0" step="0.1" placeholder="P (g)" aria-label="Protéines">
      <input type="number" id="extra-c" min="0" step="0.1" placeholder="G (g)" aria-label="Glucides">
      <input type="number" id="extra-f" min="0" step="0.1" placeholder="L (g)" aria-label="Lipides">
      <button type="button" class="pri" data-act="extra-add" data-date="${esc(isoDate)}">+ Extra</button>
    </div>
  </section>`;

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

  return `${dayTabs}${heroHtml}${gaugesHtml}${logHtml}${cardsHtml}`;
}
