# Recherche et affichage demandés le 2026-11-13 (TMDB simulé, banc.py) :
# - la case de Découvrir cherche dans la catégorie affichée seulement ;
# - sa catégorie « tout » (une page, « explorer », jusqu'au 2026-12-27) cherche dans tout TMDB ;
# - 5 films par ligne au plus, pas de « + » devant « découvrir » ;
# - la fiche donne le mois et l'année de sortie.
import json, unittest
from banc import Banc

# Programme de Lyon simulé : deux films, séances en 2099 (toujours à venir)
PROGRAMME = {
    'genere': '2099-01-01T00:00:00Z', 'du': '2099-01-01', 'jours': 7,
    'salles': [{'code': 'P0017', 'nom': 'Lumière Terreaux', 'url': 'https://www.allocine.fr/'}],
    'films': [
        {'titre': 'Dune deux', 'tmdb': 7001, 'titre_tmdb': 'Dune deux', 'original_title': 'Dune: Part Two',
         'salles': {'P0017': [['2099-01-02T20:00', 'VO']]}, 'release_date': '2024-02-28', 'genre_ids': [878]},
        {'titre': 'Un autre film', 'tmdb': 7002, 'titre_tmdb': 'Un autre film', 'original_title': 'Un autre film',
         'salles': {'P0017': [['2099-01-02T18:00', 'VF']]}, 'release_date': '2025-05-01', 'genre_ids': [18]},
    ],
}


class Recherche(Banc):
    def setUp(self):
        super().setUp()
        corps = json.dumps(PROGRAMME, ensure_ascii=False)
        self.ctx.route('**/cinemas_lyon.json*', lambda route, req: route.fulfill(body=corps, content_type='application/json'))

    def recherches_tmdb(self):
        return [u for u in self.requetes_tmdb if '/search/' in u]

    def test_decouvrir_a_lyon_ne_montre_que_les_films_a_lyon(self):
        self.ouvrir()
        self.decouvrir()
        self.attendre(lambda: self.titres() == ['Dune deux', 'Un autre film'] or self.titres() == ['Un autre film', 'Dune deux'])
        self.assertEqual(self.page.get_attribute('#discover-search', 'aria-label'), 'chercher dans « à lyon »')
        self.chercher()
        self.page.fill('#discover-search', 'dune')
        self.attendre(lambda: self.titres() == ['Dune deux'])
        self.assertEqual(self.titres(), ['Dune deux'], 'résultats hors du programme de Lyon')
        self.assertEqual(self.recherches_tmdb(), [], 'recherche dans tout TMDB')
        # Titre d'origine aussi, et la pastille « à lyon » reste active
        self.page.fill('#discover-search', 'part two')
        self.attendre(lambda: self.titres() == ['Dune deux'])
        self.assertEqual(self.titres(), ['Dune deux'])
        self.assertTrue(self.js('document.querySelector(".pastille[data-cat=lyon]").classList.contains("active")'))

    def test_decouvrir_au_cinema_cherche_dans_sa_liste(self):
        self.ouvrir()
        self.decouvrir()
        self.page.click('.pastille[data-cat="now_playing"]')
        self.attendre(lambda: len(self.titres()) > 5)
        self.assertEqual(self.page.get_attribute('#discover-search', 'aria-label'), 'chercher dans « au cinéma »')
        self.chercher()
        self.page.fill('#discover-search', 'affiche 7')
        self.attendre(lambda: self.titres() == ['À l’affiche 7'])
        self.assertEqual(self.titres(), ['À l’affiche 7'])
        self.assertEqual(self.recherches_tmdb(), [])

    def test_plus_rien_de_canal_plus(self):
        # Retiré le 2026-12-24 (demande du propriétaire) : robot, étiquette sur
        # les affiches, catégorie de Découvrir, compteurs du haut de page
        demandes = []
        self.page.on('request', lambda r: 'canal' in r.url.lower() and demandes.append(r.url))
        self.ctx.add_init_script('localStorage.setItem("films_canal_fr", JSON.stringify({ ts: Date.now(), fournisseurs: "381|350", ids: ["movie-1"] }))')
        self.ouvrir()
        reste = lambda: self.js('(document.documentElement.outerHTML.match(/.{0,40}(canal ?\\+|canal-badge|data-cat="canal").{0,20}/gi) || []).slice(0, 3)')
        for v in ('a_voir', 'vu', 'discover', 'reco'):
            self.page.click('.tab[data-view="%s"]' % v)
            self.assertTrue(self.attendre(lambda: self.js('state.view') == v), v)
            self.page.wait_for_timeout(400)
            self.assertEqual(reste(), [], v)
        self.assertEqual(self.js('[...document.querySelectorAll("#discover-categories .pastille")].map(b => b.textContent)'),
                         ['à lyon', 'au cinéma', 'tendances', 'prochainement', 'tout'])
        self.assertEqual(demandes, [])
        self.assertIsNone(self.js('localStorage.getItem("films_canal_fr")'), 'ancienne liste gardée dans le navigateur')

    def test_tout_cherche_partout_ce_qui_est_deja_tape(self):
        self.ouvrir()
        self.decouvrir()
        self.attendre(lambda: len(self.titres()) == 2)
        self.chercher()
        self.page.fill('#discover-search', 'dune')
        self.attendre(lambda: self.titres() == ['Dune deux'])
        self.tout()
        self.assertEqual(self.page.input_value('#discover-search'), 'dune', 'texte perdu')
        self.assertTrue(self.attendre(lambda: len(self.titres()) == 10), self.titres())
        self.assertEqual(self.titres()[:2], ['dune 1', 'dune 2'])
        self.assertTrue(self.recherches_tmdb())
        self.assertEqual(self.page.get_attribute('#discover-search', 'aria-label'), 'chercher un film, une série, un·e réal')
        # « précédent » depuis une autre page ramène la recherche
        self.page.click('.tab[data-view="vu"]')
        self.page.wait_for_timeout(300)
        self.page.go_back()
        self.assertTrue(self.attendre(lambda: self.js('state.discoverCategory') == 'lyon' or len(self.titres()) == 10))
        # Une autre catégorie repart de sa liste
        self.page.click('.pastille[data-cat="now_playing"]')
        self.assertTrue(self.attendre(lambda: len(self.titres()) > 10), self.titres())
        self.assertEqual(self.page.input_value('#discover-search'), '')

    def test_pas_de_plus_devant_decouvrir(self):
        self.ouvrir()
        avant = self.js('getComputedStyle(document.querySelector(".tab[data-view=discover]"), "::before").content')
        self.assertIn(avant, ('none', 'normal', ''))
        self.assertEqual(self.js('document.querySelector(".tab[data-view=discover]").textContent.trim()'), 'découvrir')

    def test_onglet_actif_lisible_sous_la_souris(self):
        self.ouvrir()
        for vue in ('discover', 'reco'):
            self.page.click('.tab[data-view="%s"]' % vue)
            self.page.hover('.tab[data-view="%s"]' % vue)
            self.page.wait_for_timeout(250)  # fin de la transition
            texte, fond = self.js('(() => { const s = getComputedStyle(document.querySelector(".tab[data-view=%s]")); return [s.color, s.backgroundColor]; })()' % vue)
            self.assertNotEqual(texte, fond, 'onglet « %s » : texte invisible sous la souris' % vue)

    def test_fiche_mois_et_annee_de_sortie(self):
        self.ouvrir()
        self.page.click('.tab[data-view="vu"]')
        self.page.wait_for_timeout(300)
        self.page.locator('#grid .card').first.click()
        self.attendre(lambda: self.js('!!document.querySelector("#modal-body .modal-meta-line")'))
        f = self.js('(() => { const f = state.films.find(x => x.id === openModalCtx.id); return [f.release_date, String(f.year)]; })()')
        ligne = self.js('document.querySelector("#modal-body .modal-meta-line").textContent')
        self.assertTrue(f[0], 'film sans date de sortie')
        attendu = f[0][5:7] + '/' + f[0][:4]
        self.assertTrue(ligne.startswith(attendu), '%r ne commence pas par %r' % (ligne, attendu))


class FiltresDeTout(Banc):
    # Mêmes filtres que les autres catégories, à part (2026-11-13). Résultats simulés « dune 1 » à
    # « dune 10 » : genre 878 pour les impairs, 18 pour les pairs ; sortis en
    # 1975, 1980… 2020 ; le plus populaire est « dune 8 », le mieux noté « dune 10 ».
    def chercher_dune(self):
        self.ouvrir()
        self.tout()
        self.page.fill('#discover-search', 'dune')
        self.attendre(lambda: len(self.titres()) == 10)

    def choisir(self, liste, valeur, attendu):
        self.page.select_option('#discover-' + liste, valeur)
        self.attendre(lambda: self.titres() == attendu)
        self.assertEqual(self.titres(), attendu, '%s = %s' % (liste, valeur))

    def test_filtres_a_part_des_autres_categories(self):
        choisis = lambda: self.js('["genre", "country", "decade", "sort"].map(k => document.getElementById("discover-" + k).value)')
        self.ouvrir()
        self.decouvrir()
        self.page.click('.pastille[data-cat="trending"]')
        self.attendre(lambda: self.js('document.querySelectorAll("#discover-genre option").length') > 1)
        self.chercher()
        self.page.select_option('#discover-genre', '18')
        self.page.select_option('#discover-sort', 'vote_average.desc')
        self.tout()
        self.assertEqual(choisis(), ['', '', '', 'pertinence'])
        self.page.select_option('#discover-genre', '878')
        self.page.select_option('#discover-decade', '1990')
        self.page.click('.pastille[data-cat="trending"]')
        self.assertEqual(choisis(), ['18', '', '', 'vote_average.desc'])
        self.page.click('.pastille[data-cat="tout"]')
        self.assertEqual(choisis(), ['878', '', '1990', 'pertinence'])
        # « pertinence » n'est proposée que là
        cachee = 'document.querySelector("#discover-sort option[value=pertinence]").hidden'
        self.assertFalse(self.js(cachee))
        self.page.click('.pastille[data-cat="lyon"]')
        self.assertTrue(self.js(cachee))

    def test_genre_periode_et_tri_sur_la_recherche(self):
        self.chercher_dune()
        self.choisir('genre', '878', ['dune 1', 'dune 3', 'dune 5', 'dune 7', 'dune 9'])
        self.choisir('decade', '1990', ['dune 5'])
        self.choisir('genre', '', ['dune 4', 'dune 5'])
        self.choisir('decade', '', ['dune %d' % i for i in range(1, 11)])
        self.page.select_option('#discover-sort', 'popularity.desc')
        self.attendre(lambda: self.titres()[0] == 'dune 8')
        self.assertEqual(self.titres()[0], 'dune 8')
        self.page.select_option('#discover-sort', 'primary_release_date.desc')
        self.attendre(lambda: self.titres()[0] == 'dune 10')
        self.assertEqual(self.titres()[:2], ['dune 10', 'dune 9'])
        self.assertEqual(self.page.input_value('#discover-search'), 'dune', 'la recherche est gardée')

    def test_pays_sur_la_recherche(self):
        # Profils des résultats déjà connus : coréens les impairs, français les pairs
        profils = {'movie-%d' % (5001 + i): {'k': [], 'g': [], 'd': [], 'c': [], 'f': 0, 'v': 0, 'p': ['KR'] if i % 2 == 0 else ['FR'],
                                             't': 4102444800000} for i in range(10)}
        self.ctx.add_init_script('localStorage.setItem("films_reco_profiles_v1", %s)' % json.dumps(json.dumps(profils)))
        self.chercher_dune()
        self.choisir('country', 'KR', ['dune 1', 'dune 3', 'dune 5', 'dune 7', 'dune 9'])

    def test_sans_recherche_les_filtres_parcourent_le_catalogue(self):
        self.ouvrir()
        self.tout()
        self.page.select_option('#discover-genre', '878')
        self.attendre(lambda: len(self.titres()) > 0)
        self.assertTrue(self.titres()[0].startswith('Découverte'), self.titres()[:2])
        self.assertTrue(any('/discover/movie' in u and 'with_genres=878' in u for u in self.requetes_tmdb))
        # Plus de filtre : l'invitation revient
        self.page.select_option('#discover-genre', '')
        self.attendre(lambda: self.js('!!document.querySelector("#grid .mode-emploi")'))
        self.assertTrue(self.js('!!document.querySelector("#grid .mode-emploi")'))

    def test_masquer_ma_collec_propre_a_tout(self):
        self.chercher_dune()
        actif = 'document.getElementById("discover-hide-collection").classList.contains("active")'
        self.page.click('#discover-hide-collection')
        self.assertTrue(self.js(actif))
        self.page.click('.pastille[data-cat="trending"]')
        self.assertFalse(self.js(actif), 'les autres catégories ont changé aussi')
        self.page.click('.pastille[data-cat="tout"]')
        self.assertTrue(self.js(actif))


class GrandEcran(Banc):
    largeur = 1600

    def test_cinq_films_par_ligne_au_plus(self):
        self.ouvrir()
        colonnes = self.js('getComputedStyle(document.getElementById("grid")).gridTemplateColumns.split(" ").length')
        self.assertEqual(colonnes, 5)


if __name__ == '__main__':
    unittest.main()
