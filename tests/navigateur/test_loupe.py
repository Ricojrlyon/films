# « chercher », la loupe du menu (2026-12-27, comme sur *nocturne) : elle
# épingle la recherche et les filtres de la page en haut de l'écran. Sur
# téléphone, ils sont cachés sans elle, et un rappel dit ce qui est resté actif.
import unittest
from banc import Banc

ALLER = 'window.scrollTo({ top: %d, behavior: "instant" });0'
# La barre à l'écran : son haut, sa largeur, et rien par-dessus
BARRE = '''(() => { const r = document.getElementById("recherche").getBoundingClientRect();
  if (!r.height) return null;
  const c = champRecherche().getBoundingClientRect();
  return { haut: Math.round(r.top), large: Math.round(r.width), touche: document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2) === champRecherche() }; })()'''
FILM = '''(() => { const c = [...document.querySelectorAll("#grid .card")].find(c => c.getBoundingClientRect().top > 250);
  return [c.dataset.filmId, Math.round(c.getBoundingClientRect().top)]; })()'''
HAUT_DU_FILM = 'Math.round(document.querySelector("#grid .card[data-film-id=\\"%s\\"]").getBoundingClientRect().top)'


class Loupe(Banc):
    largeur = 375

    def ouverte(self):
        return self.js('rechercheOuverte()')

    def curseur(self):
        return self.js('document.activeElement.id')

    def rappel(self):
        return self.js('[...document.querySelectorAll("#rappel button")].filter(b => b.offsetParent).map(b => b.textContent)')

    def onglet(self, vue):
        self.page.click('.tab[data-view="%s"], .tab[data-page="%s"]' % (vue, vue))
        self.page.wait_for_timeout(400)

    def loupe(self):
        self.page.click('#chercher')

    def precedent(self):
        self.page.go_back()
        self.page.wait_for_timeout(400)

    def test_cachee_puis_epinglee_puis_refermee(self):
        self.ouvrir()
        for vue, champ in (('a_voir', 'search'), ('vu', 'search'), ('discover', 'discover-search')):
            self.onglet(vue)
            self.assertIsNone(self.js(BARRE), vue)
            self.loupe()
            b = self.js(BARRE)
            self.assertEqual((b['haut'], b['large'], b['touche']), (0, 375, True), (vue, b))
            self.assertEqual(self.curseur(), champ, vue)
            self.assertEqual(self.js('[document.getElementById("chercher").getAttribute("aria-expanded"), [...document.querySelectorAll(".tab.active")].map(t => t.id)]'), ['true', ['chercher']])
            # Elle reste là pendant le défilement
            self.js(ALLER % 900)
            self.page.wait_for_timeout(150)
            self.assertEqual(self.js(BARRE)['haut'], 0, vue)
            self.loupe()
            self.assertIsNone(self.js(BARRE), vue)
            self.assertFalse(self.ouverte())
            self.page.wait_for_timeout(200)
        self.assertEqual(self.js('document.getElementById("chercher").getAttribute("aria-expanded")'), 'false')

    def test_curseur_donne_pendant_le_toucher(self):
        # Plus tard, l'iPhone n'ouvrirait pas son clavier : mesuré avant la fin du clic
        self.ouvrir()
        for vue in ('a_voir', 'discover', 'reco', 'stats'):
            self.onglet(vue)
            self.assertIn('search', self.js('(document.getElementById("chercher").click(), document.activeElement.id)'), vue)
            self.page.wait_for_timeout(300)
        self.onglet('discover')
        self.page.click('.pastille[data-cat="lyon"]')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.js('(document.querySelector(".pastille[data-cat=tout]").click(), document.activeElement.id)'), 'discover-search')
        # Sous 16 px, l'iPhone agrandirait la page
        self.assertGreaterEqual(self.js('parseFloat(getComputedStyle(document.activeElement).fontSize)'), 16)

    def test_la_page_ne_saute_pas(self):
        self.ouvrir()
        self.onglet('vu')
        self.js(ALLER % 1500)
        self.page.wait_for_timeout(300)
        film, haut = self.js(FILM)
        self.loupe()
        self.page.wait_for_timeout(300)
        self.assertAlmostEqual(self.js(HAUT_DU_FILM % film), haut, delta=2)
        self.loupe()
        self.page.wait_for_timeout(500)
        self.assertAlmostEqual(self.js(HAUT_DU_FILM % film), haut, delta=2)
        # De même avec « précédent », et quand le rappel apparaît au-dessus des films
        self.loupe()
        self.page.fill('#search', 'a')
        self.page.wait_for_timeout(500)
        self.js(ALLER % 1200)
        self.page.wait_for_timeout(300)
        film, haut = self.js(FILM)
        self.precedent()
        self.assertFalse(self.ouverte())
        self.assertAlmostEqual(self.js(HAUT_DU_FILM % film), haut, delta=2)
        self.assertEqual(len(self.js('[...document.querySelectorAll("#rappel button")].map(b => b.textContent)')), 1)

    def test_nouvelle_recherche_montre_ses_premiers_resultats(self):
        self.ouvrir()
        self.onglet('vu')
        self.js(ALLER % 3000)
        self.loupe()
        self.page.fill('#search', 'a')
        self.page.wait_for_timeout(500)
        haut = self.js('document.getElementById("results-header").getBoundingClientRect().top')
        self.assertTrue(40 <= haut <= 160, haut)

    def test_rappel_de_ce_qui_reste_actif(self):
        self.ouvrir()
        self.onglet('vu')
        tous = self.js('state.filtered.length')
        self.assertEqual(self.rappel(), [])
        self.loupe()
        self.page.fill('#search', 'a')
        self.page.wait_for_timeout(400)
        self.page.click('#filter-toggle')
        self.page.click('#rating-chips .rating-chip[data-rating="4"]')
        self.page.select_option('#sort', index=2)
        self.assertEqual(self.rappel(), [], 'la barre ouverte le montre déjà')
        self.loupe()
        self.page.wait_for_timeout(300)
        r = self.rappel()
        self.assertEqual(len(r), 3, r)
        self.assertEqual(r[0], '« a » ✕')
        self.assertTrue(r[1].startswith('note : 4') and r[2].startswith('trier par : '), r)
        self.assertEqual(self.js('document.getElementById("chercher-n").textContent'), '3')
        self.assertLess(self.js('state.filtered.length'), tous)
        # Un toucher enlève chacun, liste et commandes comprises
        for reste in (2, 1, 0):
            self.page.click('#rappel button')
            self.attendre(lambda: len(self.rappel()) == reste, 3)
            self.assertEqual(len(self.rappel()), reste)
        self.assertEqual(self.js('[state.filtered.length, document.getElementById("search").value, document.querySelectorAll(".rating-chip.active").length]'), [tous, '', 0])
        self.assertTrue(self.js('document.getElementById("chercher-n").hidden'))

    def test_rappel_de_decouvrir(self):
        self.ouvrir()
        self.tout()
        self.page.fill('#discover-search', 'dune')
        self.attendre(lambda: len(self.titres()) == 10)
        self.page.click('#discover-hide-collection')
        self.loupe()
        self.page.wait_for_timeout(300)
        self.assertEqual(self.rappel(), ['« dune » ✕', 'sans ma collec ✕'])
        # Les catégories restent là ; une autre a ses propres filtres
        self.page.click('.pastille[data-cat="trending"]')
        self.page.wait_for_timeout(500)
        self.assertEqual(self.rappel(), [])
        self.assertFalse(self.ouverte(), 'seule « tout » ouvre la recherche')

    def test_changer_de_page_referme(self):
        self.ouvrir()
        for vue in ('vu', 'discover', 'reco', 'a_voir'):
            self.loupe()
            self.assertTrue(self.ouverte())
            self.onglet(vue)
            self.assertFalse(self.ouverte(), vue)
            self.assertEqual(self.js('state.view'), vue)
        self.loupe()
        self.onglet('stats')
        self.assertFalse(self.ouverte())

    def test_l_onglet_affiche_referme_sans_doubler_l_etape(self):
        self.ouvrir()
        self.onglet('vu')
        n = self.js('history.state.n')
        self.loupe()
        self.page.wait_for_timeout(300)
        self.onglet('vu')
        self.assertFalse(self.ouverte())
        self.assertEqual(self.js('history.state.n'), n)
        self.precedent()
        self.assertEqual(self.js('state.view'), 'a_voir')

    def test_reco_stats_et_filmographie_ouvrent_tout(self):
        self.ouvrir()
        for depart in ('reco', 'stats', 'filmographie'):
            if depart == 'filmographie':
                self.onglet('vu')
                self.js('openPerson(state.films.find(f => f.director).director.split(",")[0].trim(), "real")')
                self.attendre(lambda: self.js('state.view') == 'person')
                self.page.wait_for_timeout(400)
            else:
                self.onglet(depart)
            ici = 'document.body.classList.contains("vue-stats") ? "stats" : state.view'
            avant = self.js(ici)
            self.loupe()
            self.assertEqual(self.js('[document.body.classList.contains("vue-stats"), state.view, state.discoverCategory]'), [False, 'discover', 'tout'], depart)
            self.assertEqual((self.curseur(), self.js(BARRE)['touche'], self.page.input_value('#discover-search')), ('discover-search', True, ''), depart)
            self.assertEqual(self.js('document.querySelectorAll(".mode-emploi").length'), 1)
            # « Précédent » rend la page de départ
            self.page.wait_for_timeout(300)
            self.precedent()
            self.assertEqual((self.js(ici), self.ouverte()), (avant, False), depart)

    def test_tout_reste_vide_ne_revient_pas_a_la_place_de_decouvrir(self):
        self.ouvrir()
        self.onglet('discover')
        self.page.click('.pastille[data-cat="trending"]')
        self.page.wait_for_timeout(400)
        self.onglet('reco')
        self.loupe()
        self.page.wait_for_timeout(300)
        self.onglet('a_voir')
        self.onglet('discover')
        self.assertEqual(self.js('state.discoverCategory'), 'trending')
        self.assertTrue(self.attendre(lambda: len(self.titres()) > 0))

    def test_precedent_rend_la_page_le_texte_et_les_filtres(self):
        self.ouvrir()
        self.tout()
        self.page.fill('#discover-search', 'dune')
        self.attendre(lambda: len(self.titres()) == 10)
        self.page.select_option('#discover-genre', '878')
        self.attendre(lambda: 0 < len(self.titres()) < 10)
        titres = self.titres()
        self.js(ALLER % 500)
        self.page.wait_for_timeout(300)
        y = self.js('scrollY')
        self.onglet('vu')
        self.loupe()
        self.page.fill('#search', 'zzz')
        self.page.wait_for_timeout(500)
        # De la recherche des vus, puis des vus, retour à « tout »
        self.precedent()
        self.assertEqual((self.js('state.view'), self.ouverte(), self.page.input_value('#search')), ('vu', False, 'zzz'))
        self.precedent()
        self.assertEqual(self.js('[state.view, state.discoverCategory]'), ['discover', 'tout'])
        self.assertEqual((self.page.input_value('#discover-search'), self.page.input_value('#discover-genre')), ('dune', '878'))
        self.assertTrue(self.attendre(lambda: self.titres() == titres))
        self.assertAlmostEqual(self.js('scrollY'), y, delta=80)  # barre refermée, rappel affiché
        self.assertEqual(self.rappel(), ['« dune » ✕', 'genre : science-fiction ✕'])
        # Puis à la catégorie d'où l'on venait
        self.precedent()
        self.assertEqual(self.js('[state.view, state.discoverCategory, document.getElementById("discover-search").value]'), ['discover', 'lyon', ''])

    def test_etape_d_avant_quand_explorer_etait_une_page(self):
        self.ouvrir()
        # Deux étapes d'alors, puis la page rechargée avec la nouvelle version
        self.js('''(() => { const { tout, recherche, decouvrir, ...e } = history.state;
          history.replaceState({ ...e, view: "explorer" }, ""); history.pushState({ ...e, view: "vu", n: 1 }, ""); })()''')
        self.page.reload()
        self.attendre(lambda: self.js('state.films.length > 0'))
        self.page.wait_for_timeout(300)
        self.precedent()
        self.assertEqual(self.js('[state.view, state.discoverCategory, rechercheOuverte()]'), ['discover', 'tout', False])
        self.assertEqual(self.js('document.querySelectorAll(".mode-emploi").length'), 1)

    def test_fiche_ouverte_depuis_la_recherche(self):
        # « Précédent » referme la fiche, puis la recherche
        self.ouvrir()
        self.loupe()
        self.page.fill('#search', 'a')
        self.page.wait_for_timeout(500)
        self.page.click('#grid .card >> nth=0')
        self.page.wait_for_timeout(400)
        self.precedent()
        self.assertEqual(self.js('[document.getElementById("modal-backdrop").classList.contains("open"), rechercheOuverte()]'), [False, True])
        self.precedent()
        self.assertEqual((self.ouverte(), self.js('state.view'), self.page.input_value('#search')), (False, 'a_voir', 'a'))

    def test_echap_referme(self):
        self.ouvrir()
        self.loupe()
        self.page.keyboard.press('Escape')
        self.assertEqual((self.ouverte(), self.curseur()), (False, 'chercher'))


class LoupeOrdinateur(Banc):
    largeur = 1280

    def test_barre_a_sa_place_epinglee_par_la_loupe(self):
        self.ouvrir()
        for vue in ('vu', 'discover'):
            self.page.click('.tab[data-view="%s"]' % vue)
            # Visible sans la loupe (une fois passé le fondu d'une page à l'autre)
            self.assertTrue(self.attendre(lambda: (self.js(BARRE) or {}).get('touche'), 5), vue)
            self.js(ALLER % 1200)
            self.page.wait_for_timeout(200)
            self.assertLess(self.js(BARRE)['haut'], 0, vue)
            y = self.js('scrollY')
            self.page.click('#chercher')
            b = self.js(BARRE)
            self.assertTrue(0 <= b['haut'] <= 20 and b['touche'], (vue, b))
            self.assertEqual(self.js('document.activeElement === champRecherche()'), True)
            self.assertAlmostEqual(self.js('scrollY'), y, delta=2)
            self.page.click('#chercher')
            self.page.wait_for_timeout(300)
            self.assertLess(self.js(BARRE)['haut'], 0, vue)
            self.assertAlmostEqual(self.js('scrollY'), y, delta=2)


if __name__ == '__main__':
    unittest.main()
