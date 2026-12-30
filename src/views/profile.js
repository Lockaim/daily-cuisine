import { computeNeeds } from '../nutrition.js';
import { esc } from '../utils.js';

function fmt(x, d = 0) {
  return Number(x).toFixed(d);
}

function renderHistorySparkline(history) {
  const chron = [...history].sort((a, b) => a.weekId.localeCompare(b.weekId));
  if (chron.length < 2) return '';

  const w = 640;
  const h = 148;
  const padX = 28;
  const padY = 20;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const kcals = chron.flatMap((x) => [x.avgKcal, x.targetKcal].filter((v) => v > 0));
  const minK = Math.min(...kcals, 1200) - 100;
  const maxK = Math.max(...kcals, 2500) + 100;
  const rangeK = Math.max(1, maxK - minK);

  const xPos = (i) => padX + (i / Math.max(1, chron.length - 1)) * innerW;
  const yK = (val) => padY + innerH - ((val - minK) / rangeK) * innerH;

  const kcalPoints = chron.map((entry, i) => `${xPos(i).toFixed(1)},${yK(entry.avgKcal).toFixed(1)}`).join(' ');
  const targetPoints = chron.map((entry, i) => `${xPos(i).toFixed(1)},${yK(entry.targetKcal || entry.avgKcal).toFixed(1)}`).join(' ');

  const weightEntries = chron.map((e, i) => ({ i, w: e.avgWeightKg })).filter((e) => e.w !== null);
  let weightLine = '';
  if (weightEntries.length >= 2) {
    const ws = weightEntries.map((e) => e.w);
    const minW = Math.min(...ws) - 0.5;
    const maxW = Math.max(...ws) + 0.5;
    const rangeW = Math.max(0.5, maxW - minW);
    const yW = (val) => padY + innerH - ((val - minW) / rangeW) * innerH;
    const pts = weightEntries.map((e) => `${xPos(e.i).toFixed(1)},${yW(e.w).toFixed(1)}`).join(' ');
    weightLine = `<polyline fill="none" stroke="var(--macro-f)" stroke-width="2.4" stroke-dasharray="5 3" points="${pts}"/>
      ${weightEntries.map((e) => `<circle cx="${xPos(e.i).toFixed(1)}" cy="${yW(e.w).toFixed(1)}" r="3.5" fill="var(--macro-f)"/>`).join('')}`;
  }

  return `<div class="spark-wrap">
    <svg viewBox="0 0 ${w} ${h}" class="spark-svg" role="img" aria-label="Tendance calories et poids par semaine">
      <polyline fill="none" stroke="var(--mut)" stroke-width="1.5" stroke-dasharray="4 4" points="${targetPoints}"/>
      <polyline fill="none" stroke="var(--ac)" stroke-width="2.8" points="${kcalPoints}"/>
      ${chron.map((entry, i) => `<circle cx="${xPos(i).toFixed(1)}" cy="${yK(entry.avgKcal).toFixed(1)}" r="4" fill="var(--ac)"/>`).join('')}
      ${weightLine}
      ${chron.map((entry, i) => `<text x="${xPos(i).toFixed(1)}" y="${h - 4}" text-anchor="middle" fill="var(--mut)" font-size="11">${esc(entry.weekId.slice(5))}</text>`).join('')}
    </svg>
    <div class="macro-line">
      <span><i class="dot-c p"></i>Moy. kcal</span>
      <span><i class="dot-c" style="background:var(--mut)"></i>Cible kcal</span>
      ${weightLine ? '<span><i class="dot-c f"></i>Poids moy. (kg)</span>' : ''}
    </div>
  </div>`;
}

export function renderProfileResults(profile) {
  const n = computeNeeds(profile);
  if (!n) {
    return `<div class="card"><p class="muted">Renseignez un âge, une taille et un poids valides.</p></div>`;
  }

  return `<section class="card stack">
      <h2>Énergie</h2>
      <div class="kpis">
        <div class="kpi"><strong>${fmt(n.bmr)}</strong><span>Métabolisme de base (kcal)</span></div>
        <div class="kpi"><strong>${fmt(n.tdee)}</strong><span>Dépense totale (kcal)</span></div>
        <div class="kpi highlight"><strong>${fmt(n.target)}</strong><span>Objectif (kcal / jour)</span></div>
      </div>
      ${n.floored ? `<div class="alert err">L’objectif a été relevé à ${n.floor} kcal, seuil minimal prudent. Ne descends pas en dessous sans suivi médical.</div>` : ''}
      ${n.underAge ? `<div class="alert err">Avant 18 ans, ces formules sont moins fiables : demande conseil à un professionnel de santé.</div>` : ''}
    </section>

    <section class="card stack">
      <h2>Macronutriments cibles</h2>
      <div class="kpis">
        <div class="kpi"><strong>${fmt(n.p)} g</strong><span>Protéines (${n.proteinPerKg} g/kg)</span></div>
        <div class="kpi"><strong>${fmt(n.c)} g</strong><span>Glucides</span></div>
        <div class="kpi"><strong>${fmt(n.f)} g</strong><span>Lipides (28 % des kcal)</span></div>
        <div class="kpi"><strong>${fmt(n.fiber)} g</strong><span>Fibres</span></div>
        <div class="kpi"><strong>${fmt(n.waterL, 1)} L</strong><span>Eau (environ)</span></div>
      </div>
      <div class="split-bar" aria-label="Répartition des macronutriments">
        <div style="width:${n.pctP.toFixed(1)}%;background:var(--macro-p)"></div>
        <div style="width:${n.pctC.toFixed(1)}%;background:var(--macro-c)"></div>
        <div style="width:${n.pctF.toFixed(1)}%;background:var(--macro-f)"></div>
      </div>
      <div class="macro-line">
        <span><i class="dot-c p"></i>Protéines ${fmt(n.pctP)} %</span>
        <span><i class="dot-c c"></i>Glucides ${fmt(n.pctC)} %</span>
        <span><i class="dot-c f"></i>Lipides ${fmt(n.pctF)} %</span>
      </div>
    </section>

    ${n.sex === 'f' ? `<section class="card stack">
      <h2>Cycle menstruel</h2>
      <div class="alert ok">${esc(n.cycleTip)}</div>
    </section>` : ''}

    <section class="card stack">
      <h2>Micronutriments (repères journaliers)</h2>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Nutriment</th><th>Apport indicatif</th></tr></thead>
          <tbody>
            ${n.micros.map(([label, val, unit]) => `<tr><td>${esc(label)}</td><td>${esc(val)} ${esc(unit)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
      <p class="muted" style="font-size:0.82rem">Estimations indicatives basées sur l’équation de Mifflin-St Jeor et des repères nutritionnels d’adultes en bonne santé (ANSES/EFSA). Ce n’est pas un avis médical.</p>
    </section>`;
}

export function renderProfileView(state) {
  const p = state.profile || {};
  const excl = state.diet?.excl || [];
  const white = state.diet?.white || [];
  const history = Array.isArray(state.weekHistory) ? state.weekHistory : [];

  const historySection = `<section class="card stack">
    <div class="card-title-row">
      <div>
        <h2>Historique & Tendances</h2>
        <p class="muted" style="font-size:0.86rem">Archivez vos bilans hebdomadaires pour suivre l’adhérence, les calories et le poids moyen.</p>
      </div>
      <button type="button" class="pri" data-act="archive-week">Archiver cette semaine</button>
    </div>
    ${renderHistorySparkline(history)}
    ${history.length ? `<div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr><th>Semaine</th><th>Moy. kcal</th><th>Prot.</th><th>Adhérence</th><th>Poids moy.</th><th>Sommeil</th></tr>
        </thead>
        <tbody>
          ${history.map((w) => `<tr>
            <td>${esc(w.weekId)}</td>
            <td>${w.avgKcal} / ${w.targetKcal || '—'}</td>
            <td>${w.avgP} g</td>
            <td>${w.adherencePct} %</td>
            <td>${w.avgWeightKg !== null ? `${w.avgWeightKg} kg` : '—'}</td>
            <td>${w.avgSleepHours !== null ? `${w.avgSleepHours} h` : '—'}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>` : `<p class="muted" style="font-size:0.86rem">Aucune semaine archivée pour le moment. Cliquez sur « Archiver cette semaine » ou lancez « Nouvelle semaine » dans les paramètres.</p>`}
  </section>`;

  return `<div class="view-head">
      <div>
        <h1>Besoins & Profil nutritionnel</h1>
        <p>Tout changement est sauvegardé automatiquement et pilote les jauges du jour ainsi que vos prompts Gemini.</p>
      </div>
    </div>

    <div class="stack">
      <section class="card">
        <div class="profile-grid">
          <label class="field">Sexe
            <select id="prof-sex" data-prof="sex">
              <option value="m" ${p.sex !== 'f' ? 'selected' : ''}>Homme</option>
              <option value="f" ${p.sex === 'f' ? 'selected' : ''}>Femme</option>
            </select>
          </label>
          <label class="field">Âge (ans)
            <input id="prof-age" data-prof="age" type="number" min="15" max="100" value="${esc(p.age ?? 22)}">
          </label>
          <label class="field">Taille (cm)
            <input id="prof-height" data-prof="heightCm" type="number" min="120" max="230" value="${esc(p.heightCm ?? 175)}">
          </label>
          <label class="field">Poids (kg)
            <input id="prof-weight" data-prof="weightKg" type="number" min="35" max="250" step="0.1" value="${esc(p.weightKg ?? 73.5)}">
          </label>
          <label class="field">Activité quotidienne
            <select id="prof-pal" data-prof="pal">
              <option value="1.2" ${Number(p.pal) === 1.2 ? 'selected' : ''}>Sédentaire (bureau, peu de sport)</option>
              <option value="1.375" ${Number(p.pal) === 1.375 ? 'selected' : ''}>Légère (1 à 3 séances/sem.)</option>
              <option value="1.55" ${Number(p.pal) === 1.55 ? 'selected' : ''}>Modérée (3 à 5 séances/sem.)</option>
              <option value="1.725" ${Number(p.pal) === 1.725 ? 'selected' : ''}>Élevée (6 à 7 séances/sem.)</option>
              <option value="1.9" ${Number(p.pal) === 1.9 ? 'selected' : ''}>Très élevée (travail physique + sport)</option>
            </select>
          </label>
          <label class="field">Objectif
            <select id="prof-goal" data-prof="goal">
              <option value="1" ${Number(p.goal) === 1 ? 'selected' : ''}>Maintien du poids</option>
              <option value="0.85" ${Number(p.goal) === 0.85 ? 'selected' : ''}>Perte de poids (−15 %)</option>
              <option value="1.1" ${Number(p.goal) === 1.1 ? 'selected' : ''}>Prise de masse (+10 %)</option>
            </select>
          </label>
          <label class="field" id="prof-cycle-wrap" ${p.sex === 'f' ? '' : 'hidden'}>Phase du cycle
            <select id="prof-cycle" data-prof="cyclePhase">
              <option value="none" ${p.cyclePhase === 'none' ? 'selected' : ''}>Je ne sais pas / pas de suivi</option>
              <option value="men" ${p.cyclePhase === 'men' ? 'selected' : ''}>Menstruation</option>
              <option value="fol" ${p.cyclePhase === 'fol' ? 'selected' : ''}>Phase folliculaire</option>
              <option value="ovu" ${p.cyclePhase === 'ovu' ? 'selected' : ''}>Ovulation</option>
              <option value="lut" ${p.cyclePhase === 'lut' ? 'selected' : ''}>Phase lutéale</option>
            </select>
          </label>
        </div>
      </section>

      <div id="profile-results" class="stack">${renderProfileResults(p)}</div>

      ${historySection}

      <section class="card stack">
        <div class="card-title-row">
          <div>
            <h2>Garde-fou alimentaire actif</h2>
            <p class="muted" style="font-size:0.86rem">Concombre et whey sont autorisés. Toutes les recettes, courses et imports passent par ce filtre.</p>
          </div>
          <button type="button" class="soft" data-act="set">Modifier dans Paramètres</button>
        </div>
        <div>
          <strong style="font-size:0.84rem">Exclus (${excl.length})</strong>
          <div class="badges" style="margin-top:6px">
            ${excl.map((e) => `<span class="badge err">${esc(e)}</span>`).join('')}
          </div>
        </div>
        <div>
          <strong style="font-size:0.84rem">Liste blanche (${white.length})</strong>
          <div class="badges" style="margin-top:6px">
            ${white.map((w) => `<span class="badge ok">${esc(w)}</span>`).join('')}
          </div>
        </div>
      </section>
    </div>`;
}
