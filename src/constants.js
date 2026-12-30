export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'dc_state_v1';
export const CLOUD_KEY = 'dc_cloud_v1';
export const THEME_KEY = 'dc_theme_v1';
export const TIMERS_KEY = 'dc_timers_v1';
export const GIST_FILE = 'daily-cuisine.json';

export const DAYS = [
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
  'Dimanche'
];

export const STATUS_LABELS = {
  todo: 'À faire',
  prepped: 'Préparé',
  eaten: 'Mangé',
  skipped: 'Sauté'
};

export const STATUS_ORDER = Object.keys(STATUS_LABELS);

export const STORAGE_LABELS = {
  frigo: 'Frigo',
  congelo: 'Congélo',
  placard: 'Placard',
  minute: 'Minute'
};

export const VALID_STORAGES = Object.keys(STORAGE_LABELS);

export const SHOP_GROUPS = [
  'Protéines & poisson',
  'Pancakes',
  'Féculents & légumes',
  'Sans lactose & épicerie',
  'Collations',
  'Depuis le planning'
];

// Concombre est explicitement autorisé ; whey est dans DEFAULT_WHITE.
export const DEFAULT_EXCL = [
  'lait',
  'fromage',
  'parmesan',
  'emmental',
  'mozzarella',
  'comté',
  'gruyère',
  'beurre',
  'crème fraîche',
  'crème liquide',
  'mascarpone',
  'ricotta',
  'lactose',
  'feta',
  'chèvre',
  'yaourt laitier',
  'courgette',
  'courge',
  'potiron',
  'potimarron',
  'butternut',
  'citrouille',
  'pâtisson',
  'poivron',
  'paprika',
  'piment',
  'cayenne',
  'piquillo',
  'espelette'
];

export const DEFAULT_WHITE = [
  "boisson d'avoine",
  'boisson soja',
  "boisson de soja",
  "lait d'avoine",
  'lait de soja',
  "lait d'amande",
  'lait de coco',
  'crème de soja',
  "crème d'avoine",
  'yaourt au soja',
  'yaourt soja',
  'whey',
  'beurre de cacahuète',
  'purée de cacahuète',
  "beurre d'amande",
  'chocolat noir sans lait'
];

export const DEFAULT_PROFILE = {
  sex: 'm',
  age: 22,
  heightCm: 175,
  weightKg: 73.5,
  pal: 1.55,
  goal: 1,
  cyclePhase: 'none'
};

export const DEFAULT_SLOTS = [
  { id: 'petit-dejeuner', time: '08:00', label: 'Petit-déjeuner' },
  { id: 'collation', time: '10:00', label: 'Collation matin' },
  { id: 'midi', time: '12:30', label: 'Repas midi' },
  { id: 'gouter', time: '16:30', label: 'Goûter' },
  { id: 'soir', time: '20:00', label: 'Repas soir' }
];

export const DEFAULT_PANTRY = [
  "huile d'olive",
  'huile de colza',
  'levure chimique',
  'moutarde',
  'sauce soja',
  'aneth'
];

export const DEFAULT_SUBSTITUTIONS = {
  beurre: "huile d'olive",
  'crème fraîche': 'crème de soja',
  'crème liquide': 'crème de soja',
  mascarpone: 'crème de soja',
  lait: "boisson d'avoine",
  lactose: "boisson d'avoine",
  'yaourt laitier': 'yaourt au soja',
  fromage: 'levure maltée',
  parmesan: 'levure maltée',
  emmental: 'levure maltée',
  mozzarella: 'levure maltée',
  comté: 'levure maltée',
  gruyère: 'levure maltée',
  feta: 'levure maltée',
  chèvre: 'levure maltée',
  ricotta: 'levure maltée',
  courgette: 'haricots verts',
  courge: 'haricots verts',
  potiron: 'haricots verts',
  potimarron: 'haricots verts',
  butternut: 'haricots verts',
  citrouille: 'haricots verts',
  pâtisson: 'haricots verts',
  poivron: 'carottes',
  paprika: 'curcuma',
  piment: 'curcuma',
  cayenne: 'curcuma',
  piquillo: 'curcuma',
  espelette: 'curcuma'
};
