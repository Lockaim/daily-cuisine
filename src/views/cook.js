import {
  extractDurations,
  formatDurationClock,
  formatScaledQuantity
} from '../recipes.js';
import { esc, norm } from '../utils.js';

/**
 * Contrôleur plein écran du Mode Cuisine (Recette pas à pas OU Batch-Prep Live)
 * avec lecture vocale native (speechSynthesis) et aperçu de l'étape suivante.
 */
export function createCookController({ getState, timerManager, wakeLock, onFinishBatch, onClose }) {
  let session = null;
  let touchStart = null;
  let autoSpeak = false;

  const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
  const container = () => document.getElementById('cook');
  const mainEl = () => document.getElementById('main');

  function stopSpeech() {
    try {
      if (canSpeak()) window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }

  function speakCurrentStep() {
    if (!canSpeak() || !session) return;
    const text = getCurrentStepText();
    if (!text) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new window.SpeechSynthesisUtterance(text);
      utter.lang = 'fr-FR';
      utter.rate = 0.98;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  }

  function toggleAutoSpeak() {
    autoSpeak = !autoSpeak;
    if (autoSpeak) speakCurrentStep();
    else stopSpeech();
    render();
  }

  function getCurrentStepText() {
    const state = getState();
    if (!session) return '';
    if (session.mode === 'recipe') {
      return state.recipes?.[session.recipeId]?.steps?.[session.step]?.text || '';
    }
    return state.prepSessions?.[session.batchIndex]?.steps?.[session.step]?.text || '';
  }

  function isOpen() {
    return Boolean(session);
  }

  function openRecipe(recipeId, initialPortions = null) {
    const state = getState();
    const recipe = state.recipes?.[recipeId];
    if (!recipe) return false;
    session = {
      mode: 'recipe',
      recipeId,
      step: 0,
      portions: initialPortions && initialPortions >= 1 ? initialPortions : recipe.portions || 1,
      checked: new Set()
    };
    show();
    return true;
  }

  function openBatch(batchIndex) {
    const state = getState();
    const batch = state.prepSessions?.[batchIndex];
    if (!batch || !(batch.steps || []).length) return false;
    session = {
      mode: 'batch',
      batchIndex,
      step: 0
    };
    show();
    return true;
  }

  function show() {
    const el = container();
    if (!el) return;
    el.hidden = false;
    if (mainEl()) mainEl().inert = true;
    document.body.classList.add('cooking');
    document.body.style.overflow = 'hidden';
    wakeLock.acquire('cook');
    render();
    if (autoSpeak) speakCurrentStep();
  }

  function close() {
    stopSpeech();
    const el = container();
    session = null;
    if (el) el.hidden = true;
    if (mainEl()) mainEl().inert = false;
    document.body.classList.remove('cooking');
    document.body.style.overflow = '';
    wakeLock.release('cook');
    onClose?.();
  }

  function stepBy(delta) {
    if (!session) return;
    const total = getStepsCount();
    const next = session.step + delta;
    if (next >= 0 && next < total) {
      session.step = next;
      render();
      if (autoSpeak) speakCurrentStep();
    }
  }

  function adjustPortions(delta) {
    if (!session || session.mode !== 'recipe') return;
    session.portions = Math.min(50, Math.max(1, session.portions + delta));
    render();
  }

  function toggleMiseEnPlace(idx, checked) {
    if (!session || session.mode !== 'recipe') return;
    if (checked) session.checked.add(idx);
    else session.checked.delete(idx);
  }

  function finish() {
    if (!session) return;
    if (session.mode === 'batch') {
      const idx = session.batchIndex;
      close();
      onFinishBatch?.(idx);
    } else {
      close();
    }
  }

  function getStepsCount() {
    const state = getState();
    if (!session) return 0;
    if (session.mode === 'recipe') {
      return state.recipes?.[session.recipeId]?.steps?.length || 0;
    }
    return state.prepSessions?.[session.batchIndex]?.steps?.length || 0;
  }

  function startTimerFromStep(seconds) {
    const state = getState();
    if (!session) return;
    const title = session.mode === 'recipe'
      ? state.recipes?.[session.recipeId]?.title || 'Recette'
      : state.prepSessions?.[session.batchIndex]?.title || 'Batch';
    timerManager.start(seconds, `Étape ${session.step + 1}, ${title}`);
  }

  function renderVoiceControls() {
    if (!canSpeak()) return '';
    return `<div class="cook-voice">
      <button type="button" class="soft" data-act="cook-speak">🔊 Lire l’étape</button>
      <button type="button" class="${autoSpeak ? 'on' : 'soft'}" data-act="cook-autospeak" aria-pressed="${autoSpeak}">Auto-voix : ${autoSpeak ? 'ON' : 'OFF'}</button>
    </div>`;
  }

  function renderNextPreview(nextStepText) {
    if (!nextStepText) return '';
    return `<div class="cook-next-preview">
      <small>Étape suivante</small>
      <p>${esc(nextStepText)}</p>
    </div>`;
  }

  function render() {
    const el = container();
    if (!el || !session) return;
    const state = getState();

    if (session.mode === 'recipe') {
      const recipe = state.recipes?.[session.recipeId];
      if (!recipe) return close();
      const total = recipe.steps.length;
      const st = recipe.steps[session.step];
      const nextStep = session.step + 1 < total ? recipe.steps[session.step + 1] : null;
      const last = session.step === total - 1;
      const durations = extractDurations(st.text);

      const stepBadges = (st.ingredients || [])
        .map((ref) => {
          const ing = recipe.ingredients.find((x) => norm(x.name) === norm(ref));
          if (!ing) return `<span>${esc(ref)}</span>`;
          const qty = formatScaledQuantity(ing, session.portions, recipe.portions);
          return `<span>${qty ? `${esc(qty)} ` : ''}${esc(ing.name)}</span>`;
        })
        .join('');

      const miseEnPlace = recipe.ingredients
        .map((ing, idx) => {
          const qty = formatScaledQuantity(ing, session.portions, recipe.portions);
          return `<div class="chk-row">
            <label class="chk-label">
              <input type="checkbox" data-act="cook-check" data-idx="${idx}" ${session.checked.has(idx) ? 'checked' : ''}>
              <span>${qty ? `<strong>${esc(qty)}</strong> ` : ''}${esc(ing.name)}</span>
            </label>
          </div>`;
        })
        .join('');

      el.innerHTML = `<div class="cook-bar" role="progressbar" aria-valuemin="1" aria-valuemax="${total}" aria-valuenow="${session.step + 1}">
          <i style="width:${((session.step + 1) / total) * 100}%"></i>
        </div>
        <div class="cook-top">
          <div>
            <strong>${esc(recipe.title)}</strong>
            <div class="muted num" style="font-size:0.84rem">Étape ${session.step + 1} sur ${total} · Prépa ${recipe.prepMin} min · Cuisson ${recipe.cookMin} min</div>
          </div>
          <button type="button" class="soft" data-act="cook-quit">Quitter</button>
        </div>
        <div class="cook-body">
          <div class="cook-inner">
            <div class="cook-portions">
              <button type="button" class="icon-btn soft" data-act="cook-portion" data-d="-1" aria-label="Moins de portions">−</button>
              <strong>${session.portions}</strong>
              <button type="button" class="icon-btn soft" data-act="cook-portion" data-d="1" aria-label="Plus de portions">+</button>
              <span class="muted">portion(s)</span>
            </div>
            <p class="cook-step-text">${esc(st.text)}</p>
            ${stepBadges ? `<div class="cook-badges">${stepBadges}</div>` : ''}
            ${durations.length ? `<div class="cook-timers">${durations
              .map((sec) => `<button type="button" data-act="cook-timer" data-sec="${sec}">⏱ Lancer ${esc(formatDurationClock(sec))}</button>`)
              .join('')}</div>` : ''}
            ${renderVoiceControls()}
            <details class="cook-drawer">
              <summary>Mise en place (${recipe.ingredients.length} ingrédients)</summary>
              <div style="margin-top:8px">${miseEnPlace}</div>
            </details>
            ${renderNextPreview(nextStep?.text)}
          </div>
        </div>
        <div class="cook-nav">
          <button type="button" class="soft" data-act="cook-go" data-d="-1" ${session.step === 0 ? 'disabled' : ''}>Précédent</button>
          <button type="button" class="pri" data-act="${last ? 'cook-finish' : 'cook-go'}" data-d="1">${last ? 'Terminer' : 'Suivant'}</button>
        </div>`;
      return;
    }

    // Mode Batch-Prep Live
    const batch = state.prepSessions?.[session.batchIndex];
    if (!batch) return close();
    const total = batch.steps.length;
    const st = batch.steps[session.step];
    const nextStep = session.step + 1 < total ? batch.steps[session.step + 1] : null;
    const last = session.step === total - 1;
    const durations = extractDurations(st.text);
    const linkedCount = (batch.linkedKeys || []).length;

    el.innerHTML = `<div class="cook-bar" role="progressbar" aria-valuemin="1" aria-valuemax="${total}" aria-valuenow="${session.step + 1}">
        <i style="width:${((session.step + 1) / total) * 100}%"></i>
      </div>
      <div class="cook-top">
        <div>
          <strong>${esc(batch.title)}</strong>
          <div class="muted num" style="font-size:0.84rem">Batch-Prep Live · Étape ${session.step + 1} sur ${total}${linkedCount ? ` · ${linkedCount} repas liés` : ''}</div>
        </div>
        <button type="button" class="soft" data-act="cook-quit">Quitter</button>
      </div>
      <div class="cook-body">
        <div class="cook-inner">
          <p class="cook-step-text">${esc(st.text)}</p>
          ${durations.length ? `<div class="cook-timers">${durations
            .map((sec) => `<button type="button" data-act="cook-timer" data-sec="${sec}">⏱ Minuteur ${esc(formatDurationClock(sec))}</button>`)
            .join('')}</div>` : ''}
          ${renderVoiceControls()}
          <p class="muted" style="text-align:center;font-size:0.9rem">
            ${linkedCount ? `À la fin du batch, les ${linkedCount} repas liés seront marqués « Préparé » à la date du jour (annulable avec Ctrl+Z).` : 'Enchaînez les étapes avec plusieurs minuteurs parallèles.'}
          </p>
          ${renderNextPreview(nextStep?.text)}
        </div>
      </div>
      <div class="cook-nav">
        <button type="button" class="soft" data-act="cook-go" data-d="-1" ${session.step === 0 ? 'disabled' : ''}>Précédent</button>
        <button type="button" class="pri" data-act="${last ? 'cook-finish' : 'cook-go'}" data-d="1">${last ? (linkedCount ? 'Terminer & marquer Préparé' : 'Terminer le batch') : 'Étape suivante'}</button>
      </div>`;
  }

  function bindSwipe() {
    const el = container();
    if (!el) return;
    el.addEventListener('touchstart', (e) => {
      touchStart = e.touches.length === 1 ? e.touches[0] : null;
    }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (!touchStart || !session) return;
      const dx = e.changedTouches[0].clientX - touchStart.clientX;
      const dy = e.changedTouches[0].clientY - touchStart.clientY;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
        stepBy(dx < 0 ? 1 : -1);
      }
      touchStart = null;
    });
  }

  return {
    isOpen,
    openRecipe,
    openBatch,
    close,
    stepBy,
    adjustPortions,
    toggleMiseEnPlace,
    startTimerFromStep,
    speakCurrentStep,
    toggleAutoSpeak,
    finish,
    bindSwipe
  };
}
