# Performance visible dans le navigateur (TMDB simulé, banc.py)
import unittest
from banc import Banc

# Avant app.js : somme des décalages de mise en page (CLS), quelle qu'en soit la cause
OBSERVATEUR = '''
window.__cls = 0;
new PerformanceObserver(l => { for (const e of l.getEntries()) window.__cls += e.value; })
  .observe({ type: 'layout-shift', buffered: true });
'''
# Haut et hauteur des grandes zones du haut de la collection
RANGEMENT = '''(() => { const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height)]; };
  return { 'haut de page': r('.masthead'), barre: r('.filter-bar'), bandeau: r('#bandeau-page'), films: r('#grid') }; })()'''


# Animations sans fin qui tournent : combien, et combien loin de l'écran (plus de
# 400 px, bien au-delà de la marge de 100 px du site)
SANS_FIN = '''(() => { const a = document.getAnimations().filter(a => a.playState === 'running' && a.effect.getComputedTiming().iterations === Infinity);
  const loin = a.filter(x => { const b = x.effect.target.closest('.rubans-haut, #bandeau-page, #stats-page > *, .footer'); if (!b) return false;
    const r = b.getBoundingClientRect(); return !b.offsetParent && !r.height || r.bottom < -400 || r.top > innerHeight + 400; });
  return [a.length, loin.length]; })()'''


def rien_ne_bouge_hors_de_l_ecran(self):
    self.ouvrir()
    self.page.click('.tab[data-page="stats"]')
    self.page.wait_for_timeout(300)
    # Les barres et anneaux grandissent une seule fois : jamais arrêtés en route
    self.assertEqual(self.js('''document.getAnimations().filter(a => a.playState === "paused"
      && a.effect.getComputedTiming().iterations !== Infinity).map(a => a.animationName)'''), [])
    self.page.wait_for_timeout(900)
    haut = self.js(SANS_FIN)
    self.assertGreater(haut[0], 0, 'plus aucune animation en haut des stats')
    self.assertEqual(haut[1], 0, 'animations hors de l\'écran, en haut des stats')
    bandeau = '''document.querySelector("#stats-page .stats-hero").getAnimations({ subtree: true })
      .filter(a => a.effect.getComputedTiming().iterations === Infinity).map(a => a.playState)'''
    self.assertIn('running', self.js(bandeau))
    self.js('window.scrollTo({ top: 3000, behavior: "instant" });0')
    # Attendu, pas mesuré à un instant fixe : un ordinateur chargé réagit plus tard
    etat = lambda e: self.attendre(lambda: set(self.js(bandeau)) == e, 5)
    self.assertTrue(etat(set()), 'le bandeau bouge encore')
    self.assertTrue(self.attendre(lambda: self.js(SANS_FIN)[1] == 0, 5), 'animations hors de l\'écran, au milieu des stats')
    self.js('window.scrollTo({ top: 0, behavior: "instant" });0')
    self.assertTrue(etat({'running'}), 'le bandeau ne repart pas')


# Stats au défilement : ce qui les faisait ramer sur téléphone (2026-12-27), 192
# couches graphiques gardées en mémoire et tout mis en page d'un coup
def stats_legeres(self):
    self.ouvrir()
    # Les blocs du bas arrivent un par un : pas tous là à la première image
    self.assertGreater(self.js('showPage("stats"); document.querySelectorAll("#stats-page > .attente").length'), 8)
    self.assertTrue(self.attendre(lambda: self.js('document.querySelectorAll("#stats-page > .attente").length') == 0, 8), 'blocs jamais affichés')
    # « Par mois », dessiné à son tour, a la largeur de sa place, sans masque
    largeurs = self.js('[document.getElementById("months-chart").getBoundingClientRect().width, document.getElementById("months-scroll").clientWidth, document.querySelectorAll(".month-bar").length * 14]')
    self.assertAlmostEqual(largeurs[0], max(largeurs[1:]), delta=1)
    self.assertEqual(self.js('document.querySelectorAll("#months-chart mask, #months-chart [mask]").length'), 0)
    # Rien ne grandit hors de l'écran ; en arrivant, les barres grandissent, puis
    # ne laissent rien derrière elles
    croissance = '''document.getAnimations().filter(a => ["stats-pousse", "stats-avance", "stats-arc"].includes(a.animationName)).length'''
    self.assertEqual(self.js(croissance), 0)
    haut = self.js('document.getElementById("months-chart").closest(".chart-section").getBoundingClientRect().top + scrollY - innerHeight')
    self.js('window.scrollTo({ top: %d, behavior: "instant" });0' % (haut - 200))
    self.page.wait_for_timeout(200)
    self.js('window.scrollTo({ top: %d, behavior: "instant" });0' % (haut - 50))
    self.assertTrue(self.attendre(lambda: self.js(croissance) > 0, 3), 'les barres ne grandissent pas')
    self.assertTrue(self.attendre(lambda: self.js(croissance) == 0, 5), 'animations finies encore en mémoire')
    # Bloc atteint d'un bond, déjà sous les yeux : barres pleines tout de suite
    self.js('document.getElementById("genre-chart").scrollIntoView({ block: "center", behavior: "instant" });0')
    self.page.wait_for_timeout(200)
    self.assertFalse(self.js('document.getElementById("genre-chart").closest(".chart-section").classList.contains("arrive")'))
    self.assertEqual(self.erreurs, [])


# « Précédent » vers les stats : tout est là d'emblée, à la même position
def stats_retour_a_la_position(self):
    self.ouvrir()
    self.page.click('.tab[data-page="stats"]')
    self.attendre(lambda: self.js('document.querySelectorAll("#stats-page > .attente").length') == 0, 8)
    self.js('document.getElementById("genre-chart").scrollIntoView({ block: "center", behavior: "instant" });0')
    self.page.wait_for_timeout(300)
    y = self.js('scrollY')
    self.page.locator('#genre-chart .bar-row').first.click()
    # Les films s'affichent et la page remonte en glissant : retour une fois en haut
    self.attendre(lambda: self.js('!document.body.classList.contains("vue-stats") && scrollY === 0'), 8)
    self.page.go_back()
    self.attendre(lambda: self.js('document.body.classList.contains("vue-stats")'))
    self.assertEqual(self.js('document.querySelectorAll("#stats-page > .attente").length'), 0)
    self.assertTrue(self.attendre(lambda: abs(self.js('scrollY') - y) < 3, 3), '%s au lieu de %s' % (self.js('scrollY'), y))


class Performance(Banc):
    def test_M51_rien_ne_bouge_hors_de_l_ecran(self):
        rien_ne_bouge_hors_de_l_ecran(self)

    def test_stats_legeres(self):
        stats_legeres(self)

    def test_stats_retour_a_la_position(self):
        stats_retour_a_la_position(self)

    def test_P3_images_de_la_fiche_a_la_taille_affichee(self):
        self.ouvrir()
        self.page.click('.tab[data-view="vu"]')
        self.page.wait_for_timeout(300)
        self.page.locator('#grid .card').first.click()
        self.attendre(lambda: self.js('!!document.querySelector(".modal-poster")'))
        fond = self.js('document.getElementById("modal-bg").style.backgroundImage')
        affiche = self.js('document.querySelector(".modal-poster").style.backgroundImage')
        self.assertNotIn('/w1280/', fond)
        self.assertNotIn('/w500/', affiche)
        self.assertIn('/w342/', affiche)  # celle des cartes, déjà dans le cache du navigateur

    def test_P8_le_rangement_ne_depend_pas_des_polices(self):
        # Sur GitHub (Linux), la page s'affichait d'abord avec les polices de
        # secours : à l'arrivée de celles du site, le menu du haut passait sous
        # le nom et « découvrir » changeait de ligne, tout descendait (CLS
        # 0,165 sur téléphone). Le rangement est maintenant le même sans elles.
        largeurs = (320, 375, 430, 520, 768, 1280)

        def mesurer():
            out = {}
            for l in largeurs:
                self.page.set_viewport_size({'width': l, 'height': 900})
                self.page.goto(self.base + '/index.html')
                self.attendre(lambda: self.js('state.films.length > 0'))
                self.page.evaluate('document.fonts.ready.then(() => 0)')
                self.page.wait_for_timeout(200)
                out[l] = self.js(RANGEMENT)
            return out
        avec = mesurer()
        self.ctx.route('**/fonts/*.woff2', lambda route, req: route.abort())
        sans = mesurer()
        self.assertEqual(self.js('[...document.fonts].filter(f => f.status === "loaded").length'), 0, 'polices encore chargées')
        for l in largeurs:
            self.assertEqual(avec[l], sans[l], '%d px' % l)

    def test_P7_un_seul_ecouteur_sur_le_graphique_par_mois(self):
        self.ouvrir()
        self.page.click('.tab[data-page="stats"]')
        self.page.wait_for_timeout(1000)
        poses = self.js('''(() => {
          const svg = document.getElementById("months-chart"); let n = 0;
          const vrai = svg.addEventListener.bind(svg);
          svg.addEventListener = (t, f, o) => { if (t === "mouseleave") n++; vrai(t, f, o); };
          for (let i = 0; i < 5; i++) renderMonthsChart(); // 5 changements de largeur
          return n; })()''')
        self.assertEqual(poses, 0, '%d écouteurs ajoutés en 5 dessins' % poses)


class PerformanceTelephone(Banc):
    largeur = 375

    def test_M51_rien_ne_bouge_hors_de_l_ecran(self):
        rien_ne_bouge_hors_de_l_ecran(self)

    def test_stats_legeres(self):
        stats_legeres(self)

    def test_stats_retour_a_la_position(self):
        stats_retour_a_la_position(self)

    def test_P5_la_page_ne_saute_pas_au_chargement(self):
        self.ctx.add_init_script(OBSERVATEUR)
        self.ctx.add_init_script('window.__regles.push({ motif: "films.json", ms: 1000 })')
        self.page.goto(self.base + '/index.html')
        self.attendre(lambda: self.js('state.films.length > 0'))
        self.page.wait_for_timeout(1500)
        cls = self.js('window.__cls')
        self.assertLess(cls, 0.1, 'CLS %.3f (au-delà de 0,1 : « à améliorer »)' % cls)


if __name__ == '__main__':
    unittest.main()
