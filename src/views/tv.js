import { STATUS_LABELS, STATUS_ORDER } from '../constants.js';
import { getMealWarnings } from '../diet.js';
import { formatIngredientLine, resolveMeal } from '../recipes.js';
import { esc } from '../utils.js';
import { getCurrentSlot } from './today.js';

export function renderTvView(state, syncText) {
  const cur = getCurrentSlot(state);
  const key = `${cur.day}_${cur.slot}`;
  const slot = state.slots?.[cur.slot];
  const meal = resolveMeal(state, key);
  const warnings = getMealWarnings(meal, state.diet);

  const renderRow = (dayIdx, getClass) =>
    (state.slots || [])
      .map((s, sIdx) => {
        const entry = resolveMeal(state, `${dayIdx}_${sIdx}`);
        return `<div class="tv-slot ${getClass(sIdx, entry)}">
          <b>${esc(s.time)}</b>
          <span>${entry ? esc(entry.title) : '—'}</span>
        </div>`;
      })
      .join('');

  return `<header class="tv-head">
      <div class="tv-clk" id="tv-clk"></div>
      <span class="sy" style="display:inline">${esc(syncText || 'Local uniquement')}</span>
      <button type="button" data-act="fullscreen" title="Plein écran">⛶</button>
      <button type="button" data-act="tv" title="Quitter le mode TV (Échap)">✕</button>
    </header>
    <section class="tv-main">
      <small>${cur.isNow ? 'En cours' : 'Prochain repas'} · ${esc(slot?.time || '')} · ${esc(slot?.label || '')}</small>
      <h1>${meal ? esc(meal.title) : 'Aucun repas prévu'}</h1>
      ${meal ? `
        <p>${esc(meal.ingredients.slice(0, 6).map(formatIngredientLine).join(' · '))}</p>
        ${meal.prepNote ? `<p style="opacity:0.8">${esc(meal.prepNote)}</p>` : ''}
        ${warnings.length ? `<div class="badges">${warnings.map((w) => `<span class="badge ${esc(w.type)}">${esc(w.text)}</span>`).join('')}</div>` : ''}
        <div class="tv-actions">
          ${meal.recipe ? `<button type="button" class="pri" data-act="cook-meal" data-k="${esc(key)}">Cuisiner pas à pas</button>` : ''}
          <div class="sts">
            ${STATUS_ORDER.map(
              (st) =>
                `<button type="button" data-act="meal-status" data-k="${esc(key)}" data-s="${st}" class="${meal.status === st ? 'on' : ''}">${esc(STATUS_LABELS[st])}</button>`
            ).join('')}
          </div>
        </div>
      ` : ''}
    </section>
    <footer class="tv-foot">
      <div class="tv-row">
        ${renderRow(cur.day, (i, e) => `${i < cur.slot || e?.status === 'eaten' ? 'past' : ''} ${i === cur.slot ? 'act' : ''}`)}
      </div>
      <small>Demain</small>
      <div class="tv-row tm">
        ${renderRow((cur.day + 1) % 7, () => '')}
      </div>
    </footer>`;
}

export function updateTvClock() {
  const el = document.getElementById('tv-clk');
  if (!el) return;
  const now = new Date();
  el.innerHTML = `<strong>${now.toLocaleTimeString('fr-FR')}</strong><small>${now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</small>`;
}
