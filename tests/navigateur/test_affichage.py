# Défauts d'affichage relevés par l'audit du 2026-12-24 (lot 1), sur
# ordinateur et sur téléphone.
import json, unittest
from banc import Banc, SITE

FICHE = 'document.getElementById("modal-backdrop")'


class Affichage(Banc):
    def stats(self):
        self.ouvrir()
        self.page.click('.nav-btn[data-page="stats"]')
        self.attendre(lambda: self.js('!!document.querySelector("#gender-balance .gender-repartition")'))

    def vus(self):
        self.ouvrir()
        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.js('state.view === "vu" && document.querySelectorAll("#grid .card").length > 3'))

    def fiche(self, i):
        self.page.locator('#grid .card').nth(i).click()
        self.attendre(lambda: self.js(FICHE + '.classList.contains("open")'))

    def ferme(self):
        self.attendre(lambda: not self.js(FICHE + '.classList.contains("open")'))
        self.page.wait_for_timeout(100)

    # ---- fiche
    def test_une_fiche_s_ouvre_toujours_en_haut(self):
        self.page.set_viewport_size({'width': self.largeur, 'height': 420})  # la fiche dépasse l'écran
        self.vus()
        for fermer in (lambda: self.page.keyboard.press('Escape'), self.page.go_back):
            self.fiche(0)
            self.js(FICHE + '.scrollTop = 300')
            self.assertGreater(self.js(FICHE + '.scrollTop'), 50, 'la fiche ne défile pas : test sans objet')
            fermer()
            self.ferme()
            self.fiche(1)
            self.assertEqual(self.js(FICHE + '.scrollTop'), 0)
            self.page.keyboard.press('Escape')
            self.ferme()

    def test_retour_d_une_filmographie_la_fiche_reprend_sa_place(self):
        self.page.set_viewport_size({'width': self.largeur, 'height': 420})
        self.vus()
        self.fiche(0)
        self.js(FICHE + '.scrollTop = 200')
        y = self.js(FICHE + '.scrollTop')
        self.assertGreater(y, 50)
        self.js('document.querySelector("#modal-body .cast-list a, #modal-body .cast-list button").click()')
        self.attendre(lambda: self.js('state.view === "person"'))
        self.page.wait_for_timeout(300)
        self.page.go_back()
        self.attendre(lambda: self.js(FICHE + '.classList.contains("open")'))
        self.assertEqual(self.js(FICHE + '.scrollTop'), y)

    def test_etoiles_entieres_dans_la_carte_ta_note(self):
        self.ouvrir()
        self.js('openModal(state.films.find(f => f.user?.statut === "vu" && f.user.rating === 4 && f.tmdb_rating))')
        for largeur in (320, 360, 375, 390, 412, 430, 480, 760, 1280):
            self.page.set_viewport_size({'width': largeur, 'height': 850})
            self.page.wait_for_timeout(100)
            reste = self.js('''(() => { const c = document.querySelector(".rating-cell"), e = c.querySelector(".star-empty");
                return c.clientWidth - e.offsetLeft - e.offsetWidth; })()''')
            self.assertGreaterEqual(reste, 8, 'à %d px de large' % largeur)

    def test_ticket_a_voir_sans_repetition(self):
        self.ouvrir()
        self.js('openModal(state.films.find(f => f.user?.statut === "a_voir"))')
        self.assertEqual(self.js('document.querySelector(".viewing-card-status").textContent'), 'à voir')
        self.assertNotIn('à voir', self.js('document.querySelector(".viewing-card-text").textContent').lower())

    # ---- filtres et messages
    def test_reset_garde_l_onglet(self):
        self.vus()
        self.page.click('#filter-toggle')
        self.page.select_option('#filter-lieu', 'Cinéma')
        self.page.select_option('#sort', 'title_asc')
        self.page.wait_for_timeout(200)
        self.page.click('#filter-reset')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.js('[state.view, state.filters.status, state.filters.lieu, state.sort]'), ['vu', 'vu', '', 'date_vue_desc'])
        self.assertEqual(self.page.input_value('#sort'), 'date_vue_desc')
        self.assertEqual(self.js('state.filtered.length'), self.js('state.films.filter(f => f.user?.statut === "vu").length'))
        self.assertEqual(self.js('document.querySelector("#status-tabs .tab.active").dataset.view'), 'vu')

    def test_reset_sur_a_voir(self):
        self.ouvrir()
        self.page.fill('#search', 'zzzz')
        self.page.wait_for_timeout(400)
        self.page.click('#filter-toggle')
        self.page.click('#filter-reset')
        self.page.wait_for_timeout(300)
        self.assertEqual(self.js('[state.view, state.filters.search, state.sort]'), ['a_voir', '', 'added_desc'])
        self.assertEqual(self.page.input_value('#search'), '')

    def test_un_second_message_reste_affiche(self):
        self.ouvrir()
        visible = lambda: self.js('document.getElementById("toast").classList.contains("show")')
        self.js('showToast("un")')
        self.page.wait_for_timeout(3000)
        self.js('showToast("deux")')
        self.page.wait_for_timeout(1200)  # le minuteur du premier est passé
        self.assertTrue(visible(), 'le second message a disparu avec le premier')
        self.assertTrue(self.attendre(lambda: not visible(), 4), 'le message ne disparaît plus')

    # ---- stats
    def test_virgules_partout(self):
        self.stats()
        for sel in ('#stats-numbers', '#year-review .year-review-numbers', '#months-axis', '#genre-rating-chart', '#gender-balance'):
            self.assertNotRegex(self.js('document.querySelector(%s).textContent' % json.dumps(sel)), r'\d\.\d', sel)
        self.js('openModal(state.films.find(f => f.user?.statut === "vu" && f.user.rating === 5 && f.tmdb_rating % 1))')
        notes = self.js('document.querySelector(".ratings-row").textContent')
        self.assertIn('9,5', notes)
        self.assertNotRegex(notes, r'\d\.\d')

    def test_la_page_stats_ne_deborde_pas(self):
        self.stats()
        for largeur in (390, 761, 1024, 1280, 1366, 1920):
            self.page.set_viewport_size({'width': largeur, 'height': 850})
            self.page.wait_for_timeout(200)
            self.assertEqual(self.js('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0, 'à %d px' % largeur)

    def test_pays_autant_de_films_au_clic_qu_affiches(self):
        self.stats()
        for graphique, cle in (('origin-chart', 'country'), ('director-country-chart', 'dirCountry')):
            for i in (0, 1, 3):
                barre = self.page.locator('#%s .bar-row' % graphique).nth(i)
                annonce = int(barre.locator('.bar-value').text_content())
                barre.click()
                self.attendre(lambda: self.js('state.view === "vu" && !document.getElementById("stats-page").classList.contains("active")'))
                self.assertTrue(self.js('state.filters.' + cle))
                self.assertEqual(self.js('state.filtered.length'), annonce, '%s, barre %d' % (graphique, i + 1))
                self.page.go_back()
                self.attendre(lambda: self.js('document.getElementById("stats-page").classList.contains("active")'))

    def test_annee_dont_les_mois_manquent(self):
        # 2021 : 4 films, dont un seul avec son mois
        donnees = json.loads((SITE / 'films.json').read_text(encoding='utf-8'))
        vus = [f for f in donnees['films'] if (f.get('user') or {}).get('statut') == 'vu'][:4]
        for f, date in zip(vus, ('2021', '2021', '2021', '2021-11')):
            f['user']['date_vue'] = date
        corps = json.dumps(donnees, ensure_ascii=False)
        self.ctx.route('**/films.json*', lambda route, req: route.fulfill(body=corps, content_type='application/json'))
        self.stats()
        puces = self.js('document.getElementById("months-axis").textContent.replace(/\\s+/g, " ")')
        self.assertIn('2021 mois inconnus', puces)
        self.assertRegex(puces, r'2025 \d+,\d/mois')
        self.page.click('#year-review-years button[data-year="2021"]')
        fait = self.page.locator('#year-review .yr-fact').filter(has_text='mois le plus chargé').text_content()
        self.assertNotIn('novembre', fait)
        self.assertIn('3 films sur 4', fait)
        self.page.click('#annee-ouvrir')
        self.attendre(lambda: self.js('!!annee'))
        self.assertEqual(self.js('annee.d.moisTop'), -1, 'écran des mois affiché sans les mois')


class AffichageTelephone(Affichage):
    largeur = 390

    def test_ton_annee_tete_a_cote_de_la_pellicule(self):
        self.stats()
        self.page.click('#annee-ouvrir')
        self.attendre(lambda: self.js('!!annee'))
        self.page.click('#annee-suiv')
        self.page.click('#annee-suiv')
        self.attendre(lambda: self.js('!!document.querySelector(".annee-pellicule")'))
        self.page.wait_for_timeout(200)
        r = self.js('''(() => { const b = e => e.getBoundingClientRect(), t = document.querySelector(".annee-tete"), p = [...document.querySelectorAll(".annee-pellicule")].map(b);
            const croix = [...t.querySelectorAll("button")].pop(), z = document.createRange(); z.selectNodeContents(croix);
            const barres = b(document.getElementById("annee-barres"));
            return { logo: b(t.firstElementChild).left - p[0].right, croix: p[1].left - z.getBoundingClientRect().right, barres: Math.min(barres.left - p[0].right, p[1].left - barres.right) }; })()''')
        for nom, ecart in r.items():
            self.assertGreaterEqual(ecart, 0, '%s sous la pellicule : %s' % (nom, r))

    def test_numero_1_du_top_entier(self):
        self.stats()
        place = self.js('''(() => { const c = document.querySelector("#year-review .year-review-top"), f = c.querySelector(".year-best-film");
            return f.getBoundingClientRect().left - c.getBoundingClientRect().left + parseFloat(getComputedStyle(f, "::before").left); })()''')
        self.assertGreaterEqual(place, 3, 'le numéro 1 commence hors du cadre')


if __name__ == '__main__':
    unittest.main()
