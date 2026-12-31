# L'habillage du site (style « halo », 2026-12-31) : haut de page en un seul
# bloc (enseigne, bandeau, bannières), nom de la page, couleurs de chaque page
# et fond animé (fond.js), infos du film posées sur l'affiche, étiquettes à
# l'intérieur des affiches, fiche en duel. La page stats : test_habillage_stats.py.
import json, re, unittest
from banc import Banc

# Textes neutres (demande du propriétaire, 2026-12-31) : le site ne dit pas « tu »
TU = re.compile(r"(?<![\w’'\-])(tu|te|toi|ton|ta|tes)(?![\w\-])", re.I)
# Tout ce que la page montre ou annonce, sans les titres de films (« Le Monde est à toi »)
TEXTES = '''(() => { const c = document.body.cloneNode(true);
  c.querySelectorAll('script, #grid .card, #modal-body, #stats-page .year-best-film, .ruban-haut').forEach(e => e.remove());
  return [c.textContent, ...[...c.querySelectorAll('[aria-label], [title], [placeholder]')].flatMap(e => ['aria-label', 'title', 'placeholder'].map(a => e.getAttribute(a) || ''))].join('\\n'); })()'''
# Étiquettes posées sur une affiche, et le contrôle « rien ne dépasse »
HORS_AFFICHE = '''(() => { const hors = []; document.querySelectorAll('#grid .card').forEach(c => {
  const p = c.querySelector('.poster').getBoundingClientRect();
  c.querySelectorAll('.rating-badge, .a-voir-badge, .lyon-badge, .tmdb-in-collec, .meta').forEach(b => {
    const r = b.getBoundingClientRect();
    if (r.left < p.left - 0.5 || r.right > p.right + 0.5 || r.top < p.top - 0.5 || r.bottom > p.bottom + 0.5) hors.push(b.className); }); });
  return hors; })()'''
# L'étiquette « à lyon » faite par le site (etiquetteLyon), posée sur la
# première affiche et remise droite pour la mesure.
# Pour chaque morceau de texte : haut et bas de son encre, accent et jambage
# compris, mesurés dans la police depuis sa ligne de base. Rend l'air au-dessus
# et en dessous de l'encre dans la pastille.
ETIQUETTE = '''async () => {
  await document.fonts.ready;
  const p = document.querySelector('#grid .card .poster');
  p.querySelectorAll('.rating-badge, .lyon-badge').forEach(x => x.remove());
  const b = etiquetteLyon();
  p.appendChild(b);
  b.style.transform = 'none';
  const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT), textes = [];
  while (w.nextNode()) if (w.currentNode.data.trim()) textes.push(w.currentNode);
  const ctx = document.createElement('canvas').getContext('2d');
  const morceaux = textes.map(t => {
    const cs = getComputedStyle(t.parentElement), k = parseFloat(cs.fontSize) / 1000, zone = document.createRange();
    zone.selectNodeContents(t);
    ctx.font = cs.fontWeight + ' 1000px ' + cs.fontFamily;
    const e = ctx.measureText(t.data.trim()), base = zone.getBoundingClientRect().bottom - e.fontBoundingBoxDescent * k;
    return { haut: base - e.actualBoundingBoxAscent * k, bas: base + e.actualBoundingBoxDescent * k }; });
  const r = b.getBoundingClientRect();
  return { textes: textes.map(t => t.data), dessus: Math.min(...morceaux.map(x => x.haut)) - r.top,
           dessous: r.bottom - Math.max(...morceaux.map(x => x.bas)), hauteur: r.height, large: r.width }; }'''
# Tout ce qui a un bord en pointillé dans la page (même caché)
POINTILLES = '''[...document.querySelectorAll('*')].filter(e => { const s = getComputedStyle(e);
  return ['Top', 'Right', 'Bottom', 'Left'].some(c => /dashed|dotted/.test(s['border' + c + 'Style']) && parseFloat(s['border' + c + 'Width']) > 0); })
  .map(e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\\s+/).join('.') : ''))'''
# Fiche d'un film à voir au long synopsis, avec six salles de Lyon simulées
FICHE_AVEC_SALLES = '''async () => {
  const f = state.films.find(f => f.user?.statut === 'a_voir' && (f.synopsis || '').length > 300 && (f.cast || []).length);
  lyon = { films: [], salles: ['Lumière Terreaux', 'Comœdia', 'UGC Part-Dieu', 'UGC Astoria', 'Pathé Bellecour', 'Pathé Vaise']
    .map((nom, i) => ({ code: 'S' + i, nom, url: 'https://example.org/' + i })) };
  lyonParFilm = new Map([[f.id, { salles: Object.fromEntries(lyon.salles.map(s => [s.code, [['2099-01-01T20:00', 'VF']]])) }]]);
  openModal(f);
  for (let i = 0; i < 50 && !document.querySelector('#modal-body .watch-salle'); i++) await new Promise(ok => setTimeout(ok, 100));
  return f.id; }'''
# Lignes du synopsis sans sa première lettre : haut et bord gauche de chaque ligne
LIGNES_SYNOPSIS = '''(() => { const p = document.querySelector('#modal-body .synopsis'), r = document.createRange();
  r.setStart(p.firstChild, 1); r.setEnd(p.firstChild, p.firstChild.length);
  const lignes = [];
  for (const x of r.getClientRects()) { const l = lignes.find(l => Math.abs(l.haut - x.top) < 3);
    if (l) l.gauche = Math.min(l.gauche, x.left); else lignes.push({ haut: x.top, gauche: x.left }); }
  const b = p.getBoundingClientRect(), s = getComputedStyle(p);
  return { bord: b.left + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth), lignes: lignes.sort((a, b) => a.haut - b.haut) }; })()'''

# Le haut de page (2026-12-25) : enseigne, cadenas, bandeau, bannières, nombre
# et nom de la page dans le bandeau affiché (les stats n'ont que leur nom)
HAUT = '''(() => { const p = document.querySelector('.stats-page.active') || document.getElementById('collection-page');
  const r = e => { const b = e.getBoundingClientRect(); return { haut: b.top, bas: b.bottom, gauche: b.left, droite: b.right }; };
  return { cadre: r(p.querySelector('.stats-hero')), enseigne: r(document.querySelector('.wordmark')), cadenas: r(document.getElementById('nav-admin')),
    nombre: r(p.querySelector('.stats-raye') || p.querySelector('.stats-hero-sous')), etiquette: r(p.querySelector('.stats-hero-sous')), autocollant: r(p.querySelector('.stats-autocollant')),
    bannieres: [...p.querySelectorAll('.ruban-haut')].map(r), textes: [...p.querySelectorAll('.ruban-haut')].map(e => e.textContent),
    fenetre: document.documentElement.clientWidth, defile: document.documentElement.scrollWidth > innerWidth }; })()'''


class Habillage(Banc):
    def bandeau(self):
        return self.js('''(() => { const b = document.getElementById('bandeau-page'), t = id => document.getElementById(id).textContent;
          return { cache: b.hidden || getComputedStyle(b).display === 'none', gros: t('bandeau-gros'),
            coords: t('bandeau-coords'), sous: t('bandeau-sous'), n: t('bandeau-auto-n'), l: t('bandeau-auto-l'),
            page: document.documentElement.dataset.page }; })()''')

    def test_couleurs_et_rubans_sur_la_collection(self):
        self.ouvrir()
        # Nom du site en blanc, dans son contour
        self.assertEqual(self.js('[getComputedStyle(document.querySelector(".wordmark")).color, getComputedStyle(document.querySelector(".wordmark")).borderTopStyle]'), ['rgb(255, 255, 255)', 'solid'])
        vus = self.js('state.films.filter(f => f.user?.statut === "vu").length')
        self.assertIn('%s films vus' % self.js('(%d).toLocaleString("fr-FR")' % vus), self.js('document.getElementById("ruban-chiffres").textContent'))
        dernier = self.js('''(() => { const v = state.films.filter(f => f.user?.statut === "vu" && /^\\d{4}/.test(f.user.date_vue || ""))
            .sort((a, b) => String(b.user.date_vue).localeCompare(String(a.user.date_vue)))[0]; return displayTitle(v.id, v.title); })()''')
        self.assertTrue(self.js('document.getElementById("ruban-derniers").textContent.startsWith(%s + " ✦ ")' % json.dumps(dernier)))
        self.assertEqual(self.js('document.querySelector(".rubans-haut").getAttribute("aria-hidden")'), 'true')

    def test_haut_de_page_en_un_seul_bloc(self):
        # Titre, bannières et encadré fusionnés (2026-12-25) : même place sur
        # toutes les pages, stats comprises
        self.ouvrir()
        places = []
        for v in ('a_voir', 'vu', 'discover', 'stats'):
            self.page.click('.tab[data-page="stats"]' if v == 'stats' else '.tab[data-view="%s"]' % v)
            self.page.wait_for_timeout(400)
            h = self.js(HAUT)
            c, e, k = h['cadre'], h['enseigne'], h['cadenas']
            # Enseigne en haut à gauche dans le cadre, cadenas en haut à droite
            for b in (e, k):
                self.assertTrue(c['haut'] < b['haut'] and b['bas'] < c['bas'] and c['gauche'] < b['gauche'] and b['droite'] < c['droite'], (v, h))
            self.assertLess(e['droite'], k['gauche'], v)
            self.assertLess(e['bas'], h['nombre']['haut'] + 1, (v, 'nombre sous l\'enseigne'))
            # Bannières à cheval sur le bord bas, qui se croisent et sortent du cadre
            verte, rose = h['bannieres']
            for b in (verte, rose):
                self.assertTrue(b['haut'] < c['bas'] < b['bas'], (v, 'à cheval', h))
                self.assertTrue(b['gauche'] <= 0 and b['droite'] >= h['fenetre'], (v, 'sort du cadre', h))
            self.assertFalse(h['defile'], v)
            for t in h['textes']:
                self.assertNotRegex(t, 'derniers vus|chiffres')
            # Nom de la page centré en hauteur à côté du nombre ; dessous sur
            # téléphone ; seul sur les stats
            n, s = h['nombre'], h['etiquette']
            if v == 'stats':
                pass
            elif self.largeur > 760:
                self.assertGreater(s['gauche'], n['droite'], v)
                self.assertLess(abs((s['haut'] + s['bas']) / 2 - (n['haut'] + n['bas']) / 2), 1.5, (v, n, s))
                self.assertLess(s['droite'], h['autocollant']['gauche'], (v, 'touche l\'autocollant'))
            else:
                self.assertGreater(s['haut'], n['bas'], v)
            self.assertLess(s['bas'], min(verte['bas'], rose['bas']), v)
            places.append([round(e['haut']), round(e['gauche']), round(k['droite']), round(c['bas']), round(verte['haut'])])
        self.assertEqual(places, [places[0]] * 4, 'le haut de page bouge d\'une page à l\'autre')

    def test_haut_de_page_sur_tablette(self):
        # Peu de place : le nom de la page rapetisse, sur une seule ligne sans
        # toucher l'autocollant, et le nombre ne remonte pas sous l'enseigne
        self.ouvrir()
        for largeur in (780, 1024):
            self.page.set_viewport_size({'width': largeur, 'height': 900})
            for v in ('a_voir', 'vu', 'discover'):
                self.page.click('.tab[data-view="%s"]' % v)
                self.page.wait_for_timeout(300)
                h = self.js(HAUT)
                self.assertLess(self.js('document.getElementById("bandeau-sous").getClientRects().length'), 2, (largeur, v))
                s, a = h['etiquette'], h['autocollant']
                self.assertTrue(s['droite'] < a['gauche'] or a['bas'] < s['haut'], (largeur, v, h))
                self.assertLess(h['enseigne']['bas'], h['nombre']['haut'] + 1, (largeur, v, h))
                self.assertLess(h['nombre']['droite'], h['autocollant']['gauche'], (largeur, v, h))
                self.assertFalse(h['defile'], (largeur, v))

    def test_enseigne_a_sa_place_sans_bandeau(self):
        # Filmographie : pas de bandeau, l'enseigne ne recouvre rien
        self.ouvrir()
        self.js('openPerson("Agnès Varda", "real"), 0')
        self.attendre(lambda: self.js('state.view === "person"'))
        self.page.wait_for_timeout(300)
        r = self.js('''[".wordmark", "#collection-page .ruban-haut-1", "#person-header"].map(s => { const b = document.querySelector(s).getBoundingClientRect(); return [b.top, b.bottom]; })''')
        self.assertLess(r[0][1], (r[1][0] + r[1][1]) / 2, r)
        self.assertLess(r[1][1], r[2][0], r)
        # Les stats ouvertes par-dessus : l'enseigne se repose sur leur bandeau
        self.page.click('.tab[data-page="stats"]')
        self.page.wait_for_timeout(400)
        h = self.js(HAUT)
        self.assertTrue(h['cadre']['haut'] < h['enseigne']['haut'] < h['enseigne']['bas'] < h['nombre']['haut'] + 1, h)

    def test_nom_de_la_page_en_grand(self):
        # Le nom de la page seul, sans petite phrase (demandé le 2026-12-31)
        self.ouvrir()
        for vue, nom in (('a_voir', 'à voir'), ('vu', 'vus'), ('discover', 'découvrir'), ('reco', 'reco')):
            self.page.click('.tab[data-view="%s"]' % vue)
            self.assertTrue(self.attendre(lambda: self.bandeau()['sous'] == nom, 5), (vue, self.bandeau()))
            taille = self.js('parseFloat(getComputedStyle(document.getElementById("bandeau-sous")).fontSize)')
            self.assertGreaterEqual(taille, 45 if self.largeur <= 760 else 80, vue)

    def test_couleurs_de_la_page_affichee(self):
        # Chaque page a ses quatre couleurs (--g1 à --g4), posées par fond.js
        self.ouvrir()
        vues = set()
        for v in ('a_voir', 'vu', 'discover', 'reco', 'stats'):
            self.page.click('.tab[data-page="stats"]' if v == 'stats' else '.tab[data-view="%s"]' % v)
            self.assertTrue(self.attendre(lambda: self.js('document.documentElement.dataset.page') == v, 5), v)
            vues.add(self.js('["--g1", "--g2", "--g3", "--g4"].map(c => getComputedStyle(document.documentElement).getPropertyValue(c).trim()).join()'))
            bandeau = '#stats-page .stats-hero' if v == 'stats' else '#bandeau-page'
            self.assertEqual(self.js('document.querySelectorAll("%s > .fond-hero").length' % bandeau), 1, v)
            self.assertEqual(self.js('document.querySelectorAll(".fond-hero").length'), 1, v)
        self.assertEqual(len(vues), 5, vues)

    def test_sans_carte_graphique_un_degrade_fixe(self):
        # Pas de WebGL : le bandeau prend un dégradé fixe, et le site marche
        self.ctx.add_init_script("const vrai = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : vrai.call(this, t, ...a); };")
        self.ouvrir()
        self.assertTrue(self.js('document.documentElement.classList.contains("sans-dessin")'))
        self.assertIn('linear-gradient', self.js('getComputedStyle(document.querySelector(".fond-hero")).backgroundImage'))
        # Ni flou à recalculer à chaque image : une fiche ouverte tombait à 14 images par seconde
        # (le cadenas change en fondu : son flou part en 0,15 s)
        self.assertTrue(self.attendre(lambda: self.js('[...document.querySelectorAll("*")].every(e => getComputedStyle(e).backdropFilter === "none")'), 5))
        self.page.click('.tab[data-view="vu"]')
        self.assertTrue(self.attendre(lambda: self.js('document.documentElement.dataset.page') == 'vu', 5))
        self.assertGreater(self.page.locator('#grid .card').count(), 0)

    def test_mouvements_reduits(self):
        # Réglage du système : plus rien ne tourne, les couleurs suivent quand même la page
        self.page.emulate_media(reduced_motion='reduce')
        self.ouvrir()
        for v in ('vu', 'discover'):
            self.page.click('.tab[data-view="%s"]' % v)
            self.assertTrue(self.attendre(lambda: self.js('document.documentElement.dataset.page') == v, 5), v)
        sans_fin = "document.getAnimations().filter(a => a.playState === 'running' && a.effect.getTiming().iterations === Infinity && a.effect.getTiming().duration > 1).map(a => a.animationName)"
        self.assertEqual(self.js(sans_fin), [])

    def test_textes_neutres(self):
        self.ouvrir()
        for v in ('a_voir', 'vu', 'discover', 'tout', 'reco', 'stats'):
            if v == 'tout':
                self.tout()
            else:
                self.page.click('.tab[data-page="stats"]' if v == 'stats' else '.tab[data-view="%s"]' % v)
            self.page.wait_for_timeout(600)
            t = self.js(TEXTES)
            self.assertEqual([t[max(0, m.start() - 40):m.end() + 30] for m in TU.finditer(t)], [], v)

    def test_bandeau_de_chaque_page(self):
        self.ouvrir()
        b = self.bandeau()
        avoir = self.js('state.films.filter(f => f.user?.statut === "a_voir").length')
        self.assertFalse(b['cache'])
        self.assertEqual(b['gros'], str(avoir))
        self.assertTrue(b['coords'].endswith('ch. 02'), b)
        self.assertEqual(b['l'], 'à lyon')

        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.bandeau()['coords'].endswith('ch. 03'))
        b = self.bandeau()
        self.assertEqual(b['gros'], self.js('state.films.filter(f => f.user?.statut === "vu").length.toLocaleString("fr-FR")'))

        self.decouvrir()
        self.page.click('.pastille[data-cat="trending"]')
        self.attendre(lambda: self.js('document.querySelectorAll("#grid .card").length') > 0)
        self.page.wait_for_timeout(300)
        b = self.bandeau()
        self.assertEqual((b['gros'], b['l']), ('tendances', 'films'))
        self.assertEqual(b['n'], str(self.js('document.querySelectorAll("#grid .card").length')))
        self.assertTrue(b['coords'].endswith('ch. 04'), b)

        self.tout()
        b = self.bandeau()
        self.assertEqual((b['gros'], b['sous'], b['page']), ('tout', 'découvrir', 'discover'))
        self.assertTrue(b['coords'].endswith('ch. 04'), b)
        self.page.fill('#discover-search', 'dune')
        self.attendre(lambda: self.js('document.querySelectorAll("#grid .card").length') > 0)
        self.page.wait_for_timeout(300)
        b = self.bandeau()
        self.assertEqual(b['gros'], '« dune »')
        self.assertEqual(b['n'], str(self.js('document.querySelectorAll("#grid .card").length')))
        self.assertTrue(self.js('document.getElementById("bandeau-gros").classList.contains("bandeau-mot")'))

    def test_pas_de_bandeau_sur_une_filmographie(self):
        self.ouvrir()
        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.js('state.view === "vu"'))
        self.js('openPerson("Agnès Varda", "real"), 0')
        self.attendre(lambda: self.js('state.view === "person"'))
        self.assertTrue(self.bandeau()['cache'])
        self.page.click('#person-back')
        self.attendre(lambda: self.js('state.view === "vu"'))
        self.assertFalse(self.bandeau()['cache'])

    def test_infos_et_etiquettes_dans_les_affiches(self):
        self.ouvrir()
        self.assertTrue(self.js('document.querySelector("#grid .card .a-voir-badge") !== null'))
        self.assertEqual(self.js(HORS_AFFICHE), [])
        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.js('state.view === "vu" && document.querySelector("#grid .card .rating-badge.favorite") !== null'))
        self.page.wait_for_timeout(500)
        self.assertEqual(self.js(HORS_AFFICHE), [])
        # Une carte n'est plus que son affiche : les infos sont posées dessus
        self.assertEqual(self.js('getComputedStyle(document.querySelector("#grid .card .meta")).position'), 'absolute')
        # N° des fiches à rebours dans « vus » triés par date, pas ailleurs
        self.assertEqual(self.js('document.getElementById("grid").style.counterReset'), 'fiche %d' % (self.js('state.filtered.length') + 1))
        self.page.click('.tab[data-view="a_voir"]')
        self.attendre(lambda: self.js('state.view === "a_voir"'))
        self.assertEqual(self.js('document.getElementById("grid").style.counterReset'), '')

    def test_etiquette_lyon_centree(self):
        # L'accent du « à » a touché le haut du cadre : de l'air en haut comme en bas
        self.ouvrir()
        lyon = self.page.evaluate(ETIQUETTE)
        self.assertGreaterEqual(lyon['dessus'], 4, lyon)
        self.assertLessEqual(abs(lyon['dessus'] - lyon['dessous']), 2, lyon)
        # Une pastille d'une ligne, pas une étiquette étirée sur l'affiche
        self.assertLessEqual(lyon['hauteur'], 28, lyon)
        self.assertLess(lyon['large'], 80, lyon)

    def test_fiche_en_duel(self):
        self.ouvrir()
        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.js('state.view === "vu"'))
        self.js('openModal(state.films.find(f => f.user?.statut === "vu" && f.user.rating && f.tmdb_rating))')
        self.attendre(lambda: self.js('document.getElementById("modal-backdrop").classList.contains("open")'))
        cellules = self.js('[...document.querySelector("#modal-body .ratings-row").children].map(e => e.className)')
        self.assertEqual(cellules, ['rating-cell', 'note-vs', 'rating-cell tmdb'])
        # Sans note TMDB : pas de « vs » tout seul
        self.js('openModal(state.films.find(f => f.user?.statut === "a_voir"))')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.js('document.querySelectorAll("#modal-body .note-vs").length'), 0)

    def test_contours_pleins_partout(self):
        # Plus aucun bord en pointillé : onglets, recherche, filtres, fiche,
        # salles, stats (demandé le 2026-11-25)
        self.ouvrir()
        self.assertEqual(self.js(POINTILLES), [], 'collection')
        self.page.evaluate(FICHE_AVEC_SALLES)
        self.assertTrue(self.js('!!document.querySelector("#modal-body .watch-salle") && !!document.querySelector("#modal-body a.cast-item")'))
        self.assertEqual(self.js(POINTILLES), [], 'fiche')
        self.js('closeModal()')
        self.page.click('.tab[data-page="stats"]')
        self.attendre(lambda: self.js('document.getElementById("stats-page").classList.contains("active")'))
        self.page.wait_for_timeout(300)
        self.assertEqual(self.js(POINTILLES), [], 'stats')

    def test_onglets_sans_nombre_ni_etoile(self):
        # Retirés le 2026-11-30 : les nombres de « à voir » et « vus » (ils
        # sont dans les bannières et le bandeau) et l'étoile après « reco »
        self.ouvrir()
        self.page.click('.tab[data-view="reco"]')
        self.attendre(lambda: self.js('state.view === "reco"'))
        textes = self.js('[...document.querySelectorAll("#status-tabs .tab")].map(t => t.textContent.trim())')
        self.assertEqual(textes, ['à voir', 'vus', 'découvrir', 'reco', 'stats', 'chercher'])
        for actif in (True, False):
            if not actif:
                self.page.click('.tab[data-view="vu"]')
                self.attendre(lambda: self.js('state.view === "vu"'))
            self.assertIn(self.js('getComputedStyle(document.querySelector(".tab[data-view=reco]"), "::after").content'), ('none', 'normal'))

    def test_mode_d_emploi_de_tout_en_police_simple(self):
        # « taper au moins deux lettres… » était en Bungee évidé, difficile à lire
        self.ouvrir()
        self.tout()
        self.attendre(lambda: self.js('!!document.querySelector("#grid .mode-emploi")'))
        police = self.js('getComputedStyle(document.querySelector("#grid .mode-emploi")).fontFamily')
        self.assertRegex(police, '^"?Geist')
        self.assertEqual(self.js('getComputedStyle(document.querySelector("#grid .mode-emploi")).webkitTextStrokeWidth'), '0px')

    def test_petits_tickets_et_premiere_lettre_sur_une_ligne(self):
        self.ouvrir()
        self.page.evaluate(FICHE_AVEC_SALLES)
        # Tickets des salles plus petits (environ 30 px de haut avant)
        hauteurs = self.js('[...document.querySelectorAll("#modal-body .watch-salle")].map(e => e.offsetHeight)')
        self.assertEqual(len(hauteurs), 6)
        self.assertLessEqual(max(hauteurs), 21, hauteurs)
        # La première lettre du synopsis tenait sur deux lignes : la deuxième
        # ligne était décalée vers la droite. Elle commence au bord, et la
        # première ligne n'est pas plus haute que les autres
        s = self.js(LIGNES_SYNOPSIS)
        self.assertGreaterEqual(len(s['lignes']), 3, s)
        self.assertLess(abs(s['lignes'][1]['gauche'] - s['bord']), 1, s)
        ecarts = [b['haut'] - a['haut'] for a, b in zip(s['lignes'], s['lignes'][1:])]
        self.assertLess(abs(ecarts[0] - ecarts[1]), 1, ecarts)


class HabillageTelephone(Habillage):
    largeur = 375

    def test_cadenas_a_cote_du_nom_comme_sur_ordinateur(self):
        # Les boutons du haut passaient sous « *films » ; le cadenas, seul
        # depuis le 2026-12-24, reste à côté, dans l'écran, jusqu'à 320 px de large
        self.ouvrir()
        for largeur in (375, 320):
            self.page.set_viewport_size({'width': largeur, 'height': 812})
            self.page.evaluate('document.fonts.ready.then(() => 0)')
            self.page.wait_for_timeout(200)
            m = self.js('''(() => { const n = document.querySelector('.masthead .wordmark').getBoundingClientRect(),
                b = document.querySelector('.masthead .admin-btn').getBoundingClientRect();
              return { nom: [n.top, n.bottom, n.right], cadenas: [b.top, b.bottom, b.left, b.right], largeur: innerWidth,
                defile: document.documentElement.scrollWidth > innerWidth }; })()''')
            self.assertLess(m['cadenas'][0], m['nom'][1], m)    # même ligne
            self.assertGreater(m['cadenas'][2], m['nom'][2], m)  # à droite du nom
            self.assertLessEqual(m['cadenas'][3], m['largeur'] - 15.5, m)
            self.assertFalse(m['defile'], m)

    def test_rien_qui_redessine_en_continu_sur_la_collection(self):
        # Comme sur la page stats : seules restent des animations que le
        # téléphone déplace sans redessiner
        self.ouvrir()
        self.page.wait_for_timeout(500)
        lourdes = self.js('''document.getAnimations().filter(a => a.playState === 'running' && a.effect.getTiming().iterations === Infinity).map(a => {
            const props = new Set(); for (const k of a.effect.getKeyframes()) for (const p of Object.keys(k))
              if (!['offset', 'easing', 'composite', 'computedOffset', 'transform', 'opacity'].includes(p)) props.add(p);
            return props.size ? a.animationName : null; }).filter(Boolean)''')
        self.assertEqual(lourdes, [])


if __name__ == '__main__':
    unittest.main()
