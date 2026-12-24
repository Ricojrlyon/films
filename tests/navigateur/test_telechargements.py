# Ce que le site télécharge (audit, lot 6) : films.json et la fiche d'un film
import functools, hashlib, http.server, json, os, re, threading, unittest
from pathlib import Path
from urllib.parse import urlparse
import banc


class _EnLigne(http.server.SimpleHTTPRequestHandler):
    """Un GitHub Pages de poche : version (ETag) et 10 min de cache."""
    def log_message(self, *a):
        pass

    def do_HEAD(self):
        self.repond(False)

    def do_GET(self):
        self.repond(True)

    def repond(self, corps):
        u, s = urlparse(self.path), self.server
        if u.path == '/films.json':
            s.lus.append(('GET' if corps else 'HEAD') + (' v' if u.query.startswith('v=') else ' t'))
            contenu = s.retard if s.retard and u.query.startswith('v=') else s.films
        else:
            autre = {'/app.js': 'FILMS_APP_JS', '/index.html': 'FILMS_INDEX_HTML'}.get(u.path)
            f = Path(os.environ[autre]) if autre and os.environ.get(autre) else banc.SITE / u.path.lstrip('/')
            if not f.is_file():
                return self.send_error(404)
            contenu = f.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', self.guess_type(u.path))
        self.send_header('Content-Length', str(len(contenu)))
        self.send_header('Cache-Control', 'max-age=600')
        if s.versions:
            self.send_header('ETag', 'W/"%s"' % hashlib.sha1(contenu).hexdigest()[:12])
        self.end_headers()
        if corps:
            self.wfile.write(contenu)


def _films(*noms):
    return json.dumps({'films': [{'id': 'movie-%d' % i, 'tmdb_id': i, 'type': 'movie', 'title': n, 'genres': [], 'cast': [],
                                  'user': {'statut': 'a_voir'}} for i, n in enumerate(noms, 1)]}).encode()


class FilmsJson(unittest.TestCase):
    """Sans les routes du banc, qui couperaient le cache du navigateur : rien
    ne sort de l'ordinateur, tout autre nom que 127.0.0.1 est introuvable."""
    def setUp(self):
        self.srv = banc._Serveur(('127.0.0.1', 0), functools.partial(_EnLigne, directory=str(banc.SITE)))
        self.srv.lus, self.srv.films, self.srv.retard, self.srv.versions = [], _films('Un', 'Deux'), None, True
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        pw = banc.sync_playwright().start()
        self.addCleanup(pw.stop)
        nom = os.environ.get('FILMS_NAVIGATEUR', 'msedge')
        nav = pw.chromium.launch(headless=True, args=['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
                                 **({} if nom == 'chromium' else {'channel': nom}))
        self.addCleanup(nav.close)
        self.page = nav.new_context(locale='fr-FR', timezone_id='Europe/Paris').new_page()

    def visite(self):
        """Une visite : les titres affichés, et les demandes de films.json."""
        self.srv.lus.clear()
        self.page.goto('http://127.0.0.1:%d/index.html' % self.srv.server_address[1])
        for _ in range(100):
            if self.page.evaluate('state.films.length > 0'):
                break
            self.page.wait_for_timeout(100)
        return self.page.evaluate('state.films.map(f => f.title)'), list(self.srv.lus)

    def test_M61_pas_retelecharge_s_il_n_a_pas_change(self):
        titres, lus = self.visite()
        self.assertEqual([titres, len([x for x in lus if x.startswith('GET')])], [['Un', 'Deux'], 1])
        titres, lus = self.visite()
        self.assertEqual(titres, ['Un', 'Deux'])
        self.assertEqual([x for x in lus if x.startswith('GET')], [], 'films.json téléchargé alors qu\'il n\'a pas changé')

    def test_M61_un_film_ajoute_se_voit_tout_de_suite(self):
        self.visite()
        self.srv.films = _films('Un', 'Deux', 'Trois')
        titres, lus = self.visite()
        self.assertEqual(titres, ['Un', 'Deux', 'Trois'])
        self.assertEqual(len([x for x in lus if x.startswith('GET')]), 1)

    def test_M61_reponse_d_avant_refusee(self):
        # Le réseau de GitHub Pages répond avec le fichier d'avant à l'adresse de la nouvelle version
        self.visite()
        self.srv.retard, self.srv.films = self.srv.films, _films('Un', 'Deux', 'Trois')
        self.assertEqual(self.visite()[0], ['Un', 'Deux', 'Trois'])

    def test_M61_sans_version_comme_avant(self):
        self.srv.versions = False
        self.visite()
        self.srv.films = _films('Un', 'Deux', 'Trois')
        self.assertEqual(self.visite()[0], ['Un', 'Deux', 'Trois'])


class Fiche(banc.Banc):
    def test_M62_fiche_hors_collection_en_une_demande(self):
        self.ouvrir()
        self.decouvrir()
        self.attendre(lambda: len(self.titres()) > 0)
        self.page.wait_for_timeout(800)  # réals et dates des cartes
        self.requetes_tmdb.clear()
        self.js('openTmdbItem({ id: 9999, media_type: "movie" })')
        self.assertTrue(self.attendre(lambda: self.js('watchCache.has("movie-9999")')), 'offres jamais lues')
        self.page.wait_for_timeout(300)
        self.assertEqual(len([u for u in self.requetes_tmdb if re.search(r'/movie/9999\b', u)]), 1, self.requetes_tmdb)

    def test_M63_tmdb_coupe_une_phrase_claire(self):
        self.ouvrir()
        self.ctx.route('https://api.themoviedb.org/**', lambda route, req: route.abort())
        self.page.click('.tab[data-view="explorer"]')
        self.page.fill('#explorer-search', 'marie')
        grille = lambda: self.js('document.getElementById("grid").innerText')
        self.assertTrue(self.attendre(lambda: 'tmdb' in grille()), grille())
        self.assertIn('vérifie ta connexion', grille())
        self.assertNotIn('Failed to fetch', grille())
        self.js('openTmdbItem({ id: 9999, media_type: "movie" })')
        fiche = lambda: self.js('document.getElementById("modal-body").innerText')
        self.assertTrue(self.attendre(lambda: 'vérifie ta connexion' in fiche()), fiche())
        self.assertNotIn('Failed to fetch', fiche())

    def test_M63_films_absents_message_visible_sans_defiler(self):
        self.page.set_viewport_size({'width': 375, 'height': 667})
        self.ctx.route('**/films.json*', lambda route, req: route.abort())
        self.ouvrir()
        mesure = '''(() => { const m = document.querySelector("#grid .empty > div:last-child");
          return [m.textContent, m.getBoundingClientRect().bottom - document.getElementById("status-tabs").getBoundingClientRect().top]; })()'''
        self.page.wait_for_timeout(600)
        texte, depasse = self.js(mesure)
        self.assertIn('recharge la page', texte)
        self.assertLess(depasse, 0, 'phrase cachée sous le menu')

    def test_M63_message_flottant_sur_telephone(self):
        self.page.set_viewport_size({'width': 375, 'height': 740})
        self.ouvrir()
        self.js('showToast(messageErreur(erreurTmdb()), "error");0')
        self.assertTrue(self.attendre(lambda: self.js('getComputedStyle(document.getElementById("toast")).opacity === "1"')))
        g, d, bas, haut, menu = self.js('''(() => { const t = document.getElementById("toast").getBoundingClientRect();
          return [t.left, t.right, t.bottom, t.height, document.getElementById("status-tabs").getBoundingClientRect().top]; })()''')
        self.assertTrue(g >= 0 and d <= 375 and bas <= menu, (g, d, bas, menu))
        self.assertLess(haut, 100, 'message étroit, sur cinq lignes')
        self.page.wait_for_timeout(4000)
        self.assertTrue(self.js('document.getElementById("toast").classList.contains("show")'), 'parti avant d\'être lu')


if __name__ == '__main__':
    unittest.main()
