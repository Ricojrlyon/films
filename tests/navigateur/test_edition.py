# Mode édition, jusqu'à l'enregistrement : ajouter, supprimer, re-matcher, avec
# le faux GitHub du banc (faux token, rien ne sort). Chaque test lit ce qui est
# arrivé « sur GitHub », et vérifie que les autres films n'ont pas bougé.
import json, unittest
from banc import Banc


class Edition(Banc):
    def pret(self, accepter=True):
        self.ouvrir_en_ligne()
        self.assertTrue(self.deverrouiller(), 'déverrouillage')
        self.dialogues = []
        self.page.on('dialog', lambda d: (self.dialogues.append(d.message), d.accept() if accepter else d.dismiss()))
        self.avant = self.github()

    # ---- ce que contient GitHub
    def github(self):
        return json.loads(self.js('__gh.contenu'))['films']

    def film(self, id_):
        return next((f for f in self.github() if f['id'] == id_), None)

    def journal(self):
        return self.js('__gh.journal')

    def attendre_envoi(self, n=1):
        self.attendre(lambda: len(self.journal()) >= n)
        self.assertGreaterEqual(len(self.journal()), n, 'rien n\'a été envoyé à GitHub')
        self.page.wait_for_timeout(300)

    def autres_intacts(self, *sauf):
        """Tous les autres films : mêmes données, même ordre."""
        garde = lambda films: [f for f in films if f['id'] not in sauf]
        self.assertEqual([f['id'] for f in garde(self.github())], [f['id'] for f in garde(self.avant)])
        self.assertEqual(garde(self.github()), garde(self.avant))

    def local(self, id_):
        return self.page.evaluate('id => state.films.findIndex(f => f.id === id)', id_)

    # ---- gestes
    def vus(self):
        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.js('state.view === "vu" && state.filtered.length > 5'))
        return self.js('state.filtered.slice(0, 6).map(f => f.id)')

    def ouvre(self, id_):
        self.page.evaluate('id => openModal(state.films.find(f => f.id === id))', id_)
        self.attendre(lambda: self.js('!!document.querySelector(".edit-form .edit-save")'))

    def cherche(self, rang=0):
        """Fiche d'un film absent de la collection (résultats simulés : movie-5001, 5002…)."""
        self.explorer()
        self.page.fill('#explorer-search', 'dune')
        self.attendre(lambda: len(self.titres()) > 5)
        self.page.locator('#grid .card').nth(rang).click()
        self.attendre(lambda: self.js('!!document.querySelector("[data-action=show_vu_form]")'))

    def remplit_vu(self, note=None, lieu='', annee=None, mois=''):
        self.page.click('[data-action="show_vu_form"]')
        if note:
            self.page.click('#tmdb-add-rating-chips .rating-chip[data-rating="%d"]' % note)
        self.page.select_option('#tmdb-add-lieu', lieu)
        if annee:
            self.page.fill('#tmdb-add-year', annee)
            self.page.select_option('#tmdb-add-month', mois)

    def rematche(self, id_):
        self.ouvre(id_)
        self.page.click('.edit-form .edit-rematch')
        self.attendre(lambda: self.js('document.querySelectorAll("#rematch-results .search-result").length > 0'))
        self.page.locator('#rematch-results .search-result').first.click()

    # ---- ajouter
    def test_ajouter_a_voir(self):
        self.pret()
        self.cherche()
        self.page.click('[data-action="add_avoir"]')
        self.attendre_envoi()
        self.assertEqual(self.journal(), [200])
        self.assertEqual(self.github()[0]['id'], 'movie-5001', 'un ajout se fait en tête')
        self.assertEqual(self.film('movie-5001')['user'], {'statut': 'a_voir', 'rating': None, 'favorite': False,
                                                           'lieu': None, 'date_vue': None, 'date_vue_label': None})
        self.autres_intacts('movie-5001')
        self.page.click('.tab[data-view="a_voir"]')
        self.attendre(lambda: self.titres()[:1] == ['Film 5001'])
        self.assertEqual(self.titres()[0], 'Film 5001')

    def test_ajouter_vu_garde_note_lieu_et_date(self):
        self.pret()
        self.cherche()
        self.remplit_vu(note=4, lieu='Cinéma', annee='2025', mois='03')
        self.page.click('#tmdb-add-save')
        self.attendre_envoi()
        self.assertEqual(self.film('movie-5001')['user'], {'statut': 'vu', 'rating': 4, 'favorite': False, 'lieu': 'Cinéma',
                                                           'date_vue': '2025-03', 'date_vue_label': 'Mars 2025'})
        self.autres_intacts('movie-5001')

    def test_ajouter_un_coup_de_coeur_d_avant_2022(self):
        self.pret()
        self.cherche(1)
        self.remplit_vu(note=6, lieu='Disque dur')
        self.page.check('#tmdb-add-before')
        self.page.click('#tmdb-add-save')
        self.attendre_envoi()
        self.assertEqual(self.film('movie-5002')['user'], {'statut': 'vu', 'rating': 6, 'favorite': True, 'lieu': 'Disque dur',
                                                           'date_vue': 'before-2022', 'date_vue_label': 'avant 2022'})

    def test_ajouter_malgre_un_conflit(self):
        self.pret()
        autre = self.avant[3]['id']
        self.page.evaluate('id => __gh.ailleurs(id, 1)', autre)  # noté sur un autre appareil
        self.cherche()
        self.remplit_vu(note=5, annee='2025', mois='01')
        self.page.click('#tmdb-add-save')
        self.attendre_envoi(2)
        self.assertEqual(self.journal(), [409, 200])
        self.assertEqual(self.film('movie-5001')['user']['rating'], 5, 'la note faite ici')
        self.assertEqual(self.film(autre)['user']['rating'], 1, 'la note faite ailleurs')
        self.autres_intacts('movie-5001', autre)

    def test_ajout_en_echec_puis_reussi(self):
        self.pret()
        self.cherche()
        self.js('(() => { __gh.panne = 500; })()')
        self.page.click('[data-action="add_avoir"]')
        self.attendre_envoi()
        self.assertEqual(self.local('movie-5001'), -1, 'film gardé dans la collection alors que l\'envoi a échoué')
        self.assertEqual(self.github(), self.avant)
        self.assertIn('erreur', self.js('document.getElementById("toast").textContent'))
        self.js('(() => { __gh.panne = 0; })()')
        self.page.click('[data-action="add_avoir"]')
        self.attendre_envoi(2)
        self.assertEqual(self.journal(), [500, 200])
        self.assertIsNotNone(self.film('movie-5001'))

    def test_passer_un_film_a_voir_en_vu(self):
        self.pret()
        id_ = self.js('state.films.find(f => f.user?.statut === "a_voir").id')
        self.ouvre(id_)
        self.page.click('.edit-form .radio-btn[data-value="vu"]')
        self.page.click('.edit-form .rating-chip[data-rating="6"]')
        self.page.select_option('.edit-form select[data-field="lieu"]', 'Stremio')
        self.page.fill('#edit-date-year', '2025')
        self.page.select_option('#edit-date-month', '11')
        self.page.click('.edit-form .edit-save')
        self.attendre_envoi()
        u = self.film(id_)['user']
        self.assertEqual([u['statut'], u['rating'], u['favorite'], u['lieu'], u['date_vue']], ['vu', 6, True, 'Stremio', '2025-11'])
        self.autres_intacts(id_)

    # ---- supprimer
    def test_supprimer(self):
        self.pret()
        id_ = self.vus()[0]
        self.ouvre(id_)
        self.page.click('.edit-form .edit-delete')
        self.attendre_envoi()
        self.assertEqual(self.journal(), [200])
        self.assertEqual(len(self.dialogues), 1, 'une confirmation est demandée')
        self.assertIsNone(self.film(id_), 'le film est toujours sur GitHub')
        self.assertEqual(self.local(id_), -1)
        self.assertEqual(len(self.github()), len(self.avant) - 1)
        self.autres_intacts(id_)

    def test_supprimer_puis_renoncer(self):
        self.pret(accepter=False)
        id_ = self.vus()[0]
        self.ouvre(id_)
        self.page.click('.edit-form .edit-delete')
        self.page.wait_for_timeout(500)
        self.assertEqual(len(self.dialogues), 1)
        self.assertEqual(self.journal(), [], 'envoi malgré « annuler »')
        self.assertGreaterEqual(self.local(id_), 0)

    def test_supprimer_malgre_un_conflit(self):
        self.pret()
        id_, autre = self.vus()[:2]
        self.page.evaluate('id => __gh.ailleurs(id, 2)', autre)
        self.ouvre(id_)
        self.page.click('.edit-form .edit-delete')
        self.attendre_envoi(2)
        self.assertEqual(self.journal(), [409, 200])
        self.assertIsNone(self.film(id_), 'la fusion a remis le film supprimé')
        self.assertEqual(self.film(autre)['user']['rating'], 2, 'la note faite ailleurs')
        self.autres_intacts(id_, autre)

    def test_suppression_en_echec(self):
        self.pret()
        id_ = self.vus()[0]
        place = self.local(id_)
        self.ouvre(id_)
        self.js('(() => { __gh.panne = 500; })()')
        self.page.click('.edit-form .edit-delete')
        self.attendre_envoi()
        self.assertEqual(self.local(id_), place, 'le film doit revenir à sa place')
        self.assertEqual(self.github(), self.avant)

    # ---- re-matcher
    def test_rematcher_garde_note_date_et_lieu(self):
        self.pret()
        id_ = self.vus()[0]
        ancien, place = self.film(id_), self.local(id_)
        self.rematche(id_)
        self.attendre_envoi()
        self.assertEqual(self.journal(), [200])
        self.assertIsNone(self.film(id_), 'l\'ancienne fiche est restée')
        nouveau = self.film('movie-5001')
        self.assertEqual(nouveau['user'], ancien['user'])
        self.assertEqual(nouveau['title'], 'Film 5001', 'la nouvelle fiche')
        self.assertEqual(nouveau['source'].get('added_at'), ancien['source'].get('added_at'), 'date d\'ajout')
        self.assertEqual(self.local('movie-5001'), place, 'même place dans l\'ordre d\'ajout')
        self.assertEqual(len(self.github()), len(self.avant))
        self.autres_intacts(id_, 'movie-5001')

    def test_rematcher_malgre_un_conflit(self):
        self.pret()
        id_, autre = self.vus()[:2]
        ancien = self.film(id_)
        self.page.evaluate('id => __gh.ailleurs(id, 2)', autre)
        self.rematche(id_)
        self.attendre_envoi(2)
        self.assertEqual(self.journal(), [409, 200])
        self.assertIsNone(self.film(id_), 'la fusion a remis l\'ancienne fiche')
        self.assertEqual(self.film('movie-5001')['user'], ancien['user'])
        self.assertEqual(self.film(autre)['user']['rating'], 2)
        self.assertEqual(len(self.github()), len(self.avant))

    def test_rematcher_vers_un_film_deja_la(self):
        self.pret()
        a, b = self.vus()[:2]
        self.rematche(a)
        self.attendre_envoi()
        self.rematche(b)  # la même fiche TMDB
        self.page.wait_for_timeout(500)
        self.assertEqual(self.journal(), [200], 'un second exemplaire a été envoyé')
        self.assertIn('déjà dans ta collection', self.js('document.getElementById("rematch-status").textContent'))
        self.assertIsNotNone(self.film(b))

    def test_rematch_en_echec(self):
        self.pret()
        id_ = self.vus()[0]
        place = self.local(id_)
        self.js('(() => { __gh.panne = 500; })()')
        self.rematche(id_)
        self.attendre_envoi()
        self.assertEqual(self.local(id_), place, 'l\'ancienne fiche doit revenir')
        self.assertEqual(self.local('movie-5001'), -1)
        self.assertEqual(self.github(), self.avant)
        self.assertIn('erreur', self.js('document.getElementById("rematch-status").textContent'))


    # ---- échec d'enregistrement (audit, lot 4)
    def test_une_note_jamais_envoyee_n_ecrase_pas_l_autre_appareil(self):
        self.pret()
        a, b = self.vus()[:2]
        self.ouvre(a)
        self.js('(() => { __gh.panne = 500; })()')
        self.page.click('.edit-form .rating-chip:not(.active)[data-rating="5"], .edit-form .rating-chip:not(.active)[data-rating="4"]')
        self.page.click('.edit-form .edit-save')
        self.attendre_envoi()
        self.assertIn('erreur', self.js('document.querySelector(".edit-form-error").textContent'))
        self.assertTrue(self.js('document.getElementById("modal-backdrop").classList.contains("open")'), 'la saisie reste à l\'écran')
        self.js('(() => { __gh.panne = 0; })()')
        self.page.keyboard.press('Escape')
        self.page.evaluate('id => __gh.ailleurs(id, 1)', a)  # noté sur l'autre appareil
        self.ouvre(b)
        self.page.select_option('.edit-form select[data-field="lieu"]', 'Stremio')
        self.page.click('.edit-form .edit-save')
        self.attendre_envoi(3)
        self.assertEqual(self.journal(), [500, 409, 200])
        self.assertEqual(self.film(a)['user']['rating'], 1, 'la note faite ailleurs')
        self.assertEqual(self.film(b)['user']['lieu'], 'Stremio')

    # ---- dates saisies
    def test_dates_impossibles_refusees_dans_la_fiche(self):
        self.pret()
        id_ = self.vus()[0]
        self.page.clock.set_fixed_time('2026-05-10T12:00:00')
        self.ouvre(id_)
        erreur = lambda: self.js('(() => { const e = document.querySelector(".edit-form-error"); return e.style.display === "none" ? "" : e.textContent; })()')
        for annee, mois, attendu in (('2026', '12', 'décembre 2026 n\'est pas encore arrivé'), ('', '03', 'ajoute l\'année')):
            self.page.fill('#edit-date-year', annee)
            self.page.select_option('#edit-date-month', mois)
            self.page.click('.edit-form .edit-save')
            self.page.wait_for_timeout(300)
            self.assertIn(attendu, erreur())
        self.assertEqual(self.journal(), [], 'une date impossible a été envoyée')
        self.page.fill('#edit-date-year', '2026')
        self.page.select_option('#edit-date-month', '05')
        self.page.click('.edit-form .edit-save')
        self.attendre_envoi()
        self.assertEqual(self.film(id_)['user']['date_vue'], '2026-05')

    def test_dates_impossibles_refusees_a_l_ajout(self):
        self.pret()
        self.page.clock.set_fixed_time('2026-05-10T12:00:00')
        self.cherche()
        self.remplit_vu(note=4, annee='2026', mois='12')
        self.page.click('#tmdb-add-save')
        self.page.wait_for_timeout(300)
        self.assertIn('n\'est pas encore arrivé', self.js('document.getElementById("toast").textContent'))
        self.page.fill('#tmdb-add-year', '')
        self.page.click('#tmdb-add-save')
        self.page.wait_for_timeout(300)
        self.assertIn('ajoute l\'année', self.js('document.getElementById("toast").textContent'))
        self.assertEqual(self.journal(), [])

    # ---- cadenas
    def test_cadenas_vert_sur_toutes_les_pages(self):
        # Il s'éteignait au premier changement de page, mode édition ouvert
        self.pret()
        vert = lambda: self.js('document.getElementById("nav-admin").classList.contains("active")')
        self.assertTrue(vert())
        for page in ('[data-page="stats"]', '[data-view="vu"]'):
            self.page.click('.tab' + page)
            self.page.wait_for_timeout(300)
            self.assertTrue(vert(), page)

    # ---- bouton « enrichir » retiré
    def test_plus_de_bouton_enrichir(self):
        self.pret()
        self.page.click('.tab[data-page="stats"]')
        self.attendre(lambda: self.js('!!document.querySelector("#gender-balance .gender-repartition")'))
        self.assertNotIn('enrichir', self.js('document.getElementById("stats-page").textContent'))


if __name__ == '__main__':
    unittest.main()
