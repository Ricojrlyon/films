# Menu flottant en bas de l'écran (une icône par page), bandeau au-dessus de la
# recherche, barres de recherche sans texte (demandés le 2026-12-24)
import re
import unittest
from banc import Banc

PAGES = ['a_voir', 'vu', 'discover', 'explorer', 'reco']
NOMS = ['à voir', 'vus', 'découvrir', 'explorer', 'reco', 'stats']
# Place du menu : écarts avec les bords, hauteur, plus petit bouton, touché sur
# toute la hauteur du menu et au-dessus de tout ?
PLACE = '''(() => { const m = document.getElementById("status-tabs").getBoundingClientRect(), b = [...document.querySelectorAll("#status-tabs .tab")].map(t => [t, t.getBoundingClientRect()]);
  return { bas: Math.round(innerHeight - m.bottom), gauche: Math.round(m.left), droite: Math.round(document.documentElement.clientWidth - m.right),
    haut: m.height, large: Math.min(...b.map(([, r]) => r.width)),
    touche: b.every(([t, r]) => [m.top + 2, r.top + r.height / 2, m.bottom - 2].every(y => t.contains(document.elementFromPoint(r.left + r.width / 2, y)))) }; })()'''
ACTIFS = '[...document.querySelectorAll("#status-tabs .tab.active")].map(t => t.dataset.view || t.dataset.page)'
PRESSES = '[...document.querySelectorAll("#status-tabs .tab[aria-pressed=true]")].map(t => t.dataset.view || t.dataset.page)'
ALLER = 'window.scrollTo({ top: %d, behavior: "instant" });0'


class MenuPetitTelephone(Banc):
    largeur = 320

    def verifier_place(self, ou):
        # Le fondu d'une page à l'autre (0,3 s, startViewTransition) couvre tout
        self.attendre(lambda: self.js(PLACE)['touche'], 3)
        p = self.js(PLACE)
        self.assertTrue(8 <= p['bas'] <= 24, (ou, p))
        self.assertLessEqual(abs(p['gauche'] - p['droite']), 1, (ou, p))
        self.assertGreaterEqual(p['gauche'], 8, (ou, p))
        if self.largeur <= 440:  # sur téléphone, presque toute la largeur
            self.assertLessEqual(p['gauche'], 14, (ou, p))
        self.assertTrue(46 <= p['haut'] <= 52, (ou, p))
        self.assertGreaterEqual(p['large'], 48, (ou, p))
        self.assertTrue(p['touche'], (ou, p))

    def test_une_icone_par_page_toujours_en_bas_de_l_ecran(self):
        self.ouvrir()
        self.assertEqual(self.js('[...document.querySelectorAll("#status-tabs .tab")].map(t => [t.dataset.view || t.dataset.page, t.querySelectorAll("svg").length, t.textContent.trim()])'),
                         [[v, 1, n] for v, n in zip(PAGES + ['stats'], NOMS)])
        # Des icônes, pas des noms (gardés pour les lecteurs d'écran)
        self.assertEqual(self.js('[...document.querySelectorAll(".tab-nom")].map(e => getComputedStyle(e).opacity)'), ['0'] * 6)
        for v in PAGES[1:] + PAGES[:1]:
            self.page.click('.tab[data-view="%s"]' % v)
            self.attendre(lambda: self.js('state.view') == v)
            self.page.mouse.move(2, 2)
            self.assertEqual(self.js('state.view'), v)
            self.assertEqual(self.js(ACTIFS), [v])
            self.page.wait_for_timeout(300)
            self.verifier_place(v)
        self.page.click('.tab[data-view="vu"]')
        self.js(ALLER % 700)
        self.page.wait_for_timeout(200)
        self.assertGreater(self.js('scrollY'), 100)
        self.verifier_place('vus, plus bas')

    def test_menu_sans_ombre_et_legerement_transparent(self):
        self.ouvrir()
        ombres, fond, icone = self.js('''(() => { const s = q => getComputedStyle(document.querySelector(q));
          return [["#status-tabs", "#status-tabs .tab.active"].map(q => s(q).boxShadow), s("#status-tabs").backgroundColor, s("#status-tabs .tab:not(.active)").color]; })()''')
        self.assertEqual(ombres, ['none', 'none'])
        *fond, opacite = [float(n) for n in re.findall(r'[\d.]+', fond)] + [1.0] * (not fond.startswith('rgba'))
        self.assertTrue(0.7 <= opacite <= 0.9, opacite)
        # Icônes lisibles même quand une affiche blanche passe dessous (WCAG : 4,5)
        def lum(c):
            return sum(p * (v / 255 / 12.92 if v <= 10 else ((v / 255 + 0.055) / 1.055) ** 2.4) for p, v in zip((0.2126, 0.7152, 0.0722), c))
        icone = [float(n) for n in re.findall(r'[\d.]+', icone)][:3]
        dessous = [opacite * v + (1 - opacite) * 255 for v in fond]
        self.assertGreaterEqual((lum(icone) + 0.05) / (lum(dessous) + 0.05), 4.5)

    def test_bandeau_au_dessus_de_la_recherche(self):
        self.ouvrir()
        for v in ('a_voir', 'vu'):
            self.page.click('.tab[data-view="%s"]' % v)
            self.page.wait_for_timeout(300)
            r = self.js('''["#bandeau-page", "#search", "#filter-toggle", ".results-header"].map(s => { const b = document.querySelector(s).getBoundingClientRect(); return [b.top, b.bottom]; })''')
            bandeau, champ, filtres, resultats = r
            self.assertLess(bandeau[1], champ[0], v)
            self.assertLess(champ[1], resultats[0], v)
            self.assertTrue(filtres[0] < champ[1] and champ[0] < filtres[1], '« + filtres » passé à la ligne')
        # Les filtres s'ouvrent juste sous la barre de recherche
        self.page.click('#filter-toggle')
        self.page.wait_for_timeout(300)
        self.assertGreater(self.js('document.getElementById("filter-panel").getBoundingClientRect().top - document.getElementById("search").getBoundingClientRect().bottom'), 0)
        # Ailleurs, pas de barre vide
        self.page.click('.tab[data-view="reco"]')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.js('document.querySelector(".filter-bar").offsetHeight'), 0)


class Menu(MenuPetitTelephone):
    largeur = 1280

    def test_une_page_s_ouvre_en_haut_et_precedent_rend_la_place(self):
        self.ouvrir()
        self.page.click('.tab[data-view="vu"]')
        self.page.wait_for_timeout(300)
        self.js(ALLER % 500)
        self.page.wait_for_timeout(300)
        y = self.js('Math.round(scrollY)')
        self.assertGreater(y, 100)
        self.page.click('.tab[data-view="explorer"]')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.js('scrollY'), 0)
        self.page.go_back()
        self.page.wait_for_timeout(600)
        self.assertEqual([self.js('state.view'), self.js('Math.round(scrollY)')], ['vu', y])

    def test_depuis_les_stats_le_menu_ramene_a_la_collection(self):
        self.ouvrir()
        self.page.click('.tab[data-page="stats"]')
        self.page.wait_for_timeout(1000)
        self.verifier_place('stats')
        # Une seule icône allumée, celle des stats
        self.assertEqual(self.js(ACTIFS), ['stats'])
        self.assertEqual(self.js('getComputedStyle(document.querySelector("#status-tabs .tab.active")).backgroundColor'), 'rgb(200, 255, 58)')
        self.attendre(lambda: self.js(PRESSES) == ['stats'], 3)
        self.assertEqual(self.js(PRESSES), ['stats'], 'lecteurs d\'écran')
        self.js(ALLER % 2000)
        self.page.wait_for_timeout(300)
        self.page.click('.tab[data-view="vu"]')
        self.page.wait_for_timeout(1000)
        self.assertEqual(self.js('[state.view, document.getElementById("stats-page").classList.contains("active"), document.getElementById("collection-page").style.display, Math.round(scrollY)]'),
                         ['vu', False, '', 0])
        self.assertEqual(self.js(ACTIFS), ['vu'])
        self.page.go_back()
        self.page.wait_for_timeout(600)
        self.assertTrue(self.js('document.getElementById("stats-page").classList.contains("active")'), '« précédent » ne rend pas les stats')
        self.assertEqual(self.js(ACTIFS), ['stats'])
        # « précédent » encore : la page d'où l'on était parti
        self.page.go_back()
        self.page.wait_for_timeout(600)
        self.assertEqual([self.js('document.getElementById("stats-page").classList.contains("active")'), self.js(ACTIFS)], [False, ['a_voir']])

    def test_stats_depuis_le_menu_seulement(self):
        # Boutons « collection » et « stats » du haut retirés le 2026-12-24
        self.ouvrir()
        self.assertEqual(self.js('[...document.querySelectorAll(".masthead button")].map(b => b.id)'), ['nav-admin'])
        self.page.click('.tab[data-view="vu"]')
        self.page.wait_for_timeout(300)
        self.js(ALLER % 700)
        self.page.wait_for_timeout(200)
        self.page.click('.tab[data-page="stats"]')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.js('Math.round(scrollY)'), 0, 'les stats ne s\'ouvrent pas en haut')
        # Une filmographie ouverte depuis les stats n'allume aucune icône ;
        # « retour » rend les stats
        self.page.locator('#director-chart-m .name-link, #director-chart-f .name-link').first.click()
        self.assertTrue(self.attendre(lambda: self.js('state.view') == 'person'))
        self.assertEqual(self.js(ACTIFS), [])
        self.page.click('#person-back')
        self.assertTrue(self.attendre(lambda: self.js(ACTIFS) == ['stats']))
        # Une stat cliquée ouvre « vus »
        self.page.locator('#genre-chart .bar-row').first.click()
        self.assertTrue(self.attendre(lambda: self.js(ACTIFS) == ['vu']))

    def test_ne_cache_ni_le_pied_de_page_ni_une_fiche(self):
        self.ouvrir()
        self.js(ALLER % 99999)
        self.page.wait_for_timeout(300)
        self.assertGreaterEqual(self.js('document.getElementById("status-tabs").getBoundingClientRect().top - document.getElementById("footer-haut").getBoundingClientRect().bottom'), 0)
        self.js(ALLER % 0)
        self.page.locator('#grid .card').first.click()
        self.page.wait_for_timeout(600)
        self.assertFalse(self.js(PLACE)['touche'], 'le menu passe par-dessus la fiche')

    def test_barres_de_recherche_sans_texte(self):
        self.ouvrir()
        self.decouvrir()
        self.page.wait_for_timeout(300)
        champs = self.js('[...document.querySelectorAll(".search-input")].map(e => [e.id, e.placeholder, !!e.getAttribute("aria-label")])')
        self.assertEqual(champs, [['search', '', True], ['discover-search', '', True], ['explorer-search', '', True]])


class MenuTelephone(Menu):
    largeur = 375


if __name__ == '__main__':
    unittest.main()
