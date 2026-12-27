# Tout le site en style « signal » (2026-11-24) : haut de page en un seul bloc
# (enseigne, bandeau, bannières), couleurs, bandeau de chaque page, quatre zones, infos du film posées sur
# l'affiche, étiquettes à l'intérieur des affiches, fiche en duel.
import json, unittest
from banc import Banc

ACIDE = 'rgb(200, 255, 58)'
# Étiquettes posées sur une affiche, et le contrôle « rien ne dépasse »
HORS_AFFICHE = '''(() => { const hors = []; document.querySelectorAll('#grid .card').forEach(c => {
  const p = c.querySelector('.poster').getBoundingClientRect();
  c.querySelectorAll('.rating-badge, .a-voir-badge, .lyon-badge, .tmdb-in-collec, .meta').forEach(b => {
    const r = b.getBoundingClientRect();
    if (r.left < p.left - 0.5 || r.right > p.right + 0.5 || r.top < p.top - 0.5 || r.bottom > p.bottom + 0.5) hors.push(b.className); }); });
  return hors; })()'''
# L'étiquette « à lyon » faite par le site (etiquetteLyon), posée sur la
# première affiche et remise droite pour la mesure.
# Pour chaque morceau de texte (le « à » a sa propre taille) : haut et bas de
# son encre, accent compris, mesurés dans la police depuis sa ligne de base
# (le bas d'un repère vide posé juste après). Rend l'air au-dessus et en
# dessous de l'encre dans le cadre, et le haut de l'encre de chaque morceau.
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
    const m = document.createElement('span'); m.style.cssText = 'display:inline-block;width:0;height:0'; t.after(m);
    const cs = getComputedStyle(t.parentElement), k = parseFloat(cs.fontSize) / 1000;
    ctx.font = '1000px ' + cs.fontFamily;
    const e = ctx.measureText(t.data.trim());
    return { m, haut: e.actualBoundingBoxAscent * k, bas: e.actualBoundingBoxDescent * k }; })
    .map(({ m, haut, bas }) => { const ligne = m.getBoundingClientRect().bottom; return { haut: ligne - haut, bas: ligne + bas }; });
  const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
  return { dessus: Math.min(...morceaux.map(x => x.haut)) - (r.top + parseFloat(cs.borderTopWidth)),
           dessous: r.bottom - parseFloat(cs.borderBottomWidth) - Math.max(...morceaux.map(x => x.bas)),
           hauts: morceaux.map(x => x.haut), hauteur: r.height }; }'''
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

# Le haut de page (2026-12-25) : enseigne, cadenas, bandeau, bannières et
# étiquette du bandeau affiché (collection ou stats)
HAUT = '''(() => { const p = document.querySelector('.stats-page.active') || document.getElementById('collection-page');
  const r = e => { const b = e.getBoundingClientRect(); return { haut: b.top, bas: b.bottom, gauche: b.left, droite: b.right }; };
  return { cadre: r(p.querySelector('.stats-hero')), enseigne: r(document.querySelector('.wordmark')), cadenas: r(document.getElementById('nav-admin')),
    nombre: r(p.querySelector('.stats-raye')), etiquette: r(p.querySelector('.stats-hero-sous')), autocollant: r(p.querySelector('.stats-autocollant')),
    bannieres: [...p.querySelectorAll('.ruban-haut')].map(r), textes: [...p.querySelectorAll('.ruban-haut')].map(e => e.textContent),
    fenetre: document.documentElement.clientWidth, defile: document.documentElement.scrollWidth > innerWidth }; })()'''


class SiteSignal(Banc):
    def bandeau(self):
        return self.js('''(() => { const b = document.getElementById('bandeau-page'), t = id => document.getElementById(id).textContent;
          return { cache: b.hidden || getComputedStyle(b).display === 'none', gros: t('bandeau-gros'), glitch: document.getElementById('bandeau-gros').dataset.t,
            coords: t('bandeau-coords'), sous: t('bandeau-sous'), n: t('bandeau-auto-n'), l: t('bandeau-auto-l'),
            couleur: b.style.getPropertyValue('--bandeau-couleur') }; })()''')

    def test_couleurs_et_rubans_sur_la_collection(self):
        self.ouvrir()
        self.assertEqual(self.js('getComputedStyle(document.documentElement).getPropertyValue("--warm").trim()'), '#c8ff3a')
        self.assertEqual(self.js('getComputedStyle(document.querySelector(".tab.active")).backgroundColor'), ACIDE)
        self.assertEqual(self.js('getComputedStyle(document.querySelector(".wordmark")).color'), ACIDE)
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
                self.assertNotRegex(t, 'derniers vus|tes chiffres')
            # Étiquette centrée en hauteur à côté du nombre ; dessous sur téléphone
            n, s = h['nombre'], h['etiquette']
            if self.largeur > 760:
                self.assertGreater(s['gauche'], n['droite'], v)
                self.assertLess(abs((s['haut'] + s['bas']) / 2 - (n['haut'] + n['bas']) / 2), 1.5, (v, n, s))
                self.assertLess(s['droite'], h['autocollant']['gauche'], (v, 'touche l\'autocollant'))
            else:
                self.assertGreater(s['haut'], n['bas'], v)
            self.assertLess(s['bas'], min(verte['bas'], rose['bas']), v)
            places.append([round(e['haut']), round(e['gauche']), round(k['droite']), round(c['bas'])])
        self.assertEqual(places, [places[0]] * 4, 'le haut de page bouge d\'une page à l\'autre')

    def test_haut_de_page_sur_tablette(self):
        # Peu de place : l'étiquette passe sous le nombre, sur une seule ligne,
        # et le nombre ne remonte pas sous l'enseigne
        self.ouvrir()
        for largeur in (780, 1024):
            self.page.set_viewport_size({'width': largeur, 'height': 900})
            for v in ('a_voir', 'vu', 'discover'):
                self.page.click('.tab[data-view="%s"]' % v)
                self.page.wait_for_timeout(300)
                h = self.js(HAUT)
                self.assertLess(h['etiquette']['bas'] - h['etiquette']['haut'], 40, (largeur, v, h))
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

    def test_neige_quand_on_change_de_page(self):
        # Comme une télé qui zappe : une fois par page, pas à chaque recherche
        self.ouvrir()
        self.js('window.__neige = document.querySelector("#bandeau-page .bandeau-neige"), 0')
        meme = 'window.__neige === document.querySelector("#bandeau-page .bandeau-neige")'
        self.chercher()
        self.page.fill('#search', 'a')
        self.page.wait_for_timeout(400)
        self.assertTrue(self.js(meme))
        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: not self.js(meme))
        self.assertFalse(self.js(meme))
        # « tout » a son motif à lui : il zappe aussi, dans Découvrir
        self.decouvrir()
        self.page.wait_for_timeout(300)
        self.js('window.__neige = document.querySelector("#bandeau-page .bandeau-neige"), 0')
        self.page.click('.pastille[data-cat="trending"]')
        self.page.wait_for_timeout(400)
        self.assertTrue(self.js(meme))
        self.page.click('.pastille[data-cat="tout"]')
        self.assertTrue(self.attendre(lambda: not self.js(meme), 3))
        self.page.wait_for_timeout(900)
        self.assertEqual(self.js('getComputedStyle(document.querySelector("#bandeau-page .bandeau-neige")).opacity'), '0')

    def test_bandeau_de_chaque_page(self):
        self.ouvrir()
        b = self.bandeau()
        avoir = self.js('state.films.filter(f => f.user?.statut === "a_voir").length')
        self.assertFalse(b['cache'])
        self.assertEqual((b['gros'], b['glitch']), (str(avoir), str(avoir)))
        self.assertTrue(b['coords'].endswith('ch. 02'), b)
        self.assertEqual(b['couleur'], 'var(--cyan)')
        self.assertEqual(b['l'], 'à lyon')

        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.bandeau()['coords'].endswith('ch. 03'))
        b = self.bandeau()
        self.assertEqual(b['gros'], self.js('state.films.filter(f => f.user?.statut === "vu").length.toLocaleString("fr-FR")'))
        self.assertEqual(b['couleur'], 'var(--hot)')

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
        self.assertEqual((b['gros'], b['couleur']), ('tout', 'var(--orange)'))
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
        # « À LYON » : l'accent touchait le haut du cadre, le mot paraissait
        # décentré. Le « à » est plus petit : avec son accent, il monte juste
        # à la hauteur de « LYON », et le mot est au milieu du cadre
        self.ouvrir()
        lyon = self.page.evaluate(ETIQUETTE)
        self.assertEqual(len(lyon['hauts']), 2, lyon)
        self.assertLessEqual(abs(lyon['hauts'][0] - lyon['hauts'][1]), 0.5, lyon)
        self.assertGreaterEqual(lyon['dessus'], 1, lyon)
        self.assertLessEqual(abs(lyon['dessus'] - lyon['dessous']), 1, lyon)
        # Une ligne de texte, pas une étiquette étirée sur l'affiche
        self.assertLess(lyon['hauteur'], 20, lyon)

    def test_fiche_en_duel(self):
        self.ouvrir()
        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.js('state.view === "vu"'))
        self.js('openModal(state.films.find(f => f.user?.statut === "vu" && f.user.rating && f.tmdb_rating))')
        self.attendre(lambda: self.js('document.getElementById("modal-backdrop").classList.contains("open")'))
        cellules = self.js('[...document.querySelector("#modal-body .ratings-row").children].map(e => e.className)')
        self.assertEqual(cellules, ['rating-cell', 'note-vs', 'rating-cell tmdb'])
        self.assertEqual(self.js('document.getElementById("modal-title").dataset.t'), self.js('document.getElementById("modal-title").textContent'))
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
        # « tape au moins deux lettres… » était en Bungee évidé, difficile à lire
        self.ouvrir()
        self.tout()
        self.attendre(lambda: self.js('!!document.querySelector("#grid .mode-emploi")'))
        police = self.js('getComputedStyle(document.querySelector("#grid .mode-emploi")).fontFamily')
        self.assertTrue(police.startswith('"JetBrains Mono"'), police)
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


class SiteSignalTelephone(SiteSignal):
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
            self.assertLessEqual(m['cadenas'][3], m['largeur'] - 19.5, m)
            self.assertFalse(m['defile'], m)

    def test_rien_qui_redessine_en_continu_sur_la_collection(self):
        # Comme sur la page stats : seules restent des animations que le
        # téléphone déplace sans redessiner, et le glitch du grand nombre
        self.ouvrir()
        self.page.wait_for_timeout(500)
        lourdes = self.js('''document.getAnimations().filter(a => a.playState === 'running' && a.effect.getTiming().iterations === Infinity).map(a => {
            const props = new Set(); for (const k of a.effect.getKeyframes()) for (const p of Object.keys(k))
              if (!['offset', 'easing', 'composite', 'computedOffset', 'transform', 'opacity'].includes(p)) props.add(p);
            return props.size ? a.animationName : null; }).filter(Boolean)''')
        self.assertEqual(lourdes, ['stats-glitch'], lourdes)
        self.assertEqual(self.js('getComputedStyle(document.body, "::before").display'), 'none', 'grain')
        self.assertEqual(self.js('getComputedStyle(document.querySelector("#bandeau-page .stats-liquide")).animationName'), 'none')


if __name__ == '__main__':
    unittest.main()
