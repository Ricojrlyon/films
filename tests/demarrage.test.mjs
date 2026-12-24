// Démarrage, lecture de films.json, TMDB en panne, recherche de la collection
import test from 'node:test';
import assert from 'node:assert/strict';
import { chargerApp } from './charger.mjs';

test('D4 : stockage du navigateur interdit, le démarrage continue', () => {
  const { ctx, app } = chargerApp();
  // Cookies tous bloqués : le simple accès au stockage lève une erreur
  ctx.localStorage = { getItem() { throw new Error('The operation is insecure.'); } };
  assert.doesNotThrow(() => ctx.loadAdminCreds());
  assert.equal(app.admin.encryptedPAT, null);
});

test('D5 : une entrée abîmée de films.json ne vide pas le site', async () => {
  const { ctx, app } = chargerApp();
  const films = [
    null,
    { id: 'movie-1', type: 'movie', title: 'A', genres: 'Drame', user: { statut: 'vu', rating: 3, date_vue: 2023 } },
    { id: 'movie-2', type: 'movie', title: 'B', genres: ['Comédie'], user: { statut: 'a_voir' } },
  ];
  ctx.fetch = async () => ({ ok: true, json: async () => ({ films }) });
  // Page factice, dont on lit seulement la grille (où s'écrirait le message d'erreur)
  const grille = { innerHTML: '' };
  const page = ctx.document;
  ctx.document = new Proxy(page, { get: (t, k) => (k === 'getElementById' ? id => (id === 'grid' ? grille : page.getElementById(id)) : page[k]) });
  for (const f of ['applyFilters', 'refreshStats']) ctx[f] = () => {};
  await ctx.loadFilms();
  const erreur = grille.innerHTML.includes('impossible de charger') ? grille.innerHTML.replace(/\s+/g, ' ') : null;
  assert.equal(erreur, null, 'le chargement a échoué sur une entrée abîmée');
  assert.equal(app.state.films.map(f => f.id).join(','), 'movie-1,movie-2');
  assert.equal(app.state.films[0].user.date_vue, '2023');
  assert.equal(JSON.stringify(app.state.films[0].genres), '["Drame"]');
});

test('B5 : avant l\'arrivée de films.json, la collection n\'est pas redessinée', () => {
  const { ctx, app } = chargerApp();
  let dessins = 0;
  ctx.renderGrid = () => { dessins++; };
  app.state.films = [];
  app.state.view = 'a_voir';
  ctx.repeindreVueCourante(); // une pastille (Lyon, Canal+, au ciné) arrive avant films.json
  assert.equal(dessins, 0, '« aucun film ne correspond » affiché, ou message d\'erreur effacé');
  app.state.films = [{ id: 'movie-1', user: { statut: 'a_voir' } }];
  ctx.repeindreVueCourante();
  assert.equal(dessins, 1);
});

test('B6 : TMDB en erreur HTTP, une erreur et non une liste vide', async () => {
  const { ctx } = chargerApp();
  ctx.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  await assert.rejects(ctx.tmdbBrowse('trending', {}, 40), /tmdb.* est en panne : réessaie dans quelques minutes/);
});

test('B8 : la recherche ignore apostrophes typographiques, œ, espaces insécables et espace finale', () => {
  const { ctx } = chargerApp();
  const trouve = (cherche, titre) => ctx.normSearch(titre).includes(ctx.normSearch(cherche));
  assert.ok(trouve('kubrick ', 'Stanley Kubrick'), 'espace finale du clavier de téléphone');
  assert.ok(trouve("l'affaire marie", 'L’Affaire Marie-Claire'), 'apostrophe droite contre typographique');
  assert.ok(trouve('l’affaire bojarski', "L'Affaire Bojarski"), 'apostrophe typographique contre droite');
  assert.ok(trouve('au poste !', 'Au poste !'), 'espace insécable');
  assert.ok(trouve('coeur', 'Si tu voyais son cœur'), 'ligature œ');
  assert.ok(trouve('amelie', 'AMÉLIE'), 'accents et majuscules (déjà bon)');
});

// Page factice dont on lit la grille
function avecGrille(ctx) {
  const grille = { innerHTML: '' }, page = ctx.document;
  ctx.document = new Proxy(page, { get: (t, k) => (k === 'getElementById' ? id => (id === 'grid' ? grille : page.getElementById(id)) : page[k]) });
  return grille;
}
const TECHNIQUE = /failed to fetch|HTTP|\b[45]\d\d\b|undefined|JSON|token </i;

test('M6.3 : les films ne se chargent pas, une phrase dit quoi faire', async () => {
  const cas = [
    [async () => { throw new TypeError('Failed to fetch'); }, /vérifie ta connexion, puis recharge la page/],
    [async () => ({ ok: false, status: 503 }), /github.* recharge la page dans quelques minutes/],
    [async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected end of JSON input'); } }), /incomplète : recharge la page/],
  ];
  for (const [fetch, attendu] of cas) {
    const { ctx } = chargerApp();
    ctx.console = { ...console, error() {} };
    ctx.fetch = fetch;
    const grille = avecGrille(ctx);
    await ctx.loadFilms();
    assert.match(grille.innerHTML, /impossible de charger les films/);
    assert.match(grille.innerHTML, attendu);
    assert.doesNotMatch(grille.innerHTML, TECHNIQUE);
  }
});

test('M6.3 : TMDB ne répond pas ou refuse, une phrase dit quoi faire', async () => {
  const { ctx } = chargerApp();
  const message = async (fetch, demande) => {
    ctx.fetch = fetch;
    try { await demande(); } catch (e) { return ctx.messageErreur(e); }
    return 'aucune erreur';
  };
  const refus = statut => async () => ({ ok: false, status: statut, json: async () => ({}) });
  const coupe = async () => { throw new TypeError('Failed to fetch'); };
  const demandes = [() => ctx.tmdbBrowse('trending', {}, 40), () => ctx.tmdbSearch('marie'), () => ctx.tmdbDetails(1, 'movie')];
  for (const d of demandes) {
    for (const [f, attendu] of [[coupe, /vérifie ta connexion/], [refus(500), /en panne : réessaie dans quelques minutes/],
      [refus(401), /refuse la demande : réessaie plus tard/]]) {
      const m = await message(f, d);
      assert.match(m, attendu);
      assert.match(m, /tmdb, le catalogue de films/);
      assert.doesNotMatch(m, TECHNIQUE);
      assert.doesNotMatch(m, /enregistrement/, 'rien n\'était en train d\'être enregistré');
    }
  }
  ctx.navigator = { userAgent: 'node', onLine: false };
  assert.match(await message(coupe, demandes[1]), /pas de connexion internet/);
});
