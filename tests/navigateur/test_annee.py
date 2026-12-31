# « L'année en films » (2026-11-24) : écrans plein écran façon stories,
# ouverts par le bouton du bilan de l'année (TMDB simulé, banc.py). Leur code
# (annee.js, annee.css) n'est demandé qu'avec la page Stats.
import unittest
from banc import Banc

ECRANS = ['ouverture', 'films', 'heures', 'temps', 'salle', 'mois', 'tableau', 'genres', 'parite', 'monde', 'verdict', 'film', 'carte', 'recap']


class TonAnnee(Banc):
    def ouvrir_annee(self, duree=None):
        self.ouvrir()
        self.aller_aux_stats()
        self.page.click('#annee-ouvrir')
        self.attendre(self.ouverte)
        if duree:
            self.js('annee.ecrans.forEach(e => { e.duree = %d; }); anneeMontrer(0)' % duree)

    def aller_aux_stats(self):
        self.page.click('.tab[data-page="stats"]')
        self.attendre(lambda: self.js('!!document.getElementById("annee-ouvrir")'))

    def ecran(self):
        return self.js('annee && annee.i')

    # L'écran affiché (celui d'avant reste dessous le temps de la transition)
    def affiche(self, selecteur):
        return self.js('document.querySelector(".annee-ecran:not(.parti) %s").textContent' % selecteur)

    def ouverte(self):
        return self.js('document.getElementById("annee-backdrop").classList.contains("open")')

    def test_les_ecrans_et_les_chiffres_du_bilan(self):
        self.ouvrir_annee(60000)  # pas d'avance toute seule sur une machine lente
        self.assertEqual(self.js('annee.ecrans.map(e => e.id)'), ECRANS)
        self.assertEqual(self.js('document.querySelectorAll("#annee-barres i").length'), len(ECRANS))
        # Les chiffres de l'écran « films » sont ceux du bilan de la même année
        films = self.js('annee.d.films')
        self.assertEqual(films, self.js('state.films.filter(f => f.user?.statut === "vu" && (f.user.date_vue || "").startsWith(yearReviewYear)).length'))
        self.page.click('#annee-suiv')
        # Le nombre est en affiches, et aussi en chiffres, lisible (le compteur
        # ralentit avec les images : long sur une machine sans carte graphique)
        self.attendre(lambda: self.affiche('.films-ligne > b') == str(films), 45)
        self.assertEqual(self.affiche('.films-ligne > b'), str(films))
        self.assertIn('films vus', self.affiche('.films-ligne'))
        self.assertIn('%d films vus' % films, self.js('document.getElementById("annee-annonce").textContent'))
        self.assertEqual(self.erreurs, [])

    # 3, puis 2, puis 1 : les trois étaient superposés au départ (2026-12-31)
    def test_compte_a_rebours_un_chiffre_a_la_fois(self):
        self.ouvrir_annee(60000)
        visibles = """t => { const b = [...document.querySelectorAll('.annee-ecran:not(.parti) .ouv-amorce b')];
          b.forEach(e => e.getAnimations().forEach(a => { a.pause(); a.currentTime = t; }));
          return b.filter(e => +getComputedStyle(e).opacity > 0).map(e => e.textContent); }"""
        self.assertEqual([self.page.evaluate(visibles, t) for t in (0, 350, 1050, 1750)], [['3'], ['3'], ['2'], ['1']])

    # Le burger se tient : chaque couche touche celle du dessous, le fromage coule sur le steak
    def test_burger_sans_vide_entre_les_couches(self):
        self.ouvrir_annee(60000)
        # Autant de genres que possible : le banc peut en avoir moins de cinq
        self.js("""(() => { const g = [['Drame', 60], ['Comédie', 28], ['Science-Fiction', 16], ['Thriller', 16], ['Histoire', 9]];
          annee.ecrans[%d] = storyGenres({ ...annee.d, genres: g }); anneeMontrer(%d); })()""" % ((ECRANS.index('genres'),) * 2))
        self.js('document.querySelectorAll(".annee-ecran:not(.parti) .s-genres, .s-genres").forEach(e => e.getAnimations({ subtree: true }).forEach(a => { try { a.finish(); } catch { a.cancel(); } }))')
        couches = self.js('[...document.querySelectorAll(".s-genres .couche")].map(c => { const r = c.getBBox(); return [r.y, r.y + r.height]; })')
        self.assertEqual(len(couches), 7)
        for dessous, dessus in zip(couches, couches[1:]):
            self.assertGreater(dessus[1], dessous[0], couches)
        self.assertGreater(couches[2][1] - couches[1][0], 15, 'le fromage coule sur le steak')
        self.assertEqual(self.erreurs, [])

    def test_aucun_blocage_de_securite_sur_tous_les_ecrans(self):
        violations = []
        self.page.on('console', lambda m: 'Content Security Policy' in m.text and violations.append(m.text[:120]))
        self.ouvrir_annee()
        for _ in ECRANS[1:]:
            self.page.click('#annee-suiv')
            self.page.wait_for_timeout(200)
        self.assertEqual(self.ecran(), len(ECRANS) - 1)
        self.assertEqual(violations, [])
        self.assertEqual(self.erreurs, [])

    def test_navigation_toucher_fleches_echap(self):
        self.ouvrir_annee()
        self.page.click('#annee-suiv')
        self.page.click('#annee-suiv')
        self.assertEqual(self.ecran(), 2)
        self.page.click('#annee-prec')
        self.assertEqual(self.ecran(), 1)
        self.page.keyboard.press('ArrowRight')
        self.page.keyboard.press('ArrowRight')
        self.assertEqual(self.ecran(), 3)
        self.page.keyboard.press('ArrowLeft')
        self.assertEqual(self.ecran(), 2)
        self.page.keyboard.press('Escape')
        self.assertFalse(self.ouverte())
        self.assertEqual(self.js('document.activeElement.id'), 'annee-ouvrir', 'la sélection revient au bouton')
        self.assertEqual(self.js('document.body.style.overflow'), '')

    def test_precedent_ferme_et_suivant_rouvre(self):
        self.ouvrir_annee()
        self.page.go_back()
        self.attendre(lambda: not self.ouverte())
        self.assertFalse(self.ouverte())
        self.assertTrue(self.js('document.getElementById("stats-page").classList.contains("active")'))
        self.page.go_forward()
        self.attendre(self.ouverte)
        self.assertTrue(self.ouverte())

    def test_avance_seule_et_pause(self):
        self.ouvrir_annee(duree=500)
        self.attendre(lambda: self.ecran() >= 2, 5)
        self.assertGreaterEqual(self.ecran(), 2, 'les écrans avancent seuls')
        self.page.keyboard.press(' ')
        fige = self.ecran()
        self.page.wait_for_timeout(1500)
        self.assertEqual(self.ecran(), fige, 'en pause, rien ne bouge')
        self.assertEqual(self.page.get_attribute('#annee-pause', 'aria-label'), 'reprendre')
        # Le dernier écran ne passe pas plus loin, et ses boutons marchent
        self.js('anneePause(false); anneeMontrer(annee.ecrans.length - 1)')
        self.page.wait_for_timeout(1200)
        self.assertEqual(self.ecran(), len(ECRANS) - 1)
        self.page.click('[data-annee-action="revoir"]')
        self.assertEqual(self.ecran(), 0)
        self.js('anneeMontrer(annee.ecrans.length - 1)')
        self.page.click('[data-annee-action="fermer"]')
        self.assertFalse(self.ouverte())

    def test_reduire_les_animations(self):
        self.page.emulate_media(reduced_motion='reduce')
        self.ouvrir_annee(duree=300)
        self.page.click('#annee-suiv')
        # Tout est en place d'emblée : nombre final, rien d'invisible
        self.assertEqual(self.affiche('.films-ligne > b'), str(self.js('annee.d.films')))
        self.assertEqual(self.js('getComputedStyle(document.querySelector(".annee-ecran:not(.parti) .films-ligne")).opacity'), '1')
        self.page.wait_for_timeout(1500)
        self.assertEqual(self.ecran(), 1, 'pas d\'avancée automatique')

    def test_glisser_sur_telephone(self):
        self.ouvrir_annee()
        glisse = '''dx => { const c = document.getElementById('annee-cadre');
            const t = (x) => new Touch({ identifier: 1, target: c, clientX: x, clientY: 300 });
            c.dispatchEvent(new TouchEvent('touchstart', { touches: [t(250)], bubbles: true }));
            c.dispatchEvent(new TouchEvent('touchend', { changedTouches: [t(250 + dx)], bubbles: true, cancelable: true })); }'''
        self.page.evaluate(glisse, -120)
        self.assertEqual(self.ecran(), 1)
        self.page.evaluate(glisse, 120)
        self.assertEqual(self.ecran(), 0)

    def test_rester_appuye_met_en_pause(self):
        self.ouvrir_annee()
        z = self.page.locator('#annee-suiv').bounding_box()
        self.page.mouse.move(z['x'] + z['width'] / 2, z['y'] + z['height'] / 2)
        self.page.mouse.down()
        self.attendre(lambda: self.js('annee.pause'))
        self.assertTrue(self.js('annee.pause'))
        self.page.mouse.up()
        self.assertFalse(self.js('annee.pause'), 'relâcher reprend')
        self.assertEqual(self.ecran(), 0, 'sans changer d\'écran')
        self.page.click('#annee-suiv')
        self.assertEqual(self.ecran(), 1, 'l\'appui suivant marche')

    def test_toutes_les_annees_s_ouvrent(self):
        self.ouvrir()
        self.aller_aux_stats()
        self.js('chargerAnnee()')
        for y in ('2022', '2023', '2024', '2025', '2026'):
            self.js('ouvrirAnnee("%s")' % y)
            self.attendre(self.ouverte)
            self.assertEqual(self.js('annee.d.annee'), y)
            for i in range(self.js('annee.ecrans.length')):
                self.js('anneeMontrer(%d)' % i)
            self.js('fermerAnnee()')
        self.assertEqual(self.erreurs, [])

    def test_code_des_stories_demande_seulement_aux_stats(self):
        demandes = []
        self.page.on('request', lambda q: '/annee.' in q.url and demandes.append(q.url.split('/')[-1].split('?')[0]))
        self.ouvrir()
        self.page.wait_for_timeout(500)
        self.assertEqual(demandes, [], 'rien au démarrage')
        self.aller_aux_stats()
        self.attendre(lambda: len(demandes) == 2)
        self.page.click('#annee-ouvrir')
        self.attendre(self.ouverte)
        self.assertEqual(sorted(demandes), ['annee.css', 'annee.js'], 'une seule fois chacun')

    def test_stories_injoignables_puis_nouvel_essai(self):
        for fichier in ('annee.js', 'annee.css'):
            with self.subTest(fichier):
                motif = '**/%s*' % fichier
                self.page.route(motif, lambda r: r.abort())
                self.ouvrir()
                self.aller_aux_stats()
                self.page.click('#annee-ouvrir')
                self.attendre(lambda: 'stories' in self.js('document.body.innerText'))
                self.assertIn('les stories n\'ont pas pu se charger', self.js('document.body.innerText'))
                self.assertFalse(self.ouverte())
                self.page.unroute(motif)
                self.page.click('#annee-ouvrir')
                self.attendre(self.ouverte)
                self.assertTrue(self.ouverte(), 'la connexion revenue, le bouton marche')
        self.assertEqual(self.erreurs, [])


class TonAnneeTelephone(TonAnnee):
    largeur = 375


if __name__ == '__main__':
    unittest.main()
