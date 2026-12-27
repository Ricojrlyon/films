// Stats : note moyenne selon le genre des réals (section « genre · parité »)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chargerApp } from './charger.mjs';

const film = (rating, genres) => ({ user: { statut: 'vu', rating }, director_genders: genres, director_gender: genres[0] });

test('P1 : note moyenne des films de réalisatrices et de réalisateurs', () => {
  const { ctx } = chargerApp();
  const vus = [
    film(5, [1]),        // réalisatrice : 9,5/10
    film(3, [1, 2]),     // co-réalisation avec une femme : côté réalisatrices, 6/10
    film(4, [2]),        // réalisateur : 8/10
    film(2, [2, 2]),     // deux réalisateurs : 4/10
    film(6, [2, 0]),     // un homme et un genre inconnu : écarté
    film(6, [0]),        // genre inconnu : écarté
    film(null, [1]),     // pas noté : écarté
  ];
  const n = ctx.notesSelonGenreReal(vus);
  assert.equal(n.femmes.n, 2);
  assert.equal(n.femmes.note, 7.75);
  assert.equal(n.hommes.n, 2);
  assert.equal(n.hommes.note, 6);
});

test('P1 : sans film d\'un côté, pas de moyenne', () => {
  const { ctx } = chargerApp();
  const n = ctx.notesSelonGenreReal([film(4, [2])]);
  assert.equal(n.femmes.n, 0);
  assert.equal(n.femmes.note, null);
});

test('P2 : répartition des notes de chaque côté (1★ … 5★, ❤)', () => {
  const { ctx } = chargerApp();
  const n = ctx.notesSelonGenreReal([film(5, [1]), film(5, [1, 2]), film(6, [1]), film(1, [2]), film(6, [2]), film(6, [2])]);
  assert.deepEqual([...n.femmes.repartition], [0, 0, 0, 0, 2, 1]);
  assert.deepEqual([...n.hommes.repartition], [1, 0, 0, 0, 0, 2]);
});

// « ton année en films » : chiffres d'une année de visionnage
const vu = (o) => ({ user: { statut: 'vu', rating: o.note || null, favorite: o.note === 6, date_vue: o.date },
  title: o.titre, year: o.annee, runtime: o.duree || 0, genres: o.genres || [], country: o.pays || '',
  director: o.real || '', director_genders: o.genres_real || [], cast: o.cast || [], cast_genders: o.cast_genders || [],
  director_countries: o.nes || [], tmdb_rating: o.tmdb || 0, poster: o.affiche || null, id: 'movie-' + o.titre });

test('A1 : ton année en films, les chiffres de l\'année', () => {
  const { ctx } = chargerApp();
  const vus = [
    vu({ titre: 'Ancien', date: '2025-03', annee: 1990, pays: 'France', real: 'R1', genres_real: [2], nes: ['France'] }),
    vu({ titre: 'A', date: '2026-01', annee: 2026, note: 6, duree: 120, genres: ['Drame'], pays: 'France · Japan', real: 'Elle', genres_real: [1], cast: ['X'], cast_genders: [1], nes: ['Japan'], affiche: 'a.jpg' }),
    vu({ titre: 'B', date: '2026-01', annee: 1978, note: 2, duree: 90, genres: ['Drame', 'Comédie'], pays: 'France', real: 'R1', genres_real: [2], cast: ['X'], cast_genders: [2], nes: ['France'] }),
    vu({ titre: 'C', date: '2026-02', annee: 2021, note: 4, duree: 100, genres: ['Comédie'], pays: 'Nepal', real: 'Lui', genres_real: [2], nes: [''] }),
    vu({ titre: 'D', date: '2026', annee: 2026, note: 3, duree: 0, genres: ['Drame'] }),
  ];
  const d = ctx.donneesAnnee(vus, '2026', new Date(2026, 1, 28));
  assert.equal(d.films, 4);
  assert.equal(d.minutes, 310);
  assert.equal(d.heures, 5);
  assert.equal(d.tousLes, 15);            // 58 jours (au 28 février) / 4 films
  assert.equal(d.nouveautes, 2);
  assert.equal(d.rattrapages, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(d.decennies)), [[1970, 1], [2020, 1]]);
  assert.equal(d.plusAncien.title, 'B');
  assert.deepEqual([...d.mois.slice(0, 3)], [2, 1, 0]);
  assert.equal(d.moisTop, 0);
  assert.equal(d.filmDuMois.title, 'A');
  assert.deepEqual([...d.top.map(f => f.title)], ['A', 'C', 'D', 'B']);
  assert.equal(d.coeurs, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(d.genres)), [['Drame', 3], ['Comédie', 2]]);
  assert.equal(d.femmes, 25);
  assert.equal(d.premierRoleFeminin, 25);
  assert.equal(d.realisatricesDecouvertes, 1);
  assert.equal(d.production.n, 3);
  assert.deepEqual([...d.production.nouveaux], ['Japon', 'Népal']);
  assert.equal(d.naissance.n, 2);
  assert.deepEqual([...d.affichesMonde.map(x => x.film.title)], ['A']);
  assert.deepEqual(JSON.parse(JSON.stringify(d.acteurs)), [['X', 2]]);
  assert.equal(d.realsDecouverts, 2);
});

test('A1 : une année passée compte ses 365 jours', () => {
  const { ctx } = chargerApp();
  const d = ctx.donneesAnnee([vu({ titre: 'A', date: '2025-05', annee: 2025 })], '2025', new Date(2026, 10, 24));
  assert.equal(d.enCours, false);
  assert.equal(d.tousLes, 365);
});

test('S1 : une coproduction compte pour chacun de ses pays', () => {
  const { ctx, app } = chargerApp();
  const vus = [
    { country: 'France · Belgium' }, { country: 'France' }, { country: 'United States of America · USA' }, { country: '' }, {},
  ];
  const r = ctx.comptePays(vus, app.paysDeProduction);
  assert.equal(r.n, 3); // films dont on connaît un pays
  assert.deepEqual(JSON.parse(JSON.stringify(r.pays)), [['France', 2], ['Belgique', 1], ['États-Unis', 1]]);
  // Deux réals nés dans le même pays : un film, pas deux
  const nes = ctx.comptePays([{ director_countries: ['France', 'France'] }, { director_countries: ['Japan', 'France'] }], app.paysDeNaissance);
  assert.deepEqual(JSON.parse(JSON.stringify(nes.pays)), [['France', 2], ['Japon', 1]]);
});

test('S2 : mois fiables si la moitié des films au moins ont le leur', () => {
  const { ctx } = chargerApp();
  const f = date_vue => ({ user: { date_vue } });
  assert.equal(ctx.moisFiables([f('2022'), f('2022'), f('2022-11')]), false);
  assert.equal(ctx.moisFiables([f('2022'), f('2022-11')]), true);
  assert.equal(ctx.moisFiables([f('2025-01'), f('2025-02')]), true);
});

test('S3 : écart entre les notes calculé sur les vraies moyennes', () => {
  const { ctx } = chargerApp();
  // 6,9 et 7,0 à l'écran, mais 0,01 point d'écart
  assert.equal(ctx.texteEcartNotes(6.943, 6.953), 'presque la même note : 0,01 point d\'écart');
  assert.equal(ctx.texteEcartNotes(6.941, 6.943), 'même note moyenne');
  assert.equal(ctx.texteEcartNotes(7, 7), 'même note moyenne');
  assert.equal(ctx.texteEcartNotes(7.42, 7.1), '0,3 point de plus pour les réalisatrices');
  assert.equal(ctx.texteEcartNotes(5, 7.5), '2,5 points de plus pour les réalisateurs');
});

// ---- Une seule version de chaque chose (mois, barres, chiffres d'une année)
const lire = (env, nom) => fs.readFileSync(process.env[env] || new URL('../' + nom, import.meta.url), 'utf8');

test('M7.3 : les mois ne sont écrits que deux fois (entiers, abrégés)', () => {
  const listes = lire('FILMS_APP_JS', 'app.js').match(/\[\s*'jan[^\]]*'d[ée]c[^\]]*\]/gi) || [];
  assert.equal(listes.length, 2, listes.join('\n'));
  assert.doesNotMatch(lire('FILMS_INDEX_HTML', 'index.html'), /février/i);
});

test('M7.3 : mois abrégés partout pareil, et date de la fiche inchangée', () => {
  const { ctx } = chargerApp();
  assert.deepEqual(['2023-01', '2024-04', '2025-09'].map(m => ctx.prettyMonth(m)), ['janv. 2023', 'avr. 2024', 'sept. 2025']);
  assert.deepEqual(['2025-03', '2024-08', '2026-12'].map(m => ctx.formatDateLabel(m)), ['Mars 2025', 'Août 2024', 'Décembre 2026']);
});

test('M7.3 : une ligne de graphe en barres n\'est dessinée qu\'à un endroit', () => {
  assert.equal(lire('FILMS_APP_JS', 'app.js').match(/class="bar-track"/g).length, 1);
});

test('M7.3 : le bilan et « ton année en films » donnent le même mois à égalité', () => {
  const { ctx, app } = chargerApp();
  const vus = ['2025-05', '2025-05', '2025-02', '2025-02'].map((date, i) => vu({ titre: 'F' + i, date, annee: 2025, note: 3 }));
  app.state.films = vus;
  const cases = {};
  ctx.document = { getElementById: id => (cases[id] ||= { innerHTML: '', dataset: {}, querySelectorAll: () => [], addEventListener() {} }),
    createElement: () => ({}), head: { appendChild() {} } };
  ctx.renderYearReview();
  const d = ctx.donneesAnnee(vus, '2025');
  assert.equal(d.moisTop, 1);
  assert.match(cases['year-review'].innerHTML, /mois le plus chargé<\/span><span class="yr-fact-value">février · 2 films/);
});

// ---- Les écrans de « ton année en films » (annee.js)
const ECRANS = ['ouverture', 'films', 'heures', 'temps', 'salle', 'mois', 'tableau', 'genres', 'parite', 'monde', 'verdict', 'film', 'carte', 'recap'];
const ecransDe = (ctx, films, Y) => {
  const d = ctx.donneesAnnee(films, Y);
  return ctx.anneeEcrans(d, ctx.donneesStories(d, ctx.donneesAnnee(films, String(Y - 1))));
};

test('A2 : les 14 stories, dans l\'ordre, pour chaque année de la collection', () => {
  const { ctx, app } = chargerApp();
  const films = JSON.parse(fs.readFileSync(new URL('../films.json', import.meta.url), 'utf8')).films;
  app.state.films = films;
  const vus = films.filter(f => f.user?.statut === 'vu');
  const annees = [...new Set(vus.map(f => (f.user.date_vue || '').slice(0, 4)).filter(y => /^\d{4}$/.test(y)))];
  assert.ok(annees.length >= 5);
  for (const Y of annees) {
    const d = ctx.donneesAnnee(vus, Y), ecrans = ecransDe(ctx, vus, Y), ids = [...ecrans.map(e => e.id)];
    assert.deepEqual(ids, ECRANS.filter(i => ids.includes(i)), Y);
    // Sans mois fiables, ni roue des mois ni tableau du meilleur de chaque mois
    if (ctx.moisFiables(d.liste)) assert.deepEqual(ids, ECRANS, Y);
    else assert.ok(!ids.includes('mois') && !ids.includes('tableau'), Y);
    for (const e of ecrans) assert.doesNotMatch(e.html + e.resume, /undefined|NaN|null|\[object/, `${Y}, ${e.id}`);
  }
});

test('A2 : le nombre de films est aussi écrit en chiffres sous le nombre en affiches', () => {
  const { ctx, app } = chargerApp();
  for (const n of [3, 42, 107]) {
    const vus = Array.from({ length: n }, (_, i) => vu({ titre: 'F' + i, date: '2025-0' + (1 + i % 9), annee: 2025, note: 3, affiche: 'https://image.tmdb.org/t/p/w500/a.jpg' }));
    app.state.films = vus;
    const html = ecransDe(ctx, vus, '2025').find(e => e.id === 'films').html;
    const ligne = html.slice(html.indexOf('films-ligne')).replace(/<[^>]*>/g, ' ');
    assert.match(ligne, new RegExp(`\\b${n}\\b`));
  }
});

test('A2 : tous les pays de la collection et des listes du site ont leur place sur le globe', () => {
  const { ctx, app } = chargerApp();
  const films = JSON.parse(fs.readFileSync(new URL('../films.json', import.meta.url), 'utf8')).films;
  const noms = new Set([...films.flatMap(f => [...app.paysDeProduction(f)]), ...Object.values(app.COUNTRY_FR)]);
  assert.deepEqual([...noms].filter(p => !app.ANNEE_PAYS[p]), []);
  for (const [lat, lon] of Object.values(app.ANNEE_PAYS)) assert.ok(Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
});
