// Style « signal » sur tout le site : contenu du bandeau de chaque page et
// des bannières qui défilent (donneesBandeau, textesRubans), sans navigateur
import test from 'node:test';
import assert from 'node:assert/strict';
import { chargerApp } from './charger.mjs';

const vu = (id, date_vue, extra = {}) => ({ id, title: 'Film ' + id, runtime: 120, user: { statut: 'vu', date_vue, rating: 4, ...extra } });
const avoir = id => ({ id, title: 'À voir ' + id, runtime: 100, user: { statut: 'a_voir' } });
const FILMS = [
  avoir('movie-1'), avoir('movie-2'), avoir('movie-3'),
  vu('movie-10', '2026-11', { favorite: true }), vu('movie-11', '2026'), vu('movie-12', '2025-12'),
  vu('movie-13', 'before-2022'), vu('movie-14', '2026-03', { favorite: true }),
];
const ctxDe = extra => ({
  categorie: 'lyon', salles: 10, tri: 'selon tes goûts', recherche: '', cartes: 40, baseReco: 29,
  maintenant: new Date(2026, 10, 24), aLyon: id => id === 'movie-1' || id === 'movie-2', ...extra,
});

test('H1 : bandeau de « à voir »', () => {
  const { ctx } = chargerApp();
  const b = ctx.donneesBandeau('a_voir', FILMS, ctxDe());
  assert.equal(b.ch, '02');
  assert.equal(b.gros, '3');
  assert.equal(b.n, '2');
  assert.equal(b.l, 'à lyon');
  assert.ok(b.anneau.startsWith('★ 2 de tes à voir passent à lyon ★ 5 heures à voir '), b.anneau);
  assert.equal(b.couleur, 'var(--cyan)');
});

test('H1 : bandeau de « vus » (coups de cœur, heures)', () => {
  const { ctx } = chargerApp();
  const b = ctx.donneesBandeau('vu', FILMS, ctxDe());
  assert.equal(b.ch, '03');
  assert.equal(b.gros, '5');
  assert.equal(b.n, '2');
  assert.ok(b.anneau.includes('10 heures'), b.anneau);
});

test('H1 : bandeau de Découvrir, de « tout » et de la Reco', () => {
  const { ctx } = chargerApp();
  const d = ctx.donneesBandeau('discover', FILMS, ctxDe());
  assert.deepEqual([d.ch, d.gros, d.mot, d.sous, d.n], ['04', 'à lyon', true, 'découvrir · 10 salles · 7 prochains jours', '40']);
  assert.equal(ctx.donneesBandeau('discover', FILMS, ctxDe({ categorie: 'trending' })).sous, 'découvrir · cette semaine');
  // « tout » : la couleur et le motif de l'ancienne page Explorer
  const vide = ctx.donneesBandeau('discover', FILMS, ctxDe({ categorie: 'tout' }));
  assert.deepEqual([vide.ch, vide.gros, vide.n, vide.l, vide.couleur, vide.teinte, vide.graine], ['04', 'tout', '?', 'cherche', 'var(--orange)', 300, 31]);
  const e = ctx.donneesBandeau('discover', FILMS, ctxDe({ categorie: 'tout', recherche: 'Varda', cartes: 12 }));
  assert.deepEqual([e.ch, e.gros, e.n, e.l], ['04', '« Varda »', '12', 'résultats']);
  // Ailleurs, le texte tapé ne change pas le titre
  assert.equal(ctx.donneesBandeau('discover', FILMS, ctxDe({ recherche: 'Varda' })).gros, 'à lyon');
  const r = ctx.donneesBandeau('reco', FILMS, ctxDe({ cartes: 24 }));
  assert.deepEqual([r.ch, r.gros, r.n, r.sous], ['05', '24', '29', 'pour toi · novembre 2026']);
});

test('H1 : pas de bandeau sur une filmographie', () => {
  const { ctx } = chargerApp();
  assert.equal(ctx.donneesBandeau('person', FILMS, ctxDe()), null);
});

test('H2 : « 1 de tes à voir passe », « aucun »', () => {
  const { ctx } = chargerApp();
  assert.ok(ctx.donneesBandeau('a_voir', FILMS, ctxDe({ aLyon: id => id === 'movie-1' })).anneau.startsWith('★ 1 de tes à voir passe à lyon'));
  assert.ok(ctx.donneesBandeau('a_voir', FILMS, ctxDe({ aLyon: () => false })).anneau.startsWith('★ aucun de tes à voir à lyon'));
});

test('H3 : bannières (chiffres, puis derniers vus du plus récent au plus ancien)', () => {
  const { ctx } = chargerApp();
  const [chiffres, derniers] = ctx.textesRubans(FILMS, id => id === 'movie-1');
  assert.ok(chiffres.startsWith('5 films vus ✦ 10 heures ✦ 3 à voir ✦ 2 coups de cœur ✦ 1 de tes à voir passe à lyon ✦ 5 films vus ✦ '), chiffres);
  // « avant 2022 » n'a pas de date : écarté ; un film daté au mois (2026-03)
  // passe avant celui daté de l'année seule (2026, mois inconnu)
  assert.ok(derniers.startsWith('Film movie-10 ✦ Film movie-14 ✦ Film movie-11 ✦ Film movie-12 ✦ Film movie-10 ✦ '), derniers);
  // Elles glissent du quart de leur longueur (rubans-defile, style.css) : un
  // quart doit être un nombre entier de répétitions, sinon la boucle saute
  for (const texte of [chiffres, derniers]) assert.equal(texte, texte.slice(0, texte.length / 4).repeat(4));
});
