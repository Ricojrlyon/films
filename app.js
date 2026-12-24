// *films : code de l'application (chargé à la fin d'index.html)
'use strict';

// Tri par défaut des catégories de Découvrir qui ont le leur (voir
// discoverSortDefaut ; les autres partent de la popularité)
const DISCOVER_TRI_DEFAUT = { canal: 'primary_release_date.desc', upcoming: 'release_date.asc', lyon: 'gouts' };
// Mois et lieux de visionnage, partagés par les formulaires, les stats et la Reco
const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const LIEUX = ['Cinéma', 'Stremio', 'Disque dur', 'Autre'];
const JOUR_MS = 24 * 3600 * 1000;
const optionsMois = () => MOIS_FR.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('');
const optionsLieux = choisi => LIEUX.map(l => `<option value="${l}"${l === choisi ? ' selected' : ''}>${l}</option>`).join('');

// Filtres de la collection en listes déroulantes : [id de la liste, clé dans
// state.filters]. Une seule liste pour l'état, le panneau, la remise à zéro,
// les stats cliquées et le bouton précédent (ajouter un filtre = une ligne ici).
const FILTRES_LISTES = [
  ['filter-genre', 'genre'], ['filter-lieu', 'lieu'], ['filter-decade', 'decade'],
  ['filter-yearvu', 'yearvu'], ['filter-mois', 'mois'], ['filter-country', 'country'],
  ['filter-realpays', 'dirCountry'], ['filter-realgenre', 'realGenre'], ['filter-rolegenre', 'roleGenre'],
];
const filtresVides = status => ({ status, search: '', ...Object.fromEntries(FILTRES_LISTES.map(([, k]) => [k, ''])), ratings: new Set() });

// Genre de la réalisation d'un film : 'f' (au moins une femme), 'h' (que des
// hommes), '' (inconnu). Même règle pour le filtre « réalisé par », la
// section parité et le bilan de l'année.
function genreReal(f) {
  const g = (f.director_genders && f.director_genders.length) ? f.director_genders : [f.director_gender];
  return g.includes(1) ? 'f' : g.every(x => x === 2) ? 'h' : '';
}
// Genre du premier rôle (premier nom du casting) : 'f', 'h' ou ''
function genreRole(f) {
  const g = (f.cast_genders || [])[0];
  return g === 1 ? 'f' : g === 2 ? 'h' : '';
}

// ============================================================
// STATE
// ============================================================
// « à voir » s'ouvre dans l'ordre d'ajout (le plus récent d'abord — chaque
// ajout se fait en tête du tableau, son ordre EST l'ordre d'ajout).
// « vus » reste sur la date de visionnage : les ~500 films de la migration
// initiale ont tous été ajoutés d'un coup, leur ordre d'ajout ne veut rien dire.
const TAB_SORT_DEFAULTS = {
  vu: 'date_vue_desc',
  a_voir: 'added_desc',
};

const state = {
  films: [],
  filtered: [],
  view: 'a_voir',           // 'a_voir' | 'vu' | 'discover' | 'explorer' | 'reco' | 'person' (filmographie)
  filters: filtresVides('a_voir'), // status : suit l'onglet (à voir / vus)
  sort: TAB_SORT_DEFAULTS.a_voir,
  page: 1,
  pageSize: 60,
  // Discover view
  discoverCategory: 'lyon',   // catégorie ouverte en arrivant sur Découvrir
  discoverLimits: {},   // clé de liste -> nombre de films demandés (« charger plus »)
  discoverFilters: { genre: '', country: '', decade: '', sort: 'popularity.desc', hideCollection: false },
  // « canal+ », « prochainement » et « à lyon » ont chacun leur tri (voir discoverSortDefaut)
  discoverSortsPropres: { ...DISCOVER_TRI_DEFAUT }, // le tri choisi par catégorie, au départ celui par défaut
  discoverCache: {},       // { 'catégorie|genre|pays': [items] } — session cache
  discoverSearchTimer: null,
  explorerSearchTimer: null,
  // Explorer : mêmes filtres que Découvrir, à part (« pertinence » : l'ordre de TMDB)
  explorerFilters: { genre: '', country: '', decade: '', sort: 'pertinence', hideCollection: false },
  lastTmdbItems: null,      // dernière liste TMDB affichée (re-rendu du masquage sans refetch)
  // Reco view
  recoPool: null,           // full ranked candidates
  recoDisplayed: null,      // current month's selection
};

// ============================================================
// LOAD DATA
// ============================================================
// ── Notation : 6 crans ordinaux — 1 à 5 étoiles, puis le coup de cœur ───────
// Les deux sont exclusifs : un film porte soit des étoiles, soit un ❤.
// Le ❤ est le cran au-dessus de 5★, stocké en `rating: 6` + `favorite: true`.
const RATING_MAX = 5;   // nombre d'étoiles de l'échelle
const RATING_FAV = 6;   // cran « coup de cœur »
// Normalise à la lecture, de façon idempotente : tolère les films.json écrits
// par une version antérieure et fait respecter l'exclusivité des deux crans.
function normalizeRatings(films) {
  for (const f of films || []) {
    const u = f && f.user;
    if (!u) continue;
    if (u.rating > RATING_FAV) u.rating = RATING_FAV; // plafond d'abord : 7 devient 6, donc coup de cœur
    if (u.favorite || u.rating === RATING_FAV) { u.rating = RATING_FAV; u.favorite = true; }
    else { u.favorite = false; }
  }
  return films;
}
// Équivalent /10 affiché en regard de la moyenne TMDB. Les étoiles montent
// jusqu'à 9,5 : le 10/10 est réservé au coup de cœur. Toute la conversion
// passe par ici — changer d'échelle = changer ce tableau.
const RATING_OUT_OF_10 = [2, 4, 6, 8, 9.5, 10];
function ratingOutOf10(rating) { return RATING_OUT_OF_10[rating - 1]; }
// Nombre à virgule, à la française
const virgule = (v, decimales = 1) => v.toFixed(decimales).replace('.', ',');
function formatOutOf10(rating) {
  const v = ratingOutOf10(rating);
  return Number.isInteger(v) ? String(v) : virgule(v);
}

// Entrées de films.json retouchées à la main : une seule entrée abîmée ne
// doit pas vider tout le site. On écarte ce qui n'est pas un film (null, texte),
// on remet date_vue en texte et genres en liste. Un film incomplet est gardé
// tel quel : l'écarter le ferait disparaître de la base au prochain enregistrement.
function remettreEnForme(films) {
  return (Array.isArray(films) ? films : []).filter(f => f && typeof f === 'object' && !Array.isArray(f)).map(f => {
    const u = f.user;
    if (u && typeof u === 'object' && u.date_vue != null && typeof u.date_vue !== 'string') u.date_vue = String(u.date_vue);
    if (f.genres != null && !Array.isArray(f.genres)) f.genres = typeof f.genres === 'string' ? [f.genres] : [];
    return f;
  });
}

// films.json tel qu'il est en ligne, téléchargé (260 Ko) seulement s'il a
// changé. D'abord sa version seule (ETag), à une adresse unique (?t=) : GitHub
// Pages dit au navigateur de garder ses réponses 10 min, et un film ajouté doit
// se voir tout de suite. Puis le fichier, sa version dans l'adresse : même
// version, même adresse, c'est la copie gardée par le navigateur ; sinon, le
// nouveau. La version change à chaque publication du site, robots compris.
async function lireFilms() {
  const neuf = o => fetch('./films.json?t=' + Date.now(), o);
  const version = r => (r.ok && r.headers?.get('etag') || '').replace(/^W\/|"/g, '');
  const v = await neuf({ method: 'HEAD' }).then(version, () => '');
  if (v) {
    const r = await fetch('./films.json?v=' + encodeURIComponent(v), { cache: 'force-cache' });
    if (version(r) === v) return r; // sinon, le CDN a répondu avec une autre version
  }
  return neuf();
}

async function loadFilms() {
  try {
    const r = await lireFilms();
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    state.films = normalizeRatings(remettreEnForme(data.films));
    initFilters();
    // Reflect initial sort in the sort select
    document.getElementById('sort').value = state.sort;
    applyFilters();
    refreshStats();
    if (navEnAttente) { // « précédent » demandé pendant le chargement
      const t = navEnAttente;
      navEnAttente = null;
      navApplying = true;
      try { navApply(t); } finally { navApplying = false; }
    }
  } catch (e) {
    document.getElementById('grid').innerHTML =
      `<div style="grid-column: 1/-1;" class="empty films-absents">
        <div class="empty-title">impossible de charger les films</div>
        <div>${escapeHtml(messageChargement(e))}</div>
      </div>`;
  }
}

// Pourquoi les films ne se chargent pas, et quoi faire
function messageChargement(e) {
  if (navigator.onLine === false) return 'pas de connexion internet : vérifie ton réseau, puis recharge la page';
  const m = String((e && e.message) || e || '');
  if (/^HTTP /.test(m)) return 'github, qui héberge le site, ne répond pas bien : recharge la page dans quelques minutes';
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'le site ne répond pas : vérifie ta connexion, puis recharge la page';
  console.error(e);
  if (e && e.name === 'SyntaxError') return 'la liste des films est arrivée incomplète : recharge la page';
  return 'quelque chose s\'est mal passé : recharge la page';
}

// ============================================================
// INIT FILTERS (populate dropdowns from data)
// ============================================================
function initFilters() {
  // Genres: union of all genres
  const genres = new Set();
  state.films.forEach(f => (f.genres || []).forEach(g => genres.add(g)));
  fillSelect('filter-genre', [...genres].sort());

  // Lieux
  const lieux = new Set();
  state.films.forEach(f => { if (f.user?.lieu) lieux.add(f.user.lieu); });
  fillSelect('filter-lieu', [...lieux].sort());

  // Decades
  const decades = new Set();
  state.films.forEach(f => {
    if (f.year) decades.add(Math.floor(f.year / 10) * 10);
  });
  fillSelect('filter-decade',
    [...decades].sort((a, b) => b - a).map(d => ({ value: d, label: d + 's' })));

  // Année vue (from date_vue: "YYYY", "YYYY-MM", "before-YYYY")
  const yearsVu = new Set();
  state.films.forEach(f => {
    const dv = f.user?.date_vue;
    if (!dv) return;
    if (dv.startsWith('before-')) yearsVu.add('before-' + dv.slice(7));
    else if (dv.length >= 4) yearsVu.add(dv.slice(0, 4));
  });
  // Sort years vu: regular years descending, then "before-..."
  const sorted = [...yearsVu].sort((a, b) => {
    const aIsBefore = a.startsWith('before-');
    const bIsBefore = b.startsWith('before-');
    if (aIsBefore && !bIsBefore) return 1;
    if (!aIsBefore && bIsBefore) return -1;
    if (aIsBefore && bIsBefore) return a.localeCompare(b);
    return b.localeCompare(a);
  });
  fillSelect('filter-yearvu',
    sorted.map(y => y.startsWith('before-')
      ? { value: y, label: 'avant ' + y.slice(7) }
      : { value: y, label: y }));

  // Pays de production (en français, une entrée par pays même en co-production)
  const paysFilm = new Set();
  state.films.forEach(f => {
    if (!f.country) return;
    f.country.split(' · ').forEach(c => { const n = countryFr(c.trim()); if (n) paysFilm.add(n); });
  });
  fillSelect('filter-country', [...paysFilm].sort((a, b) => a.localeCompare(b, 'fr')));

  // Pays de naissance des réalisateurs (données enrichies)
  const paysReal = new Set();
  state.films.forEach(f => dirCountriesOf(f).forEach(c => paysReal.add(c)));
  fillSelect('filter-realpays', [...paysReal].sort((a, b) => a.localeCompare(b, 'fr')));

  // fillSelect remet le DOM sur le placeholder : réappliquer les filtres actifs,
  // sinon les selects affichent « tous » alors que la liste reste filtrée
  const selMap = { 'filter-genre': 'genre', 'filter-lieu': 'lieu', 'filter-decade': 'decade', 'filter-yearvu': 'yearvu', 'filter-country': 'country', 'filter-realpays': 'dirCountry' };
  Object.entries(selMap).forEach(([id, key]) => {
    if (!state.filters[key]) return;
    const sel = document.getElementById(id);
    sel.value = String(state.filters[key]);
    // Option disparue (ex. dernier film du genre supprimé) → désactiver le filtre
    if (sel.value !== String(state.filters[key])) state.filters[key] = '';
  });
  // Plus de nombre sur les onglets « à voir » et « vus » (retirés le
  // 2026-11-30) : ils sont dans le ruban du haut et le bandeau de la page
}

function fillSelect(id, items) {
  const sel = document.getElementById(id);
  if (!sel) return;
  // Keep first option (the "all" placeholder)
  const placeholder = sel.firstElementChild ? sel.firstElementChild.cloneNode(true) : null;
  sel.innerHTML = '';
  if (placeholder) sel.appendChild(placeholder);
  for (const it of items) {
    const opt = document.createElement('option');
    if (typeof it === 'object') { opt.value = it.value; opt.textContent = it.label; }
    else { opt.value = it; opt.textContent = it; }
    sel.appendChild(opt);
  }
}

// ============================================================
// FILTERING + SORTING
// ============================================================
function applyFilters(opts) {
  opts = opts || {};
  const f = state.filters;
  let list = state.films.slice();

  // Année vue, mois et note n'ont pas de sens pour un film à voir : ignorés
  // sur « à voir » (gardés en mémoire, ils reviennent sur « vus »)
  const surVus = f.status !== 'a_voir';

  // Status
  if (f.status === 'vu') list = list.filter(x => x.user?.statut === 'vu');
  else if (f.status === 'a_voir') list = list.filter(x => x.user?.statut === 'a_voir');

  // Search
  if (f.search) {
    const q = normSearch(f.search);
    list = list.filter(x => {
      const fields = [x.title, x.original_title, x.director, (x.cast || []).join(' '), (x.source?.csv_title || ''), titleCache.get(x.id) || ''];
      return fields.some(s => s && normSearch(s).includes(q));
    });
  }

  if (f.genre) list = list.filter(x => (x.genres || []).includes(f.genre));
  if (f.lieu) list = list.filter(x => x.user?.lieu === f.lieu);
  if (f.decade) {
    const d = parseInt(f.decade, 10);
    list = list.filter(x => x.year && x.year >= d && x.year < d + 10);
  }
  if (f.yearvu && surVus) {
    list = list.filter(x => {
      const dv = x.user?.date_vue;
      if (!dv) return false;
      if (f.yearvu.startsWith('before-')) return dv === 'before-' + f.yearvu.slice(7);
      return dv.startsWith(f.yearvu);
    });
  }
  if (f.mois && surVus) {
    // Le mois n'existe que pour les dates "YYYY-MM" (les "YYYY" et "before-"
    // n'ont pas de mois connu). Se combine avec « année vue » en ET.
    list = list.filter(x => {
      const dv = x.user?.date_vue;
      return dv && /^\d{4}-\d{2}$/.test(dv) && dv.slice(5, 7) === f.mois;
    });
  }
  if (f.country) {
    // Une co-production compte pour chacun de ses pays (noms en français)
    list = list.filter(x => x.country &&
      x.country.split(' · ').map(c => countryFr(c.trim())).includes(f.country));
  }
  if (f.dirCountry) {
    list = list.filter(x => dirCountriesOf(x).includes(f.dirCountry));
  }
  if (f.realGenre) list = list.filter(x => genreReal(x) === f.realGenre);
  if (f.roleGenre) list = list.filter(x => genreRole(x) === f.roleGenre);
  if (f.ratings.size > 0 && surVus) {
    list = list.filter(x => x.user?.rating && f.ratings.has(x.user.rating));
  }

  // Sort
  sortList(list, state.sort);

  state.filtered = list;
  if (!opts.preservePage) state.page = 1;
  // La grille n'affiche la collection que sur « à voir » / « vus » : après
  // une modification faite depuis Découvrir, la Reco ou une filmographie,
  // ces vues gardent leur grille (la filmographie se redessine)
  // (vérifié aussi au moment du rendu : la transition animée peut le différer
  // après un changement de vue)
  const vueCollection = () => state.view === 'a_voir' || state.view === 'vu';
  if (vueCollection()) viewTransition(() => { if (vueCollection()) renderGrid(); });
  else if (state.view === 'person') renderPersonGrid();
  updateFilterBadge();
}

// Fondu global au changement de filtre/vue via l'API View Transitions.
// Garde-fou : dans un onglet caché, startViewTransition n'appelle jamais son
// callback → l'affichage se figerait ; on rend alors directement. Idem si
// l'API manque ou si l'utilisateur réduit les animations. Pas de
// view-transition-name par carte (coût prohibitif au-delà de quelques dizaines).
let firstRenderDone = false;
let vtActive = false; // évite les transitions qui se chevauchent (overlay figé)
function viewTransition(run) {
  const animate = firstRenderDone
    && !vtActive
    && typeof document.startViewTransition === 'function'
    && document.visibilityState === 'visible'
    && !matchMedia('(prefers-reduced-motion: reduce)').matches
    // Le fondu photographie toute la page : sur une grille de 581 cartes, un
    // filtre prenait 1,9 s sur téléphone (0,14 s sans). Gardé pour l'usage courant (60).
    && document.getElementById('grid').childElementCount <= 120;
  firstRenderDone = true;
  if (!animate) { run(); return; }
  vtActive = true;
  try {
    const t = document.startViewTransition(() => run());
    t.finished.finally(() => { vtActive = false; });
  } catch (_) { vtActive = false; run(); }
}

// Texte comparable pour la recherche : sans majuscules ni accents, apostrophe
// typographique (’, celle de TMDB et de l'iPhone) = apostrophe droite, œ = oe,
// espaces insécables et espace finale (ajoutée par le clavier du téléphone) neutres
function normSearch(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019\u02bc`]/g, "'")
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .replace(/\s+/g, ' ').trim();
}

function sortList(list, sortKey) {
  // For date_vue, we want a sortable string. "before-2022" < "2022" < "2022-01" < ...
  // Treat "before-YYYY" as "YYYY-00" effectively (older than any month of that year).
  const dvKey = x => {
    const dv = x.user?.date_vue || '';
    if (!dv) return '0000';
    if (dv.startsWith('before-')) return dv.slice(7) + '-00';
    if (dv.length === 4) return dv + '-06';   // year only → mid-year
    return dv;
  };

  switch (sortKey) {
    case 'added_desc': {
      // L'ordre du tableau films.json est l'ordre d'ajout (insertion en tête) :
      // index croissant = ajouté le plus récemment d'abord
      const order = new Map(state.films.map((f, i) => [f.id, i]));
      list.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
      break;
    }
    case 'date_vue_desc':
      list.sort((a, b) => dvKey(b).localeCompare(dvKey(a))); break;
    case 'date_vue_asc':
      list.sort((a, b) => dvKey(a).localeCompare(dvKey(b))); break;
    case 'rating_desc':
      list.sort((a, b) => (b.user?.rating || 0) - (a.user?.rating || 0) || dvKey(b).localeCompare(dvKey(a))); break;
    case 'title_asc':
      list.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'fr')); break;
    case 'year_desc':
      list.sort((a, b) => {
        const ya = a.year || 0, yb = b.year || 0;
        if (ya === yb) return (a.title || '').localeCompare(b.title || '', 'fr');
        return yb - ya;
      }); break;
    case 'year_asc':
      list.sort((a, b) => {
        const ya = a.year || 9999, yb = b.year || 9999;  // nulls last
        if (ya === yb) return (a.title || '').localeCompare(b.title || '', 'fr');
        return ya - yb;
      }); break;
  }
}

function updateFilterBadge() {
  const f = state.filters;
  const surVus = f.status !== 'a_voir'; // comme applyFilters
  let active = FILTRES_LISTES.map(([, k]) => k).filter(k => f[k] && (surVus || (k !== 'yearvu' && k !== 'mois'))).length;
  if (f.ratings.size > 0 && surVus) active++;
  const badge = document.getElementById('filter-badge');
  if (active > 0) {
    badge.style.display = '';
    badge.textContent = active;
  } else {
    badge.style.display = 'none';
  }
}

// ============================================================
// RENDER GRID
// ============================================================
function renderGrid(opts) {
  opts = opts || {};
  const grid = document.getElementById('grid');
  // Rendu plein : libérer les observations d'affiches des cartes remplacées
  // (les éléments hors DOM jamais intersectés resteraient enregistrés)
  if (!opts.append && posterObserver) posterObserver.disconnect();
  const empty = document.getElementById('empty');
  const loadMoreWrap = document.getElementById('load-more-wrap');
  document.getElementById('discover-more-wrap').style.display = 'none';
  const total = state.filtered.length;
  document.getElementById('result-count').textContent = total;

  if (total === 0) {
    grid.innerHTML = '';
    empty.style.display = '';
    loadMoreWrap.style.display = 'none';
    return;
  }
  empty.style.display = 'none';

  const visible = state.filtered.slice(0, state.page * state.pageSize);
  // « Charger plus » (append) : n'ajouter que la nouvelle tranche —
  // reconstruire les centaines de cartes déjà affichées devient
  // quadratique au fil des pages
  const start = opts.append ? Math.min(grid.children.length, visible.length) : 0;
  if (!opts.append) grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const f of visible.slice(start)) frag.appendChild(buildCard(f));
  grid.appendChild(frag);
  fillCardMeta();

  if (visible.length < total) {
    loadMoreWrap.style.display = '';
    document.getElementById('load-more').textContent =
      `charger plus (${total - visible.length} restants)`;
  } else {
    loadMoreWrap.style.display = 'none';
  }
}

// Lazy-load des affiches : l'URL attend dans data-poster jusqu'à l'approche
// du viewport — sinon les 60 cartes d'une page chargent toutes leurs images
// d'un coup. rootMargin large pour précharger juste avant l'arrivée.
const posterObserver = ('IntersectionObserver' in window)
  ? new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        showPoster(e.target, e.target.dataset.poster);
        delete e.target.dataset.poster;
        posterObserver.unobserve(e.target);
      }
    }, { rootMargin: '400px' })
  : null;

function setLazyPoster(el, url) {
  if (posterObserver) {
    el.dataset.poster = url;
    posterObserver.observe(el);
  } else {
    showPoster(el, url);
  }
}

// Affiche injoignable (image retirée de TMDB, réseau coupé) : la carte
// retombe sur son titre, comme une carte sans affiche. L'image témoin
// réutilise le téléchargement du fond, sans le doubler.
function showPoster(el, url) {
  el.style.backgroundImage = `url(${url})`;
  const probe = new Image();
  probe.onerror = () => {
    el.style.backgroundImage = '';
    el.classList.add('empty');
    el.prepend(el.closest('.card')?.querySelector('.card-title')?.textContent || '');
  };
  probe.src = url;
}

function buildCard(f) {
  const card = document.createElement('div');
  card.className = 'card' + (f.user?.statut === 'a_voir' ? ' to-watch' : '');
  card.tabIndex = 0;
  card.setAttribute('role', 'button'); // Entrée ou Espace ouvre la fiche
  card.addEventListener('click', () => openModal(f));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openModal(f); }
  });

  const poster = document.createElement('div');
  poster.className = 'poster' + (f.poster ? '' : ' empty');
  if (f.poster) setLazyPoster(poster, tmdbResize(f.poster, 'w342'));
  else poster.textContent = displayTitle(f.id, f.title);
  card.appendChild(poster);

  // rating badge
  if (f.user?.rating) {
    const badge = document.createElement('div');
    badge.className = 'rating-badge' + (f.user.favorite ? ' favorite' : '');
    badge.innerHTML = f.user.favorite
      ? '❤'
      : `<span class="star">★</span>${Number(f.user.rating) || ''}`; // un nombre, jamais du HTML venu de films.json
    poster.appendChild(badge);
  }

  // À voir badge
  if (f.user?.statut === 'a_voir') {
    const a = document.createElement('div');
    a.className = 'a-voir-badge';
    a.textContent = 'à voir';
    poster.appendChild(a);
  }

  // « à lyon » : film à voir qui passe cette semaine dans une salle suivie
  // (la pastille « au ciné », films en salles en France, a été retirée le
  // 2026-11-17 à la demande du propriétaire)
  const passeALyon = f.user?.statut === 'a_voir' && aLyon(f.id);

  // « canal+ » : disponible avec l'abonnement Canal+ (Apple TV compris, pas OCS)
  if (canalSet.has(f.id)) {
    const c = document.createElement('div');
    c.className = 'canal-badge';
    c.textContent = 'canal+';
    poster.appendChild(c);
  }

  if (passeALyon) poster.appendChild(etiquetteLyon());

  // meta (title + year)
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.innerHTML = `
    <p class="card-title">${escapeHtml(displayTitle(f.id, f.title) || 'sans titre')}</p>
    <div class="card-meta-line">
      <span class="card-year">${escapeHtml(cardDateLabel(f.id, f.release_date, f.year) || '?')}${f.type === 'tv' ? ' · série' : ''}</span>
      <span class="card-director"></span>
    </div>`;
  card.appendChild(meta);
  // réalisateur : nom latinisé (résolu à la demande si l'un d'eux ne l'est pas)
  // date : sortie française, résolue à la demande (fillCardMeta)
  card.dataset.filmId = f.id;
  card.dataset.release = f.release_date || '';
  if (f.tmdb_id) card.dataset.tmdbId = f.tmdb_id;
  card.dataset.mediaType = f.type || 'movie';
  const pd = provisionalDirector(f.id);
  if (pd) meta.querySelector('.card-director').textContent = pd;

  return card;
}

// ============================================================
// VIEW MANAGEMENT (à voir / vus / discover / reco)
// ============================================================
function setView(view) {
  state.view = view;
  // Update tab active states
  document.querySelectorAll('#status-tabs .tab').forEach(x => x.classList.remove('active'));
  const activeTab = document.querySelector(`#status-tabs .tab[data-view="${view}"]`);
  if (activeTab) activeTab.classList.add('active');

  const isCollection = (view === 'a_voir' || view === 'vu');
  const isDiscover = view === 'discover';
  const isExplorer = view === 'explorer';
  const isReco = view === 'reco';

  // Show/hide UI per view
  document.getElementById('collection-controls').style.display = isCollection ? '' : 'none';
  document.getElementById('filter-panel').classList.remove('open');
  // Resynchroniser le bouton du tiroir (label + aria) sur l'état fermé
  const ftBtn = document.getElementById('filter-toggle');
  if (ftBtn) {
    ftBtn.setAttribute('aria-expanded', 'false');
    const ftLabel = document.getElementById('filter-toggle-label');
    if (ftLabel) ftLabel.textContent = '+ filtres';
  }
  document.getElementById('discover-header').style.display = isDiscover ? '' : 'none';
  document.getElementById('explorer-header').style.display = isExplorer ? '' : 'none';
  document.getElementById('reco-header').style.display = isReco ? '' : 'none';
  document.getElementById('person-header').style.display = 'none';

  // Trigger view-specific render
  if (isCollection) {
    state.filters.status = view;
    state.sort = TAB_SORT_DEFAULTS[view] || 'date_vue_desc';
    document.getElementById('sort').value = state.sort;
    applyFilters();
  } else if (isDiscover) {
    initDiscoverFilterOptions();
    // Une recherche était affichée (retour d'une fiche, d'une filmographie,
    // d'un autre onglet) : la rendre, pas la catégorie sous une case remplie
    const q = (document.getElementById('discover-search').value || '').trim();
    if (q.length >= 2) handleDiscoverSearch(q);
    else fetchAndRenderDiscover(state.discoverCategory);
  } else if (isExplorer) {
    initDiscoverFilterOptions();
    afficherExplorer();
  } else if (isReco) {
    fetchAndRenderReco();
  }
  majHabillage(); // bandeau de la page tout de suite, avant même la grille
}

// ============================================================
// DISCOVER VIEW
// ============================================================
// Catégories sans fenêtre de dates imposée : la décennie s'y applique
// (« au cinéma » et « prochainement » ont la leur)
const discoverAvecPeriode = category => category === 'trending' || category === 'canal' || category === 'explorer';

// Tri par défaut : « canal+ » montre d'abord les sorties récentes (les films
// récents arrivent sur Canal+ environ 6 mois après la salle), « prochainement »
// les sorties en salle en France les plus proches (cette semaine, puis la
// suivante…), « à lyon » les films selon les goûts du propriétaire (voir
// classerSelonGouts), « au cinéma » et « tendances » la popularité. Le tri
// choisi sur « canal+ », « prochainement » ou « à lyon » leur reste propre.
const discoverSortDefaut = category => DISCOVER_TRI_DEFAUT[category] || 'popularity.desc';

// Filtres effectifs pour une catégorie : la décennie ne s'applique que sur
// « tendances » et « canal+ »
function discoverEffectiveFilters(category) {
  const f = state.discoverFilters;
  return {
    genre: f.genre || '',
    country: f.country || '',
    decade: discoverAvecPeriode(category) ? (f.decade || '') : '',
    sort: (category in state.discoverSortsPropres ? state.discoverSortsPropres[category] : f.sort)
      || discoverSortDefaut(category),
  };
}

// Clé de cache/course : la même catégorie avec d'autres filtres est un
// autre jeu de résultats
function discoverCacheKey(category) {
  const f = discoverEffectiveFilters(category);
  return [category, f.genre, f.country, f.decade, f.sort].join('|');
}

// Options des filtres découvrir, remplies au premier passage dans la vue
let discoverCountriesLoaded = false;
let discoverGenresLoaded = false;
async function initDiscoverFilterOptions() {
  if (!discoverCountriesLoaded) {
    discoverCountriesLoaded = true;
    // Pays : la table ISO déjà utilisée pour les fiches, en français, triée par nom
    // (mêmes listes pour Découvrir et Explorer)
    const pays = Object.entries(ISO_TO_COUNTRY)
      .map(([code, name]) => [code, countryFr(name)])
      .sort((a, b) => a[1].localeCompare(b[1], 'fr'));
    for (const csel of [document.getElementById('discover-country'), document.getElementById('explorer-country')]) {
      pays.forEach(([code, name]) => {
        const o = document.createElement('option');
        o.value = code;
        o.textContent = name.toLowerCase();
        csel.appendChild(o);
      });
    }
    // Décennies (pertinentes sur « tendances », « canal+ » et Explorer)
    for (const dsel of [document.getElementById('discover-decade'), document.getElementById('explorer-decade')]) {
      for (let d = 2020; d >= 1950; d -= 10) {
        const o = document.createElement('option');
        o.value = String(d);
        o.textContent = 'années ' + d;
        dsel.appendChild(o);
      }
    }
  }
  if (!discoverGenresLoaded) {
    try {
      const r = await tmdbFetch(`${TMDB_BASE}/genre/movie/list?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR`);
      if (!r.ok) return;
      const genres = (await r.json()).genres || [];
      for (const gsel of [document.getElementById('discover-genre'), document.getElementById('explorer-genre')]) {
        genres.forEach(g => {
          const o = document.createElement('option');
          o.value = g.id;
          o.textContent = g.name.toLowerCase();
          gsel.appendChild(o);
        });
      }
      discoverGenresLoaded = true;
    } catch { /* réseau — retenté au prochain passage dans la vue */ }
  }
}

const discoverEnCours = new Map(); // « clé de liste|nombre » -> lecture TMDB en cours

// Liste d'une catégorie : celle déjà lue, sinon une seule lecture TMDB par
// liste (un second clic, un aller-retour d'onglet, une recherche pendant le
// chargement attendent la même ; « à lyon » : ~330 appels TMDB)
function lireCategorie(category, onProgress) {
  const cacheKey = discoverCacheKey(category);
  if (state.discoverCache[cacheKey]) return Promise.resolve(state.discoverCache[cacheKey]);
  const limite = state.discoverLimits[cacheKey] || DISCOVER_COUNT;
  let lecture = discoverEnCours.get(cacheKey + '|' + limite);
  if (!lecture) {
    lecture = tmdbBrowse(category, discoverEffectiveFilters(category), limite, onProgress)
      .then(results => { state.discoverCache[cacheKey] = results; return results; })
      .finally(() => discoverEnCours.delete(cacheKey + '|' + limite));
    discoverEnCours.set(cacheKey + '|' + limite, lecture);
  }
  return lecture;
}

// En-tête de Découvrir pour une catégorie : pastille active, filtres, tri,
// texte de la case de recherche (qui cherche dans cette catégorie)
function majEnteteDiscover(category) {
  state.discoverCategory = category;
  // Update active pill
  document.querySelectorAll('#discover-categories .explorer-cat').forEach(p => p.classList.toggle('active', p.dataset.cat === category));
  // La décennie n'a de sens que sur « tendances » et « canal+ »
  const decadeSel = document.getElementById('discover-decade');
  if (decadeSel) decadeSel.disabled = !discoverAvecPeriode(category);
  // Marquage visuel des filtres actifs
  ['discover-genre', 'discover-country', 'discover-decade'].forEach(id => {
    const sel = document.getElementById(id);
    if (sel) sel.classList.toggle('active', !!sel.value && !sel.disabled);
  });
  const sortSel = document.getElementById('discover-sort');
  if (sortSel) {
    // « dates les plus proches » n'a de sens que pour « prochainement », et
    // « sorties récentes » (de la plus récente à la plus ancienne) pas pour lui
    sortSel.querySelector('option[value="release_date.asc"]').hidden = category !== 'upcoming';
    sortSel.querySelector('option[value="gouts"]').hidden = category !== 'lyon';
    sortSel.querySelector('option[value="primary_release_date.desc"]').hidden = category === 'upcoming';
    sortSel.value = discoverEffectiveFilters(category).sort; // le tri de cette catégorie
    sortSel.classList.toggle('active', sortSel.value !== discoverSortDefaut(category));
  }
  const pill = document.querySelector(`#discover-categories .explorer-cat[data-cat="${category}"]`);
  document.getElementById('discover-search').setAttribute('aria-label', 'chercher dans « ' + (pill ? pill.textContent : category) + ' »');
}

async function fetchAndRenderDiscover(category) {
  majEnteteDiscover(category);
  const grid = document.getElementById('grid');
  const countEl = document.getElementById('result-count');
  const resultsHeader = document.getElementById('results-header');
  resultsHeader.style.display = '';

  // Session cache
  const cacheKey = discoverCacheKey(category);
  if (state.discoverCache[cacheKey]) {
    renderTmdbGrid(state.discoverCache[cacheKey]);
    return;
  }

  document.getElementById('empty').style.display = 'none'; // pas de « aucun film » sous l'attente
  grid.innerHTML = '<div style="grid-column: 1/-1; min-height: 100vh; text-align: center; padding: 40px; color: var(--ink-mute); font-style: italic;">chargement tmdb…<br><span id="discover-progress"></span></div>';
  countEl.textContent = '…';
  // La vue, la catégorie, les filtres ou une recherche tapée entre-temps
  // (case remplie) ont pu changer pendant le chargement : ne pas écraser la grille
  const perimee = () => state.view !== 'discover' || cacheKey !== discoverCacheKey(state.discoverCategory)
    || (document.getElementById('discover-search').value || '').trim().length >= 2;
  try {
    const results = await lireCategorie(category, (fait, total) => {
      // Progression seulement sur l'écran de chargement de cette liste
      const el = document.getElementById('discover-progress');
      if (el && cacheKey === discoverCacheKey(state.discoverCategory)) el.textContent = 'classement selon tes goûts : ' + fait + ' / ' + total;
    });
    if (perimee()) return;
    renderTmdbGrid(results);
  } catch (e) {
    if (perimee()) return;
    grid.innerHTML = grilleErreur(e);
    countEl.textContent = '0';
  }
}

// « charger plus de films » (« canal+ », « prochainement ») : la même liste, 40
// films plus loin. Elle est relue en entier avec plus de pages TMDB : le
// rééquilibrage choisit les mêmes films pour les premières places, les
// suivants s'ajoutent dessous (la page ne bouge pas).
const DISCOVER_PLUS = ['canal', 'upcoming', 'lyon'];
let discoverPlusEnCours = false;
async function loadMoreDiscover() {
  if (discoverPlusEnCours) return;
  const category = state.discoverCategory;
  const cacheKey = discoverCacheKey(category);
  const btn = document.getElementById('discover-more');
  const limite = (state.discoverLimits[cacheKey] || DISCOVER_COUNT) + DISCOVER_COUNT;
  discoverPlusEnCours = true;
  btn.disabled = true;
  btn.textContent = 'chargement…';
  try {
    // Liste déjà lue en entier (« canal+ » par date) : la suite, sans relire TMDB
    const precedent = state.discoverCache[cacheKey];
    const results = precedent && precedent.tout
      ? Object.assign(precedent.tout.slice(0, limite), { encore: precedent.tout.length > limite, tout: precedent.tout })
      : await tmdbBrowse(category, discoverEffectiveFilters(category), limite);
    state.discoverLimits[cacheKey] = limite;
    state.discoverCache[cacheKey] = results;
    // Autre vue, autre catégorie ou recherche en cours : la liste attendra
    const recherche = (document.getElementById('discover-search').value || '').trim();
    if (state.view !== 'discover' || cacheKey !== discoverCacheKey(state.discoverCategory) || recherche.length >= 2) return;
    renderTmdbGrid(results);
  } catch (e) {
    showToast(messageErreur(e), 'error');
  } finally {
    discoverPlusEnCours = false;
    btn.disabled = false;
    btn.textContent = 'charger plus de films';
  }
}

// Un résultat dont un titre (français, d'origine) contient la recherche :
// accents, majuscules, apostrophes ignorés, comme dans la collection
function titreCorrespond(it, query) {
  const q = normSearch(query);
  return [it.title, it.original_title, it.name, it.original_name, displayTitle((it.media_type || 'movie') + '-' + it.id, '')]
    .some(t => t && normSearch(t).includes(q));
}

// Case de recherche de Découvrir (depuis le 2026-11-13) : elle cherche dans
// la catégorie affichée seulement, avec ses filtres. La recherche dans tout
// TMDB est dans l'onglet « explorer ».
// - « à lyon » : tout le programme de la semaine, pas seulement les films affichés ;
// - « canal+ » : la recherche TMDB, gardée si le film ou la série est dans
//   l'abonnement (la même liste que la pastille « canal+ ») ;
// - « au cinéma », « tendances », « prochainement » : la liste lue (et ce que
//   « charger plus » y a ajouté).
async function rechercherDansCategorie(category, query) {
  if (category === 'lyon') return tmdbBrowse('lyon', { ...discoverEffectiveFilters('lyon'), q: query }, Infinity);
  if (category === 'canal') {
    if (canalPret) await canalPret;
    return (await tmdbSearch(query)).filter(it => canalSet.has((it.media_type || 'movie') + '-' + it.id));
  }
  return (await lireCategorie(category)).filter(it => titreCorrespond(it, query));
}

let discoverSearchSeq = 0;
let discoverDerniereRecherche = null; // { cle, results } : rendue sans relire au retour
async function handleDiscoverSearch(query) {
  // Jeton de séquence : une réponse lente ne doit pas écraser celle d'une frappe plus récente
  const seq = ++discoverSearchSeq;
  const category = state.discoverCategory;
  if (!query || query.length < 2) {
    fetchAndRenderDiscover(category); // la liste de la catégorie
    return;
  }
  majEnteteDiscover(category);
  document.getElementById('results-header').style.display = '';
  const cle = discoverCacheKey(category) + '|' + query;
  if (discoverDerniereRecherche && discoverDerniereRecherche.cle === cle) {
    renderTmdbGrid(discoverDerniereRecherche.results);
    return;
  }
  const grid = document.getElementById('grid');
  const countEl = document.getElementById('result-count');
  document.getElementById('empty').style.display = 'none';
  grid.innerHTML = '<div style="grid-column: 1/-1; min-height: 100vh; text-align: center; padding: 40px; color: var(--ink-mute); font-style: italic;">recherche…</div>';
  countEl.textContent = '…';
  // L'utilisateur a pu changer de vue, de catégorie, de filtre, relancer une
  // recherche ou vider la case pendant le chargement
  const perimee = () => seq !== discoverSearchSeq || state.view !== 'discover'
    || discoverCacheKey(state.discoverCategory) + '|' + query !== cle
    || (document.getElementById('discover-search').value || '').trim() !== query;
  try {
    const results = await rechercherDansCategorie(category, query);
    if (perimee()) return;
    discoverDerniereRecherche = { cle, results };
    renderTmdbGrid(results);
  } catch (e) {
    if (perimee()) return;
    grid.innerHTML = grilleErreur(e);
    countEl.textContent = '0';
  }
}

// ============================================================
// EXPLORER : recherche dans tout TMDB
// ============================================================
// Onglet ajouté le 2026-11-13 entre « découvrir » et « reco » : films, séries
// et réals de tout le catalogue TMDB (c'était avant la case de Découvrir).
// Mêmes filtres que Découvrir (genre, pays, période, tri, « masquer ma
// collec »), à eux : state.explorerFilters.
// - Avec une recherche : les résultats de TMDB, filtrés et triés ici (la
//   recherche TMDB ne filtre pas). Le pays vient du profil de chaque film
//   (recoProfile, gardé 60 jours), lu pour les 80 premiers résultats au plus.
// - Sans recherche, avec un filtre ou un tri : tout le catalogue de films
//   TMDB filtré (/discover/movie, comme « tendances » filtré).
// - Ni l'un ni l'autre : ce qu'on peut y chercher.
let explorerSeq = 0;
let explorerDerniere = null; // { q, results } : la réponse TMDB, refiltrée sans relecture
const explorerListes = new Map(); // filtres -> lecture du catalogue (sans recherche), pour la visite
// Genres TMDB : quelques genres de séries ont un autre numéro que celui des films
const GENRE_SERIE = { 28: 10759, 12: 10759, 878: 10765, 14: 10765, 10752: 10768 };

function explorerFiltresActifs(f) {
  return !!(f.genre || f.country || f.decade || f.sort !== 'pertinence');
}

// Résultats d'une recherche passés aux filtres et au tri d'Explorer (40 au plus)
async function filtrerRecherche(items, f) {
  let out = items;
  if (f.genre) {
    const g = Number(f.genre);
    out = out.filter(it => (it.genre_ids || []).includes(it.media_type === 'tv' ? (GENRE_SERIE[g] || g) : g));
  }
  if (f.decade) {
    const d = parseInt(f.decade, 10);
    out = out.filter(it => {
      const a = parseInt((it.release_date || it.first_air_date || '').slice(0, 4), 10);
      return a >= d && a <= d + 9;
    });
  }
  if (f.country) {
    out = out.slice(0, 80);
    const cache = loadRecoProfiles();
    const type = it => it.media_type === 'tv' ? 'tv' : 'movie';
    await mapWithConcurrency(out, 6, it => recoProfile(cache, type(it), it.id, true));
    saveRecoProfiles(cache);
    out = out.filter(it => (cache.get(type(it) + '-' + it.id)?.p || []).includes(f.country));
  }
  const date = it => it.release_date || it.first_air_date || '';
  if (f.sort === 'popularity.desc') out = [...out].sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  else if (f.sort === 'vote_average.desc') {
    // Les notes à moins de 20 votes ne disent pas grand-chose : après les autres
    const fiable = it => (it.vote_count || 0) >= 20 ? 1 : 0;
    out = [...out].sort((a, b) => fiable(b) - fiable(a) || (b.vote_average || 0) - (a.vote_average || 0));
  } else if (f.sort === 'primary_release_date.desc') {
    out = [...out].sort((a, b) => date(b).localeCompare(date(a)));
  }
  return out.slice(0, 40);
}

// Listes actives et case de tri, comme sur Découvrir
function majEnteteExplorer() {
  const f = state.explorerFilters;
  [['explorer-genre', f.genre], ['explorer-country', f.country], ['explorer-decade', f.decade]].forEach(([id, v]) => {
    const sel = document.getElementById(id);
    sel.classList.toggle('active', !!v);
  });
  document.getElementById('explorer-sort').classList.toggle('active', f.sort !== 'pertinence');
  document.getElementById('explorer-hide-collection').classList.toggle('active', f.hideCollection);
}

async function afficherExplorer() {
  const seq = ++explorerSeq; // une réponse encore en route ne remplit plus la grille
  const q = (document.getElementById('explorer-search').value || '').trim();
  const f = { ...state.explorerFilters };
  majEnteteExplorer();
  const grid = document.getElementById('grid');
  const countEl = document.getElementById('result-count');
  ['discover-more-wrap', 'load-more-wrap'].forEach(id => { document.getElementById(id).style.display = 'none'; });
  if (q.length < 2 && !explorerFiltresActifs(f)) {
    if (posterObserver) posterObserver.disconnect();
    state.lastTmdbItems = [];
    ['results-header', 'empty'].forEach(id => { document.getElementById(id).style.display = 'none'; });
    grid.innerHTML = '<div class="explorer-invite">tape au moins deux lettres : un titre de film ou de série, un nom de réal ou d’acteur·ice. une année à la fin précise la recherche (ex. « play 2019 »). sans recherche, les filtres parcourent tous les films.</div>';
    return;
  }
  document.getElementById('results-header').style.display = '';
  const attente = texte => {
    document.getElementById('empty').style.display = 'none';
    grid.innerHTML = `<div style="grid-column: 1/-1; min-height: 100vh; text-align: center; padding: 40px; color: var(--ink-mute); font-style: italic;">${texte}</div>`;
    countEl.textContent = '…';
  };
  // Autre frappe, autre filtre, autre vue pendant la lecture : ne rien écraser
  const perimee = () => seq !== explorerSeq || state.view !== 'explorer'
    || (document.getElementById('explorer-search').value || '').trim() !== q;
  try {
    let items;
    if (q.length >= 2) {
      if (!explorerDerniere || explorerDerniere.q !== q) {
        attente('recherche…');
        const results = await tmdbSearch(q);
        if (perimee()) return;
        explorerDerniere = { q, results };
      }
      items = await filtrerRecherche(explorerDerniere.results, f);
    } else {
      const cle = [f.genre, f.country, f.decade, f.sort].join('|');
      if (!explorerListes.has(cle)) {
        attente('chargement tmdb…');
        const lecture = tmdbBrowse('explorer', { ...f, sort: f.sort === 'pertinence' ? 'popularity.desc' : f.sort }, DISCOVER_COUNT);
        lecture.catch(() => explorerListes.delete(cle)); // une erreur se relit au passage suivant
        explorerListes.set(cle, lecture);
      }
      items = await explorerListes.get(cle);
    }
    if (perimee()) return;
    renderTmdbGrid(items);
  } catch (e) {
    if (perimee()) return;
    grid.innerHTML = grilleErreur(e);
    countEl.textContent = '0';
  }
}

function renderTmdbGrid(items) {
  const grid = document.getElementById('grid');
  if (posterObserver) posterObserver.disconnect();
  const countEl = document.getElementById('result-count');
  const emptyEl = document.getElementById('empty');
  const loadMoreWrap = document.getElementById('load-more-wrap');
  if (loadMoreWrap) loadMoreWrap.style.display = 'none';
  const plus = state.view === 'discover' && DISCOVER_PLUS.includes(state.discoverCategory)
    && items && items === state.discoverCache[discoverCacheKey(state.discoverCategory)] && items.encore;
  document.getElementById('discover-more-wrap').style.display = plus ? '' : 'none';

  // Liste brute mémorisée : « masquer ma collec » re-rend sans refetch
  state.lastTmdbItems = items || [];
  let shown = state.lastTmdbItems;
  const masquer = state.view === 'explorer' ? state.explorerFilters.hideCollection : state.discoverFilters.hideCollection;
  if (masquer) {
    const inCollec = new Set(state.films.map(f => f.id));
    shown = shown.filter(it => !inCollec.has((it.media_type || 'movie') + '-' + it.id));
  }

  grid.innerHTML = '';
  if (shown.length === 0) {
    countEl.textContent = '0';
    emptyEl.style.display = '';
    return;
  }
  emptyEl.style.display = 'none';
  countEl.textContent = shown.length;
  const listeCanal = state.view === 'discover' && state.discoverCategory === 'canal'
    && items === state.discoverCache[discoverCacheKey('canal')];
  for (const item of shown) {
    grid.appendChild(buildTmdbCard(item, listeCanal));
  }
  fillCardMeta();
}

// ============================================================
// FILMOGRAPHIE (vue « personne »)
// ============================================================
// Un clic sur un nom (fiche, tops des stats) ouvre la filmographie de la
// personne dans la grille : onglets réalisation / interprétation, « vu X sur
// Y » sur ce qui est sorti, projets à venir en tête. Films, séries et
// courts-métrages compris, documentaires réalisés aussi ; pas les apparitions
// dans des documentaires, ni les émissions (talk-shows, infos, téléréalité)
// et apparitions télé « dans son propre rôle ».
// Les films de la collection gardent leur carte (note, « à voir »).
let personSeq = 0;
let personReturn = null; // vue (et page) d'où l'on vient, pour « retour »
const personIdCache = new Map(); // 'real|Nom' -> id TMDB

// Retrouver la personne TMDB d'un nom : par les crédits du film d'où l'on
// vient, puis d'autres films de la collection où le nom figure (pas de
// confusion entre homonymes), en dernier recours par une recherche par nom.
async function resolvePersonId(name, role, ctxFilmId) {
  const cle = role + '|' + name;
  if (personIdCache.has(cle)) return personIdCache.get(cle);
  const cible = normSearch(name);
  const memeNom = p => [p.name, p.original_name, bestPersonName(p)].some(n => n && normSearch(n) === cible);
  const films = ctxFilmId ? [ctxFilmId] : [];
  for (const f of state.films) {
    if (films.length >= 4) break;
    const present = role === 'real'
      ? (f.director || '').split(',').map(s => s.trim()).includes(name)
      : (f.cast || []).includes(name);
    if (present && f.tmdb_id && !films.includes(f.id)) films.push(f.id);
  }
  let id = null;
  for (const fid of films) {
    const type = fid.startsWith('tv-') ? 'tv' : 'movie';
    const d = await tmdbJson(`${TMDB_BASE}/${type}/${fid.slice(type.length + 1)}?api_key=${encodeURIComponent(admin.tmdbKey)}&append_to_response=credits`);
    if (!d) continue;
    const gens = role === 'real'
      ? (type === 'tv' ? (d.created_by || []) : (d.credits?.crew || []).filter(c => c.job === 'Director'))
      : (d.credits?.cast || []);
    // Nom latinisé par le site (réal coréen, japonais…) : un seul réal, c'est lui
    const p = gens.find(memeNom) || (role === 'real' && gens.length === 1 ? gens[0] : null);
    if (p) { id = p.id; break; }
  }
  if (!id) {
    const s = await tmdbJson(`${TMDB_BASE}/search/person?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR&query=${encodeURIComponent(name)}`);
    id = s?.results?.[0]?.id || null;
  }
  if (id) personIdCache.set(cle, id);
  return id;
}

function personCredits(d) {
  const cc = d.combined_credits || {};
  const BRUIT_TV = [10763, 10764, 10767]; // infos, téléréalité, talk-shows
  const autoPortrait = /^(self|himself|herself|themselves|lui-même|elle-même)\b/i;
  const sansDoublon = list => {
    const vus = new Map();
    for (const it of list) {
      const item = { ...it, media_type: it.media_type || 'movie' };
      const k = item.media_type + '-' + item.id;
      if (!vus.has(k)) vus.set(k, item);
    }
    return [...vus.values()];
  };
  const DOCUMENTAIRE = 99; // genre TMDB, films et séries
  return {
    real: sansDoublon((cc.crew || []).filter(c => c.job === 'Director' || c.job === 'Creator')),
    // Interprétation : ni apparitions dans des documentaires (interview,
    // narration, « dans son propre rôle »), ni émissions télé
    jeu: sansDoublon((cc.cast || []).filter(c => !(c.genre_ids || []).includes(DOCUMENTAIRE)
      && !((c.media_type === 'tv') &&
        ((c.genre_ids || []).some(g => BRUIT_TV.includes(g)) || autoPortrait.test(c.character || ''))))),
  };
}

// Sortis (du plus récent au plus ancien) / à venir (date future ou inconnue)
function personSplit(items) {
  const today = aujourdhuiParis();
  const date = it => it.release_date || it.first_air_date || '';
  const sortis = items.filter(it => date(it) && date(it) <= today).sort((a, b) => date(b).localeCompare(date(a)));
  const aVenir = items.filter(it => !date(it) || date(it) > today)
    .sort((a, b) => (date(a) || '9999').localeCompare(date(b) || '9999'));
  return { sortis, aVenir };
}
const personStatut = it => state.films.find(f => f.id === it.media_type + '-' + it.id)?.user?.statut || null;

// tab : onglet à rouvrir (retour par l'historique)
async function openPerson(name, role, ctxFilmId, tab) {
  const seq = ++personSeq;
  const entree = state.view !== 'person'; // pas un simple changement d'onglet
  if (state.view !== 'person') {
    personReturn = {
      page: document.getElementById('stats-page').classList.contains('active') ? 'stats' : 'collection',
      view: state.view,
      scroll: window.scrollY,
    };
  }
  closeModal();
  showPage('collection');
  state.view = 'person';
  majHabillage(); // pas de bandeau de page sur une filmographie
  state.person = { nom: name, role, ctx: ctxFilmId || null, tab: tab || (role === 'real' ? 'real' : 'jeu'), data: null, real: [], jeu: [] };
  document.querySelectorAll('#status-tabs .tab').forEach(t => t.classList.remove('active'));
  document.getElementById('collection-controls').style.display = 'none';
  document.getElementById('filter-panel').classList.remove('open');
  document.getElementById('discover-header').style.display = 'none';
  document.getElementById('explorer-header').style.display = 'none';
  document.getElementById('reco-header').style.display = 'none';
  document.getElementById('load-more-wrap').style.display = 'none';
  document.getElementById('discover-more-wrap').style.display = 'none';
  document.getElementById('empty').style.display = 'none';
  document.getElementById('person-header').style.display = '';
  // Clavier : la sélection va au bouton « ← retour » (la fiche d'où l'on vient a disparu)
  if (entree) document.getElementById('person-back').focus({ preventScroll: true });
  document.getElementById('person-id').innerHTML = `
    <div><h2 class="person-name" data-t="${escapeHtml(name)}">${escapeHtml(name)}</h2>
    <div class="person-meta">chargement de la filmographie…</div></div>`;
  document.getElementById('person-tabs').innerHTML = '';
  document.getElementById('person-progress').innerHTML = '';
  if (posterObserver) posterObserver.disconnect();
  document.getElementById('grid').innerHTML = '';
  document.getElementById('result-count').textContent = '…';
  navLater('open');

  const id = await resolvePersonId(name, role, ctxFilmId);
  const d = id && await tmdbJson(`${TMDB_BASE}/person/${id}?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR&append_to_response=combined_credits`);
  // Un autre nom a pu être cliqué, ou une autre vue choisie, pendant les requêtes
  if (seq !== personSeq || state.view !== 'person') return;
  if (!d) {
    document.querySelector('#person-id .person-meta').textContent = 'filmographie introuvable (tmdb ne répond pas, réessaie plus tard)';
    document.getElementById('result-count').textContent = '0';
    return;
  }
  Object.assign(state.person, { data: d }, personCredits(d));
  if (!state.person[state.person.tab].length) state.person.tab = state.person.tab === 'real' ? 'jeu' : 'real';
  renderPersonHeader();
  renderPersonGrid();
}

function renderPersonHeader() {
  const P = state.person, d = P.data;
  const photo = safeUrl(tmdbImgUrl(d.profile_path, 'w185'));
  const infos = [];
  const ne = d.gender === 1 ? 'née en ' : d.gender === 2 ? 'né en ' : '';
  if (d.birthday) infos.push(ne + escapeHtml(d.birthday.slice(0, 4)));
  const pays = countryFr(placeToCountry(d.place_of_birth));
  if (pays) infos.push(escapeHtml(pays));
  if (d.deathday) infos.push((d.gender === 1 ? 'morte en ' : 'mort en ') + escapeHtml(d.deathday.slice(0, 4)));
  const tmdb = `https://www.themoviedb.org/person/${encodeURIComponent(d.id)}`;
  document.getElementById('person-id').innerHTML = `
    <div class="person-photo" ${photo ? `style="background-image:url(${photo})"` : ''}></div>
    <div>
      <h2 class="person-name" data-t="${escapeHtml(P.nom)}">${escapeHtml(P.nom)}</h2>
      <div class="person-meta">${infos.join(' · ')}${infos.length ? ' · ' : ''}<a href="${tmdb}" target="_blank" rel="noopener">tmdb ↗</a></div>
    </div>`;
  const onglets = [['real', 'réalisation'], ['jeu', 'interprétation']].filter(([k]) => P[k].length);
  const tabsEl = document.getElementById('person-tabs');
  tabsEl.innerHTML = onglets.map(([k, lib]) =>
    `<button class="explorer-cat${k === P.tab ? ' active' : ''}" data-tab="${k}" aria-pressed="${k === P.tab}">${lib} · ${P[k].length}</button>`).join('');
  tabsEl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    P.tab = b.dataset.tab;
    renderPersonHeader();
    renderPersonGrid();
    navReplace(); // l'historique retient l'onglet choisi
  }));
  const { sortis, aVenir } = personSplit(P[P.tab]);
  const vus = sortis.filter(it => personStatut(it) === 'vu').length;
  const aVoir = P[P.tab].filter(it => personStatut(it) === 'a_voir').length;
  const extra = [aVoir ? `${aVoir} à voir` : '', aVenir.length ? `${aVenir.length} à venir` : ''].filter(Boolean).join(' · ');
  document.getElementById('person-progress').innerHTML = sortis.length ? `
    <div class="person-progress-bar"><span style="width:${(vus * 100 / sortis.length).toFixed(1)}%"></span></div>
    <div class="person-progress-text">vu ${vus} sur ${sortis.length}${extra ? ' · ' + extra : ''}</div>` : '';
}

function renderPersonGrid() {
  const P = state.person;
  if (state.view !== 'person' || !P || !P.data) return;
  const grid = document.getElementById('grid');
  if (posterObserver) posterObserver.disconnect();
  grid.innerHTML = '';
  const items = P[P.tab];
  document.getElementById('result-count').textContent = items.length;
  document.getElementById('empty').style.display = items.length ? 'none' : '';
  const titre = t => { const el = document.createElement('div'); el.className = 'person-grid-title'; el.textContent = t; return el; };
  // Film de la collection : sa propre carte (note, « à voir ») ; sinon carte TMDB
  const carte = it => { const f = state.films.find(x => x.id === it.media_type + '-' + it.id); return f ? buildCard(f) : buildTmdbCard(it); };
  const { sortis, aVenir } = personSplit(items);
  if (aVenir.length) { grid.appendChild(titre(`à venir · ${aVenir.length}`)); aVenir.forEach(it => grid.appendChild(carte(it))); }
  if (sortis.length) { grid.appendChild(titre(`sortis · ${sortis.length}`)); sortis.forEach(it => grid.appendChild(carte(it))); }
  fillCardMeta();
}

// « ← retour » : la vue d'avant, à la même place (sans perdre tri ni filtres)
function closePerson() {
  const r = personReturn || { page: 'collection', view: 'a_voir', scroll: 0 };
  personReturn = null;
  personSeq++;
  state.person = null;
  document.getElementById('person-header').style.display = 'none';
  if (r.view === 'a_voir' || r.view === 'vu') {
    state.view = r.view;
    document.querySelectorAll('#status-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.view === r.view));
    document.getElementById('collection-controls').style.display = '';
    applyFilters({ preservePage: true });
    majHabillage(); // le bandeau revient tout de suite
  } else {
    setView(r.view);
  }
  if (r.page === 'stats') showPage('stats');
  else {
    setTimeout(() => window.scrollTo(0, r.scroll || 0), 120);
    document.querySelector('#status-tabs .tab.active')?.focus({ preventScroll: true });
  }
  navLater('close');
}

// ---- Mémoires du navigateur venues de TMDB : 6 mois au plus ----
// Les conditions de l'API TMDB (§1.C) interdisent de garder plus de 6 mois
// une information obtenue de TMDB. Chaque entrée de ces mémoires garde sa
// date (format { d: 1, e: { id: [valeur, date en ms] } }) ; à l'ouverture de
// la page, celles de plus de 6 mois sont effacées, et relues à la demande.
// L'ancien format, sans date, est effacé une fois : il se reconstruit au fil
// de l'affichage.
const TMDB_CACHE_MAX = 182 * 86400000; // 6 mois
function tmdbMemory(key) {
  const vals = new Map(), dates = new Map();
  let purge = false;
  try {
    const c = JSON.parse(localStorage.getItem(key) || 'null');
    if (c && c.d === 1 && c.e) {
      const now = Date.now();
      for (const k in c.e) {
        const [v, t] = c.e[k];
        if (now - t < TMDB_CACHE_MAX) { vals.set(k, v); dates.set(k, t); } else purge = true;
      }
    } else if (c) purge = true;
  } catch {}
  // keep : quelles entrées enregistrer (les dates de sortie : seulement les passées)
  const save = (keep = () => true) => {
    const now = Date.now(), e = {};
    for (const [k, v] of vals) {
      if (!keep(k, v)) continue;
      if (!dates.has(k)) dates.set(k, now);
      e[k] = [v, dates.get(k)];
    }
    try { localStorage.setItem(key, JSON.stringify({ d: 1, e })); } catch {}
  };
  if (purge) save();
  return { vals, save };
}

// ---- Ce que TMDB a dit d'un film pendant la visite : réal, sortie française ----
// Les listes TMDB ne donnent ni l'un ni l'autre. Le profil du film
// (recoProfile), souvent lu avant les cartes pour classer la liste, les donne
// au passage ; sinon les cartes demandent ce qui manque, en une seule fois
// (append_to_response).
const infosTmdb = new Map();    // 'movie-603' -> { reals: personnes, sortieFr: 'AAAA-MM-JJ' ou '' }
const infosEnCours = new Map(); // demande en route : attendue, jamais doublée
function noterInfos(id, d) {
  const i = infosTmdb.get(id) || {};
  const reals = id.startsWith('tv-') ? (d.created_by || []) : (d.credits || d).crew?.filter(c => c.job === 'Director');
  if (reals) i.reals = reals.map(p => ({ id: p.id, name: p.name, original_name: p.original_name }));
  const pays = (d.release_dates || d).results;
  if (pays) {
    const dates = pays.find(r => r.iso_3166_1 === 'FR')?.release_dates || [];
    const first = type => dates.filter(x => x.type === type).map(x => (x.release_date || '').slice(0, 10)).sort()[0];
    i.sortieFr = first(3) || first(2) || first(4) || '';
  }
  infosTmdb.set(id, i);
}
async function lireInfos(id, tmdbId, veutReals, veutSortie) {
  while (infosEnCours.has(id)) await infosEnCours.get(id);
  const connu = infosTmdb.get(id) || {};
  const r = veutReals && !connu.reals, s = veutSortie && connu.sortieFr === undefined;
  if (r || s) {
    const chemin = id.startsWith('tv-') ? `/tv/${tmdbId}?` : !s ? `/movie/${tmdbId}/credits?`
      : !r ? `/movie/${tmdbId}/release_dates?` : `/movie/${tmdbId}?append_to_response=credits,release_dates&`;
    const lecture = tmdbJson(`${TMDB_BASE}${chemin}api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR`).then(d => {
      if (d) noterInfos(id, d);
      else if (s) infosTmdb.set(id, { ...connu, sortieFr: '' }); // pas redemandée pendant la visite
    });
    infosEnCours.set(id, lecture);
    try { await lecture; } finally { infosEnCours.delete(id); }
  }
  return infosTmdb.get(id) || {};
}

// ---- Réalisateur des cartes (nom latinisé, à droite de l'année) ----
// Les listes TMDB ne renvoient pas le réalisateur, et certains noms (stockés
// ou TMDB) sont en écriture non latine. On résout à la demande via les crédits
// + latinisation (fetchLatinNameById), et on met en cache le nom d'affichage.
const directorMemory = tmdbMemory('films_card_directors');
const directorCache = directorMemory.vals; // id -> nom d'affichage latinisé ('' = aucun)
function persistDirectors() { directorMemory.save(); }
// Déjà résolu (nom latin prêt) ? Pré-remplit le cache pour les noms de la
// collection déjà latins → aucun fetch dans ce cas.
function directorResolved(id) {
  if (directorCache.has(id)) return true;
  const local = state.films.find(f => f.id === id);
  if (local && local.director && !hasNonLatin(local.director)) { directorCache.set(id, local.director); return true; }
  return false;
}
// À afficher tout de suite : résolu, ou brut (éventuellement non latin) en attendant.
function provisionalDirector(id) {
  if (directorCache.has(id)) return directorCache.get(id);
  const local = state.films.find(f => f.id === id);
  return (local && local.director) || '';
}
async function resolveDirector(id, tmdbId) {
  if (directorResolved(id)) return directorCache.get(id) || provisionalDirector(id);
  if (!tmdbId) return provisionalDirector(id);
  const { reals } = await lireInfos(id, tmdbId, true, false);
  const noms = new Set();
  for (const p of reals || []) {
    let nm = bestPersonName(p);
    if (hasNonLatin(nm) && p.id) nm = (await fetchLatinNameById(p.id)) || nm;
    if (nm) noms.add(nm);
  }
  const dir = [...noms].join(', ');
  // TMDB a répondu sans réal (série sans créateur) : « aucun » mémorisé aussi,
  // sinon la fiche était redemandée à chaque rendu de la grille
  if (reals) directorCache.set(id, dir);
  return dir || provisionalDirector(id);
}
// Remplir/latiniser les réalisateurs des cartes affichées (concurrence bornée).
// ---- Titre latin des cartes/fiches ----
// Un titre en écriture non latine (chinois, japonais…) est remplacé par le
// titre anglais fourni par TMDB (ex. 年会不能停 ! -> Johnny Keep Walking!),
// mis en cache pour ne pas refaire la requête.
const titleMemory = tmdbMemory('films_card_titles');
const titleCache = titleMemory.vals;
function persistTitles() { titleMemory.save(); }
function displayTitle(id, raw) {
  if (titleCache.has(id)) return titleCache.get(id);
  return raw || '';
}
async function resolveTitle(id, tmdbId, mediaType, raw) {
  if (titleCache.has(id)) return titleCache.get(id);
  if (!tmdbId || !hasNonLatin(raw || '')) return raw || '';
  let t = '';
  try {
    const path = mediaType === 'tv' ? 'tv' : 'movie';
    const r = await tmdbFetch(`${TMDB_BASE}/${path}/${tmdbId}?api_key=${encodeURIComponent(admin.tmdbKey)}&language=en-US&append_to_response=alternative_titles`);
    if (r.ok) {
      const d = await r.json();
      const cand = d.title || d.name || '';
      if (cand && !hasNonLatin(cand)) t = cand;
      else { // filet : certains films n'ont pas de titre en-US mais un titre alternatif latin
        const list = d.alternative_titles?.titles || d.alternative_titles?.results || [];
        const pick = list.find(x => /^(US|GB)$/.test(x.iso_3166_1 || '') && x.title && !hasNonLatin(x.title))
                  || list.find(x => x.title && !hasNonLatin(x.title));
        if (pick) t = pick.title;
      }
    }
  } catch {}
  if (t) { titleCache.set(id, t); persistTitles(); }
  return t || raw || '';
}

// ---- Date de sortie des cartes : mois/année de sortie en France ----
// TMDB /release_dates, pays FR : sortie en salles (type 3, sinon 2), à défaut
// sortie en ligne (type 4). En attendant la réponse, ou sans date française,
// la date principale de TMDB (souvent la première sortie mondiale). Une date
// française plus de 2 ans après la date principale est une ressortie : ignorée.
// Seules les dates passées sont gardées sur l'appareil ; une sortie à venir ou
// introuvable est revérifiée au chargement suivant (elle peut bouger).
// Séries : TMDB n'a pas de date par pays, on garde la première diffusion.
const releaseFrMemory = tmdbMemory('films_card_release_fr');
const releaseFrCache = releaseFrMemory.vals; // id -> 'AAAA-MM-JJ'
function persistReleaseFr() {
  const today = aujourdhuiParis();
  releaseFrMemory.save((k, d) => d <= today);
}
function monthYear(date) {
  const m = /^(\d{4})-(\d{2})/.exec(date || '');
  return m ? m[2] + '/' + m[1] : '';
}
// Texte de date d'une carte : sortie française, sinon date principale, sinon année
function cardDateLabel(id, date, year) {
  return monthYear(releaseFrCache.get(id)) || monthYear(date) || (year ? String(year) : '');
}
async function resolveReleaseFr(id, tmdbId, primary) {
  let date = (await lireInfos(id, tmdbId, false, true)).sortieFr || '';
  if (date && primary && parseInt(date, 10) - parseInt(primary, 10) > 2) date = '';
  if (date) releaseFrCache.set(id, date);
  return date;
}

async function fillCardMeta() {
  const needsTitle = c => {
    const el = c.querySelector('.card-title');
    return el && hasNonLatin(el.textContent || '');
  };
  const needsDir = c => c.querySelector('.card-director') && !directorResolved(c.dataset.filmId);
  const needsDate = c => c.dataset.mediaType === 'movie' && !releaseFrCache.has(c.dataset.filmId);
  const cards = [...document.querySelectorAll('#grid .card')].filter(c =>
    c.dataset.tmdbId && (needsDir(c) || needsTitle(c) || needsDate(c)));
  if (!cards.length) return;
  let idx = 0, changed = false, datesChanged = false;
  async function worker() {
    while (idx < cards.length) {
      const c = cards[idx++];
      if (!c.isConnected) continue; // grille remplacée entre-temps (autre recherche, catégorie, onglet)
      if (needsTitle(c)) {
        const el = c.querySelector('.card-title');
        const t = await resolveTitle(c.dataset.filmId, c.dataset.tmdbId, c.dataset.mediaType, el.textContent);
        if (t) el.textContent = t;
      }
      // Réal et date manquent tous les deux : lus ensemble
      if (needsDir(c) && needsDate(c)) await lireInfos(c.dataset.filmId, c.dataset.tmdbId, true, true);
      if (needsDir(c)) {
        const dir = await resolveDirector(c.dataset.filmId, c.dataset.tmdbId);
        const span = c.querySelector('.card-director');
        if (span) span.textContent = dir;
        changed = true;
      }
      if (needsDate(c) && await resolveReleaseFr(c.dataset.filmId, c.dataset.tmdbId, c.dataset.release)) {
        const el = c.querySelector('.card-year');
        if (el) el.textContent = cardDateLabel(c.dataset.filmId, c.dataset.release, '');
        datesChanged = true;
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, () => worker()));
  if (changed) persistDirectors();
  if (datesChanged) persistReleaseFr();
}

// sansCanal : la liste « canal+ » elle-même (tous ses films y sont)
function buildTmdbCard(item, sansCanal) {
  const card = document.createElement('div');
  card.className = 'card tmdb-card';
  card.tabIndex = 0;
  card.setAttribute('role', 'button'); // Entrée ou Espace ouvre la fiche
  const id = (item.media_type || 'movie') + '-' + item.id;
  const inCollection = state.films.some(f => f.id === id);
  if (inCollection) card.classList.add('in-collection');

  const posterUrl = item.poster_path ? tmdbImgUrl(item.poster_path, 'w342') : null;
  const release = item.release_date || item.first_air_date || '';
  const title = item.title || item.name || '';

  const poster = document.createElement('div');
  poster.className = 'poster' + (posterUrl ? '' : ' empty');
  if (posterUrl) setLazyPoster(poster, posterUrl);
  else poster.textContent = displayTitle(id, title);
  card.appendChild(poster);

  // "in collection" badge (only on tmdb-card variant)
  if (inCollection) {
    const tag = document.createElement('div');
    tag.className = 'tmdb-in-collec';
    tag.textContent = 'dans ma collec';
    card.appendChild(tag);
  }

  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.innerHTML = `
    <p class="card-title">${escapeHtml(displayTitle(id, title))}</p>
    <div class="card-meta-line">
      <span class="card-year">${escapeHtml(cardDateLabel(id, release, ''))}${item.media_type === 'tv' ? ' · série' : ''}</span>
      <span class="card-director"></span>
    </div>`;
  card.appendChild(meta);
  // réalisateur : rempli tout de suite si connu (collection/cache), sinon lazy
  // date : sortie française, résolue à la demande (fillCardMeta)
  // « canal+ » : disponible avec l'abonnement Canal+
  if (!sansCanal && canalSet.has(id)) {
    const c = document.createElement('div');
    c.className = 'canal-badge';
    c.textContent = 'canal+';
    poster.appendChild(c);
  }
  card.dataset.filmId = id;
  card.dataset.release = release;
  card.dataset.tmdbId = item.id;
  card.dataset.mediaType = item.media_type || 'movie';
  const kd = provisionalDirector(id);
  if (kd) meta.querySelector('.card-director').textContent = kd;

  card.addEventListener('click', () => openTmdbItem(item));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTmdbItem(item); }
  });
  return card;
}

// Open a TMDB item: route to local modal if in collection, else load + show as tmdb-only
async function openTmdbItem(item) {
  const id = (item.media_type || 'movie') + '-' + item.id;
  const existing = state.films.find(f => f.id === id);
  if (existing) {
    openModal(existing);
    return;
  }
  // Open modal with loading state
  const body = document.getElementById('modal-body');
  const bg = document.getElementById('modal-bg');
  bg.style.backgroundImage = '';
  body.innerHTML = '<div style="padding: 60px 20px; text-align: center; color: var(--ink-mute); font-style: italic;">chargement des détails…</div>';
  openModalCtx = { id, tmdbOnly: true }; // fiche en cours de chargement (historique)
  const toujoursLa = () => document.getElementById('modal-backdrop').classList.contains('open') && openModalCtx.id === id;
  showModalBackdrop();
  document.body.style.overflow = 'hidden';
  navLater('open');
  try {
    const detail = await tmdbDetails(item.id, item.media_type || 'movie', true);
    if (detail['watch/providers']) watchCache.set(id, detail['watch/providers'].results?.FR || {});
    // L'utilisateur a pu fermer la fiche, ou en ouvrir une autre, pendant le
    // chargement : ne pas la rouvrir, ne pas remplacer l'autre
    if (!toujoursLa()) return;
    const film = buildFilmFromTmdb(detail, item.media_type || 'movie');
    openModal(film, { tmdbOnly: true });
  } catch (e) {
    if (!toujoursLa()) return;
    body.innerHTML = `<div class="error-inline" style="margin: 20px;">${escapeHtml(messageErreur(e))}</div>`;
  }
}

// ============================================================
// RECO VIEW
// ============================================================
function currentMonthKey() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

function pickRecoSources() {
  const vus = state.films.filter(f => f.user?.statut === 'vu' && f.user?.rating && f.tmdb_id);

  const now = new Date();
  function ageInMonths(dv) {
    if (!dv || dv.startsWith('before-')) return Infinity;
    // Année et mois lus dans le texte : new Date('2026-05-01') est minuit UTC,
    // donc encore avril pour un appareil à l'ouest de Greenwich
    let annee, mois;
    if (/^\d{4}-\d{2}$/.test(dv)) [annee, mois] = dv.split('-').map(Number);
    else if (/^\d{4}$/.test(dv)) [annee, mois] = [Number(dv), 6];
    else return Infinity;
    return (now.getFullYear() - annee) * 12 + (now.getMonth() + 1 - mois);
  }

  // Try 4+ stars in last 6 months
  let sources = vus.filter(f => f.user.rating >= 4 && ageInMonths(f.user.date_vue) <= 6);
  if (sources.length >= 5) return capRecoSources(sources, '4+ étoiles vus dans les 6 derniers mois');

  // Expand to 3+ stars in last 6 months
  sources = vus.filter(f => f.user.rating >= 3 && ageInMonths(f.user.date_vue) <= 6);
  if (sources.length >= 5) return capRecoSources(sources, '3+ étoiles vus dans les 6 derniers mois');

  // Expand to 4+ in last 12 months
  sources = vus.filter(f => f.user.rating >= 4 && ageInMonths(f.user.date_vue) <= 12);
  if (sources.length >= 5) return capRecoSources(sources, '4+ étoiles vus dans les 12 derniers mois');

  // Fallback: all 4+ stars ever
  sources = vus.filter(f => f.user.rating >= 4);
  return capRecoSources(sources, '4+ étoiles (toutes périodes)');
}

// Borne le coût du calcul (cf. RECO.maxSources) : on garde les mieux notés,
// puis les plus récemment vus
function capRecoSources(sources, criteria) {
  const recency = f => { const dv = f.user.date_vue || ''; return dv.startsWith('before-') ? '' : dv; };
  const kept = [...sources]
    .sort((a, b) => b.user.rating - a.user.rating || recency(b).localeCompare(recency(a)))
    .slice(0, RECO.maxSources);
  return { sources: kept, criteria: kept.length < sources.length ? `${criteria}, les ${kept.length} mieux notés` : criteria };
}

// Principe :
// 1) Voisinage — pour chaque film aimé, les films qui lui ressemblent
//    vraiment. Candidats : ses recos et ses « similaires » TMDB. Un candidat
//    n'est retenu que sur preuve de proximité : un thème en commun, le même
//    réal ou des acteurs communs, ou une reco TMDB d'un film assez vu pour
//    qu'elle soit fiable. Le genre seul ne suffit pas (« Drame » ressemble à tout).
// 2) Critères — sur le film PROPOSÉ, jamais sur le film aimé : parmi ses
//    voisins, on favorise ceux réalisés par une femme et on freine les
//    productions américaines. Ils décident quels voisins on garde et pèsent
//    sur le tirage, sans jamais toucher à la proximité elle-même.
// 3) Grille — tirage pondéré par le score, fixé pour le mois, avec une part
//    cible de films de réalisatrices (quand il y en a assez parmi les voisins)
//    et un plafond par film aimé pour qu'elle reste mélangée.
// Modifier un réglage invalide de lui-même le pool en cache (RECO_SIG).
const RECO = {
  maxSources: 30,             // « toutes périodes » peut dépasser 250 films
  minVotes: 20,               // candidats trop confidentiels pour être jugés
  trustRecosFromVotes: 100,   // en dessous, les recos TMDB d'un film sont du bruit
  minProximity: 0.20,
  neighborsPerSource: 8,
  perSourceInGrid: 2,
  proximity: { keywords: 0.50, genres: 0.20, tmdbReco: 0.15, people: 0.15 },
  femaleDirectorBoost: 1.6,   // choix des voisins et poids au tirage
  femaleDirectorShare: 0.5,   // part cible de la grille
  countryMult: { US: 0.6 },   // au prorata des pays de production
  // Mots-clés TMDB qui ne décrivent pas le style : « woman director »
  // réintroduirait en douce un critère sur le film aimé ; scènes post-générique.
  metaKeywords: [187056, 179431, 179430],
};
const RECO_SIG = (() => {
  const str = JSON.stringify(RECO);
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
})();

// Erreur dont le message est déjà une phrase à montrer (messageErreur)
function erreurClaire(message) { return Object.assign(new Error(message), { clair: true }); }
// TMDB n'a pas répondu (sans statut) ou a refusé : ce qui se passe et quoi
// faire, jamais le texte du navigateur (« Failed to fetch »)
function erreurTmdb(statut) {
  return erreurClaire(!statut && navigator.onLine === false ? 'pas de connexion internet : vérifie ton réseau, puis réessaie'
    : !statut ? 'tmdb, le catalogue de films, ne répond pas : vérifie ta connexion, ou réessaie dans quelques minutes'
    : statut === 404 ? 'cette fiche n\'existe plus sur tmdb, le catalogue de films'
    : statut === 429 ? 'trop de demandes à la fois à tmdb : attends une minute, puis réessaie'
    : statut < 500 ? 'tmdb, le catalogue de films, refuse la demande : réessaie plus tard'
    : 'tmdb, le catalogue de films, est en panne : réessaie dans quelques minutes');
}
// Le même message, à la place des films
function grilleErreur(e) {
  return `<div style="grid-column: 1/-1; text-align: center; padding: 40px; color: var(--red);">${escapeHtml(messageErreur(e))}</div>`;
}

// Fetch TMDB tolérant : null en cas d'échec, nouvel essai sur 429 — le calcul
// fait des centaines d'appels, un 429 avalé en silence tronquerait le pool.
// fetch vers TMDB, avec nouvel essai (1 s, puis 2 s) après un refus « trop de
// requêtes » (429) : plusieurs files d'appels tournent en même temps (cartes,
// Découvrir, profils) et TMDB borne le débit. Même réponse que fetch sinon.
async function tmdbFetch(url) {
  for (let essai = 0; ; essai++) {
    let r;
    try { r = await fetch(url); } catch { throw erreurTmdb(); }
    if (r.status !== 429 || essai === 2) return r;
    await new Promise(ok => setTimeout(ok, 1000 * (essai + 1)));
  }
}

async function tmdbJson(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let r;
    try { r = await fetch(url); } catch { return null; }
    if (r.status === 429) { await new Promise(res => setTimeout(res, 1000 * (attempt + 1))); continue; }
    if (!r.ok) return null;
    try { return await r.json(); } catch { return null; }
  }
  return null;
}

async function mapWithConcurrency(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// Profil d'un film pour la reco (mots-clés, genres, réal, casting, pays,
// votes), gardé 60 jours : d'un mois à l'autre, et surtout après une nouvelle
// note, la plupart des candidats sont déjà connus.
const RECO_PROFILES_KEY = 'films_reco_profiles_v1';
const RECO_PROFILE_TTL = 60 * 24 * 3600 * 1000;
function loadRecoProfiles() {
  const m = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(RECO_PROFILES_KEY) || 'null');
    const now = Date.now();
    if (raw) for (const k in raw) if (now - raw[k].t < RECO_PROFILE_TTL) m.set(k, raw[k]);
  } catch {}
  return m;
}
function saveRecoProfiles(m) {
  try { localStorage.setItem(RECO_PROFILES_KEY, JSON.stringify(Object.fromEntries(m))); }
  catch { try { localStorage.removeItem(RECO_PROFILES_KEY); } catch {} } // quota : on sacrifie ce cache-là
}

// À l'ouverture de la page (et pas seulement quand l'onglet reco reconstruit
// sa liste) : listes des mois passés, profils de plus de 60 jours et films à
// l'affiche de plus de 6 mois sont effacés (conditions TMDB : 6 mois au plus)
function purgeTmdbMemories() {
  try {
    const mois = 'films_reco_pool_' + currentMonthKey() + '_';
    const vieux = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('films_reco_pool_') && !k.startsWith(mois)) vieux.push(k);
    }
    vieux.forEach(k => localStorage.removeItem(k));
    const brut = JSON.parse(localStorage.getItem(RECO_PROFILES_KEY) || 'null');
    if (brut) {
      const gardes = loadRecoProfiles();
      if (gardes.size < Object.keys(brut).length) saveRecoProfiles(gardes);
    }
    // Liste des films « au ciné » (pastille retirée le 2026-11-17) : plus lue, effacée
    localStorage.removeItem('films_nowplaying_fr');
    const canal = JSON.parse(localStorage.getItem('films_canal_fr') || 'null');
    if (canal && !(Date.now() - canal.ts < TMDB_CACHE_MAX)) localStorage.removeItem('films_canal_fr');
  } catch {}
}
// pourCarte : le film sera sans doute affiché, sa sortie française vient avec
async function recoProfile(cache, type, tmdbId, pourCarte) {
  const key = type + '-' + tmdbId;
  if (cache.has(key)) return cache.get(key);
  const sortie = pourCarte && type === 'movie' && !releaseFrCache.has(key) ? ',release_dates' : '';
  const d = await tmdbJson(`${TMDB_BASE}/${type}/${tmdbId}?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR&append_to_response=credits,keywords${sortie}`);
  return d && noterProfil(cache, type, tmdbId, d);
}
// Un film aimé (Reco) : son profil, ses recos et ses « similaires » TMDB, en une demande
async function recoSource(cache, s) {
  const type = s.type === 'tv' ? 'tv' : 'movie', garde = cache.get(type + '-' + s.tmdb_id);
  const d = await tmdbJson(`${TMDB_BASE}/${type}/${s.tmdb_id}?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR`
    + `&append_to_response=${garde ? '' : 'credits,keywords,'}recommendations,similar`);
  if (!d) return null;
  const liste = l => (l?.results || []).map(it => ({ ...it, media_type: it.media_type || type }));
  return { s, prof: garde || noterProfil(cache, type, s.tmdb_id, d), recos: liste(d.recommendations), similar: liste(d.similar) };
}
function noterProfil(cache, type, tmdbId, d) {
  noterInfos(type + '-' + tmdbId, d);
  const dirs = type === 'tv' ? (d.created_by || []) : (d.credits?.crew || []).filter(c => c.job === 'Director');
  let countries = (d.production_countries || []).map(c => c.iso_3166_1);
  if (!countries.length && Array.isArray(d.origin_country)) countries = d.origin_country;
  const prof = {
    k: (d.keywords?.keywords || d.keywords?.results || []).map(x => x.id),
    g: (d.genres || []).map(x => x.id),
    d: dirs.map(x => x.id),
    c: (d.credits?.cast || []).slice(0, 10).map(x => x.id),
    f: dirs.some(x => x.gender === 1) ? 1 : 0,
    p: countries,
    v: d.vote_count || 0,
    t: Date.now(),
  };
  cache.set(type + '-' + tmdbId, prof);
  return prof;
}

// Multiplicateur des critères, calculé sur le film proposé
function recoCriteria(prof) {
  const female = prof.f ? RECO.femaleDirectorBoost : 1;
  const cs = prof.p || [];
  const country = cs.length ? cs.reduce((a, c) => a + (RECO.countryMult[c] ?? 1), 0) / cs.length : 1;
  return female * country;
}

// Mesures de ressemblance entre deux profils, communes à la Reco et au tri
// « selon tes goûts » : mots-clés (cosinus) et genres (Jaccard) pondérés par
// leur rareté parmi les profils donnés (partager « mecha » en dit plus long que
// partager « based on novel or book »), équipe (même réal = 1, sinon acteurs
// en commun). n : nombre de films sur lequel compter la rareté (par défaut,
// les profils donnés).
function mesuresDeRessemblance(profils, n = profils.length) {
  const dfK = new Map(), dfG = new Map();
  for (const p of profils) {
    for (const x of new Set(p.k)) dfK.set(x, (dfK.get(x) || 0) + 1);
    for (const x of new Set(p.g)) dfG.set(x, (dfG.get(x) || 0) + 1);
  }
  const N = Math.max(1, n);
  const idfK = x => Math.log(1 + N / (dfK.get(x) || 1));
  const idfG = x => Math.log(1 + N / (dfG.get(x) || 1));
  const meta = new Set(RECO.metaKeywords);
  return {
    motsCles: p => new Set(p.k.filter(x => !meta.has(x))),
    mots(a, b) {   // cosinus pondéré par la rareté (ensembles de mots-clés)
      if (!a.size || !b.size) return 0;
      let dot = 0, na = 0, nb = 0;
      for (const x of a) { const w = idfK(x) ** 2; na += w; if (b.has(x)) dot += w; }
      for (const x of b) nb += idfK(x) ** 2;
      return dot / Math.sqrt(na * nb);
    },
    genres(a, b) { // Jaccard pondéré par la rareté (listes de genres)
      const A = new Set(a), B = new Set(b);
      if (!A.size || !B.size) return 0;
      let inter = 0, union = 0;
      for (const x of new Set([...A, ...B])) { const w = idfG(x); union += w; if (A.has(x) && B.has(x)) inter += w; }
      return inter / union;
    },
    equipe(a, b) { // même réal = 1, sinon acteurs en commun
      if (a.d.some(x => b.d.includes(x))) return 1;
      return Math.min(1, a.c.filter(x => b.c.includes(x)).length / 3);
    },
  };
}

async function buildRecoPool(sources, onProgress) {
  const cache = loadRecoProfiles();
  const inCollection = new Set(state.films.map(f => f.id));
  const typeOf = t => t === 'tv' ? 'tv' : 'movie';
  const keyOf = it => typeOf(it.media_type) + '-' + it.id;

  // 1a. Chaque film aimé : son profil, ses recos et ses « similaires » TMDB
  const perSource = (await mapWithConcurrency(sources, 6, s => recoSource(cache, s))).filter(Boolean);
  // Aucune réponse pour aucun film aimé : TMDB ne répond pas (réseau, panne,
  // clé refusée). Le dire, plutôt qu'une grille vide « rien à recommander », et
  // ne rien mettre en cache
  if (sources.length && !perSource.length) throw erreurTmdb();

  // 1b. Candidats : hors collection, assez de votes pour être jugés
  const candidates = new Map();
  for (const ps of perSource) for (const it of [...ps.recos, ...ps.similar]) {
    const k = keyOf(it);
    if (inCollection.has(k) || candidates.has(k) || (it.vote_count || 0) < RECO.minVotes) continue;
    candidates.set(k, it);
  }

  // 1c. Profil de chaque candidat (le gros du coût, amorti par le cache)
  let done = 0;
  await mapWithConcurrency([...candidates.values()], 8, async it => {
    await recoProfile(cache, typeOf(it.media_type), it.id);
    if (onProgress) onProgress(++done, candidates.size);
  });
  saveRecoProfiles(cache);

  // Rareté comptée parmi les candidats (y compris ceux sans profil, comme avant)
  const R = mesuresDeRessemblance([...candidates.keys()].map(k => cache.get(k)).filter(Boolean), candidates.size);
  const styleKw = R.motsCles, keywordSim = R.mots, genreSim = R.genres, peopleSim = R.equipe;

  // 1d. Voisinage de chaque film aimé, puis 2. critères sur le film proposé
  const W = RECO.proximity;
  const pool = new Map(); // clé -> { it, prof, sim, src, best }
  for (const ps of perSource) {
    const sKw = styleKw(ps.prof);
    const recoIds = new Set(ps.recos.map(keyOf));
    const trustRecos = ps.prof.v >= RECO.trustRecosFromVotes;
    const weight = ratingOutOf10(ps.s.user.rating) / 10;
    const near = new Map();
    for (const it of [...ps.recos, ...ps.similar]) {
      const k = keyOf(it);
      if (near.has(k) || !candidates.has(k)) continue;
      const c = cache.get(k); if (!c) continue;
      const kw = keywordSim(sKw, styleKw(c)), people = peopleSim(ps.prof, c), inRecos = recoIds.has(k);
      if (!(kw > 0 || people > 0 || (inRecos && trustRecos))) continue; // pas de preuve de proximité
      const p = W.keywords * kw + W.genres * genreSim(ps.prof.g, c.g) + W.tmdbReco * (inRecos ? 1 : 0) + W.people * people;
      if (p >= RECO.minProximity) near.set(k, { it, c, p });
    }
    // Les critères départagent les voisins : ils décident lesquels on garde
    const kept = [...near.entries()]
      .sort((a, b) => b[1].p * recoCriteria(b[1].c) - a[1].p * recoCriteria(a[1].c))
      .slice(0, RECO.neighborsPerSource);
    for (const [k, { it, c, p }] of kept) {
      const e = pool.get(k) || { it, prof: c, sim: 0, src: null, best: 0 };
      e.sim += weight * p;   // proche de plusieurs films aimés → il monte
      if (weight * p > e.best) { e.best = weight * p; e.src = ps.s.id; }
      pool.set(k, e);
    }
  }

  // Score final = similarité × critères. Items allégés : le pool est mis en cache.
  return [...pool.values()]
    .map(e => ({
      id: e.it.id, media_type: e.it.media_type,
      title: e.it.title, name: e.it.name,
      original_title: e.it.original_title, original_name: e.it.original_name,
      poster_path: e.it.poster_path, release_date: e.it.release_date, first_air_date: e.it.first_air_date,
      original_language: e.it.original_language, vote_average: e.it.vote_average, vote_count: e.it.vote_count,
      reco_w: e.sim * recoCriteria(e.prof),
      reco_src: e.src,
      reco_female: e.prof.f === 1,
    }))
    .sort((a, b) => b.reco_w - a.reco_w);
}

// « à lyon », tri « selon tes goûts » (par défaut). Chaque film reçoit une
// note d'affinité avec les films aimés (vus, 4★ et plus) :
//  · ressemblance (40 %) : comme la Reco, mots-clés pondérés par leur
//    rareté, genres, même réal ou acteurs communs ; moyenne des 5 films
//    aimés les plus proches, chacun pesant sa note ;
//  · pays (35 %) et genres (25 %) : leur place parmi les films aimés. Les
//    sorties françaises récentes ont souvent peu ou pas de mots-clés chez
//    TMDB : sans ces deux signaux, elles seraient jugées sur le genre seul ;
//  · critères de la Reco : réalisatrice ×1,6, production américaine ×0,6 ;
//  · présence : jusqu'à -35 % pour un film sans aucun vote TMDB (complet à
//    100 votes), pour que les toutes petites sorties ne passent pas toutes
//    devant.
// Les films de la liste « à voir » passent devant. Réglé le 2026-10-27 sur
// les films à l'affiche en France et les exemples du propriétaire : Le Corset 2e,
// Garance 4e, Melpomène 11e, Notre salut 23e ; Street Fighter 133e,
// Détective Conan 156e (sur 182). Coût : les profils des films aimés et des
// films classés (quelques centaines d'appels TMDB la première fois), puis
// le cache des profils de la Reco (60 jours).
const GOUTS = { ressemblance: 0.40, pays: 0.35, genres: 0.25, voisins: 5, presence: 0.35 };
async function classerSelonGouts(items, onProgress) {
  const cache = loadRecoProfiles();
  const aimes = state.films.filter(f => f.user?.statut === 'vu' && f.type === 'movie' && f.tmdb_id && f.user.rating >= 4);
  const aClasser = new Set(items.map(it => it.id));
  const ids = [...new Set([...aimes.map(f => f.tmdb_id), ...aClasser])];
  let fait = 0;
  await mapWithConcurrency(ids, 8, async id => {
    await recoProfile(cache, 'movie', id, aClasser.has(id));
    if (onProgress) onProgress(++fait, ids.length);
  });
  saveRecoProfiles(cache);
  const P = id => cache.get('movie-' + id);
  const sources = aimes.map(f => ({ w: ratingOutOf10(f.user.rating) / 10, p: P(f.tmdb_id) })).filter(s => s.p);
  // Rareté des mots-clés et des genres sur l'ensemble (aimés + à l'affiche)
  const tous = [...sources.map(s => s.p), ...items.map(it => P(it.id)).filter(Boolean)];
  const R = mesuresDeRessemblance(tous);
  const motsCles = R.motsCles, cosinus = R.mots, jaccard = R.genres, equipe = R.equipe;
  for (const s of sources) s.kw = motsCles(s.p);
  // Place d'un pays, d'un genre parmi les films aimés (1 = le plus fréquent)
  const part = choix => {
    const m = new Map();
    for (const s of sources) for (const x of new Set(choix(s.p))) m.set(x, (m.get(x) || 0) + 1);
    const max = Math.max(1, ...m.values());
    return x => (m.get(x) || 0) / max;
  };
  const partPays = part(p => p.p), partGenre = part(p => p.g);
  const ressemblance = new Map();
  for (const it of items) {
    const p = P(it.id);
    if (!p) continue;
    const kw = motsCles(p);
    const sims = sources.map(s => s.w * (0.5 * cosinus(s.kw, kw) + 0.25 * jaccard(s.p.g, p.g) + 0.25 * equipe(s.p, p)))
      .sort((a, b) => b - a).slice(0, GOUTS.voisins);
    ressemblance.set(it.id, sims.reduce((a, x) => a + x, 0) / GOUTS.voisins);
  }
  const maxRess = Math.max(1e-9, ...ressemblance.values());
  const aVoir = new Set(state.films.filter(f => f.user?.statut === 'a_voir').map(f => f.id));
  for (const it of items) {
    const p = P(it.id) || { p: [], g: [], f: 0 };
    const pays = p.p.length ? Math.max(...p.p.map(partPays)) : 0.3;
    const genres = p.g.length ? p.g.reduce((a, g) => a + partGenre(g), 0) / p.g.length : 0.3;
    const presence = Math.min(1, Math.log10(1 + (it.vote_count || 0)) / 2);
    it._gout = (GOUTS.ressemblance * (ressemblance.get(it.id) || 0) / maxRess + GOUTS.pays * pays + GOUTS.genres * genres)
      * recoCriteria(p) * (1 - GOUTS.presence + GOUTS.presence * presence);
    it._aVoir = aVoir.has('movie-' + it.id) ? 1 : 0;
    it._pays = p.p;
  }
  return items.sort((a, b) => b._aVoir - a._aVoir || b._gout - a._gout);
}

// ---- Cinémas de Lyon ----
// cinemas_lyon.json, déposé chaque nuit par le robot
// .github/workflows/cinemas-lyon.yml : le programme des 7 prochains jours de
// dix salles (séances AlloCiné), chaque film retrouvé chez TMDB quand il
// existe. Séance : [« AAAA-MM-JJTHH:MM », « VO » | « VF » | « »].
let lyon = null;
let lyonParFilm = new Map();   // 'movie-<tmdb>' -> film du programme
let lyonChargement = null;
function chargerLyon() {
  if (!lyonChargement) {
    lyonChargement = fetch('cinemas_lyon.json?h=' + Math.floor(Date.now() / 3600000))
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d || !Array.isArray(d.films)) return;
        lyon = d;
        lyonParFilm = new Map(d.films.filter(f => f.tmdb).map(f => ['movie-' + f.tmdb, f]));
      })
      .catch(() => {});
  }
  return lyonChargement;
}
// Heure de Paris (AAAA-MM-JJTHH:MM), quel que soit le fuseau de l'appareil :
// c'est celle des séances de cinemas_lyon.json (en voyage, ou pour un visiteur
// à l'étranger, l'heure de l'appareil faisait garder ou cacher des séances)
function maintenantParis() {
  const p = {};
  for (const x of new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date())) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
// Date du jour à Paris (AAAA-MM-JJ). toISOString donne la date UTC : entre
// minuit et 1 h (2 h l'été), c'était encore la veille
const aujourdhuiParis = () => maintenantParis().slice(0, 10);
// Séances pas encore passées, salle par salle : { code: [[date, version], …] }
function seancesLyon(id) {
  const f = lyonParFilm.get(id);
  if (!f) return {};
  const t = maintenantParis(), out = {};
  for (const [code, liste] of Object.entries(f.salles || {})) {
    const reste = liste.filter(s => s[0] >= t);
    if (reste.length) out[code] = reste;
  }
  return out;
}
const aLyon = id => Object.keys(seancesLyon(id)).length > 0;

// Étiquette « à lyon » posée sur l'affiche : le « à » est écrit plus petit
// (style.css), pour que son accent ne monte pas plus haut que « lyon » et
// que le mot reste centré dans son cadre
function etiquetteLyon() {
  const c = document.createElement('div');
  c.className = 'lyon-badge';
  const a = document.createElement('span');
  a.className = 'lyon-a';
  a.textContent = 'à';
  c.append(a, ' lyon');
  return c;
}

// Catégorie « à lyon » : les films qui passent encore cette semaine, avec les
// filtres genre et pays et les tris du menu (« selon tes goûts » par défaut)
async function parcourirLyon(filters, count, onProgress) {
  await chargerLyon();
  if (!lyon) throw erreurClaire('le programme des cinémas n\'est pas arrivé : recharge la page dans quelques minutes');
  const items = lyon.films.filter(f => f.tmdb && aLyon('movie-' + f.tmdb)).map(f => ({
    id: f.tmdb, media_type: 'movie', title: f.titre_tmdb || f.titre, original_title: f.original_title,
    name: f.titre, // titre d'AlloCiné, cherché lui aussi
    poster_path: f.poster_path, release_date: f.release_date, vote_count: f.vote_count || 0,
    vote_average: f.vote_average || 0, popularity: f.popularity || 0, genre_ids: f.genre_ids || [],
  })).filter(it => !filters.q || titreCorrespond(it, filters.q)); // recherche de Découvrir
  let liste = await classerSelonGouts(items, onProgress); // donne aussi les pays (filtre)
  const sort = filters.sort || 'gouts';
  if (sort === 'popularity.desc') liste = [...liste].sort((a, b) => b.popularity - a.popularity);
  else if (sort === 'vote_average.desc') {
    // Les notes à moins de 20 votes ne disent pas grand-chose : après les autres
    const fiable = it => it.vote_count >= 20 ? 1 : 0;
    liste = [...liste].sort((a, b) => fiable(b) - fiable(a) || b.vote_average - a.vote_average);
  } else if (sort === 'primary_release_date.desc') {
    liste = [...liste].sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''));
  }
  if (filters.genre) liste = liste.filter(it => (it.genre_ids || []).includes(Number(filters.genre)));
  if (filters.country) liste = liste.filter(it => (it._pays || []).includes(filters.country));
  const out = liste.slice(0, count);
  out.encore = liste.length > count;
  return out;
}

function seededRandom(seed) {
  // Mulberry32-ish PRNG
  let s = seed * 2654435761 | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tirage du mois, pondéré par le score (Efraimidis–Spirakis : clé u^(1/w)).
// La part cible de réalisatrices est servie en premier, dans l'ordre du tirage,
// puis le reste ; au plus RECO.perSourceInGrid films par film aimé.
function monthlyRecoSubset(pool, count) {
  if (pool.length === 0) return [];
  const d = new Date();
  const random = seededRandom(d.getFullYear() * 12 + d.getMonth());
  const drawn = pool
    .map(it => ({ it, key: Math.pow(random(), 1 / Math.max(it.reco_w || 1, 1e-6)) }))
    .sort((a, b) => b.key - a.key)
    .map(x => x.it);
  const picked = new Set(), perSource = new Map();
  const take = (accept, until) => {
    for (const it of drawn) {
      if (picked.size >= until) break;
      if (picked.has(it) || !accept(it)) continue;
      const n = perSource.get(it.reco_src) || 0;
      if (it.reco_src && n >= RECO.perSourceInGrid) continue;
      perSource.set(it.reco_src, n + 1);
      picked.add(it);
    }
  };
  take(it => it.reco_female, Math.round(count * RECO.femaleDirectorShare));
  take(() => true, count);
  // Peu de films aimés : le plafond laisserait des trous, on complète
  for (const it of drawn) { if (picked.size >= count) break; picked.add(it); }
  // Ordre d'affichage mélangé, fixé pour le mois : celles qui complètent la
  // part cible sont puisées plus loin dans le tirage, et se regrouperaient
  // sinon en fin de grille
  const out = drawn.filter(it => picked.has(it));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Un seul calcul à la fois : revenir sur l'onglet pendant qu'il tourne ne doit
// pas en lancer un second
let recoBuildInFlight = null;

async function fetchAndRenderReco(forceRefresh = false) {
  const grid = document.getElementById('grid');
  const countEl = document.getElementById('result-count');
  const ctxEl = document.getElementById('reco-context');
  const refreshBtn = document.getElementById('reco-refresh');
  document.getElementById('results-header').style.display = '';

  const { sources, criteria } = pickRecoSources();
  if (sources.length === 0) {
    ctxEl.innerHTML = "pas encore assez de films notés pour recommander. <strong>note quelques films d'abord</strong>.";
    grid.innerHTML = '';
    countEl.textContent = '0';
    return;
  }

  const monthName = MOIS_FR[new Date().getMonth()];
  ctxEl.innerHTML = `<strong>${monthName} ${new Date().getFullYear()}</strong> · basé sur <strong>${sources.length} films</strong> (${criteria})`;

  const cacheKey = 'films_reco_pool_' + currentMonthKey() + '_' + state.films.filter(f => f.user?.rating).length
    + '_' + RECO_SIG;

  let pool = state.recoPool;
  // Try localStorage cache
  if (!pool && !forceRefresh) {
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        pool = JSON.parse(cached);
        // Hydrater la session : sinon chaque visite de l'onglet re-parse le JSON
        state.recoPool = pool;
      }
    } catch {}
  }

  if (!pool || forceRefresh || pool.length === 0) {
    document.getElementById('empty').style.display = 'none';
    grid.innerHTML = '<div style="grid-column: 1/-1; min-height: 100vh; text-align: center; padding: 40px; color: var(--ink-mute); font-style: italic;">analyse de tes goûts… (' + sources.length + ' films à croiser)<br><span id="reco-progress"></span></div>';
    countEl.textContent = '…';
    refreshBtn.disabled = true;
    try {
      if (!recoBuildInFlight) {
        recoBuildInFlight = buildRecoPool(sources, (done, total) => {
          const el = document.getElementById('reco-progress');
          if (el) el.textContent = done + ' / ' + total + ' films examinés';
        }).finally(() => { recoBuildInFlight = null; });
      }
      pool = await recoBuildInFlight;
      state.recoPool = pool;
      // Save to localStorage
      try { localStorage.setItem(cacheKey, JSON.stringify(pool)); } catch {}
      // Clear older month caches (cleanup) — collecter d'abord : removeItem
      // pendant l'itération par index décale les clés restantes et en saute
      const stale = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('films_reco_pool_') && k !== cacheKey) stale.push(k);
      }
      stale.forEach(k => localStorage.removeItem(k));
    } catch (e) {
      refreshBtn.disabled = false;
      if (state.view !== 'reco') return;
      grid.innerHTML = grilleErreur(e);
      countEl.textContent = '0';
      return;
    }
    refreshBtn.disabled = false;
  }

  // L'utilisateur a pu changer de vue pendant le fetch — ne pas écraser sa grille
  if (state.view !== 'reco') return;

  if (pool.length === 0) {
    ctxEl.innerHTML += '<br><span style="color: var(--ink-mute); font-size: 12px;">tmdb n\'a rien à recommander à partir de ces films pour le moment.</span>';
    grid.innerHTML = '';
    countEl.textContent = '0';
    return;
  }

  const recos = monthlyRecoSubset(pool, 24);
  state.recoDisplayed = recos;
  renderTmdbGrid(recos);
}

// ============================================================
// DETAIL MODAL
// ============================================================
// Contexte du modal ouvert — permet à un re-render (enrichissement paresseux)
// de préserver le mode : sans ça, un film TMDB hors collection basculerait
// en formulaire d'édition, dont les boutons agissent par id sur state.films
// (introuvable → ne font rien)
let openModalCtx = { id: null, tmdbOnly: false };
// Une saisie a commencé dans la fiche ouverte (formulaire d'édition ou « déjà vu ») :
// les réponses TMDB tardives ne la redessinent plus (voir reRenderModalIfShowing)
let modalSaisie = false;

function openModal(f, opts) {
  opts = opts || {};
  const tmdbOnly = opts.tmdbOnly === true;
  if (openModalCtx.id !== f.id) modalSaisie = false; // autre fiche : rien de saisi
  openModalCtx = { id: f.id, tmdbOnly };
  const bg = document.getElementById('modal-bg');
  const body = document.getElementById('modal-body');
  // Reset filter from any previous open
  bg.style.filter = '';

  if (f.backdrop) {
    // w780 pour un bandeau de 760 × 240 assombri (w1280 enregistré : 164 Ko au lieu de 68)
    bg.style.backgroundImage = `url(${tmdbResize(f.backdrop, 'w780')})`;
  } else if (f.poster) {
    bg.style.backgroundImage = `url(${tmdbResize(f.poster, 'w342')})`;
    bg.style.filter = 'blur(20px) brightness(0.6)';
  } else {
    bg.style.background = 'var(--bg-elev)';
  }

  // Note perso : les crans étant exclusifs, un coup de cœur affiche le ❤ seul.
  // Sinon les étoiles, suivies du ❤ en creux pour qu'on voie que le cran
  // existe même quand il n'est pas donné.
  // Convertie en /10 (2/4/6/8/9,5/10) pour se comparer à la moyenne TMDB.
  const rating = f.user?.rating;
  const fav = !!f.user?.favorite;
  const userRatingHtml = (rating && !tmdbOnly) ? (() => {
    const visual = fav
      ? '<span class="rating-heart on">❤</span>'
      : '★'.repeat(rating)
        + `<span class="star-empty">${'★'.repeat(RATING_MAX - rating)}</span>`
        + '<span class="rating-heart">❤</span>';
    return `
      <div class="rating-cell">
        <div class="rating-cell-label">ta note</div>
        <div class="rating-cell-stars-big">${visual}</div>
        <div class="rating-cell-footnote">${formatOutOf10(rating)}<span class="denominator"> / 10</span>${fav ? '<span class="denominator"> · coup de cœur</span>' : ''}</div>
      </div>`;
  })() : '';

  const tmdbRatingHtml = f.tmdb_rating ? `
    <div class="rating-cell tmdb">
      <div class="rating-cell-label">tmdb</div>
      <div class="rating-cell-value-medium">${virgule(f.tmdb_rating)}<span class="denominator"> / 10</span></div>
      <div class="rating-cell-footnote" style="color: var(--ink-mute)">moyenne tmdb</div>
    </div>` : '';

  const ratingsHtml = (userRatingHtml || tmdbRatingHtml)
    // Les deux notes : en duel, « vs » entre elles
    ? `<div class="ratings-row">${userRatingHtml}${userRatingHtml && tmdbRatingHtml ? '<span class="note-vs" aria-hidden="true">vs</span>' : ''}${tmdbRatingHtml}</div>` : '';

  // Viewing card — only for collection films
  let viewingHtml = '';
  if (!tmdbOnly) {
    const u = f.user || {};
    const statusLabel = u.statut === 'a_voir' ? 'à voir' : 'vu';
    viewingHtml = `
      <div class="viewing-card">
        <div class="viewing-card-text">${texteVisionnage(u)}</div>
        <div class="viewing-card-status ${escapeHtml(u.statut)}">${statusLabel}</div>
      </div>`;
  }

  // Meta line
  const metaParts = [];
  // Mois/année de sortie, comme sur la carte (sortie française si connue), sinon l'année
  const sortie = cardDateLabel(f.id, f.release_date, f.year);
  if (sortie) metaParts.push(sortie);
  if (f.country) metaParts.push([...new Set(f.country.split(' · ').map(s => countryFr(s.trim())).filter(Boolean))].join(' · '));
  if (f.runtime) metaParts.push(f.runtime + ' min');
  if (f.type === 'tv') metaParts.push('série');

  // Genres
  const genres = (f.genres || []);
  const genresHtml = genres.length ? `<div class="genres">${genres.map(g => `<span class="genre-pill">${escapeHtml(g)}</span>`).join('')}</div>` : '';

  // Cast
  const cast = (f.cast || []);
  const castHtml = cast.length ? `
    <div class="modal-section-label">casting</div>
    <div class="cast-list">${cast.map(c => nameLink(c, 'jeu', 'cast-item')).join('')}</div>` : '';

  // External links
  const links = [];
  const trailerUrl = safeUrl(f.trailer);
  if (trailerUrl) links.push(`<a class="ext-link trailer-link" href="${trailerUrl}" target="_blank" rel="noopener">▶ bande-annonce ↗</a>`);
  if (f.tmdb_id) links.push(`<a class="ext-link" href="https://www.themoviedb.org/${f.type === 'tv' ? 'tv' : 'movie'}/${encodeURIComponent(f.tmdb_id)}" target="_blank" rel="noopener">tmdb ↗</a>`);
  if (f.title) links.push(`<a class="ext-link" href="https://www.allocine.fr/rechercher/?q=${encodeURIComponent(f.title)}" target="_blank" rel="noopener">allociné ↗</a>`);

  // Synopsis
  const synopsisHtml = f.synopsis ? `
    <div class="modal-section-label">synopsis</div>
    <p class="synopsis">${escapeHtml(f.synopsis)}</p>` : '';

  // TMDB-only mode: add action buttons (or expanded form) instead of edit form
  let actionsHtml = '';
  if (tmdbOnly) {
    if (admin.active) {
      actionsHtml = `
        <div class="tmdb-actions" id="tmdb-actions">
          <button class="tmdb-action" data-action="add_avoir">à voir</button>
          <button class="tmdb-action" data-action="show_vu_form">déjà vu</button>
        </div>
        <div class="tmdb-add-form-section" id="tmdb-add-form-section" style="display: none;">
          <div class="edit-section-title">ajouter aux vus</div>
          <div class="edit-form">
            <div class="field">
              <label id="tmdb-add-label-note">note</label>
              <div class="rating-chips" id="tmdb-add-rating-chips" role="group" aria-labelledby="tmdb-add-label-note">
                <button class="rating-chip" data-rating="1">1★</button>
                <button class="rating-chip" data-rating="2">2★</button>
                <button class="rating-chip" data-rating="3">3★</button>
                <button class="rating-chip" data-rating="4">4★</button>
                <button class="rating-chip" data-rating="5">5★</button>
                <span class="rating-chip-sep" aria-hidden="true"></span>
                <button class="rating-chip fav" data-rating="6" title="coup de cœur — le cran au-dessus de 5★">❤</button>
              </div>
            </div>
            <div class="field">
              <label for="tmdb-add-lieu">lieu</label>
              <select id="tmdb-add-lieu">
                <option value="">—</option>
                ${optionsLieux()}
              </select>
            </div>
            <div class="field">
              <label>date vue</label>
              <div style="display: flex; gap: 8px;">
                <input type="number" id="tmdb-add-year" min="1900" max="2099" placeholder="année (ex. 2019)" aria-label="année vue" style="flex:1;">
                <select id="tmdb-add-month" aria-label="mois vu" style="flex:1;">
                  <option value="">—</option>
                  ${optionsMois()}
                </select>
              </div>
              <label class="date-before-toggle"><input type="checkbox" id="tmdb-add-before"> vu avant 2022 (date précise inconnue)</label>
            </div>
            <div class="edit-form-actions">
              <button class="edit-save" id="tmdb-add-save">enregistrer</button>
              <button class="ghost" id="tmdb-add-cancel" style="padding: 10px 16px; border-radius: var(--radius); font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; font-weight: 700; cursor: pointer; border: 1px solid var(--rule-strong); background: transparent; color: var(--ink-soft);">annuler</button>
            </div>
          </div>
        </div>`;
    } else {
      actionsHtml = `<div style="margin-top: 24px; padding: 16px; background: var(--bg-elev); border-radius: var(--radius); text-align: center; font-size: 13px; color: var(--ink-mute); font-style: italic;">active le mode édition (${cadenasSvg(false, true)}) pour ajouter ce film à ta collection.</div>`;
    }
  }

  // Edit form (admin mode only, NOT tmdbOnly)
  const editFormHtml = (admin.active && !tmdbOnly) ? renderEditForm(f) : '';

  body.innerHTML = `
    <div class="modal-head">
      <div class="modal-poster ${f.poster ? '' : 'empty'}" ${f.poster ? `style="background-image:url(${safeUrl(tmdbResize(f.poster, 'w342'))})"` : ''}>${f.poster ? '' : "pas d'affiche"}</div>
      <div class="modal-head-meta">
        <h2 class="modal-title" id="modal-title" data-t="${escapeHtml(displayTitle(f.id, f.title) || 'sans titre')}">${escapeHtml(displayTitle(f.id, f.title) || 'sans titre')}</h2>
        ${f.director ? `<div class="modal-director">par ${f.director.split(',').map(n => nameLink(n.trim(), 'real')).filter(Boolean).join(', ')}</div>` : ''}
        <div class="modal-meta-line">${metaParts.map(escapeHtml).join(' · ')}</div>
      </div>
    </div>
    ${ratingsHtml}
    ${viewingHtml}
    ${genresHtml}
    ${synopsisHtml}
    ${castHtml}
    <div class="watch-section" id="watch-section"></div>
    ${links.length ? `<div class="ext-links">${links.join('')}</div>` : ''}
    ${actionsHtml}
    ${editFormHtml}
  `;

  // Wire tmdb-only action buttons
  if (tmdbOnly && admin.active) {
    document.querySelectorAll('.tmdb-action').forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if (action === 'add_avoir') {
          addTmdbFilmToCollection(f, 'a_voir', null);
        } else if (action === 'show_vu_form') {
          // Toggle form visibility
          document.getElementById('tmdb-actions').style.display = 'none';
          document.getElementById('tmdb-add-form-section').style.display = '';
          // Par défaut : mois et année en cours (à corriger pour un rattrapage)
          const [y, m] = currentYearMonth();
          document.getElementById('tmdb-add-year').value = y;
          document.getElementById('tmdb-add-month').value = m;
        }
      });
    });

    // Étoiles et ❤ : sélection unique — c'est l'un ou l'autre, jamais les deux
    // (recliquer sur la puce active = plus de note)
    document.querySelectorAll('#tmdb-add-rating-chips .rating-chip').forEach(c => {
      c.addEventListener('click', () => {
        const wasActive = c.classList.contains('active');
        document.querySelectorAll('#tmdb-add-rating-chips .rating-chip').forEach(x => x.classList.remove('active'));
        if (!wasActive) c.classList.add('active');
      });
    });

    // Case « vu avant 2022 »
    wireBeforeToggle(
      document.getElementById('tmdb-add-before'),
      document.getElementById('tmdb-add-year'),
      document.getElementById('tmdb-add-month')
    );

    // Save: collect form values and add
    document.getElementById('tmdb-add-save').addEventListener('click', () => {
      const ratingBtn = document.querySelector('#tmdb-add-rating-chips .rating-chip.active');
      const rating = ratingBtn ? parseInt(ratingBtn.dataset.rating, 10) : null;
      const favorite = rating === RATING_FAV;
      const lieu = document.getElementById('tmdb-add-lieu').value || null;
      const vue = lireDateVue(document.getElementById('tmdb-add-before'),
        document.getElementById('tmdb-add-year'), document.getElementById('tmdb-add-month'));
      if (vue.erreur) { showToast(vue.erreur, 'error'); return; }
      const userData = {
        statut: 'vu',
        rating: rating,
        favorite,
        lieu: lieu,
        date_vue: vue.date,
        date_vue_label: vue.label,
      };
      addTmdbFilmToCollection(f, 'vu', userData);
    });

    document.getElementById('tmdb-add-cancel').addEventListener('click', () => {
      document.getElementById('tmdb-actions').style.display = '';
      document.getElementById('tmdb-add-form-section').style.display = 'none';
    });
  }

  // If admin, wire up the edit form
  if (admin.active && !tmdbOnly) wireEditForm(f);

  showModalBackdrop();
  document.body.style.overflow = 'hidden';
  navLater('open');

  // Où le voir en France : rempli dès que TMDB répond
  fillWatchProviders(f);
  chargerLyon().then(() => renderOuVoir(f));

  // Lazy : noms non latins (réal / casting) ET complétion de la liste des
  // réalisateurs pour les films ajoutés avant la capture des co-réalisations
  // (director_genders absent). Couvre aussi les fiches découvrir/reco.
  if (f.tmdb_id && (
        hasNonLatin(f.director || '') ||
        (f.cast || []).some(c => hasNonLatin(c)) ||
        (f.type === 'movie' && !f.director_genders)
      )) {
    enrichFilmNames(f);
  }
  // Lazy : titre en écriture non latine -> titre anglais de TMDB, puis re-rendu
  if (f.tmdb_id && hasNonLatin(f.title || '') && !titleCache.has(f.id)) {
    resolveTitle(f.id, f.tmdb_id, f.type, f.title).then(t => {
      if (t && t !== f.title) reRenderModalIfShowing(f);
    });
  }
}

async function addTmdbFilmToCollection(film, statut, userData) {
  if (!admin.active) {
    showToast('mode admin requis', 'error');
    return;
  }
  // Duplicate protection
  const existing = state.films.find(f => f.id === film.id);
  if (existing) {
    showToast('ce film est déjà dans ta collection', 'error');
    closeModal();
    // Open the local fiche so user can edit it
    setTimeout(() => openModal(existing), 100);
    return;
  }
  // Build user data — use provided or defaults
  film.user = userData || {
    statut: statut,
    rating: null,
    favorite: false,
    lieu: null,
    date_vue: null,
    date_vue_label: null,
  };
  // Disable buttons during save
  document.querySelectorAll('.tmdb-action, #tmdb-add-save, #tmdb-add-cancel').forEach(b => b.disabled = true);
  await fillDirectorCountries(film);
  try {
    state.films.unshift(film);
    marquer(sessionChanges.added, film.id);
    await saveFilmsToGithub('add: ' + film.title + ' (' + statut + ')');
    initFilters();
    refreshStats();
    // Découvrir : réafficher la liste en cours telle quelle (résultats de
    // recherche ou catégorie filtrée), le film ajouté y passe « dans ma collec »
    if (state.view === 'discover' || state.view === 'explorer') {
      renderTmdbGrid(state.lastTmdbItems || []);
    } else if (state.view === 'person') {
      renderPersonHeader();
      renderPersonGrid();
    } else if (state.view === 'reco' && state.recoDisplayed) {
      // Réassigner (pas juste filtrer à la volée) : sinon le film ajouté
      // réapparaît au prochain re-render de la liste
      state.recoDisplayed = state.recoDisplayed.filter(it => {
        const id = (it.media_type || 'movie') + '-' + it.id;
        return id !== film.id;
      });
      renderTmdbGrid(state.recoDisplayed);
    }
    if (openModalCtx.id === film.id) closeModal();
    showToast('✓ ajouté : ' + film.title, 'success');
  } catch (e) {
    // Rollback
    const idx = state.films.findIndex(f => f.id === film.id);
    if (idx >= 0) state.films.splice(idx, 1);
    sessionChanges.added.delete(film.id);
    showToast('erreur : ' + messageErreur(e), 'error');
    document.querySelectorAll('.tmdb-action, #tmdb-add-save, #tmdb-add-cancel').forEach(b => b.disabled = false);
  }
}

// Ouverture de la fiche : si elle n'était pas déjà affichée (un re-rendu ne
// compte pas), on mémorise l'élément d'où l'on vient (la carte) et la
// sélection clavier entre dans la fiche, sur le bouton fermer.
let modalReturnFocus = null;
// Une fiche s'ouvre toujours en haut (le navigateur garde sinon la position de
// la précédente : titre et croix hors de l'écran). « Précédent » vers la même
// fiche, au retour d'une filmographie, la rend là où on l'avait laissée.
let modalQuittee = { id: null, y: 0 };
function showModalBackdrop() {
  const backdrop = document.getElementById('modal-backdrop');
  if (backdrop.classList.contains('open')) return;
  backdrop.classList.add('open');
  backdrop.scrollTop = navApplying && modalQuittee.id === openModalCtx.id ? modalQuittee.y : 0;
  modalReturnFocus = document.activeElement;
  document.getElementById('modal-close').focus({ preventScroll: true });
}

function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  if (backdrop.classList.contains('open')) modalQuittee = { id: openModalCtx.id, y: backdrop.scrollTop };
  backdrop.classList.remove('open');
  modalSaisie = false;
  majFenetres(); // la page redevient utilisable avant d'y rendre la sélection
  document.body.style.overflow = '';
  // reset backdrop filter
  document.getElementById('modal-bg').style.filter = '';
  // La sélection clavier revient à l'élément d'où l'on venait (s'il existe encore)
  const back = modalReturnFocus;
  modalReturnFocus = null;
  if (back && document.contains(back)) back.focus({ preventScroll: true });
  navLater('close');
}

// ---- Où le voir (fiche) ----
// Une rubrique, en lignes :
//  · « en salle à lyon » : les salles suivies qui jouent le film cette
//    semaine (cinemas_lyon.json), dans l'ordre de la liste du robot
//    (Lumière, Comœdia, UGC, Pathé), chacune menant à ses séances AlloCiné ;
//  · les offres en France : TMDB /watch/providers, données JustWatch
//    (mention obligatoire). Abonnement, gratuit, location ou achat ; les
//    variantes d'une même plateforme (« Netflix Standard with Ads », « HBO
//    Max Amazon Channel ») sont fondues dans la plateforme principale. Les
//    logos mènent à la page TMDB qui liste les liens vers chaque plateforme.
//    Gardées en mémoire le temps de la visite.
// Les deux arrivent séparément : la rubrique est refaite à chaque arrivée.
const watchCache = new Map(); // 'movie-603' -> offres FR ({} si aucune)
async function fillWatchProviders(f) {
  if (!f.tmdb_id) return;
  if (!watchCache.has(f.id)) {
    const path = f.type === 'tv' ? 'tv' : 'movie';
    const d = await tmdbJson(`${TMDB_BASE}/${path}/${f.tmdb_id}/watch/providers?api_key=${encodeURIComponent(admin.tmdbKey)}`);
    if (!d) return; // TMDB injoignable : pas d'offres (les salles restent)
    watchCache.set(f.id, d.results?.FR || {});
  }
  renderOuVoir(f);
}
function renderOuVoir(f) {
  // La fiche a pu changer (ou se fermer) pendant les requêtes
  const el = document.getElementById('watch-section');
  if (!el || openModalCtx?.id !== f.id) return;
  const joue = seancesLyon(f.id);
  const salles = (lyon?.salles || []).filter(s => joue[s.code]);
  const fr = watchCache.get(f.id);
  if (!salles.length && !fr) { el.innerHTML = ''; return; }
  const ligneSalles = salles.length ? `
    <div class="watch-row">
      <div class="watch-kind">en salle à lyon</div>
      <div class="watch-salles">${salles.map(s => {
        const url = safeUrl(s.url || '');
        return url
          ? `<a class="watch-salle" href="${url}" target="_blank" rel="noopener">${escapeHtml(s.nom)}</a>`
          : `<span class="watch-salle">${escapeHtml(s.nom)}</span>`;
      }).join('')}</div>
    </div>` : '';
  const offres = fr ? offresHtml(fr) : '';
  // Ni salle ni offre (les offres sont arrivées) : une phrase grise
  if (!ligneSalles && !offres) {
    el.innerHTML = `
      <div class="modal-section-label">où le voir</div>
      <div class="watch-none">indisponible pour le moment</div>`;
    return;
  }
  const sources = [ligneSalles ? 'séances : AlloCiné' : '', offres ? 'offres : JustWatch' : ''].filter(Boolean);
  el.innerHTML = `
    <div class="modal-section-label">où le voir</div>
    ${ligneSalles}
    ${offres}
    <div class="watch-source">${sources.join(' · ')}</div>`;
}
function offresHtml(fr) {
  const fondre = list => {
    const gardes = [];
    for (const p of [...list].sort((a, b) => a.provider_name.length - b.provider_name.length)) {
      const n = p.provider_name.toLowerCase();
      if (p.logo_path && !gardes.some(g => n.startsWith(g.provider_name.toLowerCase()))) gardes.push(p);
    }
    return gardes.sort((a, b) => (a.display_priority ?? 999) - (b.display_priority ?? 999));
  };
  const lignes = [
    ['abonnement', fr.flatrate || []],
    ['gratuit', [...(fr.free || []), ...(fr.ads || [])]],
    ['location · achat', [...(fr.rent || []), ...(fr.buy || [])]],
  ].map(([titre, l]) => [titre, fondre(l)]).filter(([, l]) => l.length);
  const lien = safeUrl(fr.link);
  const logo = p => {
    const nom = escapeHtml(p.provider_name);
    const img = `<img src="${safeUrl(tmdbImgUrl(p.logo_path, 'w92'))}" alt="${nom}" loading="lazy">`;
    return lien
      ? `<a class="watch-logo" href="${lien}" target="_blank" rel="noopener" title="${nom}">${img}</a>`
      : `<span class="watch-logo" title="${nom}">${img}</span>`;
  };
  return lignes.map(([titre, l]) => `
        <div class="watch-row">
          <div class="watch-kind">${titre}</div>
          <div class="watch-logos">${l.map(logo).join('')}</div>
        </div>`).join('');
}

// ============================================================
// STATS PAGE RENDER
// ============================================================
// Stats différées : 13 graphiques recalculés au boot et après chaque save
// alors que la page stats est souvent cachée. On ne rend que si elle est
// visible ; sinon on marque « à refaire » et le rendu part au prochain
// showPage('stats').
let statsDirty = true;
function refreshStats() {
  if (document.getElementById('stats-page').classList.contains('active')) {
    renderStats();
    statsDirty = false;
  } else {
    statsDirty = true;
  }
}

function renderStats() {
  const films = state.films;
  const vus = films.filter(f => f.user?.statut === 'vu');

  // Total minutes (only for "vu", with known runtime)
  const totalMin = vus.reduce((s, f) => s + (f.runtime || 0), 0);
  const totalHours = Math.round(totalMin / 60);
  const totalDays = virgule(totalMin / (60 * 24));

  // Average rating (excluding null)
  const rated = vus.filter(f => f.user?.rating);
  // Moyenne sur l'échelle /10 : les crans ne sont pas équidistants
  // (2/4/6/8/9,5/10), moyenner les numéros de cran ne voudrait rien dire.
  const avgRating = rated.length ? (rated.reduce((s, f) => s + ratingOutOf10(f.user.rating), 0) / rated.length) : 0;

  // Favorites — vus uniquement, cohérent avec le libellé « % des vus » de la carte
  const favorites = vus.filter(f => f.user?.favorite).length;

  // Films per year, find peak year
  const perYear = new Map();
  for (const f of vus) {
    const dv = f.user?.date_vue;
    if (!dv) continue;
    let y;
    if (dv.startsWith('before-')) y = 'avant ' + dv.slice(7);
    else if (dv.length >= 4) y = dv.slice(0, 4);
    else continue;
    perYear.set(y, (perYear.get(y) || 0) + 1);
  }
  // For "moyenne par an", count only full numeric years (skip "avant", skip current incomplete year)
  const currentYear = new Date().getFullYear();
  const fullYears = [...perYear.entries()]
    .filter(([y]) => /^\d{4}$/.test(y) && parseInt(y, 10) < currentYear);
  const avgPerYear = fullYears.length
    ? Math.round(fullYears.reduce((s, [, c]) => s + c, 0) / fullYears.length)
    : 0;
  // Distinct directors
  const directors = new Set();
  for (const f of vus) {
    if (f.director) {
      // Some directors are stored as "A, B" for TV — split
      f.director.split(',').forEach(d => directors.add(d.trim()));
    }
  }

  // ── Current-year stats ─────────────────────────────────────
  const CY = String(new Date().getFullYear()); // e.g. "2026"
  const vusThisYear = vus.filter(f => (f.user?.date_vue || '').startsWith(CY));
  const cyHours = Math.round(vusThisYear.reduce((s, f) => s + (f.runtime || 0), 0) / 60);
  const cyRated = vusThisYear.filter(f => f.user?.rating);
  const cyAvgRating = cyRated.length
    ? (cyRated.reduce((s, f) => s + ratingOutOf10(f.user.rating), 0) / cyRated.length)
    : 0;
  const cyFavorites = vusThisYear.filter(f => f.user?.favorite).length;
  // Même règle que le compteur global : séparer les duos « A, B » (séries)
  const cyDirs = new Set();
  for (const f of vusThisYear) {
    if (f.director) f.director.split(',').forEach(d => cyDirs.add(d.trim()));
  }

  // Haut de la page : nombre de films vus, et bandeau qui défile (deux fois le
  // même texte : il boucle sans à-coup en glissant de la moitié de sa longueur)
  const plusAncien = [...perYear.keys()].filter(y => y.startsWith('avant ')).sort()[0];
  document.getElementById('stats-hero-nombre').textContent = vus.length;
  document.getElementById('stats-hero-sous').textContent = `film${vus.length > 1 ? 's' : ''} vus${plusAncien ? ' · depuis ' + plusAncien : ''}`;
  const genreTete = (() => { const c = new Map(); vus.forEach(f => (f.genres || []).forEach(g => c.set(g, (c.get(g) || 0) + 1))); return [...c].sort((a, b) => b[1] - a[1])[0]; })();
  const morceaux = [`${vus.length} films vus`, `${totalHours.toLocaleString('fr-FR')} heures`, `${avgRating.toFixed(1).replace('.', ',')} / 10`,
    `${favorites} coups de cœur`, `${directors.size} réals`, genreTete ? `${genreTete[0]} en tête` : '', `${vusThisYear.length} films en ${CY}`].filter(Boolean);
  // (quatre fois : la moitié qui défile dépasse la largeur d'un grand écran)
  document.getElementById('stats-ticker').textContent = (morceaux.join(' ✦ ') + ' ✦ ').repeat(4);
  document.getElementById('stats-ticker-2').textContent = `★ stats ★ ton année ★ cinéma ★ ${vusThisYear.length} films en ${CY} `.repeat(10);
  document.getElementById('stats-hero-nombre').dataset.t = vus.length;
  document.getElementById('stats-auto-n').textContent = vus.length;
  document.getElementById('stats-auto-cercle').textContent = `★ ${vus.length} films vus ★ ${totalHours.toLocaleString('fr-FR')} heures de cinéma `.repeat(2);
  // Étoile « record » : l'année de visionnage la plus chargée
  const anneeRecord = [...perYear.entries()].filter(([y]) => /^\d{4}$/.test(y)).sort((a, b) => b[1] - a[1])[0];
  document.getElementById('stats-etoile-an').textContent = anneeRecord ? anneeRecord[0] : '';

  // Cartes chiffrées : deux boutons côte à côte (pas l'un dans l'autre) ; le
  // chiffre ouvre les vus correspondants, la ligne de l'année en cours ceux de
  // cette année
  const goCarte = filtres => `data-go="${escapeHtml(JSON.stringify(filtres))}"`;
  const carteStat = (cls, label, valeur, detail, filtres, annee) => `
    <div class="stat-card stat-card-split ${cls}">
      <button class="stat-card-main" ${goCarte(filtres)} title="voir ces films">
        <span class="stat-card-label">${label}</span>
        <span class="stat-card-value" data-t="${escapeHtml(String(valeur).replace(/<[^>]+>/g, ''))}">${valeur}</span>
        <span class="stat-card-detail">${detail}</span>
      </button>
      ${annee == null ? '' : `<button class="stat-card-year" ${goCarte({ ...filtres, yearvu: CY })} title="voir les films vus en ${CY}">
        <span class="stat-card-year-label">${CY}</span>
        <span class="stat-card-year-value">${annee}</span>
      </button>`}
    </div>`;
  const coeurs = { ratings: [RATING_FAV] };
  document.getElementById('stats-numbers').innerHTML = [
    carteStat('', 'films vus', vus.length, `${films.length - vus.length} à voir`, {}, vusThisYear.length),
    carteStat('accent', 'temps cumulé', totalHours.toLocaleString('fr-FR') + 'h', `soit ${totalDays} jours`, {}, cyHours + 'h'),
    carteStat('', 'note moyenne', avgRating.toFixed(1).replace('.', ',') + '<span style="font-size:0.5em; color: var(--ink-mute)">/10</span>',
      `sur ${rated.length} films notés`, {}, cyRated.length ? cyAvgRating.toFixed(1).replace('.', ',') + '/10' : null),
    carteStat('hot', 'coups de cœur', favorites, `${(favorites * 100 / Math.max(1, vus.length)).toFixed(0)}% des vus`, coeurs, cyFavorites),
    carteStat('', 'films par an', avgPerYear, 'moyenne (années complètes)', {}, vusThisYear.length + ' vus'),
    carteStat('', 'réalisateurs', directors.size, 'distincts', {}, cyDirs.size + ' distincts'),
  ].join('');
  document.querySelectorAll('#stats-numbers [data-go]').forEach(b =>
    b.addEventListener('click', () => goToVusWithFilters(JSON.parse(b.dataset.go))));

  renderYearReview();
  renderMonthsChart();
  renderYearChart();
  renderRatingDist();
  renderGenreRatingChart();
  renderHeatmap();
  renderPaysChart('origin', paysDeProduction, 'une coproduction compte pour chaque pays');
  renderPaysChart('director-country', paysDeNaissance, 'un film à plusieurs réals compte pour chaque pays');
  renderGenreChart();
  renderDirectorChart();
  renderActorChart();
  renderGenderBalance();
  renderYearBest();
  wireStatsClicks();
}

// ---- Bilan de l'année ----
// Une année de visionnage au choix (les films « avant 2022 » n'ont pas
// d'année) : chiffres clés comparés à l'année d'avant, temps forts, top 5, flop 5.
// Tout vient de films.json, sans appel TMDB. Les chiffres et temps forts
// cliquables mènent aux vus filtrés (goToVusWithFilters), les films à leur fiche.
let yearReviewYear = null;
// Le mois de visionnage manque à trop de films (47 sur 49 en 2022) : ni moyenne
// par mois, ni « mois le plus chargé », qui ne parleraient que de quelques-uns
const avecMois = f => /^\d{4}-\d{2}$/.test(f.user?.date_vue || '');
function moisFiables(films) { return films.filter(avecMois).length * 2 >= films.length; }

function renderYearReview() {
  const yearsEl = document.getElementById('year-review-years');
  const root = document.getElementById('year-review');
  if (!yearsEl || !root) return;
  const vus = state.films.filter(f => f.user?.statut === 'vu');
  const anneeVue = f => /^\d{4}/.test(f.user.date_vue || '') ? f.user.date_vue.slice(0, 4) : null;
  const annees = [...new Set(vus.map(anneeVue).filter(Boolean))].sort().reverse();
  if (!annees.length) {
    yearsEl.innerHTML = '';
    root.innerHTML = '<div style="color: var(--ink-mute); font-style: italic;">pas encore de film vu daté.</div>';
    return;
  }
  if (!annees.includes(yearReviewYear)) yearReviewYear = annees[0];
  const Y = yearReviewYear;
  yearsEl.innerHTML = annees.map(y =>
    `<button class="explorer-cat${y === Y ? ' active' : ''}" data-year="${y}" aria-pressed="${y === Y}">${y}</button>`).join('');
  yearsEl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    yearReviewYear = b.dataset.year;
    renderYearReview();
  }));

  const MOIS = MOIS_FR;
  const reals = f => (f.director || '').split(',').map(s => s.trim()).filter(Boolean);
  const genresReal = f => (f.director_genders && f.director_genders.length) ? f.director_genders : [f.director_gender];
  const de = y => vus.filter(f => anneeVue(f) === y);
  const fs = de(Y);
  const prevY = String(+Y - 1);
  const prev = annees.includes(prevY) ? de(prevY) : null;
  const pct = (k, n) => n ? Math.round(k * 100 / n) : 0;
  const mesures = list => {
    const notes = list.filter(f => f.user.rating);
    return {
      films: list.length,
      heures: Math.round(list.reduce((s, f) => s + (f.runtime || 0), 0) / 60),
      note: notes.length ? notes.reduce((s, f) => s + ratingOutOf10(f.user.rating), 0) / notes.length : null,
      coeurs: list.filter(f => f.user.favorite).length,
      cine: pct(list.filter(f => f.user.lieu === 'Cinéma').length, list.length),
      femmes: pct(list.filter(f => genreReal(f) === 'f').length, list.length),
    };
  };
  const enCours = Y === String(new Date().getFullYear());
  // Année en cours : les nombres (films, heures, coups de cœur) se comparent à
  // l'année d'avant à la même date (mois connus seulement) ; les taux et la
  // note moyenne, à l'année d'avant entière
  const moisCourant = new Date().getMonth() + 1;
  const prevMemeDate = prev && enCours
    ? prev.filter(f => /^\d{4}-\d{2}$/.test(f.user.date_vue) && +f.user.date_vue.slice(5, 7) <= moisCourant)
    : prev;
  const m = mesures(fs), p = prev && mesures(prev), pDate = prev && mesures(prevMemeDate);
  // Écart avec l'année d'avant, sous chaque chiffre
  const evo = (cle, unite, decimales = 0, nombre = false) => {
    const base = nombre ? pDate : p;
    if (!base || m[cle] == null || base[cle] == null) return '';
    const d = +(m[cle] - base[cle]).toFixed(decimales);
    const txt = d > 0 ? '▲ +' + d.toLocaleString('fr-FR') : d < 0 ? '▼ ' + d.toLocaleString('fr-FR') : '= ';
    return `<span class="stat-card-detail">${txt}${d ? unite : ''} vs ${prevY}${nombre && enCours ? ' à cette date' : ''}</span>`;
  };
  const go = filtres => `data-go="${escapeHtml(JSON.stringify(filtres))}"`;
  const carte = (label, valeur, detail, filtres, cls = '') => filtres
    ? `<button class="stat-card stat-card-clickable ${cls}" ${go(filtres)} title="voir ces films">
         <span class="stat-card-label">${label}</span><span class="stat-card-value" data-t="${escapeHtml(String(valeur).replace(/<[^>]+>/g, ''))}">${valeur}</span>${detail}</button>`
    : `<div class="stat-card ${cls}"><div class="stat-card-label">${label}</div><div class="stat-card-value" data-t="${escapeHtml(String(valeur).replace(/<[^>]+>/g, ''))}">${valeur}</div>${detail}</div>`;
  const cartes = [
    carte('films vus', m.films, evo('films', '', 0, true), { yearvu: Y }),
    carte('heures', m.heures + 'h', evo('heures', 'h', 0, true), { yearvu: Y }, 'accent'),
    carte('note moyenne', m.note == null ? '<span style="font-size:0.5em; color: var(--ink-mute)">aucune note</span>' : m.note.toFixed(1).replace('.', ',') + '<span style="font-size:0.5em; color: var(--ink-mute)">/10</span>', evo('note', '', 1), { yearvu: Y }),
    carte('coups de cœur', m.coeurs, evo('coeurs', '', 0, true), m.coeurs ? { yearvu: Y, ratings: [RATING_FAV] } : null, 'hot'),
    carte('au cinéma', m.cine + ' %', evo('cine', ' pts'), { yearvu: Y, lieu: 'Cinéma' }),
    carte('réalisés par une femme', m.femmes + ' %', evo('femmes', ' pts'), { yearvu: Y, realGenre: 'f' }),
  ].join('');

  // Temps forts
  const compte = valeurs => { const c = new Map(); valeurs.forEach(v => v && c.set(v, (c.get(v) || 0) + 1)); return [...c].sort((a, b) => b[1] - a[1]); };
  const fait = (label, valeur, filtres, detail = '') => filtres
    ? `<button class="yr-fact" ${go(filtres)}><span class="yr-fact-label">${label}</span><span class="yr-fact-value">${valeur}</span>${detail ? `<span class="yr-fact-detail">${detail}</span>` : ''}</button>`
    : `<div class="yr-fact"><div class="yr-fact-label">${label}</div><div class="yr-fact-value">${valeur}</div>${detail ? `<div class="yr-fact-detail">${detail}</div>` : ''}</div>`;
  const filmFait = (label, f, valeur) =>
    `<button class="yr-fact" data-film-id="${escapeHtml(f.id)}"><span class="yr-fact-label">${label}</span><span class="yr-fact-value">${escapeHtml(displayTitle(f.id, f.title))}</span><span class="yr-fact-detail">${valeur}</span></button>`;
  const faits = [];
  const mois = compte(fs.map(f => /^\d{4}-\d{2}$/.test(f.user.date_vue) ? f.user.date_vue.slice(5, 7) : null));
  if (!moisFiables(fs)) faits.push(fait('mois le plus chargé', 'inconnu', null, `${fs.filter(f => !avecMois(f)).length} films sur ${fs.length} sans leur mois`));
  else if (mois.length) faits.push(fait('mois le plus chargé', `${MOIS[+mois[0][0] - 1]} · ${mois[0][1]} films`, { yearvu: Y, mois: mois[0][0] }));
  const nouveaux = fs.filter(f => String(f.year) === Y).length;
  faits.push(fait(`sortis en ${Y}`, `${nouveaux} films`, null, `${fs.length - nouveaux} plus anciens (rattrapages)`));
  const avant = new Set(vus.filter(f => (f.user.date_vue || '').startsWith('before-') || (anneeVue(f) && anneeVue(f) < Y)).flatMap(reals));
  const decouverts = new Map();
  for (const f of fs) reals(f).forEach((n, i) => { if (!avant.has(n) && !decouverts.has(n)) decouverts.set(n, genresReal(f)[i]); });
  const decouvertes = [...decouverts.values()].filter(g => g === 1).length;
  faits.push(fait('réal découvert·es', `${decouverts.size}`, null, `vu·es pour la première fois, dont ${decouvertes} réalisatrice${decouvertes > 1 ? 's' : ''}`));
  const genre = compte(fs.flatMap(f => f.genres || []))[0];
  if (genre) faits.push(fait('genre le plus vu', `${escapeHtml(genre[0])} · ${genre[1]} films`, { yearvu: Y, genre: genre[0] }));
  const paysDe = f => [...new Set((f.country || '').split(' · ').map(c => countryFr(c.trim())).filter(Boolean))];
  const pays = compte(fs.flatMap(paysDe))[0];
  if (pays) faits.push(fait('pays le plus vu', `${escapeHtml(pays[0])} · ${pays[1]} films`, { yearvu: Y, country: pays[0] }));
  // Plusieurs cibles dans un même temps fort (lieux, ex aequo, pays) : un bouton chacune
  const lien = (texte, filtres) => `<button class="yr-lien" ${go(filtres)} title="voir ces films">${texte}</button>`;
  // Liste de boutons séparés par des virgules : chaque virgule reste collée à
  // son nom (sinon elle pouvait commencer la ligne suivante)
  const liens = items => items.map(([texte, filtres], i) =>
    `<span class="yr-lien-bloc">${lien(texte, filtres)}${i < items.length - 1 ? ',' : ''}</span>`).join(' ');
  // Tour du monde, deux façons de compter les pays de l'année :
  // - production : les pays qui ont produit les films (TMDB) ;
  // - réals : les pays de naissance des réalisateur·rices (dirCountriesOf ;
  //   TMDB ne connaît pas toujours le lieu de naissance : ces films-là sont
  //   signalés, sans compter).
  // Pour chacune, les pays qu'aucun film vu avant cette année ne comptait
  // (« avant 2022 » compris), 8 nommés au plus, chacun cliquable : les films
  // de l'année venus de ce pays (filtres « pays du film », « pays du·de la réal »).
  const deja = new Set(vus.filter(f => (f.user.date_vue || '').startsWith('before-') || (anneeVue(f) && anneeVue(f) < Y)));
  const tour = (paysDeFilm, cle) => {
    const annee = new Set(fs.flatMap(paysDeFilm));
    const avant = new Set([...deja].flatMap(paysDeFilm));
    const nouveaux = [...annee].filter(c => !avant.has(c)).sort((a, b) => a.localeCompare(b, 'fr'));
    const reste = nouveaux.length > 8 ? ` et ${nouveaux.length - 8} autre${nouveaux.length - 8 > 1 ? 's' : ''}` : '';
    return { n: annee.size, nouveaux: nouveaux.length ? liens(nouveaux.slice(0, 8).map(c => [escapeHtml(c), { yearvu: Y, [cle]: c }])) + reste : '' };
  };
  const prod = tour(paysDe, 'country');
  const nes = tour(f => [...new Set(dirCountriesOf(f))], 'dirCountry');
  if (prod.n || nes.n) {
    const sansNaissance = fs.filter(f => f.director && !dirCountriesOf(f).length).length;
    const ligne = texte => `<span class="yr-fact-ligne">${texte}</span>`;
    faits.push(fait('tour du monde', `${prod.n} pays de production · réals nés dans ${nes.n} pays`, null,
      ligne(prod.nouveaux ? `nouveaux en production : ${prod.nouveaux}` : 'aucun nouveau pays de production') +
      ligne(nes.nouveaux ? `nouveaux pour les réals : ${nes.nouveaux}` : 'aucun nouveau pays de naissance') +
      (sansNaissance ? ligne(`naissance inconnue pour ${sansNaissance} film${sansNaissance > 1 ? 's' : ''}`) : '')));
  }
  const acteurs = compte(fs.flatMap(f => f.cast || [])).filter(([, n]) => n >= 2);
  if (acteurs.length) {
    const ex = acteurs.filter(([, n]) => n === acteurs[0][1]).slice(0, 2).map(([nom]) => nom);
    faits.push(ex.length === 1
      ? fait('le plus vu à l\'écran', escapeHtml(ex[0]), { yearvu: Y, search: ex[0] }, `${acteurs[0][1]} films`)
      : fait('le plus vu à l\'écran', liens(ex.map(nom => [escapeHtml(nom), { yearvu: Y, search: nom }])), null, `${acteurs[0][1]} films`));
  }
  const LIEUX_BILAN = LIEUX.map(l => [l, l === 'Stremio' ? l : l.toLowerCase()]); // valeur, libellé
  const lieux = LIEUX_BILAN.map(([v, nom]) => [v, nom, fs.filter(f => f.user.lieu === v).length]).filter(([, , n]) => n);
  if (lieux.length) faits.push(fait('où', lieux.map(([v, nom, n]) => lien(`${nom} ${n}`, { yearvu: Y, lieu: v })).join(' · ')));
  const ancien = fs.filter(f => f.year).sort((a, b) => a.year - b.year)[0];
  if (ancien) faits.push(filmFait('le plus ancien', ancien, `sorti en ${escapeHtml(ancien.year)}`));
  const long = fs.filter(f => f.runtime).sort((a, b) => b.runtime - a.runtime)[0];
  if (long) faits.push(filmFait('le plus long', long, `${Math.floor(long.runtime / 60)} h ${String(long.runtime % 60).padStart(2, '0')}`));

  // Top 5 : note, puis moyenne TMDB pour départager
  const notes = fs.filter(f => f.user.rating);
  const top = [...notes].sort((a, b) => (b.user.rating - a.user.rating) || ((b.tmdb_rating || 0) - (a.tmdb_rating || 0))).slice(0, 5);
  // Flop 5 : les moins bien notés, la moins bonne moyenne TMDB d'abord à note
  // égale ; jamais un film du top (une année de moins de 10 films notés a un
  // flop plus court, et pas de flop sous 6 films notés)
  const dansTop = new Set(top);
  const flop = notes.filter(f => !dansTop.has(f))
    .sort((a, b) => (a.user.rating - b.user.rating) || ((a.tmdb_rating || 0) - (b.tmdb_rating || 0))).slice(0, 5);
  const carteFilm = f => `
    <div class="year-best-film" data-film-id="${escapeHtml(f.id)}" role="button" tabindex="0">
      <div class="year-best-poster ${f.poster ? '' : 'empty'}" ${f.poster ? `style="background-image:url(${safeUrl(tmdbResize(f.poster, 'w342'))})"` : ''}></div>
      <div class="year-best-title">${escapeHtml(displayTitle(f.id, f.title))}</div>
      <div class="year-best-meta">${f.user.favorite ? '❤' : '★'.repeat(f.user.rating)}${f.director ? ' · ' + escapeHtml(f.director) : ''}</div>
    </div>`;
  const topHtml = top.map(carteFilm).join('');
  const flopHtml = flop.map(carteFilm).join('');

  root.innerHTML = `
    <button class="annee-ouvrir" id="annee-ouvrir"><span class="annee-ouvrir-play" aria-hidden="true">▶</span>ton année ${Y} en films<small>${fs.length} films</small></button>
    ${enCours ? `<div class="year-review-note">année en cours, jusqu'à ${MOIS[new Date().getMonth()]}</div>` : ''}
    <div class="stats-numbers year-review-numbers">${cartes}</div>
    <div class="year-review-facts">${faits.join('')}</div>
    ${top.length ? `<div class="modal-section-label">top ${top.length} de ${Y}</div><div class="year-review-top">${topHtml}</div>` : ''}
    ${flop.length ? `<div class="modal-section-label">flop ${flop.length} de ${Y}</div><div class="year-review-top year-review-flop">${flopHtml}</div>` : ''}`;
  root.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => goToVusWithFilters(JSON.parse(el.dataset.go))));
  document.getElementById('annee-ouvrir').addEventListener('click', () => ouvrirAnnee(Y));
  root.querySelectorAll('[data-film-id]').forEach(el => {
    el.addEventListener('click', () => openModalFromCard(el.dataset.filmId));
    if (el.getAttribute('role') === 'button') el.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openModalFromCard(el.dataset.filmId); }
    });
  });
}

function renderMonthsChart() {
  // Films per month (only "vu" with full YYYY-MM date)
  const buckets = new Map();
  for (const f of state.films) {
    if (f.user?.statut !== 'vu') continue;
    const dv = f.user.date_vue;
    if (!/^\d{4}-\d{2}$/.test(dv || '')) continue; // AAAA-MM seulement (la clé finit dans le SVG et l'infobulle)
    buckets.set(dv, (buckets.get(dv) || 0) + 1);
  }

  if (buckets.size === 0) return;

  // Continuous month series from min to max
  const keys = [...buckets.keys()].sort();
  let cur = keys[0];
  const end = keys[keys.length - 1];
  const months = [];
  while (cur <= end) {
    months.push({ key: cur, count: buckets.get(cur) || 0 });
    const [y, m] = cur.split('-').map(Number);
    const nm = m === 12 ? 1 : m + 1;
    const ny = m === 12 ? y + 1 : y;
    cur = ny + '-' + String(nm).padStart(2, '0');
  }

  const max = Math.max(...months.map(d => d.count), 1);
  // Largeur réelle en pixels (rien n'est étiré, les textes gardent leur
  // forme) : toute la place disponible, et au moins 14 px par mois ; au-delà,
  // le graphique défile à l'horizontale (.months-scroll)
  const scroller = document.getElementById('months-scroll');
  const n = months.length;
  const W = Math.max(scroller.clientWidth || 1000, n * 14), H = 220;
  const padLeft = 4, padRight = 4, padTop = 16, padBottom = 28;
  const innerW = W - padLeft - padRight;
  const innerH = H - padTop - padBottom;
  const gap = 2;
  const barW = (innerW - gap * (n - 1)) / n;

  // Build bars and year markers
  let bars = '';
  let yearLines = '';
  let yearLabels = '';
  let lastYear = null;
  let recordTxt = '';
  months.forEach((d, i) => {
    const x = padLeft + i * (barW + gap);
    const barH = (d.count / max) * innerH;
    const y = padTop + innerH - barH;
    const [yr, mo] = d.key.split('-');
    const isCurrent = d.count === max;
    bars += `<rect class="month-bar" data-key="${d.key}" data-count="${d.count}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${Math.max(1, barH).toFixed(2)}" fill="${isCurrent ? 'url(#mois-degrade-record)' : 'url(#mois-degrade)'}" mask="url(#mois-masque)"/>`;
    if (isCurrent && !recordTxt) recordTxt = `<text class="mois-record" x="${(x + barW / 2).toFixed(2)}" y="${(y - 6).toFixed(2)}" text-anchor="middle">record ✦ ${d.count}</text>`;
    // Year marker on January or at first month
    if (mo === '01' || lastYear === null) {
      yearLines += `<line x1="${(x - gap/2).toFixed(2)}" y1="${padTop}" x2="${(x - gap/2).toFixed(2)}" y2="${padTop + innerH}" stroke="var(--rule-strong)" stroke-width="0.5" stroke-dasharray="2 2"/>`;
      yearLabels += `<text x="${(x + barW/2).toFixed(2)}" y="${H - 8}" font-family="JetBrains Mono, monospace" font-size="11" fill="var(--ink-soft)" text-anchor="start" letter-spacing="0.5">${yr}</text>`;
      lastYear = yr;
    }
  });

  // Horizontal max line + label (à droite : visible quand le graphique défile,
  // il s'ouvre sur les mois récents)
  const maxLine = `
    <line x1="${padLeft}" y1="${padTop}" x2="${W - padRight}" y2="${padTop}" stroke="var(--rule)" stroke-width="0.5"/>
    <text x="${W - padRight}" y="${padTop - 4}" font-family="JetBrains Mono, monospace" font-size="9" fill="var(--ink-mute)" letter-spacing="0.5" text-anchor="end">${max}</text>
  `;

  const svg = document.getElementById('months-chart');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  const record = months.find(d => d.count === max);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `films vus par mois, de ${prettyMonth(months[0].key)} à ${prettyMonth(months[months.length - 1].key)} ; record : ${max} en ${prettyMonth(record.key)}`);
  svg.innerHTML = `
    <defs>
      <linearGradient id="mois-degrade" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#36c9ff"/><stop offset="1" stop-color="#c8ff3a"/></linearGradient>
      <linearGradient id="mois-degrade-record" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff8a1f"/><stop offset="1" stop-color="#ff3d6e"/></linearGradient>
      <pattern id="mois-rayures" width="8" height="6" patternUnits="userSpaceOnUse"><rect width="8" height="4" fill="#fff"/></pattern>
      <mask id="mois-masque" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#mois-rayures)"/></mask>
    </defs>
    ${yearLines}
    ${maxLine}
    ${bars}
    ${recordTxt}
    ${yearLabels}
  `;
  scroller.scrollLeft = scroller.scrollWidth; // les mois les plus récents

  // Interactivity: hover/tap → tooltip
  const tooltip = document.getElementById('months-tooltip');
  const rects = svg.querySelectorAll('.month-bar');
  rects.forEach(r => {
    r.style.cursor = 'pointer';
    r.addEventListener('mouseenter', (e) => showMonthTip(r));
    r.addEventListener('touchstart', (e) => showMonthTip(r), { passive: true });
    // Clic → films vus ce mois-là (data-key = "YYYY-MM")
    r.addEventListener('click', () => {
      const [yr, mo] = r.dataset.key.split('-');
      if (parseInt(r.dataset.count, 10) > 0) goToVusWithFilters({ yearvu: yr, mois: mo });
    });
  });
  // Le graphique est redessiné à chaque largeur : l'écouteur n'est posé qu'une fois
  if (!svg.dataset.wired) { svg.dataset.wired = '1'; svg.addEventListener('mouseleave', () => tooltip.style.opacity = '0'); }

  function showMonthTip(r) {
    const key = r.dataset.key;
    const count = r.dataset.count;
    const [y, m] = key.split('-');
    const names = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    tooltip.innerHTML = `<strong>${count}</strong> film${count > 1 ? 's' : ''} <span>· ${names[parseInt(m, 10) - 1]} ${y}</span>`;
    tooltip.style.opacity = '1';
  }

  // Moyenne films/mois par année : somme des films de l'année ÷ nombre de mois
  // de cette année présents dans la série (gaps à zéro compris, année courante
  // partielle gérée naturellement) → colle exactement aux barres ci-dessus
  const perYearAvg = new Map(); // année → [somme, mois présents]
  for (const d of months) {
    const yr = d.key.slice(0, 4);
    const acc = perYearAvg.get(yr) || [0, 0];
    acc[0] += d.count;
    acc[1] += 1;
    perYearAvg.set(yr, acc);
  }
  const vusEn = yr => state.films.filter(f => f.user?.statut === 'vu' && (f.user.date_vue || '').startsWith(yr));
  const avgChips = [...perYearAvg.entries()].map(([yr, [sum, n]]) =>
    `<span><strong style="color: var(--ink-soft)">${yr}</strong> ${moisFiables(vusEn(yr)) ? virgule(sum / n) + '/mois' : 'mois inconnus'}</span>`
  ).join('');

  // Bottom legend: moyenne mensuelle par année + bornes de la série
  document.getElementById('months-axis').innerHTML = `
    <div style="display:flex; flex-wrap: wrap; justify-content: center; align-items: baseline; gap: 4px 16px; font-family: 'JetBrains Mono', monospace; font-size: 10px; color: var(--ink-mute); margin-top: 10px;">
      <span style="color: var(--ink-mute); letter-spacing: 0.08em;">moyenne /mois —</span>
      ${avgChips}
    </div>
    <div style="display:flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 10px; color: var(--ink-mute); margin-top: 8px;">
      <span>${prettyMonth(months[0].key)}</span>
      <span>${prettyMonth(months[months.length - 1].key)}</span>
    </div>`;
}
// Fenêtre redimensionnée, téléphone tourné : « par mois » est redessiné à la
// nouvelle largeur (il est dessiné en pixels réels)
let moisLargeur = 0, moisMinuterie = null;
window.addEventListener('resize', () => {
  clearTimeout(moisMinuterie);
  moisMinuterie = setTimeout(() => {
    const largeur = document.getElementById('months-scroll')?.clientWidth || 0;
    if (!largeur || largeur === moisLargeur) return;
    moisLargeur = largeur;
    if (document.getElementById('stats-page').classList.contains('active')) renderMonthsChart();
  }, 150);
});

function renderHeatmap() {
  // Top N most-frequent genres × ratings 1..6
  const genreCounts = new Map();
  for (const f of state.films) {
    if (f.user?.statut !== 'vu') continue; // stats : films vus seulement
    for (const g of (f.genres || [])) genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
  }
  const topGenres = [...genreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([g]) => g);

  // Matrice : ligne = genre, colonnes = 1★ … 5★ puis ❤
  const matrix = topGenres.map(g => {
    const row = new Array(RATING_FAV).fill(0);
    for (const f of state.films) {
      if (f.user?.statut !== 'vu' || !f.user?.rating) continue;
      if (!(f.genres || []).includes(g)) continue;
      row[f.user.rating - 1]++;
    }
    return { genre: g, row };
  });

  // Find max value across the matrix for color scaling
  let maxCell = 0;
  for (const m of matrix) for (const v of m.row) if (v > maxCell) maxCell = v;

  // Render
  const root = document.getElementById('heatmap');
  // Header
  let html = `<div class="heatmap-row heatmap-header">
    <div class="heatmap-genre-label"></div>
    <div class="heatmap-cell-header">1★</div>
    <div class="heatmap-cell-header">2★</div>
    <div class="heatmap-cell-header">3★</div>
    <div class="heatmap-cell-header">4★</div>
    <div class="heatmap-cell-header">5★</div>
    <div class="heatmap-cell-header">❤</div>
  </div>`;
  for (const m of matrix) {
    html += `<div class="heatmap-row">
      <div class="heatmap-genre-label">${escapeHtml(m.genre)}</div>`;
    for (let i = 0; i < RATING_FAV; i++) {
      const v = m.row[i];
      const intensity = maxCell > 0 ? v / maxCell : 0;
      const isFav = i === RATING_FAV - 1;
      const bg = heatmapColor(intensity, isFav);
      // Texte sombre sur les cases claires, clair sur les sombres (blanc et
      // beige donnaient 1,9 à 3,9:1)
      const textCol = v > 0 ? heatmapTexte(intensity, isFav) : 'var(--ink-mute)';
      const clickAttrs = v > 0 ? ` heatmap-cell-clickable" data-genre="${escapeHtml(m.genre)}" data-rating="${i + 1}` : '';
      const top = v > 0 && v === maxCell ? ' heatmap-top' : '';
      html += `<div class="heatmap-cell${top}${clickAttrs}" style="background:${bg}; color:${textCol}; --a:${intensity.toFixed(2)}">${v > 0 ? v : '·'}</div>`;
    }
    html += `</div>`;
  }
  root.innerHTML = html;
  // Case cliquable → films vus filtrés par ce genre et cette note
  root.querySelectorAll('.heatmap-cell-clickable').forEach(cell => {
    cell.style.cursor = 'pointer';
    cell.title = 'voir ces films';
    const note = parseInt(cell.dataset.rating, 10);
    rendreActivable(cell, () => goToVusWithFilters({ genre: cell.dataset.genre, ratings: [note] }),
      `${cell.dataset.genre}, ${note === RATING_FAV ? 'coups de cœur' : note + ' étoiles'} : ${cell.textContent} films`);
  });
}

// Pays d'un film, en français et sans doublon : pays de production (d'anciennes
// fiches les ont en anglais), pays de naissance des réals
const paysDeProduction = f => [...new Set((f.country || '').split(' · ').map(c => countryFr(c.trim())).filter(Boolean))];
const paysDeNaissance = f => [...new Set(dirCountriesOf(f))];
// Un film compte pour 1 dans chacun de ses pays (choix du propriétaire,
// 2026-12-24) : le nombre affiché est celui des films que le clic ouvre, comme
// dans le bilan de l'année. Le total dépasse donc le nombre de films vus.
function comptePays(films, paysDuFilm) {
  const compte = new Map();
  let n = 0;
  for (const f of films) {
    const pays = paysDuFilm(f);
    if (pays.length) n++;
    for (const p of pays) compte.set(p, (compte.get(p) || 0) + 1);
  }
  return { n, pays: [...compte].sort((a, b) => b[1] - a[1]) };
}

function renderPaysChart(id, paysDuFilm, mention) {
  const root = document.getElementById(id + '-chart');
  if (!root) return;
  const vus = state.films.filter(f => f.user?.statut === 'vu');
  const { n, pays } = comptePays(vus, paysDuFilm);
  document.getElementById(id + '-coverage').textContent = `${n < vus.length ? `${n} / ${vus.length} films vus` : `${n} films vus`} · ${mention}`;
  const max = pays.length ? pays[0][1] : 1;
  root.innerHTML = pays.slice(0, 10).map(([nom, c]) => `
    <div class="bar-row">
      <div class="bar-label">${escapeHtml(nom)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${(c / max * 100).toFixed(1)}%"></div></div>
      <div class="bar-value">${c}</div>
    </div>`).join('') || '<div style="color: var(--ink-mute); font-style: italic;">aucun pays connu pour le moment.</div>';
}

// Couleur d'une case « genre × note » (page stats, style signal) : du fond des
// cases (#1c272f) au vert acide (#c8ff3a), ou au rose clair (#ff7a9c) pour ❤.
// La teinte saute la zone moyenne (sombre jusqu'à la moitié, vive ensuite) :
// dans cette zone, ni le texte clair ni le texte foncé n'atteignaient 4,5:1
// (3,5:1 au pire) ; ainsi, 4,9:1 au moins partout (test_stats_signal).
function heatmapRvb(intensity, isFav) {
  const de = [28, 39, 47], a = isFav ? [255, 122, 156] : [200, 255, 58];
  const u = intensity < 0.5 ? intensity * 0.5 : 0.8 + (intensity - 0.5) * 0.4;
  return de.map((v, k) => Math.round(v + (a[k] - v) * u));
}
function heatmapColor(intensity, isFav) {
  if (intensity === 0) return 'var(--profond)';
  return `rgb(${heatmapRvb(intensity, isFav).join(', ')})`;
}
// Texte d'une case : le fond du site ou le texte clair, celui qui contraste le plus
function heatmapTexte(intensity, isFav) {
  const lum = c => {
    const s = c.map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
  };
  const fond = lum(heatmapRvb(intensity, isFav));
  const sombre = (fond + 0.05) / (lum([22, 31, 37]) + 0.05), clair = (lum([231, 223, 190]) + 0.05) / (fond + 0.05);
  return sombre >= clair ? '#161f25' : '#e7dfbe';
}

function prettyMonth(yyyymm) {
  const [y, m] = yyyymm.split('-');
  const names = ['jan', 'fév', 'mar', 'avr', 'mai', 'juin', 'juil', 'aoû', 'sep', 'oct', 'nov', 'déc'];
  return names[parseInt(m, 10) - 1] + ' ' + y;
}

function renderRatingDist() {
  const counts = new Array(RATING_FAV).fill(0); // 1★ … 5★ puis ❤
  for (const f of state.films) {
    // Vus uniquement : une note conservée sur un film repassé « à voir »
    // ne doit pas compter dans « comment tu notes »
    if (f.user?.statut !== 'vu') continue;
    const r = f.user?.rating;
    if (r >= 1 && r <= RATING_FAV) counts[r - 1]++;
  }
  const max = Math.max(...counts, 1);
  const root = document.getElementById('rating-dist');
  root.innerHTML = '';
  for (let i = 0; i < RATING_FAV; i++) {
    const bar = document.createElement('div');
    bar.className = 'rating-bar' + (i === RATING_FAV - 1 ? ' fav' : '');
    bar.style.height = (counts[i] / max * 100) + '%';
    bar.innerHTML = `<span class="rating-bar-count">${counts[i]}</span>`;
    // Clic → films vus notés ainsi
    if (counts[i] > 0) {
      bar.style.cursor = 'pointer';
      bar.title = 'voir ces films';
      rendreActivable(bar, () => goToVusWithFilters({ ratings: [i + 1] }),
        `${i + 1 === RATING_FAV ? 'coups de cœur' : (i + 1) + ' étoiles'} : ${counts[i]} films`);
    }
    root.appendChild(bar);
  }
}


function renderGenreChart() {
  // Films vus uniquement : le compte doit correspondre au clic (qui filtre les vus)
  const counts = new Map();
  for (const f of state.films) {
    if (f.user?.statut !== 'vu') continue;
    for (const g of (f.genres || [])) counts.set(g, (counts.get(g) || 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const max = sorted.length ? sorted[0][1] : 1;
  const root = document.getElementById('genre-chart');
  root.innerHTML = sorted.map(([g, c]) => `
    <div class="bar-row">
      <div class="bar-label">${escapeHtml(g)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${(c / max * 100).toFixed(1)}%"></div></div>
      <div class="bar-value">${c}</div>
    </div>`).join('');
}

function renderDirectorChart() {
  const mCounts = new Map(), fCounts = new Map();
  for (const f of state.films) {
    // Films vus seulement, comme les autres stats (et comme le clic sur la barre)
    if (f.user?.statut !== 'vu' || !f.director) continue;
    // Compter CHAQUE réalisateur avec son propre genre (co-réalisations).
    // director_genders est parallèle à director.split(', ') ; à défaut (données
    // anciennes non encore complétées), on retombe sur le genre unique.
    const names = f.director.split(',').map(s => s.trim()).filter(Boolean);
    const genders = (f.director_genders && f.director_genders.length) ? f.director_genders : [f.director_gender];
    names.forEach((name, i) => {
      const g = genders[i] != null ? genders[i] : 0;
      if (g === 2) mCounts.set(name, (mCounts.get(name) || 0) + 1);
      else if (g === 1) fCounts.set(name, (fCounts.get(name) || 0) + 1);
    });
  }
  const renderSide = (counts, rootId, minCount = 2) => {
    const sorted = [...counts.entries()].filter(([, c]) => c >= minCount).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const max = sorted.length ? sorted[0][1] : 1;
    const root = document.getElementById(rootId);
    if (!sorted.length) {
      root.innerHTML = '<div style="color: var(--ink-mute); font-style: italic; font-size: 12px;">pas encore assez de données.</div>';
      return;
    }
    root.innerHTML = sorted.map(([d, c]) => `
      <div class="bar-row">
        <div class="bar-label">${nameLink(d, 'real')}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${(c / max * 100).toFixed(1)}%"></div></div>
        <div class="bar-value">${c}</div>
      </div>`).join('');
  };
  renderSide(mCounts, 'director-chart-m', 2);
  renderSide(fCounts, 'director-chart-f', 1); // lower threshold for female dirs
}

function renderYearChart() {
  // Films per year (year of viewing) — skip legacy "before-2022" bucket
  const counts = new Map();
  for (const f of state.films) {
    if (f.user?.statut !== 'vu') continue;
    const dv = f.user.date_vue;
    if (!dv || dv.startsWith('before-')) continue; // skip legacy bucket
    if (dv.length < 4) continue;
    const y = dv.slice(0, 4);
    counts.set(y, (counts.get(y) || 0) + 1);
  }
  const entries = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const max = Math.max(...entries.map(([, c]) => c), 1);
  const root = document.getElementById('year-chart');
  if (!entries.length) {
    root.innerHTML = '<div style="color: var(--ink-mute); font-style: italic;">pas de données.</div>';
    return;
  }
  root.innerHTML = entries.map(([y, c]) => `
    <div class="bar-row bar-row-clickable" data-year="${escapeHtml(y)}" title="voir ces films">
      <div class="bar-label">${escapeHtml(y)}</div>
      <div class="bar-track"><div class="bar-fill hot" style="width:${(c / max * 100).toFixed(1)}%"></div></div>
      <div class="bar-value">${c}</div>
    </div>`).join('');
  // Clic sur une année → films vus cette année-là
  root.querySelectorAll('.bar-row-clickable').forEach(row =>
    rendreActivable(row, () => goToVusWithFilters({ yearvu: row.dataset.year }), row.dataset.year + ' : voir ces films'));
}

function renderGenreRatingChart() {
  // For each genre, compute average rating across rated films
  const buckets = new Map(); // genre → [sum, count]
  for (const f of state.films) {
    if (f.user?.statut !== 'vu' || !f.user?.rating) continue;
    for (const g of (f.genres || [])) {
      const b = buckets.get(g) || [0, 0];
      b[0] += ratingOutOf10(f.user.rating);
      b[1] += 1;
      buckets.set(g, b);
    }
  }
  // Only keep genres with at least 5 rated films, sort by avg desc
  const entries = [...buckets.entries()]
    .filter(([, b]) => b[1] >= 5)
    .map(([g, b]) => [g, b[0] / b[1], b[1]])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);
  const root = document.getElementById('genre-rating-chart');
  if (!entries.length) {
    root.innerHTML = '<div style="color: var(--ink-mute); font-style: italic;">pas assez de données.</div>';
    return;
  }
  // Barres sur l'échelle /10, la même que la carte « note moyenne »
  root.innerHTML = entries.map(([g, avg, n]) => {
    const pct = (avg / 10 * 100).toFixed(1);
    const value = virgule(avg);
    return `<div class="bar-row">
      <div class="bar-label">${escapeHtml(g)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      <div class="bar-value">${value}<span style="color: var(--ink-mute); margin-left: 4px;">(${n})</span></div>
    </div>`;
  }).join('');
}

function renderActorChart() {
  const mCounts = new Map(), fCounts = new Map();
  for (const f of state.films) {
    // Films vus seulement, comme les autres stats (et comme le clic sur la barre)
    if (f.user?.statut !== 'vu') continue;
    const cast = f.cast || [];
    const genders = f.cast_genders || [];
    cast.forEach((name, i) => {
      const g = genders[i] || 0;
      if (g === 2) mCounts.set(name, (mCounts.get(name) || 0) + 1);
      else if (g === 1) fCounts.set(name, (fCounts.get(name) || 0) + 1);
    });
  }
  const renderSide = (counts, rootId, minCount = 3) => {
    const sorted = [...counts.entries()].filter(([, c]) => c >= minCount).sort((a, b) => b[1] - a[1]).slice(0, 15);
    const max = sorted.length ? sorted[0][1] : 1;
    const root = document.getElementById(rootId);
    if (!sorted.length) {
      root.innerHTML = '<div style="color: var(--ink-mute); font-style: italic; font-size: 12px;">pas encore assez de données.</div>';
      return;
    }
    root.innerHTML = sorted.map(([a, c]) => `
      <div class="bar-row">
        <div class="bar-label">${nameLink(a)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${(c / max * 100).toFixed(1)}%"></div></div>
        <div class="bar-value">${c}</div>
      </div>`).join('');
  };
  renderSide(mCounts, 'actor-chart-m', 3);
  renderSide(fCounts, 'actor-chart-f', 2);
}

// Note moyenne (/10) des films vus et notés selon le genre des réals.
// « réalisatrices » : au moins une femme à la réalisation (comme la part des
// réalisatrices du bilan de l'année) ; « réalisateurs » : que des hommes ;
// un genre inconnu (TMDB ne le donne pas) écarte le film, sauf s'il y a une femme.
function notesSelonGenreReal(vus) {
  const femmes = [], hommes = [];
  for (const f of vus) {
    if (!f.user?.rating) continue;
    const g = genreReal(f);
    if (g === 'f') femmes.push(f);
    else if (g === 'h') hommes.push(f);
  }
  const moyenne = l => l.length ? l.reduce((s, f) => s + ratingOutOf10(f.user.rating), 0) / l.length : null;
  // Nombre de films par note : 1★ … 5★ puis ❤
  const repartition = l => {
    const n = new Array(RATING_FAV).fill(0);
    for (const f of l) if (f.user.rating >= 1 && f.user.rating <= RATING_FAV) n[f.user.rating - 1]++;
    return n;
  };
  const groupe = l => ({ n: l.length, note: moyenne(l), repartition: repartition(l) });
  return { femmes: groupe(femmes), hommes: groupe(hommes) };
}

// Écart entre les deux moyennes, avant arrondi. Trop petit pour compter, il est
// donné au centième si les notes affichées diffèrent (6,9 et 7,0 pour 0,01 point)
function texteEcartNotes(femmes, hommes) {
  const ecart = Math.abs(femmes - hommes);
  if (virgule(femmes) === virgule(hommes)) return 'même note moyenne';
  if (ecart < 0.05) return `presque la même note : ${virgule(ecart, 2)} point d'écart`;
  return `${virgule(ecart)} point${ecart >= 1.95 ? 's' : ''} de plus pour les ${femmes > hommes ? 'réalisatrices' : 'réalisateurs'}`;
}

function renderGenderBalance() {
  const vus = state.films.filter(f => f.user?.statut === 'vu');
  const root = document.getElementById('gender-balance');

  const withDirGender = vus.filter(f => f.director_gender && f.director_gender > 0).length;
  const withCastGender = vus.filter(f => (f.cast_genders || []).some(g => g > 0)).length;
  if (withDirGender === 0 && withCastGender === 0) {
    root.innerHTML = '<div style="color: var(--ink-mute); font-style: italic; font-size: 13px;">pas encore assez de données.</div>';
    return;
  }

  // Réalisation : même règle que le filtre « réalisé par » (genreReal : une
  // co-réalisation avec une femme compte côté femmes), pour qu'un clic sur un
  // segment montre autant de films que le segment en annonce
  const dirM = vus.filter(f => genreReal(f) === 'h').length;
  const dirF = vus.filter(f => genreReal(f) === 'f').length;
  const dirU = vus.filter(f => f.director && genreReal(f) === '').length;
  const dirTotal = dirM + dirF + dirU || 1;

  // Premier rôle (premier nom du casting), comme le filtre « premier rôle »
  const leadM = vus.filter(f => genreRole(f) === 'h').length;
  const leadF = vus.filter(f => genreRole(f) === 'f').length;
  const leadU = vus.filter(f => f.cast && f.cast.length > 0 && genreRole(f) === '').length;
  const leadTotal = leadM + leadF + leadU || 1;

  // Un clic sur un segment, une barre : les vus correspondants (rendreActivable plus bas)
  const go = (filtres, nom) => `data-go="${escapeHtml(JSON.stringify(filtres))}" data-nom="${escapeHtml(nom)}"`;
  const bar = (label, m, f, u, total, cle, noms) => {
    const pctM = (m / total * 100).toFixed(1);
    const pctF = (f / total * 100).toFixed(1);
    const pctU = (u / total * 100).toFixed(1);
    return `
      <div class="gender-balance-row">
        <div class="gender-balance-label">${label}</div>
        <div class="gender-balance-track">
          <div class="gender-balance-seg male" style="width:${pctM}%" ${m ? go({ [cle]: 'h' }, `${noms[0]} : voir ces ${m} films`) : ''}>${m > 0 ? m : ''}</div>
          <div class="gender-balance-seg female" style="width:${pctF}%" ${f ? go({ [cle]: 'f' }, `${noms[1]} : voir ces ${f} films`) : ''}>${f > 0 ? f : ''}</div>
          ${u > 0 ? `<div class="gender-balance-seg unknown" style="width:${pctU}%">${u}</div>` : ''}
        </div>
        <div class="gender-balance-legend">
          <span class="cle male">hommes ${virgule(m / total * 100)} %</span><span class="cle female">femmes ${virgule(f / total * 100)} %</span>${u > 0 ? `<span>non renseigné ${virgule(u / total * 100)} %</span>` : ''}
        </div>
      </div>`;
  };

  // Ta note moyenne, films de réalisatrices et de réalisateurs (3 films notés
  // au moins de chaque côté), sur l'échelle /10 de la carte « note moyenne »
  const N = notesSelonGenreReal(vus);
  let notesHtml = '';
  if (N.femmes.n >= 3 && N.hommes.n >= 3) {
    const ligne = (nom, cls, x) => `
        <div class="bar-row bar-row-clickable note-${cls === 'female' ? 'f' : 'h'}" ${go({ realGenre: cls === 'female' ? 'f' : 'h' }, `${nom} : voir ces films`)}>
          <div class="bar-label">${nom}</div>
          <div class="bar-track"><div class="bar-fill ${cls}" style="width:${(x.note * 10).toFixed(1)}%"></div></div>
          <div class="bar-value">${virgule(x.note)}</div>
        </div>`;
    const texte = texteEcartNotes(N.femmes.note, N.hommes.note);
    notesHtml = `
      <div class="gender-balance-row gender-notes">
        <div class="gender-balance-label">ta note moyenne</div>
        ${ligne('réalisatrices', 'female', N.femmes)}<span class="duel-vs" aria-hidden="true">vs</span>${ligne('réalisateurs', 'male', N.hommes)}
        <div class="gender-balance-legend"><span>${texte}</span><span>sur ${N.femmes.n} et ${N.hommes.n} films notés · une co-réalisation avec une femme compte côté réalisatrices</span></div>
      </div>`;

    // Répartition de tes notes des deux côtés, en % des films notés de chacun
    // (87 films de réalisatrices face à 468 le 2026-11-24 : les nombres bruts
    // ne se compareraient pas). La plus haute barre prend toute la hauteur.
    const part = (x, i) => x.repartition[i] / x.n * 100;
    const partMax = Math.max(...[N.femmes, N.hommes].flatMap(x => x.repartition.map((_, i) => part(x, i))), 1);
    const arrondi = (x, i) => {
      const v = Math.round(part(x, i));
      return v === 0 && x.repartition[i] > 0 ? '<1' : String(v);
    };
    const nomNote = i => i === RATING_FAV - 1 ? 'coup de cœur' : (i + 1) + (i ? ' étoiles' : ' étoile');
    // Chaque barre : une cible de toute la hauteur (les petites barres restent
    // faciles à toucher), qui ouvre les films de ce côté avec cette note
    const barre = (cls, x, i) => {
      const qui = cls === 'female' ? 'réalisatrices' : 'réalisateurs';
      const nom = `${nomNote(i)}, ${qui} : ${arrondi(x, i)} % de leurs films notés (${x.repartition[i]})`;
      const colonne = `<div class="note-barre ${cls}" style="height:${(part(x, i) / partMax * 100).toFixed(1)}%"><span aria-hidden="true">${arrondi(x, i)}</span></div>`;
      return x.repartition[i]
        ? `<div class="note-cible" ${go({ realGenre: cls === 'female' ? 'f' : 'h', ratings: [i + 1] }, nom)}>${colonne}</div>`
        : `<div class="note-cible" role="img" aria-label="${escapeHtml(nom)}">${colonne}</div>`;
    };
    const paires = N.femmes.repartition.map((_, i) => `
          <div class="note-paire">
            <div class="note-barres">${barre('female', N.femmes, i)}${barre('male', N.hommes, i)}</div>
            <div class="note-paire-label" aria-hidden="true">${i === RATING_FAV - 1 ? '❤' : (i + 1) + '★'}</div>
          </div>`).join('');
    notesHtml += `
      <div class="gender-balance-row gender-repartition">
        <div class="gender-balance-label">répartition de tes notes</div>
        <div class="note-paires">${paires}
        </div>
        <div class="gender-balance-legend"><span class="cle female">réalisatrices</span><span class="cle male">réalisateurs</span><span>en % des films notés de chaque côté</span></div>
      </div>`;
  }

  // Deux anneaux : part des films réalisés par une femme (extérieur), avec une
  // actrice en premier rôle (intérieur) ; mêmes comptes que les barres dessous
  const pF = dirF / dirTotal * 100, pL = leadF / leadTotal * 100;
  const arc = (r, p, cls) => `<circle cx="110" cy="110" r="${r}" class="anneau-fond"/><circle cx="110" cy="110" r="${r}" class="anneau-arc${cls}" style="--c:${(2 * Math.PI * r).toFixed(1)};--p:${p.toFixed(1)}"/>`;
  const anneaux = `
      <div class="parite-anneaux">
        <svg viewBox="0 0 220 220" aria-hidden="true" focusable="false">${arc(96, pF, '')}${arc(70, pL, ' interieur')}</svg>
        <div class="parite-txt">
          <p><b class="parite-gros">${Math.round(pF)} %</b> des films réalisés par une femme</p>
          <p><b class="parite-gros clair">${Math.round(pL)} %</b> avec une actrice en premier rôle</p>
        </div>
      </div>`;
  root.innerHTML = anneaux +
    bar('réalisateur · réalisatrice', dirM, dirF, dirU, dirTotal, 'realGenre', ['films de réalisateurs', 'films de réalisatrices']) +
    bar('acteur · actrice principal·e', leadM, leadF, leadU, leadTotal, 'roleGenre', ['premier rôle masculin', 'premier rôle féminin']) +
    notesHtml;
  root.querySelectorAll('[data-go]').forEach(el =>
    rendreActivable(el, () => goToVusWithFilters(JSON.parse(el.dataset.go)), el.dataset.nom));
}

/** Fetch the best available Latin name for a TMDB person by their ID.
 *  Tries en-US first, then no language filter (different results sometimes).
 *  Falls back to `also_known_as` in both cases. */
async function fetchLatinNameById(personId) {
  const attempts = [
    `${TMDB_BASE}/person/${personId}?api_key=${encodeURIComponent(admin.tmdbKey)}&language=en-US`,
    `${TMDB_BASE}/person/${personId}?api_key=${encodeURIComponent(admin.tmdbKey)}`,
  ];
  for (const url of attempts) {
    try {
      const r = await tmdbFetch(url);
      if (!r.ok) continue;
      const p = await r.json();
      // Check main name first
      if (p.name && !hasNonLatin(p.name)) return p.name;
      // Then scan also_known_as for any Latin entry
      for (const aka of (p.also_known_as || [])) {
        if (aka && !hasNonLatin(aka)) return aka;
      }
    } catch { /* ignore, try next */ }
    await new Promise(res => setTimeout(res, 200));
  }
  return null;
}

// Pays de naissance des réalisateur·rices d'un film qu'on ajoute ou re-matche,
// alignés sur director.split(', ') : le film est complet tout de suite. Si un
// appel TMDB échoue, le champ reste absent jusqu'à la relecture TMDB du film
// (refreshTmdbData).
async function fillDirectorCountries(film) {
  const ids = film._director_ids;
  delete film._director_ids;
  if (film.type !== 'movie' || !ids || !ids.length || film.director_countries) return;
  const people = await Promise.all(ids.map(id =>
    tmdbJson(`${TMDB_BASE}/person/${id}?api_key=${encodeURIComponent(admin.tmdbKey)}`)));
  if (people.some(p => !p)) return;
  film.director_countries = people.map(p => placeToCountry(p.place_of_birth));
}

// Tes coups de cœur, année de visionnage par année (« avant 2022 » à la fin),
// toutes les affiches sur une pellicule qui défile ; une année sans coup de
// cœur montre son film le mieux noté (puis la moyenne TMDB pour départager)
function renderYearBest() {
  const groupes = new Map();
  for (const f of state.films) {
    if (f.user?.statut !== 'vu' || !f.user.rating) continue;
    const dv = f.user.date_vue || '';
    const y = dv.startsWith('before-') ? 'avant ' + dv.slice(7) : /^\d{4}/.test(dv) ? dv.slice(0, 4) : null;
    if (!y) continue;
    if (!groupes.has(y)) groupes.set(y, []);
    groupes.get(y).push(f);
  }
  const root = document.getElementById('year-best');
  if (!groupes.size) {
    root.innerHTML = '<div style="color: var(--ink-mute); font-style: italic;">pas de données suffisantes.</div>';
    return;
  }
  const rang = y => (y.startsWith('avant ') ? '0' : '1') + y.replace('avant ', '');
  const annees = [...groupes.keys()].sort((a, b) => rang(b).localeCompare(rang(a)));
  const cadre = (f, note) => `
      <div class="year-best-film" data-film-id="${escapeHtml(f.id)}" title="${escapeHtml(displayTitle(f.id, f.title))}">
        <div class="year-best-poster ${f.poster ? '' : 'empty'}" ${f.poster ? `style="background-image:url(${safeUrl(tmdbResize(f.poster, 'w185'))})"` : ''}></div>
        <div class="year-best-title">${escapeHtml(displayTitle(f.id, f.title))}</div>
        ${note ? `<div class="year-best-meta">${note}</div>` : ''}
      </div>`;
  root.innerHTML = '<div class="pellicule">' + annees.map(y => {
    const list = groupes.get(y);
    const coeurs = list.filter(f => f.user.favorite).sort((a, b) => (b.user.date_vue || '').localeCompare(a.user.date_vue || ''));
    const films = coeurs.length ? coeurs.map(f => cadre(f, ''))
      : [cadre([...list].sort((a, b) => (b.user.rating - a.user.rating) || ((b.tmdb_rating || 0) - (a.tmdb_rating || 0)))[0], 'meilleure note')];
    return `<div class="pellicule-annee"><span class="pellicule-an">${escapeHtml(y)}</span><div class="pellicule-films">${films.join('')}</div></div>`;
  }).join('') + '</div>';
  // Écouteurs plutôt qu'un onclick inline : un id interpolé dans du JS
  // d'attribut n'est pas neutralisable par escapeHtml
  root.querySelectorAll('.year-best-film').forEach(el => {
    rendreActivable(el, () => openModalFromCard(el.dataset.filmId), el.getAttribute('title')); // Entrée l'ouvre aussi
  });
}

// Élément cliquable qui n'est pas un bouton (case, ligne, barre, résultat) :
// aussi atteignable avec Tab, annoncé comme un bouton, activé par Entrée ou
// Espace. nom : ce que lit un lecteur d'écran (sinon le texte de l'élément).
function rendreActivable(el, action, nom) {
  el.setAttribute('tabindex', '0');
  el.setAttribute('role', 'button');
  if (nom) el.setAttribute('aria-label', nom);
  el.addEventListener('click', action);
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(e); }
  });
}

// Un seul observateur pour deux états, où qu'ils changent dans le code :
// · boutons bascules (onglets, catégories, puces de note, choix du
//   formulaire) : aria-pressed suit la classe « active », pour les lecteurs d'écran ;
// · fenêtres (fiche, mode édition, re-match, mentions) : tout ce qui est
//   dessous devient inerte (ni Tab, ni clic, ni lecteur d'écran, Safari
//   compris) ; la fenêtre du dessus est la dernière ouverte dans la page.
//   Le mode édition et le re-match rendent la sélection à leur bouton d'origine.
const BASCULES = '.tab, .explorer-cat, .rating-chip, .discover-hide-toggle, .radio-btn';
const fenetreOrigine = new Map(); // id de fenêtre -> élément qui avait la sélection
// Rend inerte ce qui est sous la fenêtre du dessus. Appelée aussi tout de
// suite à la fermeture d'une fenêtre (closeModal, closeLegal) : l'observateur
// ne passe qu'un instant après, trop tard pour rendre la sélection à la page.
function majFenetres() {
  const ouvertes = [...document.querySelectorAll('.modal-backdrop.open')];
  document.querySelector('.app').inert = ouvertes.length > 0;
  document.querySelectorAll('.modal-backdrop').forEach(b => { b.inert = b.classList.contains('open') && b !== ouvertes[ouvertes.length - 1]; });
}
function suivreEtats() {
  const presse = b => b.setAttribute('aria-pressed', b.classList.contains('active'));
  document.querySelectorAll(BASCULES).forEach(presse);
  new MutationObserver(mutations => {
    let fen = false;
    for (const m of mutations) {
      if (m.type === 'attributes') {
        if (m.target.matches(BASCULES)) presse(m.target);
        if (m.target.matches('.modal-backdrop')) {
          fen = true;
          const id = m.target.id, ouverte = m.target.classList.contains('open');
          if (id === 'admin-setup-backdrop' || id === 'rematch-backdrop') {
            if (ouverte && !fenetreOrigine.has(id)) fenetreOrigine.set(id, document.activeElement);
            if (!ouverte && fenetreOrigine.has(id)) {
              const el = fenetreOrigine.get(id);
              fenetreOrigine.delete(id);
              setTimeout(() => { if (el && document.contains(el)) el.focus({ preventScroll: true }); });
            }
          }
        }
      } else {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.matches(BASCULES)) presse(n);
          n.querySelectorAll(BASCULES).forEach(presse);
        }
      }
    }
    if (fen) majFenetres();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
}

// Helper to open modal from a card click in stats (lookup by id)
function openModalFromCard(filmId) {
  const f = state.films.find(x => x.id === filmId);
  if (f) openModal(f);
}

// Rend cliquables les lignes d'un graphe en barres : le libellé de la ligne
// devient la valeur du filtre. Idempotent (ne recâble pas une ligne déjà faite,
// donc le graphe « par année » garde son propre câblage).
// Combien de films vus le clic renverra-t-il ? (les graphes « pays » utilisent
// un comptage fractionnaire : 197 pour la France ≠ 271 films impliquant la
// France — l'infobulle annonce donc le vrai nombre avant le clic.)
let vusIndex = null; // textes normalisés des films vus, le temps d'un rendu des stats
function countVusMatching(filterKey, val) {
  const vus = state.films.filter(f => f.user?.statut === 'vu');
  if (filterKey === 'genre') return vus.filter(f => (f.genres || []).includes(val)).length;
  if (filterKey === 'country') return vus.filter(f => f.country &&
    f.country.split(' · ').map(c => countryFr(c.trim())).includes(val)).length;
  if (filterKey === 'dirCountry') return vus.filter(f => dirCountriesOf(f).includes(val)).length;
  if (filterKey === 'search') {
    const q = normSearch(val);
    // Textes des vus normalisés une seule fois par rendu des stats (50 lignes
    // × 581 films × 4 textes : 116 000 normalisations, la page figeait ~0,5 s sur téléphone)
    vusIndex = vusIndex || vus.map(f => [f.title, f.original_title, f.director, (f.cast || []).join(' ')]
      .map(t => normSearch(t || '')));
    return vusIndex.filter(ts => ts.some(t => t && t.includes(q))).length;
  }
  return null;
}

function wireBarRowsClick(rootId, filterKey) {
  const root = document.getElementById(rootId);
  if (!root) return;
  root.querySelectorAll('.bar-row').forEach(row => {
    if (row.classList.contains('bar-row-clickable')) return;
    const label = row.querySelector('.bar-label');
    const val = label && (label.textContent || '').trim();
    if (!val) return;
    row.classList.add('bar-row-clickable');
    const n = countVusMatching(filterKey, val);
    row.title = (n != null) ? `voir ces ${n} film${n > 1 ? 's' : ''}` : 'voir ces films';
    rendreActivable(row, (e) => {
      if (e.target.closest('a')) return; // clic sur le lien du nom -> tmdb
      goToVusWithFilters({ [filterKey]: val });
    }, val + ' : ' + row.title);
  });
}

// Toutes les stats « catégorie » deviennent des points d'entrée vers les vus.
function wireStatsClicks() {
  vusIndex = null; // la collection a pu changer depuis le dernier rendu
  wireBarRowsClick('genre-rating-chart', 'genre');
  wireBarRowsClick('genre-chart', 'genre');
  wireBarRowsClick('origin-chart', 'country');
  wireBarRowsClick('director-country-chart', 'dirCountry');
  // réalisateurs / acteurs : pas de filtre dédié -> on passe par la recherche
  ['director-chart-m', 'director-chart-f', 'actor-chart-m', 'actor-chart-f']
    .forEach(id => wireBarRowsClick(id, 'search'));
}

// Depuis une stat cliquable → page collection, onglet « vus », filtres appliqués.
// partial : { genre, ratings:[..], yearvu, mois, decade, lieu }
function goToVusWithFilters(partial) {
  partial = partial || {};
  // Repartir de filtres propres, puis appliquer le sous-ensemble demandé
  state.filters = filtresVides('vu');
  [...FILTRES_LISTES.map(([, k]) => k), 'search'].forEach(k => { if (partial[k]) state.filters[k] = partial[k]; });
  if (partial.ratings) partial.ratings.forEach(rt => state.filters.ratings.add(rt));
  state.view = 'vu';
  state.sort = TAB_SORT_DEFAULTS.vu;

  // Basculer sur la collection + onglet vus
  showPage('collection');
  document.querySelectorAll('#status-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.view === 'vu'));
  document.getElementById('collection-controls').style.display = '';
  document.getElementById('discover-header').style.display = 'none';
  document.getElementById('explorer-header').style.display = 'none';
  document.getElementById('reco-header').style.display = 'none';
  document.getElementById('person-header').style.display = 'none';

  // Refléter l'état dans l'UI des filtres + ouvrir le panneau pour montrer ce qui est appliqué
  document.getElementById('search').value = state.filters.search || '';
  document.getElementById('sort').value = state.sort;
  FILTRES_LISTES.forEach(([id, k]) => { const el = document.getElementById(id); if (el) el.value = state.filters[k] || ''; });
  document.querySelectorAll('#rating-chips .rating-chip').forEach(c =>
    c.classList.toggle('active', state.filters.ratings.has(parseInt(c.dataset.rating, 10))));
  document.getElementById('filter-panel').classList.add('open');
  document.getElementById('filter-toggle').setAttribute('aria-expanded', 'true');
  document.getElementById('filter-toggle-label').textContent = '− filtres';

  applyFilters();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  navLater('open'); // précédent : retour aux stats
}

// ============================================================
// HELPERS
// ============================================================

/** Detect characters from non-Latin scripts that cannot be read by a
 *  Western audience: CJK (Chinese/Japanese/Korean hanzi), Hiragana,
 *  Katakana, Korean Hangul, Thai, Cyrillic, Arabic (+ presentation forms),
 *  Hebrew, Devanagari. Does NOT catch extended Latin
 *  (Vietnamese diacritics, French accents, etc.) — those are fine. */
function hasNonLatin(s) {
  if (!s) return false;
  return /[\u3000-\u9fff\u3040-\u30ff\uac00-\ud7ff\uf900-\ufaff\u0e00-\u0e7f\u0400-\u052f\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff\u0900-\u097f]/u.test(s);
}

/** Prefer the Latin-script variant of a TMDB person name.
 *  TMDB person objects have `name` (often romanized) and `original_name`
 *  (sometimes in local script). If `name` is non-Latin and `original_name`
 *  is not, swap them. */
function bestPersonName(person) {
  const name = person.name || '';
  const orig = person.original_name || '';
  if (hasNonLatin(name) && orig && !hasNonLatin(orig)) return orig;
  return name;
}

/** Nom cliquable : ouvre la filmographie de la personne dans le site
 *  (openPerson, par un écouteur global sur .name-link). Le lien vers la
 *  recherche TMDB reste en repli (clic du milieu, nouvel onglet).
 *  role : 'real' (réalisation) ou 'jeu' (interprétation). */
function nameLink(name, role = 'jeu', classe = '') {
  if (!name) return '';
  const url = 'https://www.themoviedb.org/search/person?query=' + encodeURIComponent(name);
  return `<a href="${url}" target="_blank" rel="noopener" class="name-link${classe ? ' ' + classe : ''}" data-person="${escapeHtml(name)}" data-role="${role}">${escapeHtml(name)}</a>`;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

/** URL sûre pour interpolation dans un attribut HTML construit par gabarit
 *  (style="background-image:url(…)", href) : https absolu, sans caractère
 *  capable de sortir de l'attribut ou d'un url() CSS. Retourne '' sinon.
 *  escapeHtml ne suffit pas ici : ses entités sont re-décodées par le
 *  parseur HTML avant d'atteindre le contexte CSS/JS. */
const UNSAFE_URL_CHARS = ['"', "'", '<', '>', '(', ')', ' ',
  String.fromCharCode(9), String.fromCharCode(10), String.fromCharCode(13), String.fromCharCode(92)];
function safeUrl(u) {
  const s = String(u || '');
  if (!s.startsWith('https://')) return '';
  // « & » échappé : le résultat va toujours dans un attribut HTML, où « &amp; »
  // redevient « & » ; sans cela, « &#41; » passait le contrôle puis redevenait
  // « ) » au décodage, et fermait le url() d'un style="background-image:url(…)"
  return UNSAFE_URL_CHARS.some(c => s.includes(c)) ? '' : s.replace(/&/g, '&amp;');
}

// ============================================================
// ADMIN MODE
// ============================================================

// Configuration: auto-detect repo from URL (GitHub Pages).
// Sur un domaine custom, la détection par *.github.io ne fonctionne plus :
// renseigner REPO_OVERRIDE, p. ex. { owner: 'moncompte', repo: 'films' }.
const REPO_OVERRIDE = null;
// Branche qui héberge films.json (lectures ET écritures API).
const GH_BRANCH = 'main';
const REPO = REPO_OVERRIDE || (function() {
  const host = window.location.hostname;
  const path = window.location.pathname;
  if (host.endsWith('.github.io')) {
    const owner = host.replace('.github.io', '');
    const segs = path.split('/').filter(Boolean);
    if (segs.length === 0) return { owner, repo: owner + '.github.io' };
    return { owner, repo: segs[0] };
  }
  return null; // local file — admin disabled
})();

// User's TMDB v3 API key — used for explorer search and admin add/rematch/edit.
// Safe to include here: TMDB v3 keys are designed for client-side use,
// are read-only, and rate-limited per IP. To rotate, just replace the value below.
const TMDB_KEY = '0d4800441b51145563ae046ef3b943ac';

const admin = {
  active: false,
  tmdbKey: TMDB_KEY,
  ghToken: null,         // decrypted PAT, in memory only after unlock
  encryptedPAT: null,    // base64 string from localStorage; null = first-time setup
  filmsSHA: null,
  pendingRematchFilmId: null,
};

function loadAdminCreds() {
  try { admin.encryptedPAT = localStorage.getItem('films_encrypted_pat') || null; }
  catch { admin.encryptedPAT = null; } // stockage interdit (cookies bloqués) : le site marche sans
}

function saveEncryptedPAT(b64) {
  localStorage.setItem('films_encrypted_pat', b64);
  admin.encryptedPAT = b64;
}

function clearAdminCreds() {
  localStorage.removeItem('films_encrypted_pat');
  admin.encryptedPAT = null;
  admin.ghToken = null;
  // Une ancienne copie du token chiffré devient illisible pour de bon
  (async () => effacerCleAppareil())().catch(() => {});
}

// --------------- CRYPTO HELPERS ---------------
// Token chiffré (AES-GCM) avec une clé tirée du code. Un code court se devine
// vite en essayant toutes les possibilités, d'où deux protections :
// - une clé propre à cet appareil, gardée dans IndexedDB : le navigateur s'en
//   sert sans jamais la montrer (extractable: false). Le token chiffré recopié
//   ailleurs ne vaut donc rien, même avec le bon code ;
// - PBKDF2, un million de tours : chaque essai est lent (0,2 s sur un ordinateur).
// Formats gardés dans localStorage, le sel (16) et l'iv (12) devant :
//   « v2k.… » avec la clé de l'appareil ; « v2.… » sans (IndexedDB interdit) ;
//   sans préfixe : version d'avant le 24/12/2026 (150 000 tours, sans clé), encore
//   lue, puis remplacée au premier déverrouillage (renforcerChiffrement).
const TOURS_PBKDF2 = 1000000, TOURS_AVANT = 150000;

function magasinCle(mode, action) {
  return new Promise((ok, non) => {
    const demande = indexedDB.open('films', 1);
    demande.onupgradeneeded = () => demande.result.createObjectStore('cles');
    demande.onerror = () => non(demande.error);
    demande.onsuccess = () => {
      const base = demande.result;
      const t = base.transaction('cles', mode);
      const r = action(t.objectStore('cles'));
      t.oncomplete = () => { base.close(); ok(r.result); };
      t.onabort = () => { base.close(); non(t.error); };
    };
  });
}
const lireCleAppareil = () => magasinCle('readonly', m => m.get('token'));
const effacerCleAppareil = () => magasinCle('readwrite', m => m.delete('token'));
// La clé déjà là est gardée : deux onglets doivent avoir la même
async function creerCleAppareil() {
  const neuve = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  await magasinCle('readwrite', m => {
    const r = m.get('token');
    r.onsuccess = () => { if (!r.result) m.put(neuve, 'token'); };
    return r;
  });
  return lireCleAppareil();
}

async function deriveKey(code, salt, tours, cleAppareil) {
  let secret = new TextEncoder().encode(code);
  if (cleAppareil) secret = await crypto.subtle.sign('HMAC', cleAppareil, secret);
  const keyMaterial = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: tours, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptWithCode(plaintext, code) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  let cle = null;
  try { cle = await creerCleAppareil(); } catch { /* IndexedDB interdit : sans clé d'appareil */ }
  // Demande au navigateur de ne pas effacer cette clé quand le disque est plein
  if (cle) navigator.storage?.persist?.().catch(() => {});
  const key = await deriveKey(code, salt, TOURS_PBKDF2, cle);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
  // Combine salt + iv + ciphertext, base64 encode
  const combined = new Uint8Array(salt.byteLength + iv.byteLength + ct.byteLength);
  combined.set(salt, 0);
  combined.set(iv, salt.byteLength);
  combined.set(new Uint8Array(ct), salt.byteLength + iv.byteLength);
  let bin = '';
  for (let i = 0; i < combined.length; i++) bin += String.fromCharCode(combined[i]);
  return (cle ? 'v2k.' : 'v2.') + btoa(bin);
}

async function decryptWithCode(stocke, code) {
  const [, version, b64] = /^(?:(v2k?)\.)?([^]*)$/.exec(stocke);
  const bin = atob(b64);
  const combined = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) combined[i] = bin.charCodeAt(i);
  const salt = combined.slice(0, 16);
  const iv = combined.slice(16, 28);
  const ct = combined.slice(28);
  const cle = version === 'v2k' ? await lireCleAppareil() : null;
  if (version === 'v2k' && !cle) throw new Error('clé appareil absente');
  const key = await deriveKey(code, salt, version ? TOURS_PBKDF2 : TOURS_AVANT, cle);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return new TextDecoder().decode(pt);
}

// Après un déverrouillage : un token gardé sous une forme plus faible est
// rechiffré avec le même code. Il n'est remplacé qu'une fois la nouvelle version
// relue sans erreur, et seulement s'il est toujours là (« tout réinitialiser »,
// autre onglet) ; au moindre problème, l'ancien reste et marche toujours.
async function renforcerChiffrement(pat, code) {
  const ancien = admin.encryptedPAT;
  if (!ancien || ancien.startsWith('v2k.')) return;
  try {
    const nouveau = await encryptWithCode(pat, code);
    if (await decryptWithCode(nouveau, code) !== pat) return;
    if (admin.encryptedPAT === ancien && localStorage.getItem('films_encrypted_pat') === ancien) saveEncryptedPAT(nouveau);
  } catch { /* l'ancien token chiffré reste en place */ }
}

// ----------------- TMDB --------------------
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';
function tmdbImgUrl(path, size = 'w342') { return path ? TMDB_IMG + '/' + size + path : null; }

// ---- « canal+ » : tout ce que l'abonnement Canal+ permet de voir en France ----
// Le catalogue complet, films et séries (TMDB /discover avec les offres
// JustWatch, en streaming par abonnement ; Canal VOD, location et achat, n'en
// fait pas partie), relu une fois par jour (clé films_canal_fr,
// { ts, fournisseurs, ids }). Apple TV, compris dans l'abonnement Canal+ du
// propriétaire, en fait partie (ABONNEMENT_CANAL) ; OCS en a fait partie du
// 2026-11-12 au 2026-11-13, puis en a été retiré à la demande du propriétaire
// (il garde la pastille pour Canal+ et Apple TV seulement). Il alimente la
// pastille « canal+ » de toutes les cartes (sauf la liste « canal+ » de
// Découvrir, qui reste Canal+ seul). Comparé le 2026-10-26, film par film,
// aux offres de 99 films de la collection : aucun désaccord.
// Fournisseurs TMDB en France : 381 Canal+, 350 Apple TV (685 « Cine+ OCS »,
// le catalogue OCS, n'en fait plus partie). Le robot du matin écrit
// canal_plus.json avec la même valeur ; une liste écrite avec une autre
// (l'ancienne, avec OCS) est ignorée et relue chez TMDB en attendant.
const ABONNEMENT_CANAL = '381|350';   // « | » : l'un ou l'autre
const CANAL_FICHIER_AGE_MAX = 3 * 24 * 3600 * 1000; // au-delà, la liste du robot est jugée périmée
let canalSet = new Set();
let canalPret = null; // lecture en cours ou faite (la recherche de « canal+ » l'attend)
async function fetchCanalCatalogue() {
  const ids = [];
  for (const type of ['movie', 'tv']) {
    const base = `${TMDB_BASE}/discover/${type}?api_key=${encodeURIComponent(admin.tmdbKey)}&watch_region=FR`
      + `&with_watch_providers=${encodeURIComponent(ABONNEMENT_CANAL)}&with_watch_monetization_types=flatrate&sort_by=popularity.desc&include_adult=false`;
    const p1 = await tmdbJson(base + '&page=1');
    if (!p1) throw new Error('canal+ ' + type);
    const n = Math.min(p1.total_pages || 1, 200);
    const suite = await mapWithConcurrency(Array.from({ length: n - 1 }, (_, i) => i + 2), 6,
      page => tmdbJson(base + '&page=' + page));
    // Une page manquante fausserait la liste : on la garde pour la visite, sans l'enregistrer
    if (suite.some(d => !d)) ids.incomplet = true;
    for (const d of [p1, ...suite]) for (const it of ((d && d.results) || [])) ids.push(type + '-' + it.id);
  }
  const out = [...new Set(ids)];
  out.incomplet = !!ids.incomplet;
  return out;
}
async function ensureCanalFR() {
  // 1. La liste du robot du matin (canal_plus.json, même catalogue, écrite une
  //    fois par jour pour tous les appareils), relue au plus une fois par heure
  try {
    const r = await fetch('canal_plus.json?h=' + Math.floor(Date.now() / 3600000));
    if (r.ok) {
      const d = await r.json();
      if (d && d.fournisseurs === ABONNEMENT_CANAL && Array.isArray(d.ids) && d.complet
          && Date.now() - Date.parse(d.genere) < CANAL_FICHIER_AGE_MAX) {
        canalSet = new Set(d.ids);
        return;
      }
    } else {
      r.body?.cancel(); // fichier absent (404) : réponse refermée, rien ne reste ouvert
    }
  } catch { /* fichier absent ou illisible : repli ci-dessous */ }
  // 2. Repli (robot arrêté, fichier trop vieux) : lecture directe chez TMDB, gardée 24 h
  const KEY = 'films_canal_fr';
  try {
    const cached = JSON.parse(localStorage.getItem(KEY) || 'null');
    // Une liste lue avec d'autres fournisseurs (l'ancienne, avec OCS) est relue
    if (cached && Array.isArray(cached.ids) && cached.fournisseurs === ABONNEMENT_CANAL
        && (Date.now() - cached.ts) < JOUR_MS) {
      canalSet = new Set(cached.ids);
      return;
    }
  } catch {}
  try {
    const ids = await fetchCanalCatalogue();
    canalSet = new Set(ids);
    if (!ids.incomplet) {
      try { localStorage.setItem(KEY, JSON.stringify({ ts: Date.now(), fournisseurs: ABONNEMENT_CANAL, ids })); } catch {}
    }
  } catch { /* réseau/tmdb : pas de pastille, sans bloquer le site */ }
}

/** Réécrit la taille d'une URL d'affiche TMDB déjà stockée
 *  (…/t/p/w500/x.jpg → …/t/p/w342/x.jpg). URL non-TMDB : inchangée.
 *  Les fiches stockent du w500 (bon pour le modal) mais les cartes de
 *  grille (~220 px) et vignettes n'ont pas besoin d'autant. */
function tmdbResize(url, size) {
  if (!url || !url.startsWith(TMDB_IMG + '/')) return url;
  const rest = url.slice(TMDB_IMG.length + 1); // ex. 'w500/x.jpg'
  const slash = rest.indexOf('/');
  return slash === -1 ? url : TMDB_IMG + '/' + size + rest.slice(slash);
}

async function tmdbSearch(query) {
  if (!query) return [];

  // Parse trailing year hint: "Play 2019" → query="Play", year=2019
  let year = null;
  const yearMatch = query.match(/\s+(19\d{2}|20\d{2})\s*$/);
  if (yearMatch) {
    year = parseInt(yearMatch[1], 10);
    query = query.slice(0, yearMatch.index).trim();
  }

  // Fetch 2 pages of /search/multi for broader coverage
  const fetchPage = async (page) => {
    const url = `${TMDB_BASE}/search/multi?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR&query=${encodeURIComponent(query)}&page=${page}&include_adult=false`;
    const r = await tmdbFetch(url);
    if (!r.ok) throw erreurTmdb(r.status);
    return (await r.json()).results || [];
  };
  const [p1, p2] = await Promise.all([fetchPage(1), fetchPage(2).catch(() => [])]);
  let all = [...p1, ...p2];

  // Separate by type
  const films = all.filter(it => it.media_type === 'movie' || it.media_type === 'tv');
  const persons = all.filter(it => it.media_type === 'person').slice(0, 2);

  // For each person, fetch their top movies/TV and add (so searching "Marciano" works)
  if (persons.length > 0) {
    const personFilms = await Promise.all(persons.map(async (p) => {
      try {
        const url = `${TMDB_BASE}/person/${p.id}/combined_credits?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR`;
        const r = await tmdbFetch(url);
        if (!r.ok) return [];
        const d = await r.json();
        // crew (e.g. directors) prioritized over cast
        const crewRoles = (d.crew || []).filter(c => c.job === 'Director' || c.department === 'Directing');
        const items = [...crewRoles, ...(d.cast || [])];
        return items.map(it => ({
          ...it,
          media_type: it.media_type || 'movie',
        }));
      } catch { return []; }
    }));
    // Merge unique
    const existingIds = new Set(films.map(f => f.media_type + '-' + f.id));
    for (const list of personFilms) {
      for (const it of list) {
        const key = (it.media_type || 'movie') + '-' + it.id;
        if (!existingIds.has(key)) {
          films.push(it);
          existingIds.add(key);
        }
      }
    }
  }

  // Year filter
  let result = films;
  if (year) {
    result = result.filter(f => {
      const d = f.release_date || f.first_air_date || '';
      return d.startsWith(String(year));
    });
  }

  // Dedupe
  const seen = new Set();
  const deduped = [];
  for (const f of result) {
    const key = (f.media_type || 'movie') + '-' + f.id;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(f);
  }
  return deduped;
}

async function tmdbDetails(id, type, offres) { // offres : « où le voir » aussi (fiche)
  const path = type === 'tv' ? 'tv' : 'movie';
  const url = `${TMDB_BASE}/${path}/${id}?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR&append_to_response=credits,videos${offres ? ',watch/providers' : ''}&include_video_language=fr,en`;
  const r = await tmdbFetch(url);
  if (!r.ok) throw erreurTmdb(r.status);
  return await r.json();
}


// Browse TMDB by category. Returns up to ~40 results (2 pages).
// Avec un filtre (genre / pays), bascule sur /discover/movie : filtrer côté
// client les ~40 items d'une catégorie ne laisserait presque rien, alors que
// /discover cherche dans tout le catalogue. La sémantique des catégories est
// conservée par fenêtre de dates (en salles ≈ 6 dernières semaines,
// prochainement = sorties futures, tendances = populaires tous horizons).
// « canal+ » passe toujours par /discover : les films que l'abonnement
// Canal+ permet de voir en France (offres JustWatch relayées par TMDB :
// fournisseur 381, en streaming par abonnement seulement ; Canal VOD, pour
// la location et l'achat, n'en fait pas partie), tous horizons comme
// « tendances ».
const CANAL_PLUS = 381;
// count : nombre de films voulus (40, puis 80, 120… avec « charger plus »)
async function tmdbBrowse(category, filters, count = DISCOVER_COUNT, onProgress) {
  filters = filters || {};
  if (category === 'lyon') return parcourirLyon(filters, count, onProgress);
  const hasFilters = !!(filters.genre || filters.country || filters.decade
    || (filters.sort && filters.sort !== 'popularity.desc'));
  const params = `api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR&region=FR`;
  let baseUrl;
  if (hasFilters || category === 'canal' || category === 'explorer') {
    const sort = filters.sort || 'popularity.desc';
    let extra = '&sort_by=' + encodeURIComponent(sort) + '&include_adult=false';
    if (filters.genre) extra += '&with_genres=' + encodeURIComponent(filters.genre);
    if (filters.country) extra += '&with_origin_country=' + encodeURIComponent(filters.country);
    // Plancher de votes : trier par note sans plancher fait remonter des
    // films notés 10/10 par trois votants ; par date, des sorties confidentielles
    let voteFloor = 0;
    const tousHorizons = discoverAvecPeriode(category);
    if (sort === 'vote_average.desc') voteFloor = tousHorizons ? 200 : category === 'now_playing' ? 50 : 0;
    else if (sort === 'primary_release_date.desc' && tousHorizons) voteFloor = 20;
    if (voteFloor) extra += '&vote_count.gte=' + voteFloor;
    // Fenêtre de dates
    const today = aujourdhuiParis();
    let gte = '', lte = '';
    if (category === 'now_playing') {
      gte = new Date(Date.now() - 42 * 86400000).toISOString().slice(0, 10);
      lte = today;
    } else if (category === 'upcoming') {
      // Dates de sortie en salle EN FRANCE (region=FR : release_date porte sur
      // le pays ; types 2 et 3, sortie limitée ou nationale), pas la date
      // mondiale : l'ordre suit le calendrier des salles françaises
      extra += `&release_date.gte=${today}&with_release_type=2|3`;
    } else {
      if (filters.decade) {
        const dec = parseInt(filters.decade, 10);
        gte = dec + '-01-01';
        lte = (dec + 9) + '-12-31';
      }
      // Tri par date sur « tendances » : exclure les sorties futures
      if (sort === 'primary_release_date.desc' && (!lte || lte > today)) lte = today;
    }
    if (gte) extra += `&primary_release_date.gte=${gte}`;
    if (lte) extra += `&primary_release_date.lte=${lte}`;
    if (category === 'canal') {
      extra += `&watch_region=FR&with_watch_providers=${CANAL_PLUS}&with_watch_monetization_types=flatrate`;
    }
    baseUrl = `${TMDB_BASE}/discover/movie?${params}${extra}`;
  } else {
    const endpoints = {
      trending: `${TMDB_BASE}/trending/movie/week?${params}`,   // films seulement
      upcoming: `${TMDB_BASE}/movie/upcoming?${params}`,
      now_playing: `${TMDB_BASE}/movie/now_playing?${params}`,
    };
    baseUrl = endpoints[category] || endpoints.trending;
  }
  // Ordre par défaut (popularité, sans filtre de pays) : on rééquilibre, et il
  // faut aller chercher plus loin dans la liste — TMDB classe les films non
  // américains bien après les 40 premiers. Sinon 2 pages suffisent.
  const rebalance = !filters.country && (filters.sort || 'popularity.desc') === 'popularity.desc';
  const lots = Math.ceil(count / DISCOVER_COUNT);
  // « canal+ » par sorties récentes : TMDB trie sur la date de sortie
  // mondiale (et même release_date.desc suit la première date en France,
  // festival compris : Cannes), alors que la carte montre la sortie française
  // en salles. Un film de festival sorti en France des mois plus tard était
  // donc sur des pages lointaines, et « charger plus » le plaçait au-dessus
  // des films déjà affichés (constaté le 2026-11-14 : Icefall, Rue Málaga,
  // Nuremberg). Le catalogue est lu en entier (environ 400 films, 21 pages
  // au 2026-11-14 ; CANAL_DATE_PAGES au plus) et trié ici ; « charger plus »
  // en montre la suite sans relire TMDB (out.tout).
  const toutLire = category === 'canal' && filters.sort === 'primary_release_date.desc';
  const pageCount = toutLire ? CANAL_DATE_PAGES
    : lots * (rebalance ? (category === 'canal' ? DISCOVER_CANAL_PAGES : DISCOVER_REBALANCE_PAGES) : 2);
  // La page 1 est indispensable (réseau coupé : erreur affichée) ; une autre
  // page qui échoue est simplement ignorée
  // Erreur HTTP (TMDB en panne, 429) : une erreur, pas une liste vide (qui
  // dirait « aucun film, élargis tes filtres » et resterait gardée toute la visite)
  const page1 = () => tmdbFetch(baseUrl + '&page=1').then(r => {
    if (!r.ok) throw erreurTmdb(r.status);
    return r.json();
  });
  // « prochainement » : les ressorties de vieux films (classiques ressortis en
  // salle) ne sont pas des nouveautés : écartées (sortie d'origine > 1 an)
  const ilYaUnAn = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const nouveau = it => category !== 'upcoming' || !it.release_date || it.release_date >= ilYaUnAn;
  const page = n => tmdbFetch(baseUrl + '&page=' + n).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }));
  let p1, others;
  if (lots === 1 && !toutLire) {
    // Première liste : toutes les pages d'un coup
    // (pas plus de 6 pages à la fois : la page 1 en tête, les autres derrière)
    [p1, ...others] = await mapWithConcurrency(Array.from({ length: pageCount }, (_, i) => i + 1), 6, n => (n === 1 ? page1() : page(n)));
  } else {
    // « charger plus » : pas plus de pages que TMDB n'en a
    p1 = await page1();
    const fin = Math.min(pageCount, p1.total_pages || pageCount);
    others = await mapWithConcurrency(Array.from({ length: Math.max(0, fin - 1) }, (_, i) => i + 2), 6, page);
  }
  const all = [p1, ...others].flatMap(p => p.results || []);
  // Une liste « all » renverrait aussi des personnes — pas affichables comme films
  // (pas de poster_path, et le clic requêterait /movie/{id_de_personne}).
  // Dédoublonnage : la pagination TMDB glisse d'une page à l'autre.
  const seen = new Set();
  const list = all
    .filter(it => it.media_type !== 'person')
    .map(it => ({
      ...it,
      // Add media_type for movie-only endpoints (TMDB doesn't include it there)
      media_type: it.media_type || 'movie',
    }))
    .filter(it => { const k = it.media_type + '-' + it.id; return !seen.has(k) && seen.add(k); })
    .filter(nouveau);
  // TMDB a-t-il encore des pages au-delà de celles lues ? (« charger plus »)
  const encore = (p1.total_pages || 0) > pageCount;
  if (rebalance) {
    const out = await capUSShare(list, count);
    // Toutes les places remplies : les films déjà lus peuvent en remplir
    // d'autres, même quand TMDB n'a plus de pages
    out.encore = encore || out.length >= count;
    return out;
  }
  // Re-tri local : TMDB ne garantit pas un ordre strict à la jonction des
  // deux pages, et la date affichée (sortie FR via region=FR) peut différer
  // de la date de tri serveur (sortie originale)
  if (hasFilters) {
    const sort = filters.sort || 'popularity.desc';
    if (sort === 'vote_average.desc') list.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0));
    else if (sort === 'primary_release_date.desc') list.sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''));
  }
  const out = list.slice(0, count);
  out.encore = (encore && !toutLire) || list.length > count;
  if (toutLire) out.tout = list;
  return out;
}

// Au plus un film américain sur trois dans les onglets de Découvrir. Est
// américain tout film dont les États-Unis sont un pays de production : les
// coproductions comme GB/US ou US/DE/FR sont le plus souvent des films de
// studios américains. L'ordre TMDB est gardé autant que possible : chaque
// place revient au film le mieux classé qui ne fait pas dépasser la part.
// Certains films ne profitent pas des places libérées (DISCOVER_NO_BOOST) :
// ils restent à leur rang TMDB, sans remonter.
// Le pays vient du profil de film de la reco, dont il partage le cache.
const DISCOVER_COUNT = 40;
const DISCOVER_REBALANCE_PAGES = 5;
// « canal+ » : catalogue très américain, il faut lire plus loin pour remplir
// les 40 places (mesuré le 2026-10-26 : 14 films avec 5 pages, 40 avec 10,
// environ 4 s à la première visite, le temps de connaître les pays)
const DISCOVER_CANAL_PAGES = 10;
const CANAL_DATE_PAGES = 30; // « canal+ » par date : tout le catalogue (voir tmdbBrowse), 600 films au plus
const DISCOVER_MAX_US_SHARE = 1 / 3;
const DISCOVER_NO_BOOST = ['IN'];   // films indiens (sorties pour la diaspora)
async function capUSShare(list, count) {
  const cache = loadRecoProfiles();
  const typeOf = it => it.media_type === 'tv' ? 'tv' : 'movie';
  await mapWithConcurrency(list, 8, it => recoProfile(cache, typeOf(it), it.id, true));
  saveRecoProfiles(cache);
  const countries = it => cache.get(typeOf(it) + '-' + it.id)?.p || [];
  const isUS = it => countries(it).includes('US');
  const noBoost = it => countries(it).some(c => DISCOVER_NO_BOOST.includes(c));
  // Films sans coup de pouce : réservés à leur rang TMDB (au-delà de la
  // grille, ils n'y entrent pas) ; les autres places se remplissent sans eux
  const pinned = new Map();
  list.forEach((it, rank) => { if (noBoost(it) && rank < count) pinned.set(rank, it); });
  const queue = list.filter(it => !noBoost(it)), out = [];
  let us = 0;
  while (out.length < count) {
    const held = pinned.get(out.length);
    if (held) { if (isUS(held)) us++; out.push(held); continue; }
    // arrondi au supérieur : la 1re place peut revenir à un film US, pas les 2 suivantes
    const allowed = Math.ceil((out.length + 1) * DISCOVER_MAX_US_SHARE);
    let i = queue.findIndex(it => us + (isUS(it) ? 1 : 0) <= allowed);
    // Il ne reste que des films US : la liste s'arrête là plutôt que de
    // dépasser la part (« tendances », très américain, peut compter moins de 40 films)
    if (i === -1) break;
    const [it] = queue.splice(i, 1);
    if (isUS(it)) us++;
    out.push(it);
  }
  return out;
}

// Build a full film object from TMDB detail data (movie or tv)
// ISO 3166-1 alpha-2 → French country names (for TV "origin_country" which gives codes)
const ISO_TO_COUNTRY = {
  AR: 'Argentine', AT: 'Autriche', AU: 'Australie', BE: 'Belgique', BR: 'Brésil',
  CA: 'Canada', CH: 'Suisse', CN: 'Chine', CO: 'Colombie', CZ: 'Tchéquie',
  DE: 'Allemagne', DK: 'Danemark', EG: 'Égypte', ES: 'Espagne', FI: 'Finlande',
  FR: 'France', GB: 'UK', GE: 'Géorgie', GR: 'Grèce', HK: 'Hong Kong',
  HR: 'Croatie', HU: 'Hongrie', ID: 'Indonésie', IE: 'Irlande', IL: 'Israël',
  IN: 'Inde', IR: 'Iran', IS: 'Islande', IT: 'Italie', JP: 'Japon',
  KR: 'Corée du Sud', LB: 'Liban', LU: 'Luxembourg', MA: 'Maroc', MX: 'Mexique',
  NL: 'Pays-Bas', NO: 'Norvège', NZ: 'Nouvelle-Zélande', PH: 'Philippines', PL: 'Pologne',
  PT: 'Portugal', RO: 'Roumanie', RS: 'Serbie', RU: 'Russie', SA: 'Arabie saoudite',
  SE: 'Suède', SG: 'Singapour', TH: 'Thaïlande', TN: 'Tunisie', TR: 'Turquie',
  TW: 'Taïwan', UA: 'Ukraine', US: 'USA', VN: 'Vietnam', ZA: 'Afrique du Sud',
};

function shortenCountryName(name) {
  if (!name) return name;
  // English variants
  if (name === 'United States of America' || name === 'United States') return 'USA';
  if (name === 'United Kingdom') return 'UK';
  // French variants (when TMDB returns FR localization)
  if (name === "États-Unis d'Amérique" || name === 'États-Unis') return 'USA';
  if (name === 'Royaume-Uni') return 'UK';
  return name;
}

// Pays en français pour tout ce qui s'affiche (fiche, filtres, graphes) :
// films.json garde les noms anglais de TMDB, et les pays de naissance
// normalisés en anglais. Le nom français sert aussi de valeur aux filtres,
// donc deux écritures d'un même pays (« Germany », « Allemagne ») ne font
// qu'une entrée. Les noms identiques en français (Canada, France, Iran…)
// n'y figurent pas ; un pays absent de la table reste en anglais : l'ajouter ici.
const COUNTRY_FR = {
  'Albania': 'Albanie', 'Algeria': 'Algérie', 'Andorra': 'Andorre', 'Argentina': 'Argentine',
  'Armenia': 'Arménie', 'Australia': 'Australie', 'Austria': 'Autriche', 'Azerbaijan': 'Azerbaïdjan',
  'Belarus': 'Biélorussie', 'Belgium': 'Belgique', 'Benin': 'Bénin', 'Bhutan': 'Bhoutan',
  'Bolivia': 'Bolivie', 'Bosnia and Herzegovina': 'Bosnie-Herzégovine', 'Brazil': 'Brésil',
  'British India': 'Inde britannique', 'Bulgaria': 'Bulgarie', 'Cambodia': 'Cambodge',
  'Cameroon': 'Cameroun', 'Chad': 'Tchad', 'Chile': 'Chili', 'China': 'Chine',
  'Colombia': 'Colombie', 'Croatia': 'Croatie', 'Cyprus': 'Chypre', 'Czech Republic': 'Tchéquie',
  'Czechia': 'Tchéquie', 'Czechoslovakia': 'Tchécoslovaquie', 'Denmark': 'Danemark',
  'Dominican Republic': 'République dominicaine', 'East Germany': "Allemagne de l'Est",
  'Ecuador': 'Équateur', 'Egypt': 'Égypte', 'Estonia': 'Estonie', 'Ethiopia': 'Éthiopie',
  'Finland': 'Finlande', 'French Polynesia': 'Polynésie française', 'Georgia': 'Géorgie',
  'Germany': 'Allemagne', 'Greece': 'Grèce', 'Greenland': 'Groenland', 'Haiti': 'Haïti',
  'Hungary': 'Hongrie', 'Iceland': 'Islande', 'India': 'Inde', 'Indonesia': 'Indonésie',
  'Iraq': 'Irak', 'Ireland': 'Irlande', 'Israel': 'Israël', 'Italy': 'Italie',
  'Jamaica': 'Jamaïque', 'Japan': 'Japon', 'Jordan': 'Jordanie', 'Kuwait': 'Koweït',
  'Kyrgyz Republic': 'Kirghizistan', 'Kyrgyzstan': 'Kirghizistan', 'Latvia': 'Lettonie',
  'Lebanon': 'Liban', 'Libya': 'Libye', 'Libyan Arab Jamahiriya': 'Libye', 'Lithuania': 'Lituanie',
  'Macedonia': 'Macédoine du Nord', 'North Macedonia': 'Macédoine du Nord', 'Malaysia': 'Malaisie',
  'Malta': 'Malte', 'Mauritania': 'Mauritanie', 'Mauritius': 'Maurice', 'Mexico': 'Mexique',
  'Moldova': 'Moldavie', 'Mongolia': 'Mongolie', 'Montenegro': 'Monténégro', 'Morocco': 'Maroc',
  'Myanmar': 'Birmanie', 'Namibia': 'Namibie', 'Nepal': 'Népal', 'Netherlands': 'Pays-Bas',
  'New Zealand': 'Nouvelle-Zélande', 'North Korea': 'Corée du Nord',
  'Northern Ireland': 'Irlande du Nord', 'Norway': 'Norvège', 'Palestinian Territory': 'Palestine',
  'Peru': 'Pérou', 'Poland': 'Pologne', 'Puerto Rico': 'Porto Rico', 'Romania': 'Roumanie',
  'Russia': 'Russie', 'Saudi Arabia': 'Arabie saoudite', 'Senegal': 'Sénégal', 'Serbia': 'Serbie',
  'Serbia and Montenegro': 'Serbie-et-Monténégro', 'Singapore': 'Singapour', 'Slovakia': 'Slovaquie',
  'Slovenia': 'Slovénie', 'South Africa': 'Afrique du Sud', 'South Korea': 'Corée du Sud',
  'Soviet Union': 'URSS', 'Spain': 'Espagne', 'Sudan': 'Soudan', 'Sweden': 'Suède',
  'Switzerland': 'Suisse', 'Syria': 'Syrie', 'Syrian Arab Republic': 'Syrie', 'Taiwan': 'Taïwan',
  'Tajikistan': 'Tadjikistan', 'Tanzania': 'Tanzanie', 'Thailand': 'Thaïlande', 'Tunisia': 'Tunisie',
  'Turkey': 'Turquie', 'UK': 'Royaume-Uni', 'USA': 'États-Unis', 'USSR': 'URSS',
  'Uganda': 'Ouganda', 'United Arab Emirates': 'Émirats arabes unis', 'Uzbekistan': 'Ouzbékistan',
  'Yugoslavia': 'Yougoslavie',
};
function countryFr(name) {
  const n = shortenCountryName(name);
  return COUNTRY_FR[n] || n;
}

// TMDB place_of_birth est du texte libre (« Seoul, South Korea », « New York,
// New York, USA »). On prend le dernier segment (le pays), normalisé sur le
// même vocabulaire que les pays de production. '' si non exploitable.
function placeToCountry(place) {
  if (!place) return '';
  const parts = String(place).split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return '';
  return normalizeBirthCountry(parts[parts.length - 1]);
}

// Le dernier segment n'est pas toujours un pays propre : autre langue
// (« Francia », « Великобритания »), ville ou région sans pays (« Algiers »,
// « California »), séparateur « - » (« Ivry-sur-Seine - France »), mention
// historique (« West Germany [now Germany] » : on retient le pays actuel).
// Sert à l'enrichissement et à la lecture : les pays déjà enregistrés sont
// ainsi corrigés à l'affichage, sans réécrire films.json.
const BIRTH_COUNTRY_ALIASES = {
  // autres langues
  'francia': 'France', 'frankreich': 'France',
  'italia': 'Italy', 'italie': 'Italy', 'italien': 'Italy',
  'giappone': 'Japan', 'japon': 'Japan', '日本': 'Japan',
  'danmark': 'Denmark', 'danemark': 'Denmark',
  'deutschland': 'Germany', 'allemagne': 'Germany', 'germania': 'Germany',
  'west germany': 'Germany', 'east germany': 'Germany',
  'españa': 'Spain', 'espagne': 'Spain', 'spagna': 'Spain',
  'belgique': 'Belgium', 'belgië': 'Belgium',
  'suisse': 'Switzerland', 'schweiz': 'Switzerland', 'svizzera': 'Switzerland',
  'österreich': 'Austria', 'autriche': 'Austria',
  'nederland': 'Netherlands', 'pays-bas': 'Netherlands',
  'polska': 'Poland', 'pologne': 'Poland',
  'россия': 'Russia', 'russie': 'Russia', 'russian federation': 'Russia',
  'великобритания': 'UK', 'great britain': 'UK', 'royaume-uni': 'UK',
  'états-unis': 'USA', 'u.s.a.': 'USA', 'u.s.': 'USA', 'us': 'USA',
  '中国': 'China', 'chine': 'China', "people's republic of china": 'China',
  '대한민국': 'South Korea', '한국': 'South Korea', 'korea': 'South Korea',
  'republic of korea': 'South Korea', 'corée du sud': 'South Korea',
  'brasil': 'Brazil', 'méxico': 'Mexico', 'mexique': 'Mexico',
  'algérie': 'Algeria', 'maroc': 'Morocco', 'tunisie': 'Tunisia',
  'czechia': 'Czech Republic', 'česko': 'Czech Republic', 'česká republika': 'Czech Republic',
  // villes et régions écrites sans leur pays
  'algiers': 'Algeria', 'alger': 'Algeria', 'french algeria': 'Algeria',
  '青岛': 'China', 'inner mongolia': 'China',
  'lâm đồng': 'Vietnam', 'central vietnam': 'Vietnam',
  // non exploitable
  'eu': '', 'europe': '',
};
// États américains (sans « Georgia » : « Tbilisi, Georgia » désigne le pays)
const US_STATES = new Set(['alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming', 'district of columbia', 'washington d.c.']);
const CA_PROVINCES = new Set(['ontario', 'quebec', 'québec', 'british columbia', 'alberta', 'manitoba', 'saskatchewan', 'nova scotia', 'new brunswick', 'newfoundland', 'newfoundland and labrador', 'prince edward island']);
function normalizeBirthCountry(raw) {
  if (!raw) return '';
  let c = String(raw).trim();
  const now = c.match(/[\[(]\s*now\s+([^\])]+)[\])]/i);
  c = now ? now[1].trim() : c.replace(/\s*[\[(][^\])]*[\])]\s*/g, ' ').trim();
  const dash = c.split(/\s+[-\u2013\u2014]\s+/);
  c = dash[dash.length - 1].trim();
  // Sous-entités souvent écrites sans le pays
  if (c === 'England' || c === 'Scotland' || c === 'Wales' || c === 'Northern Ireland') c = 'UK';
  const key = c.toLowerCase();
  if (key in BIRTH_COUNTRY_ALIASES) return BIRTH_COUNTRY_ALIASES[key];
  if (US_STATES.has(key)) return 'USA';
  if (CA_PROVINCES.has(key)) return 'Canada';
  return shortenCountryName(c);
}

// Pays des réalisateur·rices d'un film tels qu'affichés : un par réalisateur·rice
// (comme à l'enregistrement), normalisés puis en français, les inconnus écartés
function dirCountriesOf(f) {
  return (f.director_countries || []).map(normalizeBirthCountry).filter(Boolean).map(countryFr);
}

function extractCountryFromTmdbDetail(detail) {
  // Get all countries
  let countries = [];
  if (detail.production_countries && detail.production_countries.length > 0) {
    countries = detail.production_countries.map(c => shortenCountryName(c.name));
  } else if (detail.origin_country && detail.origin_country.length > 0) {
    countries = detail.origin_country.map(code => ISO_TO_COUNTRY[code] || code);
  }
  if (countries.length === 0) return null;
  // Move France to the front if present (user is French, more relevant)
  const franceIdx = countries.indexOf('France');
  if (franceIdx > 0) {
    countries.splice(franceIdx, 1);
    countries.unshift('France');
  }
  return countries.join(' · ');
}

function buildFilmFromTmdb(detail, type, csvTitle = null) {
  let director = null;
  let directorGender = 0; // 0=unknown, 1=female, 2=male (TMDB convention)
  let directorGenders = []; // parallèle à director.split(', ') — co-réalisations
  let directorIds = [];     // idem, pour aller chercher les pays de naissance (fillDirectorCountries)
  let cast = [];
  let castGenders = [];
  if (detail.credits) {
    // Tous les réalisateurs (films co-réalisés : ex. « Ma Frère »), dédupliqués
    let people;
    if (type === 'movie') {
      people = (detail.credits.crew || []).filter(c => c.job === 'Director');
    } else {
      people = detail.created_by || [];
    }
    const names = [], genders = [], ids = [], seen = new Set();
    for (const p of people) {
      const nm = bestPersonName(p);
      if (!nm || seen.has(nm)) continue;
      seen.add(nm);
      names.push(nm);
      genders.push(p.gender || 0);
      ids.push(p.id);
    }
    if (names.length) {
      director = names.join(', ');
      directorGenders = genders;
      directorIds = ids;
      directorGender = genders[0] || 0; // singulier conservé (reco, parité)
    }
    const rawCast = (detail.credits.cast || []).slice(0, 5);
    cast = rawCast.map(c => bestPersonName(c));
    castGenders = rawCast.map(c => c.gender || 0);
  }
  const release = detail.release_date || detail.first_air_date || '';
  const year = release ? parseInt(release.slice(0, 4), 10) : null;
  const genres = (detail.genres || []).map(g => g.name);
  // Trailer extraction (if videos are in append_to_response)
  let trailer = undefined;
  if (detail.videos && detail.videos.results) {
    const videos = detail.videos.results.filter(v => v.site === 'YouTube');
    if (videos.length > 0) {
      const score = v => (v.iso_639_1 === 'fr' ? 10 : 0) + (v.type === 'Trailer' ? 5 : 0) + (v.official ? 2 : 0) + (v.type === 'Teaser' ? 3 : 0);
      videos.sort((a, b) => score(b) - score(a));
      trailer = 'https://www.youtube.com/watch?v=' + videos[0].key;
    } else {
      trailer = null;
    }
  }
  return {
    id: type + '-' + detail.id,
    tmdb_id: detail.id,
    type: type,
    title: detail.title || detail.name,
    original_title: detail.original_title || detail.original_name || null,
    year: year,
    release_date: release || null,
    director: director,
    director_gender: directorGender,
    director_genders: directorGenders,
    _director_ids: directorIds, // transitoire (préfixe _ : jamais enregistré)
    cast: cast,
    cast_genders: castGenders,
    runtime: type === 'movie' ? (detail.runtime || null) : (Array.isArray(detail.episode_run_time) && detail.episode_run_time[0]) || null,
    genres: genres,
    country: extractCountryFromTmdbDetail(detail),
    poster: detail.poster_path ? tmdbImgUrl(detail.poster_path, 'w500') : null,
    backdrop: detail.backdrop_path ? tmdbImgUrl(detail.backdrop_path, 'w1280') : null,
    synopsis: detail.overview || null,
    tmdb_rating: detail.vote_average || null,
    trailer: trailer,
    source: csvTitle ? { csv_title: csvTitle } : { added_via: 'admin', added_at: new Date().toISOString() },
  };
}

// Latinise les noms non latins d'une fiche (réal + casting) via les fiches
// personnes TMDB (nom en-US puis alias latins). Même mécanique lazy que le
// pays et la bande-annonce : corrigé en mémoire, re-rendu si la fiche est
// ouverte, persisté au prochain save admin pour les films de la collection.
// bestPersonName ne suffit pas ici : pour le cinéma asiatique, `name` ET
// `original_name` sont souvent tous deux dans l'écriture d'origine.
async function enrichFilmNames(film) {
  // _namesTried : une tentative par session (le drapeau _ n'est pas persisté,
  // donc réessayé à la prochaine visite si un besoin subsiste)
  if (film._namesTried || !film.tmdb_id) return;
  const needsDirLatin = hasNonLatin(film.director || '');
  const needsDirList = film.type === 'movie' && !film.director_genders; // co-réal à compléter
  const castIdx = (film.cast || []).map((c, i) => hasNonLatin(c) ? i : -1).filter(i => i >= 0);
  if (!needsDirLatin && !needsDirList && castIdx.length === 0) return;
  film._namesTried = true;
  const sleep = ms => new Promise(res => setTimeout(res, ms));
  try {
    const path = film.type === 'tv' ? 'tv' : 'movie';
    const r = await tmdbFetch(`${TMDB_BASE}/${path}/${film.tmdb_id}?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR&append_to_response=credits`);
    if (!r.ok) return;
    const d = await r.json(), credits = d.credits || {};
    // Les créateurs de séries ne figurent pas dans les credits
    const people = [...(credits.cast || []), ...(credits.crew || []), ...(d.created_by || [])];
    const latinName = async (person) => {
      let nm = bestPersonName(person);
      if (hasNonLatin(nm) && person.id) { await sleep(200); nm = (await fetchLatinNameById(person.id)) || nm; }
      return nm;
    };
    const latinFor = async (name) => {
      const p = people.find(x => x.name === name || x.original_name === name);
      return p ? await latinName(p) : null;
    };
    let changed = false;

    if (film.type === 'movie') {
      // Liste COMPLÈTE des réalisateurs (co-réalisations) + genres parallèles
      const dirs = (credits.crew || []).filter(c => c.job === 'Director');
      const names = [], genders = [], seen = new Set();
      for (const d of dirs) {
        const nm = await latinName(d);
        if (!nm || seen.has(nm)) continue;
        seen.add(nm); names.push(nm); genders.push(d.gender || 0);
      }
      if (names.length) {
        const joined = names.join(', ');
        if (joined !== film.director) { film.director = joined; changed = true; }
        film.director_genders = genders;        // marque « complété » + genres
        film.director_gender = genders[0] || 0;
      }
    } else if (needsDirLatin && film.director) {
      // Séries : latiniser les créateurs déjà stockés, personne par personne
      const parts = film.director.split(',').map(s => s.trim());
      const newParts = [];
      for (const part of parts) {
        if (!hasNonLatin(part)) { newParts.push(part); continue; }
        const latin = await latinFor(part);
        newParts.push(latin && !hasNonLatin(latin) ? latin : part);
        await sleep(200);
      }
      const joined = newParts.join(', ');
      if (joined !== film.director) { film.director = joined; changed = true; }
    }

    for (const i of castIdx) {
      const latin = await latinFor(film.cast[i]);
      if (latin && !hasNonLatin(latin)) { film.cast[i] = latin; changed = true; }
      await sleep(200);
    }
    if (changed) reRenderModalIfShowing(film);
  } catch { /* réseau — réessayé à la prochaine session */ }
}

function reRenderModalIfShowing(film) {
  const modal = document.getElementById('modal-backdrop');
  if (!modal || !modal.classList.contains('open')) return;
  // Toujours la même fiche à l'écran ? (l'utilisateur a pu en ouvrir une autre
  // pendant l'enrichissement asynchrone)
  if (openModalCtx.id !== film.id) return;
  // Saisie en cours : la garder ; les données enrichies servent à la prochaine ouverture
  if (modalSaisie) return;
  // Ré-ouvrir dans le MÊME mode (préserve tmdbOnly pour un film hors collection)
  openModal(film, { tmdbOnly: openModalCtx.tmdbOnly });
}

// ---- Données TMDB de films.json : relues tous les 5 mois au plus ----
// Les conditions de l'API TMDB (§1.C) interdisent de garder plus de 6 mois une
// information obtenue de TMDB. Chaque film note la date de sa dernière lecture
// chez TMDB (source.tmdb_at). Au déverrouillage du mode édition, les films lus
// il y a plus de 5 mois (un mois de marge) sont relus en arrière-plan, comme à
// l'ajout (buildFilmFromTmdb, noms latinisés, pays des réalisateurs), et
// enregistrés par lots de 100. Seules les données TMDB changent : statut,
// note, date, lieu (user) et l'origine de la fiche (source) restent tels quels.
// Sans date, un film compte depuis son ajout, son re-match ou l'import
// initial du 19 mai 2026 (commit dbf5d6a).
const TMDB_REFRESH_AGE = 150 * 86400000; // 5 mois
const TMDB_IMPORT_DATE = '2026-05-19T00:00:00Z';
const TMDB_FIELDS = ['title', 'original_title', 'year', 'release_date', 'director', 'director_gender',
  'director_genders', 'director_countries', 'cast', 'cast_genders', 'runtime', 'genres', 'country',
  'poster', 'backdrop', 'synopsis', 'tmdb_rating', 'imdb_id', 'original_language', 'trailer'];
// imdb_id et original_language ne sont plus écrits (le site ne les lisait pas) :
// ils restent ici le temps d'un cycle de relecture, qui les efface des fiches
// existantes (applyTmdbData) ; à retirer de cette liste après le 2027-04-15.
const tmdbRefreshed = new Map(); // id -> données relues pas encore enregistrées (fusion au conflit 409)
let tmdbRefreshRunning = false;

function tmdbReadAt(f) {
  const s = f.source || {};
  const dates = [s.tmdb_at, s.rematched_at, s.added_at].filter(Boolean).map(d => Date.parse(d)).filter(t => !isNaN(t));
  return dates.length ? Math.max(...dates) : Date.parse(TMDB_IMPORT_DATE);
}

// Relit un film chez TMDB ; null si TMDB ne répond pas (réessayé la fois suivante)
async function readFilmFromTmdb(f) {
  const path = f.type === 'tv' ? 'tv' : 'movie';
  const detail = await tmdbJson(`${TMDB_BASE}/${path}/${f.tmdb_id}?api_key=${encodeURIComponent(admin.tmdbKey)}&language=fr-FR&append_to_response=credits,videos&include_video_language=fr,en`);
  if (!detail || !detail.id) return null;
  const fresh = buildFilmFromTmdb(detail, f.type);
  // Noms restés non latins (cinéma asiatique…) : fiche personne, comme
  // l'enrichissement des noms ; réalisateurs et casting alignés par index
  const ids = fresh._director_ids || [];
  if (hasNonLatin(fresh.director || '')) {
    const noms = fresh.director.split(', ');
    for (let i = 0; i < noms.length; i++) {
      if (hasNonLatin(noms[i]) && ids[i]) noms[i] = (await fetchLatinNameById(ids[i])) || noms[i];
    }
    fresh.director = noms.join(', ');
  }
  const rawCast = ((detail.credits && detail.credits.cast) || []).slice(0, 5);
  for (let i = 0; i < fresh.cast.length; i++) {
    if (hasNonLatin(fresh.cast[i]) && rawCast[i] && rawCast[i].id) {
      fresh.cast[i] = (await fetchLatinNameById(rawCast[i].id)) || fresh.cast[i];
    }
  }
  await fillDirectorCountries(fresh);
  // Pays de naissance incomplets (un appel a échoué) : tout réessayer plus tard
  if (f.type === 'movie' && ids.length && !fresh.director_countries) return null;
  const out = {};
  for (const k of TMDB_FIELDS) out[k] = fresh[k];
  return out;
}

// Données relues -> film (un champ absent chez TMDB disparaît aussi du film)
function applyTmdbData(film, data, at) {
  for (const k of TMDB_FIELDS) {
    if (data[k] === undefined) delete film[k];
    else film[k] = data[k];
  }
  film.source = { ...(film.source || {}), tmdb_at: at };
}

async function refreshTmdbData() {
  if (tmdbRefreshRunning || !admin.active || !admin.tmdbKey) return;
  const now = Date.now();
  const todo = state.films.filter(f => f.tmdb_id && f.type && now - tmdbReadAt(f) > TMDB_REFRESH_AGE);
  if (!todo.length) return;
  tmdbRefreshRunning = true;
  const box = document.getElementById('tmdb-maj');
  const texte = box.querySelector('.tmdb-maj-texte');
  const barre = box.querySelector('.tmdb-maj-barre span');
  const montrer = (n) => {
    texte.textContent = `données tmdb relues · ${n} / ${todo.length}`;
    barre.style.width = (n * 100 / todo.length).toFixed(1) + '%';
  };
  box.hidden = false;
  montrer(0);
  let lus = 0, relus = 0, enAttente = 0;
  const LOT = 100;
  try {
    for (let i = 0; i < todo.length && admin.active; i += LOT) {
      await mapWithConcurrency(todo.slice(i, i + LOT), 4, async (f) => {
        if (!admin.active) return;
        const data = await readFilmFromTmdb(f);
        // Le film a pu être supprimé, re-matché ou remplacé (fusion) pendant la
        // lecture ; f lui-même d'abord (un doublon d'id serait sinon oublié)
        const cur = state.films.includes(f) ? f : state.films.find(x => x.id === f.id);
        if (data && cur && admin.active) {
          const at = new Date().toISOString();
          applyTmdbData(cur, data, at);
          tmdbRefreshed.set(cur.id, { data, at, n: ++changeSeq });
          relus++; enAttente++;
        }
        montrer(++lus);
      });
      if (enAttente && admin.active) {
        const n = enAttente;
        enAttente = 0;
        await saveFilmsToGithub(`tmdb: données relues (${n} films)`);
      }
    }
    if (admin.active) {
      const rates = todo.length - relus;
      if (!relus) showToast('tmdb ne répond pas : données relues au prochain déverrouillage', 'error');
      else showToast(`✓ données tmdb à jour (${relus} film${relus > 1 ? 's' : ''})`
        + (rates ? ` · ${rates} à réessayer` : ''), 'success');
    }
  } catch (e) {
    showToast('relecture tmdb interrompue : ' + messageErreur(e), 'error');
  } finally {
    box.hidden = true;
    tmdbRefreshRunning = false;
    if (relus) {
      // Affiches, notes, noms à jour à l'écran (la fiche ouverte n'est pas
      // redessinée : elle peut contenir une saisie en cours)
      initFilters();
      if (state.view === 'a_voir' || state.view === 'vu') applyFilters({ preservePage: true });
      refreshStats();
    }
  }
}

// ----------------- GITHUB --------------------
async function ghTestToken() {
  if (!REPO) throw erreurClaire('le mode édition marche seulement sur le site en ligne');
  const r = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.repo}`, {
    headers: { 'Authorization': `token ${admin.ghToken}`, 'Accept': 'application/vnd.github+json' }
  });
  if (r.status === 401 || r.status === 403) throw erreurClaire('token github invalide ou sans permission');
  if (r.status === 404) throw erreurClaire('ce token ne donne pas accès au dépôt ' + REPO.owner + '/' + REPO.repo);
  if (!r.ok) throw erreurClaire('github est en panne : réessaie dans quelques minutes');
}

async function ghGetFile(path) {
  const url = `https://api.github.com/repos/${REPO.owner}/${REPO.repo}/contents/${path}?ref=${encodeURIComponent(GH_BRANCH)}`;
  // Lectures toujours fraîches : GitHub autorise le navigateur à garder ces
  // réponses 60 s, et un sha périmé fausserait la sauvegarde qui suit
  const get = accept => fetch(url, {
    cache: 'no-store',
    headers: { 'Authorization': `token ${admin.ghToken}`, 'Accept': accept }
  });
  const r = await get('application/vnd.github+json');
  if (!r.ok) throw new Error('github get ' + r.status);
  const data = await r.json();
  if (data.encoding === 'base64') {
    // content is base64; need UTF-8 decode
    const bytes = atob(data.content.replace(/\n/g, ''));
    // bytes here is a binary string. To get UTF-8 string:
    const decoded = decodeURIComponent(escape(bytes));
    return { content: decoded, sha: data.sha };
  }
  // Au-delà de 1 Mo, GitHub renvoie le sha mais un contenu vide (encoding
  // « none ») : on lit alors le fichier au format brut (jusqu'à 100 Mo), APRÈS
  // le sha. S'il change entre les deux lectures, le contenu est plus récent que
  // le sha : la sauvegarde suivante tombe en conflit (409) et passe par la
  // fusion, rien n'est écrasé.
  const raw = await get('application/vnd.github.raw+json');
  if (!raw.ok) throw new Error('github get ' + raw.status);
  return { content: await raw.text(), sha: data.sha };
}

// Adopte le films.json lu via l'API GitHub (toujours à jour, contrairement au
// CDN de Pages) pour que la session admin parte de l'état réellement persisté.
function adoptFilmsFromApi(content) {
  try {
    const data = JSON.parse(content);
    if (!data || !Array.isArray(data.films)) return;
    state.films = normalizeRatings(remettreEnForme(data.films));
    initFilters();
    if (state.view === 'a_voir' || state.view === 'vu') applyFilters({ preservePage: true });
    refreshStats();
  } catch { /* contenu vide ou invalide — on garde l'état chargé au boot */ }
}

async function ghPutFile(path, content, sha, message) {
  // Encode UTF-8 to base64
  const b64 = btoa(unescape(encodeURIComponent(content)));
  // branch explicite : sans lui le PUT écrit sur la branche par défaut,
  // qui peut différer de celle que ghGetFile lit (?ref=…)
  const body = { message, content: b64, branch: GH_BRANCH };
  if (sha) body.sha = sha;
  const r = await fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.repo}/contents/${path}`, {
    method: 'PUT',
    headers: {
      'Authorization': `token ${admin.ghToken}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!r.ok) {
    const err = await r.json().catch(() => ({}));
    throw new Error('github put ' + r.status + ': ' + (err.message || ''));
  }
  return await r.json(); // contains content.sha for new version
}

// Suivi des changements pas encore enregistrés : la fusion au conflit 409
// s'en sert pour distinguer « ajouté/supprimé ici » de « supprimé/ajouté
// ailleurs ». id -> numéro de la modification ; une fois l'envoi réussi (ou
// échoué : demarquer), la marque est oubliée (sinon, dans un onglet resté ouvert, elle ferait gagner
// plus tard une version périmée contre une modification faite ailleurs).
const sessionChanges = { added: new Map(), edited: new Map(), deleted: new Map() };
let changeSeq = 0;
function marquer(liste, id) { liste.set(id, ++changeSeq); return changeSeq; }
// Envoi échoué : la modification est défaite ici, sa marque aussi (sauf si le
// film en a reçu une autre depuis). Gardée, elle ferait gagner plus tard
// l'ancienne valeur contre une note mise sur un autre appareil.
function demarquer(liste, id, n) { if (liste.get(id) === n) liste.delete(id); }
// Oublie les marques déjà envoyées (numéro <= jusqua) ; celles posées pendant
// l'envoi (numéro plus grand) restent pour le suivant
function oublierMarques(jusqua) {
  for (const liste of Object.values(sessionChanges)) {
    for (const [id, n] of liste) if (n <= jusqua) liste.delete(id);
  }
  for (const [id, r] of tmdbRefreshed) if (r.n <= jusqua) tmdbRefreshed.delete(id);
}

// Fusion film par film avec la version distante. Politique :
// · film touché ici depuis le dernier envoi réussi (ajouté/édité) → la
//   version locale gagne
// · film seulement relu chez TMDB ici → la version distante, avec les
//   données TMDB relues (statut, note… d'un autre appareil gardés)
// · film non touché ici → la version distante gagne (elle peut porter des
//   modifs plus récentes d'un autre appareil ; sinon elles sont identiques)
// · ajout distant → récupéré ; suppression distante → respectée sauf si
//   le film a été ajouté ou édité ici ; suppression locale → respectée
function mergeRemoteFilms(remoteFilms) {
  const remoteById = new Map(remoteFilms.map(f => [f.id, f]));
  const localById = new Map(state.films.map(f => [f.id, f]));
  const touched = id => sessionChanges.added.has(id) || sessionChanges.edited.has(id);
  const merged = [];
  for (const f of state.films) {
    const remote = remoteById.get(f.id);
    if (remote) {
      if (touched(f.id)) merged.push(f);
      else if (tmdbRefreshed.has(f.id)) {
        const { data, at } = tmdbRefreshed.get(f.id);
        const copie = { ...remote };
        applyTmdbData(copie, data, at);
        merged.push(copie);
      } else merged.push(remote);
    } else if (touched(f.id)) {
      merged.push(f); // ajouté/édité ici : conserver malgré l'absence distante
    }
    // sinon : absent à distance et non touché ici → supprimé ailleurs, respecter
  }
  const remoteAdds = [];
  for (const rf of remoteFilms) {
    // Présent à distance seulement, pas supprimé ici → ajouté ailleurs
    // (ou manquant dans notre copie de boot) : récupérer
    if (!localById.has(rf.id) && !sessionChanges.deleted.has(rf.id)) remoteAdds.push(rf);
  }
  // En tête, pas en queue : l'ordre du tableau est l'ordre d'ajout (plus
  // récent d'abord) et ces films sont les ajouts les plus frais
  return [...remoteAdds, ...merged];
}

// Sérialisation compacte : fichier plus léger à télécharger (au-delà de 1 Mo,
// ghGetFile passe par la lecture brute). Les clés préfixées « _ » sont des
// drapeaux transitoires (_namesFetching…) : un save qui
// part pendant un fetch lazy ne doit pas les persister dans films.json.
function buildFilmsPayload() {
  return JSON.stringify({
    version: 1,
    generated_at: new Date().toISOString(),
    count: state.films.length,
    films: state.films,
  }, (key, value) => key.startsWith('_') ? undefined : value);
}

// Save current state.films to GitHub.
// Les écritures sont sérialisées : deux saves concurrents (relecture TMDB +
// édition manuelle) partiraient avec le même SHA → 409 garanti. Le
// save suivant lit state.films au moment où il s'exécute, donc il embarque
// aussi les changements du save qui le précédait dans la file.
let saveFilmsQueue = Promise.resolve();
// Enregistrements partis ou en attente : fermer la page pendant ce temps
// pourrait les annuler, le navigateur demande alors confirmation (beforeunload)
let envoisEnCours = 0;
function saveFilmsToGithub(message) {
  envoisEnCours++;
  const run = saveFilmsQueue.then(() => doSaveFilmsToGithub(message)).finally(() => { envoisEnCours--; });
  // Un échec ne doit pas bloquer la file pour les saves suivants
  saveFilmsQueue = run.catch(() => {});
  return run;
}

async function doSaveFilmsToGithub(message) {
  // Always refetch SHA first to avoid stale conflicts (lightweight)
  if (!admin.filmsSHA) {
    const cur = await ghGetFile('films.json');
    admin.filmsSHA = cur.sha;
  }
  try {
    const seq = changeSeq; // tout ce qui est marqué jusqu'ici part dans cet envoi
    const result = await ghPutFile('films.json', buildFilmsPayload(), admin.filmsSHA, message);
    admin.filmsSHA = result.content.sha;
    oublierMarques(seq);
  } catch (e) {
    // Conflit (409) : le fichier a changé depuis notre lecture (autre appareil).
    // Fusionner film par film au lieu d'écraser, puis réessayer une fois.
    if (e.message.includes('409') || e.message.toLowerCase().includes('does not match')) {
      // filmsSHA ne change qu'une fois ce second envoi réussi : s'il échoue, le
      // suivant retombe en conflit et refait la fusion, au lieu d'écraser
      const cur = await ghGetFile('films.json');
      let merged = false;
      try {
        const remoteData = JSON.parse(cur.content);
        if (remoteData && Array.isArray(remoteData.films)) {
          state.films = mergeRemoteFilms(normalizeRatings(remettreEnForme(remoteData.films)));
          merged = true;
        }
      } catch { /* contenu distant illisible → on pousse l'état local tel quel */ }
      const seq = changeSeq;
      const result = await ghPutFile('films.json', buildFilmsPayload(), cur.sha, message);
      admin.filmsSHA = result.content.sha;
      oublierMarques(seq);
      if (merged) {
        // L'état peut avoir intégré des modifs distantes : rafraîchir l'affichage
        initFilters();
        if (state.view === 'a_voir' || state.view === 'vu') applyFilters({ preservePage: true });
        refreshStats();
      }
    } else {
      throw e;
    }
  }
}

// Message d'erreur compréhensible ; pour un cas inconnu, quoi faire, et le
// texte d'origine en détail
function messageErreur(e) {
  if (e && e.clair) return e.message;
  const m = String((e && e.message) || e || '');
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'connexion perdue : l\'enregistrement n\'est peut-être pas passé, réessaie (sans risque)';
  if (/ 401|bad credentials/i.test(m)) return 'mode édition verrouillé ou token refusé par GitHub';
  if (/github \w+ 403/.test(m)) return 'github refuse : token sans permission, ou trop de demandes à la fois. réessaie dans quelques minutes';
  if (/github \w+ 5\d\d/.test(m)) return 'github est en panne : l\'enregistrement n\'est peut-être pas passé, réessaie plus tard (sans risque)';
  if (/ 409|does not match/i.test(m)) return 'le fichier vient encore de changer sur un autre appareil, réessaie';
  if (/quota|setitem/i.test(m)) return 'ce navigateur refuse de garder le code (stockage plein ou interdit)';
  if (/clé appareil absente/.test(m)) return 'le navigateur a effacé la clé de cet appareil : utilise « code oublié, tout recommencer » et recolle un token';
  if (/atob|correctly encoded/i.test(m)) return 'code enregistré illisible : utilise « code oublié, tout recommencer »';
  console.error(e);
  return 'quelque chose s\'est mal passé : recharge la page, puis réessaie' + (m ? ' (détail : ' + m + ')' : '');
}

// ----------------- TOAST --------------------
let toastMinuterie = null;
function showToast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast show ' + type;
  clearTimeout(toastMinuterie); // celle du message précédent effacerait celui-ci trop tôt
  // Une erreur dit quoi faire : le temps de la lire
  toastMinuterie = setTimeout(() => el.className = 'toast', type === 'error' ? 7000 : 3500);
}

// ----------------- ADMIN SETUP --------------------

// Cadenas du mode édition, d'une seule couleur : celle du texte (currentColor),
// donc vert une fois déverrouillé. Fermé ou ouvert ; « texte » : dans une phrase.
function cadenasSvg(ouvert, texte) {
  const anse = ouvert ? 'M8 11V7.5a4 4 0 0 1 8 0' : 'M8 11V7.5a4 4 0 0 1 8 0V11';
  return `<svg class="cadenas${texte ? ' cadenas-texte' : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">`
    + `<path d="${anse}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`
    + '<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/></svg>';
}

function showAdminView(name) {
  document.querySelectorAll('.admin-view').forEach(v => v.style.display = 'none');
  document.getElementById('admin-view-' + name).style.display = '';
  // Clear inline messages
  document.querySelectorAll('.admin-err, .admin-ok').forEach(e => { e.textContent = ''; e.style.display = 'none'; });
}

function openAdminSetup() {
  if (!REPO) {
    // No repo detected (running locally or in dev) — show setup but warn
    showAdminView('setup');
    const err = document.querySelector('#admin-view-setup .admin-err');
    err.textContent = 'admin disponible uniquement sur github pages (https://*.github.io/...)';
    err.style.display = '';
    document.getElementById('admin-setup-backdrop').classList.add('open');
    document.body.style.overflow = 'hidden';
    navLater('open');
    return;
  }

  if (admin.active) {
    showAdminView('manage');
    setTimeout(() => document.getElementById('admin-lock-btn').focus(), 80);
  } else if (admin.encryptedPAT) {
    showAdminView('unlock');
    setTimeout(() => {
      const inp = document.getElementById('admin-unlock-code');
      if (inp) { inp.value = ''; inp.focus(); }
    }, 80);
  } else {
    showAdminView('setup');
    document.getElementById('admin-setup-pat').value = '';
    document.getElementById('admin-setup-code').value = '';
    document.getElementById('admin-setup-code-confirm').value = '';
    setTimeout(() => document.getElementById('admin-setup-pat').focus(), 80);
  }

  document.getElementById('admin-setup-backdrop').classList.add('open');
  document.body.style.overflow = 'hidden';
  navLater('open');
}

function closeAdminSetup() {
  document.getElementById('admin-setup-backdrop').classList.remove('open');
  document.body.style.overflow = '';
  navLater('close');
}

// First-time setup: PAT + new code → encrypt and save
async function setupAdmin() {
  const errBox = document.querySelector('#admin-view-setup .admin-err');
  const okBox = document.querySelector('#admin-view-setup .admin-ok');
  const btn = document.getElementById('admin-setup-btn');
  errBox.style.display = 'none';
  okBox.style.display = 'none';

  const pat = document.getElementById('admin-setup-pat').value.trim();
  const code = document.getElementById('admin-setup-code').value;
  const codeConfirm = document.getElementById('admin-setup-code-confirm').value;

  if (!pat || pat.length < 20) {
    errBox.textContent = 'token github manquant ou trop court';
    errBox.style.display = ''; return;
  }
  if (!code || code.length < 4) {
    errBox.textContent = 'code trop court (4 caractères minimum)';
    errBox.style.display = ''; return;
  }
  if (code !== codeConfirm) {
    errBox.textContent = 'les deux codes ne correspondent pas';
    errBox.style.display = ''; return;
  }

  btn.disabled = true;
  btn.textContent = 'vérification du token…';
  try {
    // First test the PAT works
    admin.ghToken = pat;
    await ghTestToken();
    // Then encrypt and save
    btn.textContent = 'chiffrement…';
    const encrypted = await encryptWithCode(pat, code);
    saveEncryptedPAT(encrypted);
    // Fetch SHA for first save + resynchroniser l'état depuis l'API (le boot
    // a pu charger une version périmée du CDN)
    const cur = await ghGetFile('films.json');
    admin.filmsSHA = cur.sha;
    adoptFilmsFromApi(cur.content);
    // Activate
    admin.active = true;
    document.body.classList.add('admin-mode');
    document.getElementById('nav-admin').classList.add('active');
    document.getElementById('nav-admin').innerHTML = cadenasSvg(true);
    viderChampsSecrets();
    okBox.textContent = '✓ admin actif — ton code est mémorisé. tu peux fermer cette fenêtre.';
    okBox.style.display = '';
    setTimeout(closeAdminSetup, 1600);
    setTimeout(refreshTmdbData, 3000); // données TMDB de plus de 5 mois
  } catch (e) {
    errBox.textContent = 'erreur : ' + messageErreur(e);
    errBox.style.display = '';
    admin.ghToken = null;
  } finally {
    btn.disabled = false;
    btn.textContent = 'activer';
  }
}

// Subsequent unlock: enter code → decrypt PAT
async function unlockAdmin() {
  const errBox = document.querySelector('#admin-view-unlock .admin-err');
  const okBox = document.querySelector('#admin-view-unlock .admin-ok');
  const btn = document.getElementById('admin-unlock-btn');
  errBox.style.display = 'none';
  okBox.style.display = 'none';

  const code = document.getElementById('admin-unlock-code').value;
  if (!code) {
    errBox.textContent = 'entre ton code';
    errBox.style.display = ''; return;
  }

  btn.disabled = true;
  btn.textContent = 'déchiffrement…';
  try {
    const pat = await decryptWithCode(admin.encryptedPAT, code);
    admin.ghToken = pat;
    btn.textContent = 'vérification du token…';
    await ghTestToken();
    // Fetch SHA + resynchroniser l'état depuis l'API (le boot a pu charger
    // une version périmée du CDN)
    const cur = await ghGetFile('films.json');
    admin.filmsSHA = cur.sha;
    adoptFilmsFromApi(cur.content);
    admin.active = true;
    document.body.classList.add('admin-mode');
    document.getElementById('nav-admin').classList.add('active');
    document.getElementById('nav-admin').innerHTML = cadenasSvg(true);
    viderChampsSecrets();
    okBox.textContent = '✓ admin actif';
    okBox.style.display = '';
    renforcerChiffrement(pat, code); // en arrière-plan
    setTimeout(closeAdminSetup, 800);
    setTimeout(refreshTmdbData, 3000); // données TMDB de plus de 5 mois
  } catch (e) {
    // Decrypt error or token invalid
    if (e.name === 'OperationError' || (e.message && e.message.toLowerCase().includes('decrypt'))) {
      errBox.textContent = 'code incorrect';
    } else {
      errBox.textContent = 'erreur : ' + messageErreur(e);
    }
    errBox.style.display = '';
    admin.ghToken = null;
  } finally {
    btn.disabled = false;
    btn.textContent = 'déverrouiller';
  }
}

// Lock: clear in-memory PAT but keep encrypted blob (so user can re-enter code)
// Token et code tapés dans les formulaires : effacés dès qu'ils ont servi, et
// au verrouillage. Sinon ils restaient en clair dans les cases cachées
// jusqu'à la réouverture de la fenêtre (lisibles par un script de la page)
function viderChampsSecrets() {
  ['admin-setup-pat', 'admin-setup-code', 'admin-setup-code-confirm', 'admin-unlock-code']
    .forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
}

function lockAdmin() {
  viderChampsSecrets();
  if (document.getElementById('modal-backdrop').classList.contains('open')) closeModal();
  admin.active = false;
  admin.ghToken = null;
  admin.filmsSHA = null;
  document.body.classList.remove('admin-mode');
  document.getElementById('nav-admin').classList.remove('active');
  document.getElementById('nav-admin').innerHTML = cadenasSvg(false);
  closeAdminSetup();
  showToast('verrouillé');
}

// Full reset: clear encrypted blob too
function disableAdmin() {
  if (!confirm('tout réinitialiser ? il faudra à nouveau saisir ton token github + choisir un nouveau code.')) return;
  clearAdminCreds();
  viderChampsSecrets();
  admin.active = false;
  admin.filmsSHA = null;
  document.body.classList.remove('admin-mode');
  document.getElementById('nav-admin').classList.remove('active');
  document.getElementById('nav-admin').innerHTML = cadenasSvg(false);
  closeAdminSetup();
  showToast('admin réinitialisé');
}

// ----------------- DATE HELPERS --------------------
function formatDateLabel(dv) {
  if (!dv) return '';
  if (dv.startsWith('before-')) return 'avant ' + dv.slice(7);
  if (/^\d{4}$/.test(dv)) return dv;
  if (/^\d{4}-\d{2}$/.test(dv)) {
    const [y, m] = dv.split('-');
    const names = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
    return names[parseInt(m, 10) - 1] + ' ' + y;
  }
  return dv;
}

// Ticket de la fiche (HTML) : « Vu en décembre 2026, au cinéma », « Vu avant
// 2022, sur disque dur ». À voir : le tampon le dit déjà, pas deux fois.
const LIEU_PHRASE = { 'Cinéma': ['au ', 'cinéma'], 'Stremio': ['sur ', 'Stremio'], 'Disque dur': ['sur ', 'disque dur'], 'Autre': ['', 'ailleurs'] };
function texteVisionnage(u) {
  const fort = t => `<strong>${escapeHtml(t)}</strong>`;
  const [mot, nom] = LIEU_PHRASE[u.lieu] || ['', u.lieu];
  const lieu = u.lieu ? mot + fort(nom) : '';
  if (u.statut !== 'vu') return 'Dans ta liste' + (lieu ? ' · ' + lieu : '');
  const date = formatDateLabel(u.date_vue).toLowerCase();
  if (!date) return lieu ? 'Vu ' + lieu : 'Vu, date inconnue';
  return 'Vu ' + (date.startsWith('avant ') ? 'avant ' + fort(date.slice(6)) : 'en ' + fort(date)) + (lieu ? ', ' + lieu : '');
}

// ----------------- EDIT FILM (within detail modal) --------------------
function renderEditForm(film) {
  // Returns HTML for the edit form
  const u = film.user || {};
  const isVu = u.statut === 'vu';

  return `
    <div class="edit-section edit-form">
      <div class="edit-section-title">mode édition</div>

      <div class="field">
        <label id="edit-label-statut">statut</label>
        <div class="radio-group" data-field="statut" role="group" aria-labelledby="edit-label-statut">
          <button class="radio-btn ${u.statut === 'a_voir' ? 'active' : ''}" data-value="a_voir">à voir</button>
          <button class="radio-btn ${u.statut === 'vu' ? 'active' : ''}" data-value="vu">vu</button>
        </div>
      </div>

      <div class="field edit-vu-field" style="display: ${isVu ? '' : 'none'}">
        <label id="edit-label-note">note</label>
        <div class="rating-chips" data-field="rating" role="group" aria-labelledby="edit-label-note">
          ${[1, 2, 3, 4, 5].map(r =>
            `<button class="rating-chip ${u.rating === r ? 'active' : ''}" data-rating="${r}">${r}★</button>`).join('')}
          <span class="rating-chip-sep" aria-hidden="true"></span>
          <button class="rating-chip fav ${u.rating === 6 ? 'active' : ''}" data-rating="6" title="coup de cœur — le cran au-dessus de 5★">❤</button>
        </div>
      </div>

      <div class="field edit-vu-field" style="display: ${isVu ? '' : 'none'}">
        <label for="edit-lieu">lieu</label>
        <select data-field="lieu" id="edit-lieu">
          <option value="">—</option>
          ${optionsLieux(u.lieu)}
        </select>
      </div>

      <div class="field edit-vu-field" style="display: ${isVu ? '' : 'none'}">
        <label>date vue</label>
        <div style="display: flex; gap: 8px;">
          <input type="number" id="edit-date-year" min="1900" max="2099" placeholder="année (ex. 2019)" aria-label="année vue" style="flex:1;">
          <select data-field="month" id="edit-date-month" aria-label="mois vu" style="flex:1;">
            <option value="">—</option>
            ${optionsMois()}
          </select>
        </div>
        <label class="date-before-toggle"><input type="checkbox" id="edit-date-before"> vu avant 2022 (date précise inconnue)</label>
      </div>

      <div class="edit-form-error error-inline" style="display: none;"></div>

      <div class="edit-form-actions">
        <button class="edit-save" data-film-id="${escapeHtml(film.id)}">enregistrer</button>
        <button class="edit-rematch" data-film-id="${escapeHtml(film.id)}">re-matcher tmdb</button>
        <button class="edit-delete" data-film-id="${escapeHtml(film.id)}">🗑 supprimer</button>
      </div>
    </div>
  `;
}

// Mois et année en cours, au format des champs « date vue » : ['2026', '10']
function currentYearMonth() {
  const d = new Date();
  return [String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0')];
}

// Case « vu avant 2022 » : quand cochée, neutralise année + mois (leur valeur
// est ignorée au save, remplacée par le bucket before-2022)
// Date de visionnage saisie (case « avant 2022 », année, mois), à l'ajout comme
// dans la fiche : { date, label }, vides sans date, ou { erreur } à afficher.
// Rien n'est effacé en silence : un mois sans année est signalé.
function lireDateVue(avant, champAnnee, champMois) {
  if (avant && avant.checked) return { date: 'before-2022', label: 'avant 2022' };
  const y = champAnnee.value.trim(), m = champMois.value;
  const [annee, mois] = currentYearMonth();
  // (champ numérique : un texte qui n'est pas un nombre y est rendu vide)
  if (champAnnee.validity?.badInput || (y && (!/^\d{4}$/.test(y) || +y < 1900 || y > annee))) {
    return { erreur: `année invalide (4 chiffres, entre 1900 et ${annee})` };
  }
  if (!y) return m ? { erreur: 'ajoute l\'année, ou enlève le mois' } : { date: null, label: null };
  const date = m ? y + '-' + m : y;
  if (m && date > annee + '-' + mois) return { erreur: `${formatDateLabel(date).toLowerCase()} n'est pas encore arrivé` };
  return { date, label: formatDateLabel(date) };
}

function wireBeforeToggle(chk, yearEl, monthEl) {
  if (!chk) return;
  const apply = () => {
    const on = chk.checked;
    if (on) { yearEl.value = ''; monthEl.value = ''; }
    yearEl.disabled = on;
    monthEl.disabled = on;
    yearEl.style.opacity = monthEl.style.opacity = on ? '0.4' : '';
  };
  chk.addEventListener('change', apply);
  apply();
}

function wireEditForm(film) {
  // After modal is rendered, set initial year/month based on existing date_vue
  const yearSel = document.getElementById('edit-date-year');
  const monthSel = document.getElementById('edit-date-month');
  const beforeChk = document.getElementById('edit-date-before');
  if (yearSel) {
    const dv = film.user?.date_vue || '';
    if (/^\d{4}-\d{2}$/.test(dv)) {
      yearSel.value = dv.slice(0, 4);
      monthSel.value = dv.slice(5, 7);
    } else if (/^\d{4}$/.test(dv)) {
      yearSel.value = dv;
      monthSel.value = '';
    } else if (dv.startsWith('before-') && beforeChk) {
      beforeChk.checked = true;
    }
    wireBeforeToggle(beforeChk, yearSel, monthSel);
  }

  // Statut radio
  document.querySelectorAll('.edit-form .radio-group[data-field="statut"] .radio-btn').forEach(b => {
    b.addEventListener('click', () => {
      document.querySelectorAll('.edit-form .radio-group[data-field="statut"] .radio-btn').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      const newStatut = b.dataset.value;
      document.querySelectorAll('.edit-form .edit-vu-field').forEach(el => el.style.display = newStatut === 'vu' ? '' : 'none');
      // Film « à voir » passé en « vu » sans date connue : mois et année en
      // cours par défaut (à corriger pour un rattrapage)
      if (newStatut === 'vu' && film.user?.statut !== 'vu' && yearSel
          && !yearSel.value && !monthSel.value && !(beforeChk && beforeChk.checked)) {
        [yearSel.value, monthSel.value] = currentYearMonth();
      }
    });
  });

  // Étoiles et ❤ : sélection unique — c'est l'un ou l'autre, jamais les deux
  // (recliquer sur la puce active = plus de note)
  document.querySelectorAll('.edit-form .rating-chips[data-field="rating"] .rating-chip').forEach(c => {
    c.addEventListener('click', () => {
      const wasActive = c.classList.contains('active');
      document.querySelectorAll('.edit-form .rating-chips[data-field="rating"] .rating-chip').forEach(x => x.classList.remove('active'));
      if (!wasActive) c.classList.add('active');
    });
  });

  // Save button
  document.querySelector('.edit-form .edit-save').addEventListener('click', () => saveEditedFilm(film.id));
  document.querySelector('.edit-form .edit-rematch').addEventListener('click', () => openRematchModal(film));
  document.querySelector('.edit-form .edit-delete').addEventListener('click', () => deleteFilm(film));
}

async function saveEditedFilm(filmId) {
  const filmIndex = state.films.findIndex(f => f.id === filmId);
  if (filmIndex === -1) return;
  const film = state.films[filmIndex];
  const errEl = document.querySelector('.edit-form .edit-form-error');
  errEl.style.display = 'none';

  // Read form values
  const statutBtn = document.querySelector('.edit-form .radio-group[data-field="statut"] .radio-btn.active');
  const ratingBtn = document.querySelector('.edit-form .rating-chips[data-field="rating"] .rating-chip.active');
  const lieuSel = document.querySelector('.edit-form select[data-field="lieu"]');
  const yearSel = document.getElementById('edit-date-year');
  const monthSel = document.getElementById('edit-date-month');

  const statut = statutBtn ? statutBtn.dataset.value : 'vu';
  const isVu = statut === 'vu';
  const rating = (isVu && ratingBtn) ? parseInt(ratingBtn.dataset.rating, 10) : null;
  const favorite = rating === RATING_FAV;

  const vue = isVu ? lireDateVue(document.getElementById('edit-date-before'), yearSel, monthSel) : {};
  if (vue.erreur) {
    errEl.textContent = vue.erreur;
    errEl.style.display = '';
    return;
  }

  // Passage en « à voir » : conserver note/date/lieu (plus affichés mais pas
  // perdus) pour qu'un aller-retour de statut accidentel ne détruise rien
  const newUser = isVu ? {
    ...film.user,
    statut,
    rating,
    favorite,
    lieu: lieuSel.value || null,
    date_vue: vue.date,
    date_vue_label: vue.label,
  } : {
    ...film.user,
    statut,
  };

  const saveBtn = document.querySelector('.edit-form .edit-save');
  saveBtn.disabled = true;
  saveBtn.textContent = 'enregistrement…';
  const prevUser = film.user;
  const marque = marquer(sessionChanges.edited, filmId); // pour la fusion au conflit 409
  try {
    state.films[filmIndex].user = newUser;
    await saveFilmsToGithub('edit: ' + film.title);
    initFilters();
    applyFilters({ preservePage: true });
    refreshStats();
    if (openModalCtx.id === filmId) closeModal(); // une autre fiche a pu être ouverte pendant l'envoi
    showToast('✓ ' + film.title + ' mis à jour', 'success');
  } catch (e) {
    // Rollback : le save a échoué, films.json contient toujours les anciennes valeurs
    // Par id (une fusion 409 a pu décaler les films), et seulement si la
    // fiche porte encore CETTE modification (une édition suivante a pu la remplacer)
    const cur = state.films.find(f => f.id === filmId);
    if (cur && cur.user === newUser) cur.user = prevUser;
    demarquer(sessionChanges.edited, filmId, marque);
    errEl.textContent = 'erreur : ' + messageErreur(e);
    errEl.style.display = '';
    saveBtn.disabled = false;
    saveBtn.textContent = 'enregistrer';
  }
}

async function deleteFilm(film) {
  if (!confirm('supprimer "' + film.title + '" de ta collection ?')) return;
  const idx = state.films.findIndex(f => f.id === film.id);
  if (idx === -1) return;

  const removed = state.films[idx];
  try {
    state.films.splice(idx, 1);
    marquer(sessionChanges.deleted, film.id);
    await saveFilmsToGithub('delete: ' + film.title);
    initFilters();
    applyFilters({ preservePage: true });
    refreshStats();
    if (openModalCtx.id === film.id) closeModal();
    showToast('✓ supprimé : ' + film.title, 'success');
  } catch (e) {
    // Rollback : films.json contient toujours le film, l'état local doit l'y remettre
    state.films.splice(idx, 0, removed);
    sessionChanges.deleted.delete(film.id);
    showToast('erreur : ' + messageErreur(e), 'error');
  }
}

// ----------------- MENTIONS LÉGALES --------------------
// Fenêtre ouverte par le lien du pied de page ; la sélection clavier y entre
// et revient au lien à la fermeture.
let legalReturnFocus = null;
function openLegal() {
  const bd = document.getElementById('legal-backdrop');
  if (bd.classList.contains('open')) return;
  legalReturnFocus = document.activeElement;
  bd.classList.add('open');
  document.body.style.overflow = 'hidden';
  document.getElementById('legal-close').focus({ preventScroll: true });
  navLater('open');
}
function closeLegal() {
  const bd = document.getElementById('legal-backdrop');
  if (!bd.classList.contains('open')) return;
  bd.classList.remove('open');
  majFenetres();
  document.body.style.overflow = '';
  const back = legalReturnFocus;
  legalReturnFocus = null;
  if (back && document.contains(back)) back.focus({ preventScroll: true });
  navLater('close');
}

// ----------------- REMATCH MODAL --------------------
function openRematchModal(film) {
  admin.pendingRematchFilmId = film.id;
  document.getElementById('rematch-input').value = film.title || '';
  document.getElementById('rematch-status').textContent = '';
  document.getElementById('rematch-results').innerHTML = '';
  document.getElementById('rematch-backdrop').classList.add('open');
  document.body.style.overflow = 'hidden';
  navLater('open');
  setTimeout(() => {
    document.getElementById('rematch-input').focus();
    handleRematchSearch(film.title || '');
  }, 100);
}

function closeRematchModal() {
  document.getElementById('rematch-backdrop').classList.remove('open');
  admin.pendingRematchFilmId = null;
  // La fiche est encore ouverte dessous : sa page de fond reste immobile
  if (!document.getElementById('modal-backdrop').classList.contains('open')) document.body.style.overflow = '';
  navLater('close');
}

let rematchSearchTimer = null;
let rematchSearchSeq = 0;
async function handleRematchSearch(query) {
  // Jeton de séquence : une réponse lente ne doit pas écraser celle d'une frappe plus récente
  const seq = ++rematchSearchSeq;
  const resultsEl = document.getElementById('rematch-results');
  const statusEl = document.getElementById('rematch-status');
  if (!query || query.length < 2) {
    resultsEl.innerHTML = '';
    statusEl.textContent = '';
    return;
  }
  statusEl.textContent = 'recherche…';
  try {
    const results = await tmdbSearch(query);
    if (seq !== rematchSearchSeq) return;
    statusEl.textContent = results.length + ' résultats';
    resultsEl.innerHTML = '';
    for (const r of results.slice(0, 16)) {
      const div = document.createElement('div');
      div.className = 'search-result';
      const year = (r.release_date || r.first_air_date || '').slice(0, 4) || '?';
      div.innerHTML = `
        <div class="search-result-poster" ${r.poster_path ? `style="background-image:url(${safeUrl(tmdbImgUrl(r.poster_path, 'w185'))})"` : ''}></div>
        <div class="search-result-title">${escapeHtml(r.title || r.name)}</div>
        <div class="search-result-year">${escapeHtml(year)}</div>
        <div class="search-result-type">${r.media_type === 'tv' ? 'série' : 'film'}</div>
      `;
      rendreActivable(div, () => confirmRematch(r));
      resultsEl.appendChild(div);
    }
  } catch (e) {
    if (seq !== rematchSearchSeq) return;
    statusEl.textContent = 'erreur : ' + messageErreur(e);
  }
}

async function confirmRematch(result) {
  const filmId = admin.pendingRematchFilmId;
  if (!filmId) return;
  const idx = state.films.findIndex(f => f.id === filmId);
  if (idx === -1) return;
  const oldFilm = state.films[idx];

  // Comme l'ajout : pas de second exemplaire d'un film déjà dans la collection
  const nouvelId = result.media_type + '-' + result.id;
  if (nouvelId !== oldFilm.id && state.films.some(f => f.id === nouvelId)) {
    document.getElementById('rematch-status').textContent = 'ce film est déjà dans ta collection';
    return;
  }
  if (!confirm('remplacer les métadonnées par "' + (result.title || result.name) + '" ?')) return;

  const statusEl = document.getElementById('rematch-status');
  statusEl.textContent = 'récupération des détails…';
  let newFilm = null;
  const marques = []; // [liste, id, numéro], à défaire si l'envoi échoue
  const marque = (liste, id) => marques.push([liste, id, marquer(liste, id)]);
  try {
    const detail = await tmdbDetails(result.id, result.media_type);
    newFilm = buildFilmFromTmdb(detail, result.media_type, oldFilm.source?.csv_title);
    await fillDirectorCountries(newFilm);
    newFilm.user = oldFilm.user; // keep user data intact
    newFilm.source = { ...oldFilm.source, rematched_at: new Date().toISOString() };
    state.films[idx] = newFilm;
    // Un rematch peut changer l'id (autre fiche TMDB) : pour la fusion 409,
    // c'est une suppression de l'ancien + un ajout du nouveau
    if (newFilm.id !== oldFilm.id) {
      marque(sessionChanges.deleted, oldFilm.id);
      marque(sessionChanges.added, newFilm.id);
    } else {
      marque(sessionChanges.edited, newFilm.id);
    }

    statusEl.textContent = 'enregistrement…';
    await saveFilmsToGithub('rematch: ' + oldFilm.title + ' → ' + newFilm.title);
    initFilters();
    applyFilters({ preservePage: true });
    refreshStats();
    closeRematchModal();
    if (openModalCtx.id === oldFilm.id || openModalCtx.id === newFilm.id) closeModal();
    showToast('✓ re-matché : ' + newFilm.title, 'success');
  } catch (e) {
    // Rollback : le save a échoué, films.json contient toujours l'ancienne fiche
    // Par la fiche elle-même, pas par sa position : une fusion 409 a pu décaler la liste
    const i = newFilm ? state.films.indexOf(newFilm) : -1;
    if (i !== -1) state.films[i] = oldFilm;
    marques.forEach(m => demarquer(...m));
    statusEl.textContent = 'erreur : ' + messageErreur(e);
  }
}


function wireEvents() {
  // All tabs use setView()
  // (chaque onglet est une étape de l'historique : « précédent » y revient)
  document.querySelectorAll('#status-tabs .tab[data-view]').forEach(t => {
    t.addEventListener('click', () => {
      // Le menu suit l'écran : une page s'ouvre en haut, pas au milieu de celle
      // qu'on quitte, et depuis les stats on revient à la collection
      if (document.body.classList.contains('vue-stats')) showPage('collection');
      window.scrollTo({ top: 0, behavior: 'instant' });
      setView(t.dataset.view);
      navLater('tab');
      // Explorer : prêt à taper
      if (t.dataset.view === 'explorer') document.getElementById('explorer-search').focus({ preventScroll: true });
    });
  });

  // Noms cliquables (fiche, tops des stats) : filmographie dans le site.
  // Clic du milieu ou avec Ctrl/Cmd : le lien TMDB s'ouvre comme avant.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a.name-link[data-person]');
    if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const ficheOuverte = document.getElementById('modal-backdrop').classList.contains('open');
    openPerson(a.dataset.person, a.dataset.role, ficheOuverte ? openModalCtx.id : null);
  });
  document.getElementById('person-back').addEventListener('click', closePerson);

  // Discover category pills
  document.querySelectorAll('#discover-categories .explorer-cat').forEach(pill => {
    pill.addEventListener('click', () => {
      const discInput = document.getElementById('discover-search');
      if (discInput) discInput.value = '';
      fetchAndRenderDiscover(pill.dataset.cat);
    });
  });

  // Discover search input
  document.getElementById('discover-search').addEventListener('input', (e) => {
    clearTimeout(state.discoverSearchTimer);
    state.discoverSearchTimer = setTimeout(() => handleDiscoverSearch(e.target.value.trim()), 300);
  });
  // Explorer : tout TMDB
  document.getElementById('explorer-search').addEventListener('input', () => {
    clearTimeout(state.explorerSearchTimer);
    state.explorerSearchTimer = setTimeout(afficherExplorer, 300);
  });
  // Filtres d'Explorer : ils s'appliquent à la recherche tapée (gardée), ou,
  // sans recherche, parcourent tout le catalogue
  [['explorer-genre', 'genre'], ['explorer-country', 'country'], ['explorer-decade', 'decade'], ['explorer-sort', 'sort']].forEach(([id, k]) => {
    document.getElementById(id).addEventListener('change', e => {
      state.explorerFilters[k] = e.target.value;
      afficherExplorer();
    });
  });
  document.getElementById('explorer-hide-collection').addEventListener('click', () => {
    state.explorerFilters.hideCollection = !state.explorerFilters.hideCollection;
    majEnteteExplorer();
    if (state.lastTmdbItems && state.lastTmdbItems.length) renderTmdbGrid(state.lastTmdbItems);
  });

  // Filtres découvrir (genre / pays) — relancent la catégorie courante ;
  // la recherche libre les ignore (l'API /search ne filtre pas), on la vide
  ['discover-genre', 'discover-country', 'discover-decade', 'discover-sort'].forEach(id => {
    document.getElementById(id).addEventListener('change', () => {
      state.discoverFilters.genre = document.getElementById('discover-genre').value;
      state.discoverFilters.country = document.getElementById('discover-country').value;
      state.discoverFilters.decade = document.getElementById('discover-decade').value;
      const tri = document.getElementById('discover-sort').value;
      if (state.discoverCategory in state.discoverSortsPropres) state.discoverSortsPropres[state.discoverCategory] = tri;
      else state.discoverFilters.sort = tri;
      const discInput = document.getElementById('discover-search');
      if (discInput) discInput.value = '';
      fetchAndRenderDiscover(state.discoverCategory);
    });
  });

  // Masquer les films déjà en collection — filtre côté client au rendu,
  // marche donc aussi sur la recherche libre et la reco
  document.getElementById('discover-hide-collection').addEventListener('click', () => {
    state.discoverFilters.hideCollection = !state.discoverFilters.hideCollection;
    document.getElementById('discover-hide-collection').classList.toggle('active', state.discoverFilters.hideCollection);
    if (state.lastTmdbItems) renderTmdbGrid(state.lastTmdbItems);
  });

  // Reco refresh button
  document.getElementById('reco-refresh').addEventListener('click', () => {
    state.recoPool = null; // force rebuild
    fetchAndRenderReco(true);
  });

  // Search (local collection)
  let searchTimer;
  document.getElementById('search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filters.search = e.target.value;
      applyFilters();
      navReplace(); // l'étape d'historique garde ce filtre (précédent puis suivant)
    }, 180);
  });

  // Filter toggle
  document.getElementById('filter-toggle').addEventListener('click', () => {
    const open = document.getElementById('filter-panel').classList.toggle('open');
    const btn = document.getElementById('filter-toggle');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.getElementById('filter-toggle-label').textContent = open ? '− filtres' : '+ filtres';
  });

  // Listes déroulantes des filtres (FILTRES_LISTES)
  const filterIds = Object.fromEntries(FILTRES_LISTES);
  Object.entries(filterIds).forEach(([id, key]) => {
    document.getElementById(id).addEventListener('change', (e) => {
      state.filters[key] = e.target.value;
      applyFilters();
      navReplace(); // l'étape d'historique garde ce filtre (précédent puis suivant)
    });
  });

  // Rating chips (multi-select)
  document.querySelectorAll('#rating-chips .rating-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const r = parseInt(chip.dataset.rating, 10);
      if (state.filters.ratings.has(r)) {
        state.filters.ratings.delete(r);
        chip.classList.remove('active');
      } else {
        state.filters.ratings.add(r);
        chip.classList.add('active');
      }
      applyFilters();
      navReplace(); // l'étape d'historique garde ce filtre (précédent puis suivant)
    });
  });

  // Sort
  document.getElementById('sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    applyFilters();
    navReplace(); // l'étape d'historique garde ce filtre (précédent puis suivant)
  });

  // « reset » : filtres vides et tri d'origine, sans quitter l'onglet
  document.getElementById('filter-reset').addEventListener('click', () => {
    state.filters = filtresVides(state.view);
    state.sort = TAB_SORT_DEFAULTS[state.view];
    document.getElementById('search').value = '';
    Object.keys(filterIds).forEach(id => { document.getElementById(id).value = ''; });
    document.querySelectorAll('#rating-chips .rating-chip').forEach(c => c.classList.remove('active'));
    document.getElementById('sort').value = state.sort;
    applyFilters();
    navReplace();
  });

  document.getElementById('discover-more').addEventListener('click', loadMoreDiscover);

  // Load more
  document.getElementById('load-more').addEventListener('click', () => {
    state.page++;
    renderGrid({ append: true });
  });

  // Modal close
  document.getElementById('modal-close').addEventListener('click', closeModal);
  // Un geste dans le formulaire de la fiche (édition, « déjà vu ») : saisie en cours
  ['input', 'change', 'click'].forEach(t => document.getElementById('modal-body').addEventListener(t, (e) => {
    if (e.target.closest('.edit-form, .tmdb-actions, .tmdb-add-form-section')) modalSaisie = true;
  }));
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    // e.detail >= 2 : second clic d'un double clic sur la carte, tombé sur le fond
    if (e.target.id === 'modal-backdrop' && e.detail < 2) closeModal();
  });
  // Escape ferme uniquement la couche de modal la plus haute (le rematch
  // s'ouvre au-dessus de la fiche film : ne pas tout fermer d'un coup)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (document.getElementById('annee-backdrop').classList.contains('open')) { fermerAnnee(); return; }
    if (document.getElementById('legal-backdrop').classList.contains('open')) { closeLegal(); return; }
    if (document.getElementById('rematch-backdrop').classList.contains('open')) { closeRematchModal(); return; }
    if (document.getElementById('admin-setup-backdrop').classList.contains('open')) { closeAdminSetup(); return; }
    closeModal();
  });
  // Tab et Maj+Tab bouclent dans la fiche tant qu'elle est la fenêtre du dessus
  // (le re-match ou le mode édition peuvent s'ouvrir par-dessus)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    if (!document.getElementById('modal-backdrop').classList.contains('open')) return;
    if (document.getElementById('rematch-backdrop').classList.contains('open')
      || document.getElementById('admin-setup-backdrop').classList.contains('open')) return;
    const box = document.getElementById('modal-content');
    const items = [...box.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])')]
      .filter(el => el.getClientRects().length);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    const inside = box.contains(document.activeElement);
    if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
  });

  // Navigation
  // (stats s'ouvre par-dessus la collection : y revenir referme les stats)
  document.getElementById('nav-collection').addEventListener('click', () => { showPage('collection'); navLater('close'); });
  document.getElementById('nav-stats').addEventListener('click', () => { showPage('stats'); navLater('open'); });
  document.getElementById('brand').addEventListener('click', () => { showPage('collection'); navLater('close'); });
  document.getElementById('footer-haut').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  document.getElementById('footer-legal').addEventListener('click', openLegal);
  document.getElementById('legal-close').addEventListener('click', closeLegal);
  document.getElementById('legal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'legal-backdrop') closeLegal();
  });

  // ========== ADMIN WIRING ==========

  // Admin nav button
  document.getElementById('nav-admin').addEventListener('click', () => openAdminSetup());

  // Admin setup modal
  document.getElementById('admin-setup-close').addEventListener('click', closeAdminSetup);
  document.getElementById('admin-setup-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'admin-setup-backdrop') closeAdminSetup();
  });
  // 3 views: setup / unlock / manage
  document.getElementById('admin-setup-btn').addEventListener('click', setupAdmin);
  document.getElementById('admin-unlock-btn').addEventListener('click', unlockAdmin);
  document.getElementById('admin-lock-btn').addEventListener('click', lockAdmin);
  document.getElementById('admin-disable-btn').addEventListener('click', disableAdmin);
  document.getElementById('admin-reset-link').addEventListener('click', (e) => {
    e.preventDefault();
    disableAdmin();
  });
  document.getElementById('admin-pat-help').addEventListener('click', (e) => {
    e.preventDefault();
    const h = document.getElementById('admin-help');
    h.style.display = h.style.display === 'none' ? '' : 'none';
  });
  // Enter key submits setup/unlock
  document.getElementById('admin-setup-code-confirm').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') setupAdmin();
  });
  document.getElementById('admin-unlock-code').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') unlockAdmin();
  });

  // Rematch modal
  document.getElementById('rematch-close').addEventListener('click', closeRematchModal);
  document.getElementById('rematch-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'rematch-backdrop') closeRematchModal();
  });
  document.getElementById('rematch-input').addEventListener('input', (e) => {
    clearTimeout(rematchSearchTimer);
    rematchSearchTimer = setTimeout(() => handleRematchSearch(e.target.value.trim()), 300);
  });
}

function showPage(name) {
  document.getElementById('collection-page').style.display = name === 'collection' ? '' : 'none';
  // Page stats : le haut de page prend son style (« signal », style.css)
  document.body.classList.toggle('vue-stats', name === 'stats');
  document.getElementById('stats-page').classList.toggle('active', name === 'stats');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.page === name));
  if (name === 'stats' && statsDirty) {
    renderStats();
    statsDirty = false;
  }
  // Retour par « précédent » : navApply remet ensuite la position d'avant
  if (!navApplying) window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ============================================================
// BOUTON PRÉCÉDENT (navigateur, téléphone)
// ============================================================
// Chaque fiche, filmographie, page stats, fenêtre (mode édition, re-match,
// mentions légales) ou onglet (à voir, vus, découvrir, reco) ouvert ajoute
// une étape à l'historique du navigateur : « précédent » referme le dernier ouvert et
// rend l'écran d'avant, à la même position.
// Fermer autrement (croix, Échap, « ← retour », enregistrement) recule
// l'historique jusqu'à l'étape qui montre le même écran, pour qu'il suive.
// Chaque étape décrit son écran dans history.state.
let navApplying = false;  // « précédent » en cours : ne rien enregistrer
let navIntent = null;     // 'open' (nouvel écran), 'tab' (onglet) ou 'close' (écran d'avant)
let navScheduled = false;
let navPendingGo = false; // recul demandé par le site, en attente du navigateur
let navY = 0;             // position dans la page avant le dernier changement
let navAvantFiltres = null; // filtres de la collection avant le dernier changement
const navStack = [];      // écran de chaque étape connue, par numéro

// Filtres, tri et panneau des filtres de la collection : « précédent » les
// rend tels qu'ils étaient (une stat cliquée filtre les vus, par exemple)
function navFiltres() {
  const f = state.filters;
  return { ...f, ratings: [...f.ratings], sort: state.sort,
    panneau: document.getElementById('filter-panel').classList.contains('open') };
}
const navCle = x => JSON.stringify(x && [x.status, x.search, ...FILTRES_LISTES.map(([, k]) => x[k] || ''),
  [...x.ratings].sort(), x.sort, x.panneau]);
function navRendFiltres(x) {
  const { sort, panneau, ratings, ...f } = x;
  state.filters = { ...filtresVides(f.status), ...f, ratings: new Set(ratings) }; // étape d'avant un nouveau filtre : il vaut « tous »
  state.sort = sort;
  document.getElementById('search').value = f.search || '';
  document.getElementById('sort').value = sort;
  FILTRES_LISTES.forEach(([id, k]) => { document.getElementById(id).value = state.filters[k] || ''; });
  document.querySelectorAll('#rating-chips .rating-chip').forEach(c =>
    c.classList.toggle('active', state.filters.ratings.has(parseInt(c.dataset.rating, 10))));
  document.getElementById('filter-panel').classList.toggle('open', !!panneau);
  document.getElementById('filter-toggle').setAttribute('aria-expanded', panneau ? 'true' : 'false');
  document.getElementById('filter-toggle-label').textContent = panneau ? '− filtres' : '+ filtres';
  applyFilters();
}

function navCurrent() {
  const open = id => document.getElementById(id).classList.contains('open');
  const P = state.view === 'person' ? state.person : null;
  return {
    films: 1,
    page: document.getElementById('stats-page').classList.contains('active') ? 'stats' : 'collection',
    // onglet de la collection (sous une filmographie : celui où « ← retour » ramène)
    view: P ? (personReturn?.view || 'a_voir') : state.view,
    person: P ? { nom: P.nom, role: P.role || 'jeu', ctx: P.ctx || null, tab: P.tab } : null,
    fiche: open('modal-backdrop') ? openModalCtx.id : null,
    dialog: open('annee-backdrop') ? 'annee' : open('legal-backdrop') ? 'legal' : open('rematch-backdrop') ? 'rematch'
      : open('admin-setup-backdrop') ? 'admin' : null,
    filtres: navFiltres(), // gardés mais ne font pas une étape à eux seuls
  };
}
const navSamePerson = (a, b) => (!a && !b) || (!!a && !!b && a.nom === b.nom && a.role === b.role);
const navSame = (a, b) => !!a && !!b && a.page === b.page && a.view === b.view
  && a.fiche === b.fiche && a.dialog === b.dialog && navSamePerson(a.person, b.person);

function navSet(s, push) {
  try {
    if (push) history.pushState(s, ''); else history.replaceState(s, '');
    if (push) navStack.length = s.n; // les étapes « suivantes » sont effacées
    navStack[s.n] = s;
  } catch { /* Safari limite le nombre d'appels : l'historique ne suit plus, le site marche */ }
}

// Appelé après chaque ouverture ou fermeture ; regroupées en une étape
// (ouvrir une filmographie ferme la fiche : c'est un nouvel écran)
const NAV_RANG = { close: 0, tab: 1, open: 2 };
function navLater(intent) {
  if (navApplying) return;
  if (!navIntent || NAV_RANG[intent] > NAV_RANG[navIntent]) navIntent = intent;
  if (!navScheduled) { navScheduled = true; queueMicrotask(navFlush); }
}

function navFlush() {
  navScheduled = false;
  if (navPendingGo || !navIntent) return; // repris quand le navigateur aura reculé
  const intent = navIntent;
  navIntent = null;
  const cur = navCurrent();
  const st = history.state && history.state.films ? history.state : null;
  if (!st) { navSet({ ...cur, n: 0, y: navY }, false); return; }
  if (navSame(cur, st)) return;
  const recule = n => {
    navPendingGo = true;
    history.go(n - st.n);
    // Filet : si le navigateur ne répond pas, ne pas bloquer l'historique
    setTimeout(() => { if (navPendingGo) { navPendingGo = false; if (navIntent) navFlush(); } }, 1500);
  };
  // Onglet : revenir à celui de l'étape d'avant recule d'une étape
  // (à voir, vus, à voir : pas d'aller-retour empilés)
  if (intent === 'tab' && navSame(navStack[st.n - 1], cur)) { recule(st.n - 1); return; }
  if (intent !== 'close') {
    // position et filtres de l'écran qu'on quitte
    navSet({ ...st, y: navY, filtres: navAvantFiltres || st.filtres }, false);
    navSet({ ...cur, n: st.n + 1 }, true);
    return;
  }
  for (let n = st.n - 1; n >= 0 && navStack[n]; n--) {
    if (navSame(navStack[n], cur)) { recule(n); return; }
  }
  navSet({ ...cur, n: st.n, y: st.y }, false);
}

// Même écran, détail changé (onglet de la filmographie)
function navReplace() {
  const st = history.state;
  if (navApplying || navPendingGo || !st || !st.films) return;
  navSet({ ...navCurrent(), n: st.n, y: st.y }, false);
}

// « Précédent » (ou « suivant ») : remettre l'écran de l'étape atteinte
function navApply(t) {
  const c = navCurrent();
  if (c.dialog === 'annee' && t.dialog !== 'annee') fermerAnnee();
  if (c.dialog === 'legal' && t.dialog !== 'legal') closeLegal();
  if (c.dialog === 'rematch' && t.dialog !== 'rematch') closeRematchModal();
  if (c.dialog === 'admin' && t.dialog !== 'admin') closeAdminSetup();
  const autrePersonne = !navSamePerson(c.person, t.person);
  const autreFiche = c.fiche !== t.fiche || autrePersonne;
  if (c.fiche && autreFiche) closeModal();
  if (autrePersonne && !t.person) closePerson();
  // Onglet ; sous une filmographie à rouvrir, il est remis avant elle
  // (c'est celui où « ← retour » ramènera)
  const autreVue = !!t.view && t.view !== navCurrent().view;
  if (autreVue && state.view !== 'person') setView(t.view);
  if (t.filtres && state.view !== 'person' && (t.view === 'a_voir' || t.view === 'vu')
    && navCle(t.filtres) !== navCle(navFiltres())) navRendFiltres(t.filtres);
  if (autrePersonne && t.person) openPerson(t.person.nom, t.person.role, t.person.ctx, t.person.tab);
  const page = document.getElementById('stats-page').classList.contains('active') ? 'stats' : 'collection';
  if (page !== t.page) showPage(t.page);
  if ((page !== t.page || autrePersonne || autreVue) && t.y != null) setTimeout(() => window.scrollTo(0, t.y), 130);
  if (t.fiche && autreFiche) {
    const f = state.films.find(x => x.id === t.fiche);
    const i = t.fiche.indexOf('-');
    if (f) openModal(f);
    else openTmdbItem({ id: Number(t.fiche.slice(i + 1)), media_type: t.fiche.slice(0, i) });
  }
  if (t.dialog === 'admin' && c.dialog !== 'admin') openAdminSetup();
  if (t.dialog === 'legal' && c.dialog !== 'legal') openLegal();
  if (t.dialog === 'annee' && c.dialog !== 'annee') ouvrirAnnee();
  if (t.dialog === 'rematch' && c.dialog !== 'rematch' && admin.active) {
    const f = state.films.find(x => x.id === t.fiche);
    if (f) openRematchModal(f);
  }
}

// « Précédent » juste après un rechargement, avant l'arrivée de films.json :
// l'étape attend les films (sinon un film de la collection serait rouvert
// comme une fiche TMDB, sans ta note)
let navEnAttente = null;
window.addEventListener('popstate', (e) => {
  const t = e.state;
  if (!t || !t.films) return;
  navStack[t.n] = t;
  if (!state.films.length && !navPendingGo) { navEnAttente = t; return; }
  if (navPendingGo) { // recul demandé par le site : l'écran est déjà le bon
    navPendingGo = false;
    if (navIntent) navFlush();
    return;
  }
  navApplying = true;
  try { navApply(t); } finally { navApplying = false; }
});

// Au chargement : rien d'ouvert. Après un rechargement, l'étape garde son
// numéro (les étapes d'avant restent atteignables par « précédent »).
function navInit() {
  const st = history.state;
  navSet({ ...navCurrent(), n: st && st.films ? st.n : 0, y: 0 }, false);
  // Position et filtres notés aussi au clic ou à la touche, avant que l'écran ne change
  const noterY = () => { navY = window.scrollY; };
  const noter = () => { noterY(); navAvantFiltres = navFiltres(); };
  window.addEventListener('scroll', noterY, { passive: true });
  window.addEventListener('click', noter, true);
  window.addEventListener('keydown', noter, true);
}

// Repeindre la vue courante (pastilles arrivées après coup), sans nouvelle
// requête. La collection attend films.json : une grille vide afficherait
// « aucun film ne correspond », ou effacerait le message d'erreur de chargement.
// Découvrir : seulement si des cartes sont à l'écran (pas pendant le
// chargement d'une autre liste, dont l'ancienne prendrait la place).
function repeindreVueCourante() {
  if (state.view === 'a_voir' || state.view === 'vu') { if (state.films.length) renderGrid(); }
  else if (state.view === 'discover' || state.view === 'explorer') {
    if (state.lastTmdbItems && document.querySelector('#grid .card')) renderTmdbGrid(state.lastTmdbItems);
  }
  else if (state.view === 'reco' && state.recoDisplayed) renderTmdbGrid(state.recoDisplayed);
  else if (state.view === 'person') renderPersonGrid();
}

// ============================================================
// HABILLAGE « SIGNAL » DES PAGES (2026-11-24)
// ============================================================
// Le style de la page stats sur tout le site : deux rubans sous le haut de
// page (tes chiffres, tes derniers vus), un bandeau par page dessiné comme
// celui des stats (couleur, motif du liquide et « chaîne » propres à chaque
// page), et les numéros des fiches (N°594 : dans « vus » triés par date, le
// plus récent porte le numéro le plus haut). Tout est recalculé à chaque
// changement de la grille (majHabillage, branché par brancherHabillage).
const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const BANDEAU_CATEGORIES = {
  lyon: ['à lyon', 'salles · 7 prochains jours'],
  now_playing: ['au ciné', 'en salles en France'],
  trending: ['tendances', 'cette semaine'],
  upcoming: ['bientôt', 'prochaines sorties'],
  canal: ['canal+', 'dans ton abonnement'],
};
// « 5 de tes à voir passent à lyon », « 1 … passe », « aucun … »
const phraseLyon = n => n === 0 ? 'aucun de tes à voir à lyon' : `${n} de tes à voir passe${n > 1 ? 'nt' : ''} à lyon`;

// Contenu du bandeau d'une page ; null : pas de bandeau (filmographie).
// Sans effet de bord (testé sans navigateur). ctx : categorie, salles
// (nombre de salles suivies), tri (libellé), recherche, cartes (affiches
// affichées), dejaLa (dont déjà dans la collection), baseReco (films aimés
// pris pour la Reco), maintenant (Date), aLyon(id), canal (Set d'ids)
function donneesBandeau(vue, films, ctx) {
  const vus = films.filter(f => f.user?.statut === 'vu');
  const avoir = films.filter(f => f.user?.statut === 'a_voir');
  const an = ctx.maintenant.getFullYear(), mois = ctx.maintenant.getMonth();
  // Texte de l'anneau de l'autocollant : environ 52 signes en font le tour
  const anneau = t => (t + ' ').repeat(Math.max(1, Math.round(52 / (t.length + 1))));
  const nb = n => n.toLocaleString('fr-FR');
  if (vue === 'a_voir') {
    const lyonN = avoir.filter(f => ctx.aLyon(f.id)).length;
    const canalN = avoir.filter(f => ctx.canal.has(f.id)).length;
    return { ch: '02', couleur: 'var(--cyan)', teinte: 150, graine: 3, gros: String(avoir.length), mot: false,
      sous: 'à voir · dans l’ordre où tu les as ajoutés', n: String(lyonN), l: 'à lyon',
      anneau: anneau(`★ ${phraseLyon(lyonN)} ★ ${canalN} sur canal+`), e1: 'canal+', e2: String(canalN) };
  }
  if (vue === 'vu') {
    const coeurs = vus.filter(f => f.user.favorite).length;
    const heures = Math.round(vus.reduce((s, f) => s + (f.runtime || 0), 0) / 60);
    return { ch: '03', couleur: 'var(--hot)', teinte: 0, graine: 7, gros: nb(vus.length), mot: false,
      sous: 'films vus · du plus récent au plus ancien', n: String(coeurs), l: 'coups de cœur',
      anneau: anneau(`★ ${coeurs} coups de cœur ★ ${nb(heures)} heures`),
      e1: 'en ' + an, e2: String(vus.filter(f => String(f.user.date_vue || '').startsWith(String(an))).length) };
  }
  if (vue === 'discover') {
    const [mot, sous] = BANDEAU_CATEGORIES[ctx.categorie] || ['découvrir', ''];
    return { ch: '04', couleur: 'var(--warm)', teinte: 220, graine: 23, gros: mot, mot: true,
      sous: 'découvrir · ' + (ctx.categorie === 'lyon' ? ctx.salles + ' ' : '') + sous,
      n: String(ctx.cartes), l: 'films', anneau: anneau(`★ ${ctx.cartes} films ★ ${ctx.tri}`),
      e1: 'collec', e2: String(ctx.dejaLa) };
  }
  if (vue === 'explorer') {
    return { ch: '05', couleur: 'var(--orange)', teinte: 300, graine: 31,
      gros: ctx.recherche ? '« ' + ctx.recherche + ' »' : 'explorer', mot: true, sous: 'explorer · tout tmdb',
      n: ctx.recherche ? String(ctx.cartes) : '?', l: ctx.recherche ? 'résultats' : 'cherche',
      anneau: anneau('★ films ★ séries ★ réals ★ tout tmdb'), e1: 'tout', e2: 'tmdb' };
  }
  if (vue === 'reco') {
    return { ch: '06', couleur: '#a98be0', teinte: 80, graine: 47, gros: String(ctx.cartes), mot: false,
      sous: 'pour toi · ' + MOIS_FR[mois] + ' ' + an, n: String(ctx.baseReco), l: 'films aimés',
      anneau: anneau(`★ basé sur ${ctx.baseReco} films aimés ★ renouvelé chaque mois`), e1: MOIS_COURT[mois], e2: String(an) };
  }
  return null;
}

// Rubans sous le haut de page : tes chiffres, puis tes derniers films vus
function textesRubans(films, aLyonFn, canal) {
  const vus = films.filter(f => f.user?.statut === 'vu');
  const avoir = films.filter(f => f.user?.statut === 'a_voir');
  const heures = Math.round(vus.reduce((s, f) => s + (f.runtime || 0), 0) / 60);
  const morceaux = [`${vus.length.toLocaleString('fr-FR')} films vus`, `${heures.toLocaleString('fr-FR')} heures`,
    `${avoir.length} à voir`, `${vus.filter(f => f.user.favorite).length} coups de cœur`,
    phraseLyon(avoir.filter(f => aLyonFn(f.id)).length), `${avoir.filter(f => canal.has(f.id)).length} sur canal+`];
  // Une même année : les films datés au mois d'abord, puis ceux datés de
  // l'année seule (mois inconnu) ; à date égale, l'ordre d'ajout (le
  // tableau commence par le plus récent ajout)
  const derniers = vus.filter(f => /^\d{4}/.test(f.user.date_vue || ''))
    .sort((a, b) => String(b.user.date_vue).localeCompare(String(a.user.date_vue))).slice(0, 10);
  return [(morceaux.join(' ✦ ') + ' ✦ ').repeat(4),
    ('derniers vus ▸ ' + derniers.map(f => displayTitle(f.id, f.title)).join(' ✦ ') + ' ✦ ').repeat(3)];
}

function majHabillage() {
  const grid = document.getElementById('grid');
  const ecrire = (id, txt) => { const e = document.getElementById(id); if (e.textContent !== txt) e.textContent = txt; };
  if (state.films.length) {
    const [chiffres, derniers] = textesRubans(state.films, aLyon, canalSet);
    ecrire('ruban-chiffres', chiffres);
    ecrire('ruban-derniers', derniers);
  }
  const vue = state.view;
  const c = vue === 'person' ? null : donneesBandeau(vue, state.films, {
    categorie: state.discoverCategory,
    salles: lyon && Array.isArray(lyon.salles) ? lyon.salles.length : 10,
    tri: (document.getElementById('discover-sort').selectedOptions[0] || {}).textContent || '',
    recherche: document.getElementById('explorer-search').value.trim(),
    cartes: grid.querySelectorAll('.card').length,
    dejaLa: grid.querySelectorAll('.card.in-collection').length,
    baseReco: vue === 'reco' ? pickRecoSources().sources.length : 0,
    maintenant: new Date(), aLyon, canal: canalSet,
  });
  // Visible dès le départ (index.html), vide tant que films.json n'est pas
  // arrivé : sa place est réservée, la page ne saute pas au chargement
  const b = document.getElementById('bandeau-page');
  // Films pas arrivés : bandeau vide retiré, le message se voit sans défiler
  b.hidden = !c || !!grid.querySelector('.films-absents');
  if (c && state.films.length) {
    b.style.setProperty('--bandeau-couleur', c.couleur);
    b.style.setProperty('--bandeau-teinte', c.teinte + 'deg');
    // Autre graine, autre motif du liquide (redessiné une fois par page)
    const turb = b.querySelector('feTurbulence');
    if (turb.getAttribute('seed') !== String(c.graine)) turb.setAttribute('seed', c.graine);
    ecrire('bandeau-coords', 'lat 45.76 · long 4.83 · ch. ' + c.ch);
    const gros = document.getElementById('bandeau-gros');
    ecrire('bandeau-gros', c.gros);
    gros.dataset.t = c.gros;
    gros.classList.toggle('bandeau-mot', c.mot && c.gros.length <= 9);
    gros.classList.toggle('bandeau-mot-long', c.mot && c.gros.length > 9);
    ecrire('bandeau-sous', c.sous);
    ecrire('bandeau-auto-n', c.n);
    ecrire('bandeau-auto-l', c.l);
    ecrire('bandeau-anneau', c.anneau);
    ecrire('bandeau-e1', c.e1);
    ecrire('bandeau-e2', c.e2);
  }
  // Numéros des fiches (compteur CSS « fiche ») : à rebours dans « vus »
  // triés par date, depuis le nombre de films de la liste
  const decompte = vue === 'vu' && state.sort === TAB_SORT_DEFAULTS.vu;
  grid.classList.toggle('numeros-decompte', decompte);
  grid.style.counterReset = decompte ? 'fiche ' + (state.filtered.length + 1) : '';
}

// La grille change à chaque vue, catégorie, recherche, page ou filtre :
// l'habillage suit (le rappel ne touche ni aux enfants de la grille ni à
// ceux du bandeau : pas de boucle)
function brancherHabillage() {
  new MutationObserver(majHabillage).observe(document.getElementById('grid'), { childList: true });
  document.getElementById('explorer-search').addEventListener('input', majHabillage);
  // Un bloc sorti de l'écran s'arrête de bouger (.hors-ecran, style.css) et
  // repart juste avant d'y revenir : les stats défilaient par à-coups sur
  // téléphone, avec 26 animations sans fin, vues ou non
  if (!('IntersectionObserver' in window)) return;
  const guetteur = new IntersectionObserver(
    vus => vus.forEach(v => v.target.classList.toggle('hors-ecran', !v.isIntersecting)), { rootMargin: '100px' });
  document.querySelectorAll('.rubans-haut, #bandeau-page, #stats-page > *, .footer').forEach(b => guetteur.observe(b));
}

// ============================================================
// TON ANNÉE EN FILMS : écrans plein écran façon stories (2026-11-24)
// ============================================================
// Ouvert par le bouton du bilan de l'année. 10 écrans dessinés sur une toile
// de 300 × 640, agrandie à la taille de l'écran (annee-toile, transform) :
// ouverture, films, heures, sorties de l'année et rattrapages, mois, film de
// l'année, genres, parité, tour du monde, récapitulatif. Chaque écran dure
// ANNEE_DUREE (la barre du haut se remplit, puis l'écran suivant) ; toucher
// la droite avance, la gauche recule, glisser aussi ; flèches, Espace (pause),
// Échap (fermer) ; « précédent » ferme. Avec « réduire les animations » :
// ni animation, ni avancée automatique.
// Les données viennent de donneesAnnee (pure, testée) ; mêmes règles que le
// bilan (genreReal, genreRole, notesSelonGenreReal, countryFr, dirCountriesOf).

// Chiffres d'une année de visionnage (vus : films vus ; Y : 'AAAA' ; maintenant : Date)
function donneesAnnee(vus, Y, maintenant = new Date()) {
  const anneeVue = f => /^\d{4}/.test(f.user.date_vue || '') ? f.user.date_vue.slice(0, 4) : null;
  const fs = vus.filter(f => anneeVue(f) === Y);
  const avant = vus.filter(f => (f.user.date_vue || '').startsWith('before-') || (anneeVue(f) && anneeVue(f) < Y));
  const compte = valeurs => { const c = new Map(); valeurs.forEach(v => v && c.set(v, (c.get(v) || 0) + 1)); return [...c].sort((a, b) => b[1] - a[1]); };
  const notes = fs.filter(f => f.user.rating);
  const parNote = (a, b) => (b.user.rating - a.user.rating) || ((b.tmdb_rating || 0) - (a.tmdb_rating || 0));
  const minutes = fs.reduce((s, f) => s + (f.runtime || 0), 0);
  // Jours écoulés dans l'année (l'année en cours n'est pas finie)
  const enCours = Y === String(maintenant.getFullYear());
  const joursAnnee = enCours
    ? Math.max(1, Math.ceil((maintenant - new Date(+Y, 0, 1)) / JOUR_MS))
    : ((+Y % 4 === 0 && +Y % 100 !== 0) || +Y % 400 === 0 ? 366 : 365);
  // Sorties de l'année et rattrapages, par décennie de sortie
  const nouveautes = fs.filter(f => String(f.year) === Y);
  const rattrapages = fs.filter(f => f.year && String(f.year) !== Y);
  const decennies = new Map();
  for (const f of rattrapages) { const d = Math.floor(f.year / 10) * 10; decennies.set(d, (decennies.get(d) || 0) + 1); }
  const plusAncien = [...rattrapages].sort((a, b) => a.year - b.year)[0] || null;
  // Mois
  const mois = new Array(12).fill(0);
  for (const f of fs) if (/^\d{4}-\d{2}$/.test(f.user.date_vue)) mois[+f.user.date_vue.slice(5, 7) - 1]++;
  const moisMax = Math.max(...mois);
  const moisTop = moisMax && moisFiables(fs) ? mois.indexOf(moisMax) : -1;
  const filmDuMois = moisTop < 0 ? null
    : fs.filter(f => f.user.date_vue === `${Y}-${String(moisTop + 1).padStart(2, '0')}` && f.user.rating).sort(parNote)[0] || null;
  // Parité (mêmes règles que la section parité et le filtre)
  const pct = (k, n) => n ? Math.round(k * 100 / n) : 0;
  const reals = f => (f.director || '').split(',').map(s => s.trim()).filter(Boolean);
  const genresReal = f => (f.director_genders && f.director_genders.length) ? f.director_genders : [f.director_gender];
  const dejaReals = new Set(avant.flatMap(reals));
  const decouvertes = new Set();
  for (const f of fs) reals(f).forEach((n, i) => { if (!dejaReals.has(n) && genresReal(f)[i] === 1) decouvertes.add(n); });
  const N = notesSelonGenreReal(fs);
  // Pays : de production, et de naissance des réals ; nouveaux = jamais vus avant
  const paysDe = f => [...new Set((f.country || '').split(' · ').map(c => countryFr(c.trim())).filter(Boolean))];
  const nesDe = f => [...new Set(dirCountriesOf(f))];
  const tour = de => {
    const annee = new Set(fs.flatMap(de));
    const deja = new Set(avant.flatMap(de));
    return { n: annee.size, nouveaux: [...annee].filter(c => !deja.has(c)).sort((a, b) => a.localeCompare(b, 'fr')) };
  };
  const production = tour(paysDe);
  // Affiches du tour du monde : un film par pays, les pays nouveaux d'abord
  const affichesMonde = [];
  const paysPris = new Set();
  for (const nouveau of [true, false]) {
    for (const f of fs) {
      if (affichesMonde.length >= 5 || !f.poster) continue;
      const c = paysDe(f).find(p => !paysPris.has(p) && production.nouveaux.includes(p) === nouveau);
      if (!c || affichesMonde.some(x => x.film === f)) continue;
      paysPris.add(c);
      affichesMonde.push({ film: f, pays: c });
    }
  }
  const acteurs = compte(fs.flatMap(f => f.cast || [])).filter(([, n]) => n >= 2);
  return {
    annee: Y, enCours, films: fs.length, heures: Math.round(minutes / 60), minutes,
    tousLes: fs.length ? Math.max(1, Math.round(joursAnnee / fs.length)) : null,
    nouveautes: nouveautes.length, rattrapages: rattrapages.length,
    decennies: [...decennies].sort((a, b) => a[0] - b[0]), plusAncien,
    mois, moisTop, moisMax, filmDuMois,
    top: [...notes].sort(parNote).slice(0, 5),
    coeurs: fs.filter(f => f.user.favorite).length,
    genres: compte(fs.flatMap(f => f.genres || [])).slice(0, 5),
    femmes: pct(fs.filter(f => genreReal(f) === 'f').length, fs.length),
    premierRoleFeminin: pct(fs.filter(f => genreRole(f) === 'f').length, fs.length),
    notesReal: N, realisatricesDecouvertes: decouvertes.size,
    production, naissance: tour(nesDe), affichesMonde,
    acteur: acteurs.length ? { nom: acteurs[0][0], films: acteurs[0][1] } : null,
  };
}

let ANNEE_DUREE = 7000; // ms par écran (les tests l'abrègent)
const ANNEE_MOIS = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
let annee = null; // { d, ecrans, i, pause, retour }

// Étoile (rayons r1 et r2, n branches) pour les SVG des écrans
function anneeEtoile(cx, cy, r1, r2, n, rot = 0) {
  const pts = [];
  for (let i = 0; i < 2 * n; i++) {
    const r = i % 2 ? r2 : r1, a = Math.PI * i / n + rot;
    pts.push((cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1));
  }
  return pts.join(' ');
}
const anneeAffiche = (f, cls, style) => f && f.poster
  ? `<img class="annee-affiche ${cls || ''}" src="${safeUrl(tmdbResize(f.poster, 'w342'))}" alt="" style="${style || ''}">`
  : '';
// Nombre qui défile jusqu'à sa valeur à l'arrivée sur l'écran
const anneeNombre = (n, suffixe = '') => `<span class="annee-compte" data-compte="${n}" data-suffixe="${escapeHtml(suffixe)}">${n}${escapeHtml(suffixe)}</span>`;

// Les écrans : [couleur du texte de la tête, résumé lu par les lecteurs d'écran, HTML]
function anneeEcrans(d) {
  const Y = d.annee, e = [];
  const sortieDe = f => escapeHtml(displayTitle(f.id, f.title));

  // 1. Ouverture
  e.push(['#1a0b2e', `ton année ${Y} en films`, `
    <div class="annee-ecran" style="background:#ff5a36">
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true">
        <defs><linearGradient id="ae1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7b2ff7"/><stop offset=".55" stop-color="#c13cff"/><stop offset="1" stop-color="#39ff88"/></linearGradient>
        <linearGradient id="ae1b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#36c9ff"/><stop offset="1" stop-color="#c8ff3a"/></linearGradient></defs>
        <g class="anim-vague"><path d="M-20 120 C 60 60, 120 200, 200 110 S 320 40, 330 160" fill="none" stroke="#1a0b2e" stroke-width="26"/>
        <path d="M-20 120 C 60 60, 120 200, 200 110 S 320 40, 330 160" fill="none" stroke="#39ff88" stroke-width="5"/></g>
        <rect class="anim-glisse" x="232" y="170" width="90" height="300" fill="url(#ae1b)"/>
        <polygon class="anim-tourne" style="transform-origin:140px 300px" points="${anneeEtoile(140, 300, 150, 62, 14, .2)}" fill="url(#ae1)"/>
        <circle cx="250" cy="560" r="70" fill="#1a0b2e"/><circle class="anim-pulse" style="transform-origin:250px 560px" cx="250" cy="560" r="52" fill="none" stroke="#39ff88" stroke-width="6"/>
        <path d="M10 640 l18-60 l26 42 l22-70 l26 70 l26-42 l18 60z" fill="none" stroke="#39ff88" stroke-width="9" stroke-linejoin="round"/>
      </svg>
      <div class="annee-bloc anim-monte" style="top:250px;left:24px">
        <div class="annee-enorme annee-noir">${Y}</div>
        <div class="annee-titre annee-noir annee-surligne">ton année<br>en films</div>
      </div>
      <div class="annee-logo anim-monte" style="bottom:118px;color:#1a0b2e;--d:.5s">*films</div>
    </div>`]);

  // 2. Films vus, en bandes qui glissent
  const bandes = [['#ff8a1f', '#1a0b2e'], ['#39e07a', '#1a0b2e'], ['#ff7ad9', '#1a0b2e'], ['#ff8a1f', '#1a0b2e'],
    ['#f6ff3a', '#1a0b2e'], ['#7b2ff7', '#f6ff3a'], ['#39e07a', '#1a0b2e'], ['#ff7ad9', '#1a0b2e'], ['#1a0b2e', '#ff8a1f']];
  const motFilms = `${d.films}&nbsp;film${d.films > 1 ? 's' : ''}`;
  e.push(['#fff', `${d.films} films vus en ${Y}`, `
    <div class="annee-ecran" style="background:#1a0b2e">
      <div class="annee-bandes" aria-hidden="true">${bandes.map(([b, c], i) =>
        `<div style="background:${b};color:${c}"><span class="${i % 2 ? 'anim-droite' : 'anim-gauche'}">${(motFilms + ' ').repeat(4)}</span></div>`).join('')}</div>
      <div class="annee-etiquette anim-monte" style="bottom:46px;--d:.4s">${anneeNombre(d.films)} film${d.films > 1 ? 's' : ''} vus en ${Y}<br>
        <small>${d.tousLes === 1 ? 'un par jour' : `un tous les ${d.tousLes} jours`}${d.enCours ? ' depuis janvier' : ''}</small></div>
    </div>`]);

  // 3. Heures
  const j = Math.floor(d.minutes / 1440), h = Math.round((d.minutes % 1440) / 60);
  e.push(['#1a0b2e', `${d.heures} heures devant l'écran`, `
    <div class="annee-ecran" style="background:#c8ff3a">
      <div class="annee-pellicule" style="left:0"></div><div class="annee-pellicule" style="right:0"></div>
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true"><g class="anim-monte" style="--d:.2s">
        <circle cx="150" cy="560" r="120" fill="#7b2ff7"/><circle class="anim-pulse" style="transform-origin:150px 560px" cx="150" cy="560" r="80" fill="#ff5a36"/><circle cx="150" cy="560" r="40" fill="#1a0b2e"/></g></svg>
      <div class="annee-bloc" style="top:150px;left:30px;right:30px;text-align:center">
        <div class="annee-petit annee-noir anim-monte">tu as passé</div>
        <div class="annee-enorme annee-noir anim-monte" style="font-size:118px;--d:.15s">${anneeNombre(d.heures)}</div>
        <div class="annee-titre annee-noir anim-monte" style="--d:.3s">heures<br>devant l'écran</div>
        ${j ? `<div class="annee-pilule anim-monte" style="--d:.6s">soit ${j} jour${j > 1 ? 's' : ''}${h ? ` et ${h} heure${h > 1 ? 's' : ''}` : ''}<br>sans t'arrêter</div>` : ''}
      </div>
    </div>`]);

  // 4. Sorties de l'année et rattrapages
  if (d.nouveautes + d.rattrapages) {
    const maxDec = Math.max(1, ...d.decennies.map(([, n]) => n));
    const barres = d.decennies.map(([dec, n], i) => `
      <div class="annee-dec"><span class="annee-dec-n">${n}</span>
        <i class="anim-pousse" style="height:${Math.round(n / maxDec * 70) + 4}px;--d:${(.5 + i * .08).toFixed(2)}s"></i>
        <span class="annee-dec-nom">${String(dec).slice(2)}</span></div>`).join('');
    const pa = d.plusAncien;
    e.push(['#1a0b2e', `${d.nouveautes} films sortis en ${Y}, ${d.rattrapages} rattrapages`, `
      <div class="annee-ecran" style="background:#7b2ff7">
        <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true"><polygon class="anim-glisse" points="0,0 300,0 300,250 0,330" fill="#c8ff3a"/></svg>
        <div class="annee-bloc" style="top:70px;left:24px;right:24px">
          <div class="annee-enorme annee-noir anim-monte" style="font-size:96px">${anneeNombre(d.nouveautes)}</div>
          <div class="annee-titre annee-noir anim-monte" style="font-size:26px;--d:.15s">sortis en ${Y}</div>
          <div class="annee-petit annee-noir anim-monte" style="--d:.3s">tout frais, vus l'année de leur sortie</div>
        </div>
        <div class="annee-bloc" style="top:345px;left:24px;right:24px;color:#f6ff3a">
          <div class="annee-titre anim-monte" style="font-size:26px;--d:.4s">${anneeNombre(d.rattrapages)} rattrapage${d.rattrapages > 1 ? 's' : ''}</div>
          <div class="annee-decennies">${barres}</div>
          ${pa ? `<div class="annee-petit anim-monte" style="color:#fff;margin-top:12px;--d:.9s;padding-right:${pa.poster ? 80 : 0}px">le plus ancien :<br><b>${sortieDe(pa)}</b>, ${escapeHtml(pa.year)}</div>` : ''}
        </div>
        ${pa ? anneeAffiche(pa, 'anim-tombe', 'right:22px;bottom:34px;width:70px;--r:8deg;--d:1s') : ''}
      </div>`]);
  }

  // 5. Cadran des mois
  if (d.moisTop >= 0) {
    let cadran = '';
    ANNEE_MOIS.forEach((m, i) => {
      const a = -Math.PI / 2 + 2 * Math.PI * i / 12;
      const x = 150 + 92 * Math.cos(a), y = 330 + 92 * Math.sin(a), rot = a * 180 / Math.PI + 90;
      const b = a + Math.PI / 12;
      cadran += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" transform="rotate(${rot.toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" text-anchor="middle" dominant-baseline="middle"${i === d.moisTop ? ' class="annee-mois-top"' : ''}>${m}</text>`
        + `<line x1="${(150 + 108 * Math.cos(b)).toFixed(1)}" y1="${(330 + 108 * Math.sin(b)).toFixed(1)}" x2="${(150 + 76 * Math.cos(b)).toFixed(1)}" y2="${(330 + 76 * Math.sin(b)).toFixed(1)}" stroke="#1a0b2e" stroke-width="1.5"/>`;
    });
    const nomMois = MOIS_FR[d.moisTop];
    e.push(['#1a0b2e', `ton mois le plus chargé : ${nomMois}, ${d.moisMax} films`, `
      <div class="annee-ecran" style="background:#b8b2ff">
        <div class="annee-bloc anim-monte" style="top:78px;left:0;right:0;text-align:center"><div class="annee-titre annee-noir" style="font-size:30px">#1 ${nomMois}</div></div>
        <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true">
          <defs><radialGradient id="ae5"><stop offset=".45" stop-color="#ff3d6e"/><stop offset=".75" stop-color="#ff8a1f"/><stop offset="1" stop-color="#f6ff3a"/></radialGradient></defs>
          <path class="anim-respire" style="transform-origin:150px 330px" d="M150 180 C 230 170, 290 230, 280 300 C 300 370, 260 460, 180 470 C 110 495, 30 450, 25 370 C 5 290, 60 190, 150 180z" fill="url(#ae5)"/>
          <rect x="-10" y="250" width="40" height="170" fill="#f6ff3a"/><path d="M-10 270 q20 15 0 30 q20 15 0 30 q20 15 0 30" stroke="#7b2ff7" stroke-width="5" fill="none"/>
          <circle cx="150" cy="330" r="112" fill="#b8b2ff"/>
          <g class="anim-cadran annee-cadran" style="transform-origin:150px 330px">${cadran}</g>
          <circle cx="258" cy="215" r="10" fill="#f6ff3a" stroke="#1a0b2e" stroke-width="2"/>
        </svg>
        ${anneeAffiche(d.filmDuMois, 'anim-tombe', 'left:108px;top:272px;width:84px;--r:-4deg;--d:.6s')}
        <div class="annee-bloc anim-monte" style="top:500px;left:16px;right:16px;text-align:center;--d:.8s">
          <div class="annee-petit annee-noir">ton mois le plus chargé</div>
          <div class="annee-titre annee-noir" style="font-size:28px">${anneeNombre(d.moisMax)} films</div>
          ${d.filmDuMois ? `<div class="annee-petit annee-noir" style="font-size:11px;opacity:.85">le meilleur : <i>${sortieDe(d.filmDuMois)}</i></div>` : ''}
        </div>
      </div>`]);
  }

  // 6. Film de l'année
  const top = d.top[0];
  if (top) {
    e.push(['#fff', `ton film de l'année : ${displayTitle(top.id, top.title)}`, `
      <div class="annee-ecran" style="background:#120a1f">
        <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true">
          <circle cx="150" cy="270" r="140" fill="#7b2ff7"/>
          <polygon class="anim-tourne" style="transform-origin:150px 270px" points="${anneeEtoile(150, 270, 150, 104, 22)}" fill="#f6ff3a"/>
          <polygon class="anim-tourne-inverse" style="transform-origin:150px 270px" points="${anneeEtoile(150, 270, 128, 96, 22, .14)}" fill="#ff8a1f"/>
        </svg>
        ${anneeAffiche(top, 'anim-zoom', 'left:85px;top:172px;width:130px;--d:.3s')}
        <div class="annee-bloc anim-monte" style="top:448px;left:22px;right:22px;text-align:center;color:#fff;--d:.6s">
          <div class="annee-petit" style="color:#f6ff3a">ton film de l'année</div>
          <div class="annee-titre" style="font-size:30px;line-height:1">${sortieDe(top)}</div>
          ${top.director ? `<div class="annee-petit" style="margin-top:8px">${escapeHtml(top.director)}</div>` : ''}
          ${top.user.favorite ? `<div class="annee-coeur">♥ ${d.coeurs === 1 ? `ton seul coup de cœur de ${Y}` : `un de tes ${d.coeurs} coups de cœur`}</div>` : ''}
        </div>
      </div>`]);
  }

  // 7. Genres en couches
  if (d.genres.length) {
    const degrades = ['#ff3d6e,#ff8a1f', '#39e07a,#c8ff3a', '#36c9ff,#7b2ff7', '#c13cff,#ff7ad9', '#f6ff3a,#ff8a1f'];
    const max = d.genres[0][1];
    const couches = d.genres.map(([g, n], i) => `<div class="annee-couche anim-couche" style="background:linear-gradient(90deg,${degrades[i]});height:${Math.round(26 + 40 * n / max)}px;--d:${(.25 + i * .15).toFixed(2)}s"><b>${escapeHtml(g)}</b><span>${n}</span></div>`).join('');
    e.push(['#fff', `tes genres : ${d.genres.map(([g, n]) => g + ' ' + n).join(', ')}`, `
      <div class="annee-ecran" style="background:#6a1fd1">
        <div class="annee-bloc anim-monte" style="top:78px;left:0;right:0;text-align:center;color:#fff">
          <div class="annee-titre" style="font-size:26px">tes genres,<br>en couches</div>
          <div class="annee-petit" style="color:#f6ff3a">bien garni</div>
        </div>
        <div class="annee-pile">
          <div class="annee-pain annee-pain-haut anim-couche" style="--d:${(.25 + d.genres.length * .15).toFixed(2)}s"><i></i><i></i><i></i><i></i><i></i></div>
          ${couches}
          <div class="annee-pain annee-pain-bas anim-couche" style="--d:.1s"></div>
        </div>
      </div>`]);
  }

  // 8. Parité
  const circ = 2 * Math.PI * 80;
  const N = d.notesReal;
  const notesTxt = N.femmes.n >= 3 && N.hommes.n >= 3
    ? `<div class="annee-carte-p anim-monte" style="--d:1.3s"><b>ta note</b><span><em class="vert">${virgule(N.femmes.note)}</em> réalisatrices · <em class="violet">${virgule(N.hommes.note)}</em> réalisateurs</span></div>` : '';
  e.push(['#fff', `${d.femmes} % de tes films réalisés par des femmes`, `
    <div class="annee-ecran" style="background:#120a1f">
      <div class="annee-bloc anim-monte" style="top:74px;left:20px;right:20px;color:#fff;text-align:center"><div class="annee-titre" style="font-size:24px">côté parité</div></div>
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true">
        <polygon class="anim-tourne" style="transform-origin:150px 245px" points="${anneeEtoile(150, 245, 126, 108, 30)}" fill="#1f1235"/>
        <circle cx="150" cy="245" r="80" fill="none" stroke="#7b2ff7" stroke-width="26"/>
        <circle class="anim-anneau" cx="150" cy="245" r="80" fill="none" stroke="#39e07a" stroke-width="26" stroke-linecap="butt"
          transform="rotate(-90 150 245)" stroke-dasharray="${circ.toFixed(1)}" style="--plein:${circ.toFixed(1)};--fin:${(circ * (1 - d.femmes / 100)).toFixed(1)}"/>
      </svg>
      <div class="annee-bloc" style="top:${d.femmes === 100 ? 226 : 220}px;left:0;right:0;text-align:center">
        <div class="annee-enorme" style="font-size:${d.femmes === 100 ? 34 : 44}px;color:#39e07a">${anneeNombre(d.femmes, '%')}</div>
      </div>
      <div class="annee-bloc anim-monte" style="top:372px;left:20px;right:20px;text-align:center;color:#fff;--d:.9s">
        <div class="annee-petit">de tes films réalisés par <span class="vert">une femme</span></div>
      </div>
      <div class="annee-cartes-p">
        <div class="annee-carte-p anim-monte" style="--d:1.1s"><b>premier rôle féminin</b><span><em class="vert">${d.premierRoleFeminin} %</em> de tes films</span></div>
        ${notesTxt}
        ${d.realisatricesDecouvertes ? `<div class="annee-carte-p anim-monte" style="--d:1.5s"><b>découvertes</b><span><em class="vert">${d.realisatricesDecouvertes}</em> réalisatrice${d.realisatricesDecouvertes > 1 ? 's' : ''} vue${d.realisatricesDecouvertes > 1 ? 's' : ''} pour la première fois</span></div>` : ''}
      </div>
    </div>`]);

  // 9. Tour du monde
  if (d.production.n) {
    const places = [[18, 150, -10], [208, 160, 8], [208, 380, -7], [20, 385, 9], [116, 432, -3]];
    const affiches = d.affichesMonde.map((x, i) => anneeAffiche(x.film, 'annee-affiche-mini anim-tombe',
      `left:${places[i][0]}px;top:${places[i][1]}px;--r:${places[i][2]}deg;--d:${(.5 + i * .18).toFixed(2)}s`)).join('');
    const nouv = d.production.nouveaux;
    e.push(['#1a0b2e', `ton cinéma t'a emmené dans ${d.production.n} pays`, `
      <div class="annee-ecran" style="background:#ff5a36">
        <div class="annee-bloc anim-monte" style="top:74px;left:20px;right:20px;color:#1a0b2e"><div class="annee-titre" style="font-size:25px;line-height:1.05">ton cinéma t'a emmené dans</div></div>
        <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true">
          <circle cx="150" cy="330" r="112" fill="#1fd1a5"/>
          <g fill="none" stroke="#0b6b55" stroke-width="2"><ellipse class="anim-meridien" style="transform-origin:150px 330px" cx="150" cy="330" rx="45" ry="112"/>
            <ellipse class="anim-meridien" style="transform-origin:150px 330px;animation-delay:-2s" cx="150" cy="330" rx="90" ry="112"/>
            <line x1="38" y1="330" x2="262" y2="330"/><path d="M48 280 Q150 300 252 280 M48 380 Q150 360 252 380"/></g>
          <path d="M300 200 C 240 230, 300 290, 250 320" stroke="#1a0b2e" stroke-width="14" fill="none"/><path d="M300 200 C 240 230, 300 290, 250 320" stroke="#f6ff3a" stroke-width="4" fill="none"/>
        </svg>
        <div class="annee-bloc" style="top:296px;left:0;right:0;text-align:center"><div class="annee-enorme annee-noir" style="font-size:64px">${anneeNombre(d.production.n)}</div></div>
        ${affiches}
        <div class="annee-bloc anim-monte" style="top:560px;left:20px;right:20px;color:#1a0b2e;--d:1.2s">
          <div class="annee-petit" style="font-weight:700">pays de production${nouv.length ? `, dont ${nouv.length} nouveau${nouv.length > 1 ? 'x' : ''} pour toi` : ''}</div>
          ${nouv.length ? `<div class="annee-petit" style="font-size:11px">${nouv.slice(0, 6).map(escapeHtml).join(' · ')}${nouv.length > 6 ? ' …' : ''}</div>` : ''}
          ${d.naissance.n ? `<div class="annee-petit" style="font-size:11px">et des réals nés dans ${d.naissance.n} pays</div>` : ''}
        </div>
      </div>`]);
  }

  // 10. Récapitulatif
  e.push(['#fff', `récapitulatif de ${Y}`, `
    <div class="annee-ecran" style="background:#120a1f">
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true"><circle cx="150" cy="150" r="92" fill="#7b2ff7"/>
        <polygon class="anim-tourne" style="transform-origin:150px 150px" points="${anneeEtoile(150, 150, 96, 70, 16)}" fill="#f6ff3a"/>
        <polygon class="anim-tourne-inverse" style="transform-origin:150px 150px" points="${anneeEtoile(150, 150, 84, 64, 16, .2)}" fill="#ff8a1f"/></svg>
      ${anneeAffiche(top, 'anim-zoom', 'left:110px;top:92px;width:80px')}
      <div class="annee-recap anim-monte" style="--d:.3s">
        <div><h4>top films</h4>${d.top.map((f, k) => `<p><b>${k + 1}</b> ${sortieDe(f)} <em>${f.user.favorite ? '♥' : '★' + f.user.rating}</em></p>`).join('')}</div>
        <div><h4>top genres</h4>${d.genres.map(([g], k) => `<p><b>${k + 1}</b> ${escapeHtml(g)}</p>`).join('')}</div>
        <div><h4>films</h4><p class="annee-gros">${d.films}</p></div>
        <div><h4>heures</h4><p class="annee-gros">${d.heures}</p></div>
        <div><h4>pays</h4><p class="annee-gros">${d.production.n}</p></div>
        ${d.acteur ? `<div><h4>le plus vu à l'écran</h4><p style="font-size:13px;font-weight:700">${escapeHtml(d.acteur.nom)}<br><small>${d.acteur.films} films</small></p></div>` : ''}
      </div>
      <div class="annee-fin">
        <button class="annee-fin-btn" data-annee-action="revoir">↺ revoir</button>
        <button class="annee-fin-btn" data-annee-action="fermer">le bilan détaillé</button>
      </div>
      <div class="annee-logo" style="bottom:16px;color:#fff;font-size:13px">*films · ${Y}</div>
    </div>`]);
  return e;
}

// Toile à la taille de l'écran (300 × 640 agrandie, sans dépasser)
function anneeEchelle() {
  const cadre = document.getElementById('annee-cadre');
  if (!cadre) return;
  const s = Math.min(window.innerWidth / 300, window.innerHeight / 640, 1.5);
  cadre.style.width = Math.floor(300 * s) + 'px';
  cadre.style.height = Math.floor(640 * s) + 'px';
  document.getElementById('annee-toile').style.transform = `scale(${s})`;
}

const anneeMouvementReduit = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function anneeMontrer(i) {
  if (!annee) return;
  annee.i = Math.max(0, Math.min(annee.ecrans.length - 1, i));
  const [tete, resume, html] = annee.ecrans[annee.i];
  const scene = document.getElementById('annee-scene');
  scene.innerHTML = html;
  document.getElementById('annee-tete').style.color = tete;
  document.getElementById('annee-barres').style.color = tete;
  document.getElementById('annee-annonce').textContent = `écran ${annee.i + 1} sur ${annee.ecrans.length} : ${resume}`;
  const derniere = annee.i === annee.ecrans.length - 1;
  document.getElementById('annee-barres').innerHTML = annee.ecrans.map((_, k) =>
    `<i class="${k < annee.i ? 'vu' : k === annee.i ? 'en-cours' : ''}"><span${k === annee.i && !derniere && !anneeMouvementReduit() ? ` style="animation-duration:${ANNEE_DUREE}ms"` : ''}></span></i>`).join('');
  // Nombres qui défilent
  const reduit = anneeMouvementReduit();
  scene.querySelectorAll('.annee-compte').forEach(el => {
    const fin = +el.dataset.compte, suffixe = el.dataset.suffixe || '';
    if (reduit || !fin) return;
    const debut = performance.now(), duree = 1200;
    const pas = t => {
      if (!el.isConnected) return;
      const k = Math.min(1, (t - debut) / duree);
      el.textContent = Math.round(fin * (1 - Math.pow(1 - k, 3))) + suffixe;
      if (k < 1) requestAnimationFrame(pas);
    };
    el.textContent = '0' + suffixe;
    requestAnimationFrame(pas);
  });
  // L'écran est en place : ses animations démarrent
  requestAnimationFrame(() => scene.firstElementChild && scene.firstElementChild.classList.add('actif'));
}

function anneeSuivant() { if (annee && annee.i < annee.ecrans.length - 1) anneeMontrer(annee.i + 1); }
function anneePrecedent() { if (annee) anneeMontrer(annee.i - 1); }
function anneePause(forcer) {
  if (!annee) return;
  annee.pause = forcer == null ? !annee.pause : forcer;
  document.getElementById('annee').classList.toggle('pause', annee.pause);
  const b = document.getElementById('annee-pause');
  b.textContent = annee.pause ? '▶' : '❚❚';
  b.setAttribute('aria-label', annee.pause ? 'reprendre' : 'mettre en pause');
}

function ouvrirAnnee(Y) {
  const bd = document.getElementById('annee-backdrop');
  if (!bd || bd.classList.contains('open')) return;
  const d = donneesAnnee(state.films.filter(f => f.user?.statut === 'vu'), Y || yearReviewYear);
  if (!d.films) return;
  annee = { d, ecrans: anneeEcrans(d), i: 0, pause: false, retour: document.activeElement };
  bd.classList.add('open');
  document.body.style.overflow = 'hidden';
  anneeEchelle();
  anneePause(false);
  anneeMontrer(0);
  document.getElementById('annee-suiv').focus({ preventScroll: true });
  navLater('open');
}
function fermerAnnee() {
  const bd = document.getElementById('annee-backdrop');
  if (!bd || !bd.classList.contains('open')) return;
  bd.classList.remove('open');
  majFenetres();
  document.getElementById('annee-scene').innerHTML = '';
  document.body.style.overflow = '';
  const retour = annee && annee.retour;
  annee = null;
  if (retour && document.contains(retour)) retour.focus({ preventScroll: true });
  navLater('close');
}

function brancherAnnee() {
  document.getElementById('annee-suiv').addEventListener('click', anneeSuivant);
  document.getElementById('annee-prec').addEventListener('click', anneePrecedent);
  document.getElementById('annee-fermer').addEventListener('click', fermerAnnee);
  document.getElementById('annee-pause').addEventListener('click', () => anneePause());
  // Barre du haut remplie : écran suivant (sauf en pause, qui fige la barre)
  document.getElementById('annee-barres').addEventListener('animationend', e => {
    // (« réduire les animations » : la barre est remplie d'un coup, sans avancer)
    if (!anneeMouvementReduit() && e.target.parentElement && e.target.parentElement.classList.contains('en-cours')) anneeSuivant();
  });
  document.getElementById('annee-scene').addEventListener('click', e => {
    const b = e.target.closest('[data-annee-action]');
    if (!b) return;
    if (b.dataset.anneeAction === 'revoir') anneeMontrer(0);
    else fermerAnnee();
  });
  // Glisser (téléphone) : vers la gauche, suivant ; vers la droite, précédent
  let x0 = null;
  const cadre = document.getElementById('annee-cadre');
  cadre.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  cadre.addEventListener('touchend', e => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) < 50) return;
    e.preventDefault(); // pas de clic sur une zone après un glissé
    if (dx < 0) anneeSuivant(); else anneePrecedent();
  });
  document.addEventListener('keydown', e => {
    if (!annee) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); anneeSuivant(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); anneePrecedent(); }
    else if (e.key === ' ') { e.preventDefault(); anneePause(); }
  });
  window.addEventListener('resize', () => { if (annee) anneeEchelle(); });
}

// ============================================================
// BOOT
// ============================================================
loadAdminCreds();
wireEvents();
brancherAnnee();
brancherHabillage();
window.addEventListener('beforeunload', e => { if (envoisEnCours > 0) e.preventDefault(); });
suivreEtats();
navInit();
purgeTmdbMemories();
loadFilms();
// Programme de Lyon, catalogue Canal+ :
// une fois arrivés, repeindre les pastilles de la vue courante
chargerLyon().then(() => { if (lyon) repeindreVueCourante(); });
canalPret = ensureCanalFR();
canalPret.then(() => { if (canalSet.size) repeindreVueCourante(); });

// Admin no longer auto-activates: user enters their code each session via the lock button.
// If localStorage has an encrypted PAT, the lock click will show the "unlock with code" view.
