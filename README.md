# Daily Cuisine

Application web progressive (PWA) **unifiée**, **sans dépendance** et **hors-ligne**, née de la fusion de :
- **Alimentation** (besoins énergétiques Mifflin-St Jeor, macros, fibres, eau, 14 micronutriments ANSES/EFSA et ajustement cycle menstruel)
- **Daily** (planning hebdomadaire 7×5, garde-fou allergènes, alertes conservation, batch-prep, liste de courses et mode TV 16:9)
- **CookLive** (mode cuisine pas à pas plein écran, scaling des portions, mise en place cochable, minuteurs parallèles auto-détectés, Wake Lock et swipe)

Elle est conçue pour rester 100 % compatible avec **GitHub Pages** (chemins relatifs) et pour être synchronisée ultérieurement avec le coffre Obsidian **`second-cerveau`**.

---

## Les 5 onglets + 2 modes plein écran

| Vue | Usage | Raccourci |
| :--- | :--- | :--- |
| **Jour** | Repas en cours/prochain (**Cuisiner**), jauges kcal/macros + **hydratation**, **suivi matin** (poids/sommeil/énergie), **extras hors-planning** | `J` |
| **Semaine** | Grille 7 jours × 5 créneaux, totaux kcal/protéines par jour, drag & drop, pastilles de statut | `W` |
| **Recettes** | Bibliothèque filtrable, éditeur sans perte (`| Rayon` + contrôle `4P+4G+9L`), **adaptation allergènes auto**, **CRUD Batch-Prep** | `R` |
| **Courses** | Calcul exact (basiques **garde-manger** ignorés), édition `✎`, réordonnancement rayons `↑/↓`, tri cochés en bas, **Mode magasin** plein écran | `C` |
| **Besoins** | Calculateur nutritionnel persisté, **Historique & Tendances** (sparkline SVG hebdo), garde-fou alimentaire | `P` |
| **Mode TV** | Écran cuisine 16:9 sans scroll, horloge live, **alerte congélo du lendemain**, **minuteurs actifs agrandis**, veille bloquée | `T` ou `?mode=tv` |
| **Mode Cuisine / Batch Live** | Étape par étape plein écran, portions 1–50, mise en place, minuteurs persistants (`+1m`, vibration), **voix FR** (`speechSynthesis`), aperçu **étape suivante** | Bouton **Cuisiner** / **Lancer en live** |

Autres raccourcis : `←` `→` changer de jour (ou d'étape en cuisson), `Échap` fermer (ou quitter le Mode magasin), `Ctrl+Z` annuler (50 états).

---

## Règles alimentaires intégrées

- **Concombre autorisé**
- **Whey autorisée** (dans la liste blanche)
- **Exclus par défaut** : produits laitiers/lactose (lait, fromage, beurre, crème fraîche/liquide, yaourt laitier…), courgette et courges, poivron/piment/paprika.
- **Substitution automatique** : bouton **Adapter** sur toute recette déclenchant une alerte (sans toucher à la liste blanche).
- Tout est éditable dans **⚙ Paramètres → Garde-fou alimentaire**.

---

## Synchronisation & Prompts Gemini

- **1 seul GitHub Gist secret** (`daily-cuisine.json`) avec auto-découverte de l'ID, fusion par identifiant + tombstones (`deletedRecipes`, `deletedShopping`), fusion de `dailyLogs` par date et `weekHistory` par `weekId`, debounce 1,5 s et polling 60 s (15 s en mode TV).
- **Prompts Gemini dynamiques** (dans *Importer JSON / Gemini* et *Paramètres*) : ils embarquent automatiquement vos **besoins caloriques/macros calculés** et votre **garde-fou alimentaire actif**.
- **Rétrocompatibilité** : l'import accepte le schéma unifié `{ recipes, week, shop }` ainsi que les exports de **Daily** (`planning-repas.json`) et de **CookLive** (`mode-cuisine.json`).

---

## Schéma JSON unifié (contrat avec Obsidian `second-cerveau`)

```json
{
  "schemaVersion": 1,
  "updatedAt": "2026-12-30T00:00:00.000Z",
  "profile": { "sex": "m", "age": 22, "heightCm": 175, "weightKg": 73.5, "pal": 1.55, "goal": 1, "cyclePhase": "none" },
  "diet": { "excl": ["..."], "white": ["..."] },
  "slots": [{ "id": "midi", "time": "12:30", "label": "Repas midi" }],
  "recipes": {
    "poulet-champi": {
      "id": "poulet-champi",
      "title": "Poulet crème de soja & champignons",
      "portions": 4, "prepMin": 12, "cookMin": 22, "storage": "frigo",
      "nutritionPerPortion": { "kcal": 560, "p": 44, "c": 62, "f": 15 },
      "ingredients": [{ "name": "Poulet (dés)", "q": 600, "u": "g", "group": "Protéines & poisson" }],
      "steps": [{ "text": "Saisissez le poulet 6 min à feu vif.", "ingredients": ["Poulet (dés)"] }]
    }
  },
  "deletedRecipes": [],
  "meals": { "0_2": { "id": "m-0-2", "recipeId": "boeuf-bolo", "portions": 1, "storage": "frigo", "status": "todo", "datePrep": null } },
  "prepSessions": [{ "id": "batch-dimanche", "title": "Dimanche — Batch principal (35 min)", "steps": [], "linkedKeys": ["0_2"] }],
  "shopping": [],
  "deletedShopping": [],
  "dailyLogs": {
    "2026-12-30": { "date": "2026-12-30", "weightKg": 73.5, "sleepHours": 7.5, "energy": 8, "waterMl": 1500, "extras": [], "updatedAt": "2026-12-30T12:00:00.000Z" }
  },
  "weekHistory": [],
  "pantry": ["huile d'olive", "moutarde", "sauce soja"],
  "shopGroupOrder": ["Protéines & poisson", "Pancakes", "Féculents & légumes", "Sans lactose & épicerie", "Collations", "Depuis le planning"]
}
```

---

## Tests et lancement local

```bash
# Tests unitaires (Node.js >= 20, zéro dépendance)
node --test tests/core.test.mjs

# Serveur statique local
python3 -m http.server 8000
```

## Déploiement GitHub Pages

1. Créez un dépôt GitHub et poussez ce dossier sur `main`.
2. **Settings → Pages → Build and deployment → Deploy from a branch** (`main`, dossier `/ (root)`).
3. Tous les chemins étant relatifs (`./...`), l'application fonctionne directement sous `https://<utilisateur>.github.io/<dépôt>/`.
