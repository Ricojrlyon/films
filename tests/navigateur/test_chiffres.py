# Les chiffres de la page Stats et l'ordre des tris, comparés à films.json :
# tout est recalculé ici, sans passer par les fonctions du site. Une addition
# cassée dans app.js se voit donc, quels que soient les films enregistrés.
import json, re, unittest
from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
from banc import Banc, SITE

SUR_10 = {1: 2, 2: 4, 3: 6, 4: 8, 5: 9.5, 6: 10}
FILMS = json.loads((SITE / 'films.json').read_text(encoding='utf-8'))['films']
VUS = [f for f in FILMS if f['user']['statut'] == 'vu']


def arrondi(v, decimales=0):
    """Comme à l'écran : 0,5 vers le haut, virgule."""
    return str(Decimal(v).quantize(Decimal(1).scaleb(-decimales), ROUND_HALF_UP)).replace('.', ',')


def entier(texte):
    return int(re.sub(r'\D', '', texte))


def date(f):
    return f['user'].get('date_vue') or ''


def note(films):
    notes = [SUR_10[f['user']['rating']] for f in films if f['user'].get('rating')]
    return arrondi(sum(notes) / len(notes), 1) if notes else None


def heures(films):
    return int(arrondi(sum(f.get('runtime') or 0 for f in films) / 60))


def coeurs(films):
    return sum(f['user'].get('rating') == 6 for f in films)


def reals(films):
    return {n.strip() for f in films if f.get('director') for n in f['director'].split(',')}


def par_une_femme(f):
    return 1 in (f.get('director_genders') or [f.get('director_gender')])


class Chiffres(Banc):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.par_annee = Counter(date(f)[:4] for f in VUS if re.match(r'\d{4}', date(f)))

    def stats(self):
        self.ouvrir()
        self.page.click('.tab[data-page="stats"]')
        self.attendre(lambda: self.js('!!document.querySelector("#gender-balance .gender-repartition")'))
        self.annee = str(self.js('new Date().getFullYear()'))
        self.cette_annee = [f for f in VUS if date(f).startswith(self.annee)]

    def cartes(self, racine):
        """{ libellé : [valeur, détail, valeur de l'année en cours] }"""
        return self.page.evaluate('''sel => Object.fromEntries([...document.querySelectorAll(sel + " .stat-card")].map(c => {
            const t = x => c.querySelector(x)?.textContent.trim() ?? null;
            return [t(".stat-card-label"), [t(".stat-card-value"), t(".stat-card-detail"), t(".stat-card-year-value")]]; }))''', racine)

    def barres(self, id_):
        return self.page.evaluate('''id => [...document.querySelectorAll("#" + id + " .bar-row")].map(r =>
            [r.querySelector(".bar-label").textContent.trim(), r.querySelector(".bar-value").textContent.trim()])''', id_)

    def verifie_barres(self, id_, compte, combien, minimum=1):
        """Les plus grands d'abord, chacun avec son vrai nombre (ex aequo dans n'importe quel ordre)."""
        affiche = [(nom, int(n)) for nom, n in self.barres(id_)]
        self.assertEqual([n for _, n in affiche], sorted((n for n in compte.values() if n >= minimum), reverse=True)[:combien], id_)
        self.assertEqual(dict(affiche), {nom: compte[nom] for nom, _ in affiche}, id_)

    # ---- grands nombres
    def test_cartes_du_haut(self):
        self.stats()
        c, cy = self.cartes('#stats-numbers'), self.cette_annee
        minutes = sum(f.get('runtime') or 0 for f in VUS)
        self.assertEqual(entier(self.js('document.getElementById("stats-auto-n").textContent')), len(VUS))
        self.assertEqual(c['films vus'], [str(len(VUS)), '%d à voir' % (len(FILMS) - len(VUS)), str(len(cy))])
        self.assertEqual([entier(c['temps cumulé'][0]), c['temps cumulé'][1], entier(c['temps cumulé'][2])],
                         [heures(VUS), 'soit %s jours' % arrondi(minutes / 1440, 1), heures(cy)])
        self.assertEqual(c['note moyenne'], [note(VUS) + '/10', 'sur %d films notés' % sum(bool(f['user'].get('rating')) for f in VUS),
                                             note(cy) and note(cy) + '/10'])
        self.assertEqual(c['coups de cœur'], [str(coeurs(VUS)), arrondi(coeurs(VUS) * 100 / len(VUS)) + '% des vus', str(coeurs(cy))])
        self.assertEqual([c['réalisateurs'][0], c['réalisateurs'][2]], [str(len(reals(VUS))), '%d distincts' % len(reals(cy))])
        completes = [n for a, n in self.par_annee.items() if a < self.annee]
        self.assertEqual(c['films par an'][0], arrondi(sum(completes) / len(completes)))

    def test_cartes_du_haut_au_clic(self):
        self.stats()
        for rang, sel, attendu in ((0, '.stat-card-main', len(VUS)), (0, '.stat-card-year', len(self.cette_annee)),
                                   (3, '.stat-card-main', coeurs(VUS))):
            self.page.locator('#stats-numbers .stat-card').nth(rang).locator(sel).click()
            self.assertTrue(self.attendre(lambda: self.js('state.view === "vu" ? state.filtered.length : -1') == attendu, 5),
                            '%s : %s films au clic, %d attendus' % (sel, self.js('state.filtered.length'), attendu))
            self.page.click('.tab[data-page="stats"]')
            self.page.wait_for_timeout(200)

    def test_bilan_de_chaque_annee(self):
        self.stats()
        for a in sorted(self.par_annee):
            with self.subTest(annee=a):
                self.page.click('#year-review-years button[data-year="%s"]' % a)
                fs, c = [f for f in VUS if date(f).startswith(a)], self.cartes('#year-review')
                part = lambda n: arrondi(n * 100 / len(fs)) + ' %'
                self.assertEqual([entier(c['films vus'][0]), entier(c['heures'][0]), entier(c['coups de cœur'][0])],
                                 [len(fs), heures(fs), coeurs(fs)])
                if note(fs):
                    self.assertEqual(c['note moyenne'][0], note(fs) + '/10')
                self.assertEqual(c['au cinéma'][0], part(sum(f['user'].get('lieu') == 'Cinéma' for f in fs)))
                self.assertEqual(c['réalisés par une femme'][0], part(sum(map(par_une_femme, fs))))

    # ---- graphiques
    def test_par_annee_et_par_mois(self):
        self.stats()
        self.assertEqual(self.barres('year-chart'), [[a, str(n)] for a, n in sorted(self.par_annee.items())])
        mois = self.js('[...document.querySelectorAll("#months-chart .month-bar")].map(r => [r.dataset.key, +r.dataset.count])')
        compte = Counter(date(f) for f in VUS if re.fullmatch(r'\d{4}-\d{2}', date(f)))
        self.assertEqual({m: n for m, n in mois if n}, dict(compte))
        self.assertEqual([m for m, _ in mois], sorted(m for m, _ in mois))

    def test_distribution_des_notes(self):
        self.stats()
        compte = Counter(f['user'].get('rating') for f in VUS)
        self.assertEqual(self.js('[...document.querySelectorAll("#rating-dist .rating-bar-count")].map(e => +e.textContent)'),
                         [compte[n] for n in range(1, 7)])

    def test_genres(self):
        self.stats()
        self.verifie_barres('genre-chart', Counter(g for f in VUS for g in f.get('genres') or []), 10)
        notes = {}
        for f in VUS:
            if f['user'].get('rating'):
                for g in f.get('genres') or []:
                    notes.setdefault(g, []).append(SUR_10[f['user']['rating']])
        affiche = self.barres('genre-rating-chart')
        self.assertEqual(len(affiche), min(12, sum(len(n) >= 5 for n in notes.values())))
        for g, valeur in affiche:
            self.assertEqual(valeur, '%s(%d)' % (arrondi(sum(notes[g]) / len(notes[g]), 1), len(notes[g])), g)

    def test_heatmap(self):
        self.stats()
        cases = self.js('[...document.querySelectorAll("#heatmap .heatmap-cell-clickable")].map(c => [c.dataset.genre, +c.dataset.rating, +c.textContent])')
        self.assertGreater(len(cases), 10)
        for g, n, films in cases:
            self.assertEqual(films, sum(g in (f.get('genres') or []) and f['user'].get('rating') == n for f in VUS), (g, n))

    def test_reals_et_acteurs(self):
        self.stats()
        reals_, acteurs = {1: Counter(), 2: Counter()}, {1: Counter(), 2: Counter()}
        for f in VUS:
            noms = [n.strip() for n in (f.get('director') or '').split(',') if n.strip()]
            for n, g in zip(noms, f.get('director_genders') or [f.get('director_gender')]):
                if g in reals_:
                    reals_[g][n] += 1
            for n, g in zip(f.get('cast') or [], f.get('cast_genders') or []):
                if g in acteurs:
                    acteurs[g][n] += 1
        self.verifie_barres('director-chart-m', reals_[2], 10, 2)
        self.verifie_barres('director-chart-f', reals_[1], 10, 1)
        self.verifie_barres('actor-chart-m', acteurs[2], 15, 3)
        self.verifie_barres('actor-chart-f', acteurs[1], 15, 2)

    def test_parite(self):
        self.stats()
        segments = self.js('''[...document.querySelectorAll("#gender-balance .gender-balance-track")].slice(0, 2).map(t =>
            [".male", ".female"].map(c => +t.querySelector(".gender-balance-seg" + c).textContent))''')
        hommes = sum(set(f.get('director_genders') or [f.get('director_gender')]) == {2} for f in VUS)
        premier = Counter((f.get('cast_genders') or [0])[0] for f in VUS)
        self.assertEqual(segments, [[hommes, sum(map(par_une_femme, VUS))], [premier[2], premier[1]]])

    # ---- tris
    def test_tris_de_la_collection(self):
        self.ouvrir()
        self.page.click('.tab[data-view="vu"]')
        self.attendre(lambda: self.js('state.view === "vu" && state.filtered.length') == len(VUS))
        self.chercher()
        self.page.click('#filter-toggle')
        vu_le = lambda f: ('0000' if not date(f) else date(f)[7:] + '-00' if date(f).startswith('before-')
                           else date(f) + '-06' if len(date(f)) == 4 else date(f))
        cles = {'added_desc': (lambda f: FILMS.index(f), False), 'date_vue_desc': (vu_le, True), 'date_vue_asc': (vu_le, False),
                'rating_desc': (lambda f: f['user'].get('rating') or 0, True),
                'year_desc': (lambda f: f.get('year') or 0, True), 'year_asc': (lambda f: f.get('year') or 9999, False)}
        par_id = {f['id']: f for f in FILMS}
        for tri in self.js('[...document.getElementById("sort").options].map(o => o.value)'):
            with self.subTest(tri=tri):
                # Partir d'un autre ordre : un tri qui ne fait rien se voit
                self.page.select_option('#sort', 'year_asc' if tri != 'year_asc' else 'added_desc')
                self.page.select_option('#sort', tri)
                self.page.wait_for_timeout(200)
                ids = self.js('state.filtered.map(f => f.id)')
                self.assertEqual(sorted(ids), sorted(f['id'] for f in VUS), 'des films manquent')
                self.assertEqual(self.js('[...document.querySelectorAll("#grid .card")].map(c => c.dataset.filmId)'),
                                 ids[:self.js('document.querySelectorAll("#grid .card").length')], 'cartes dans un autre ordre')
                if tri == 'title_asc':  # ordre du dictionnaire français, par le navigateur
                    titres = [par_id[i]['title'] for i in ids]
                    self.assertEqual(self.page.evaluate('''t => { const c = new Intl.Collator("fr");
                        return t.filter((x, i) => i && c.compare(t[i - 1], x) > 0); }''', titres), [], 'titres mal placés')
                else:
                    cle, inverse = cles[tri]
                    valeurs = [cle(par_id[i]) for i in ids]
                    self.assertEqual(valeurs, sorted(valeurs, reverse=inverse))


if __name__ == '__main__':
    unittest.main()
