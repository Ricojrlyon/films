// Tris de la collection, sur quelques films choisis pour leurs pièges
import test from 'node:test';
import assert from 'node:assert/strict';
import { chargerApp } from './charger.mjs';

const trier = (films, tri) => {
  const { ctx, app } = chargerApp();
  app.state.films = films;
  const liste = [...films];
  ctx.sortList(liste, tri);
  return liste.map(f => f.title);
};
const film = (title, year, rating, date_vue) => ({ id: title, title, year, user: { statut: 'vu', rating, date_vue } });

test('T1 : titre de A à Z, accents et majuscules à leur place', () => {
  const films = ['Zodiac', 'Été 85', 'abeilles', 'Eden', 'À bout de souffle', 'eva'].map(t => film(t));
  assert.deepEqual(trier(films, 'title_asc'), ['À bout de souffle', 'abeilles', 'Eden', 'Été 85', 'eva', 'Zodiac']);
});

test('T2 : date vue, « avant 2022 » plus ancien que 2022, année seule au milieu, sans date en dernier', () => {
  const films = [film('sans date', 2000, 3, null), film('2022', 2000, 3, '2022'), film('avant', 2000, 3, 'before-2022'),
    film('mars', 2000, 3, '2022-03'), film('nov', 2000, 3, '2022-11'), film('2026', 2000, 3, '2026-01')];
  const recent = ['2026', 'nov', '2022', 'mars', 'avant', 'sans date'];
  assert.deepEqual(trier(films, 'date_vue_desc'), recent);
  assert.deepEqual(trier(films, 'date_vue_asc'), [...recent].reverse());
});

test('T3 : note, le plus récemment vu d\'abord à note égale, sans note en dernier', () => {
  const films = [film('sans note', 2000, null, '2026-01'), film('5 vieux', 2000, 5, '2023-01'), film('cœur', 2000, 6, '2022-01'), film('5 récent', 2000, 5, '2025-01')];
  assert.deepEqual(trier(films, 'rating_desc'), ['cœur', '5 récent', '5 vieux', 'sans note']);
});

test('T4 : année de sortie, par titre à année égale, sans année en dernier dans les deux sens', () => {
  const films = [film('sans année', null), film('b 2020', 2020), film('1950', 1950), film('a 2020', 2020)];
  assert.deepEqual(trier(films, 'year_desc'), ['a 2020', 'b 2020', '1950', 'sans année']);
  assert.deepEqual(trier(films, 'year_asc'), ['1950', 'a 2020', 'b 2020', 'sans année']);
});

test('T5 : date d\'ajout, l\'ordre de films.json quel que soit l\'ordre de départ', () => {
  const { ctx, app } = chargerApp();
  const [a, b, c] = ['a', 'b', 'c'].map(t => film(t));
  app.state.films = [a, b, c];
  const liste = [c, a, b];
  ctx.sortList(liste, 'added_desc');
  assert.deepEqual(liste.map(f => f.title), ['a', 'b', 'c']);
});
