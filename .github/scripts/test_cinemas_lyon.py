# Tests du robot des cinémas de Lyon, sans réseau :
#   python3 -m unittest discover -s .github/scripts -p "test_*.py"
# Un faux AlloCiné se comporte comme le vrai (vérifié le 2026-11-12) :
# « d-2026-11-14 » donne les séances du 14 ; un simple numéro (« d-2 ») est
# ignoré et donne toujours la page par défaut (aujourd'hui et demain matin).
import json, re, unittest
from datetime import date, datetime, timedelta, timezone
import cinemas_lyon as robot

AUJOURDHUI = date(2026, 11, 12)


def faux_allocine(url):
    m = re.search(r'/theater-(\w+)/d-([^/]+)/', url)
    code, jour = m.group(1), m.group(2)
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', jour):
        dates = [AUJOURDHUI.isoformat(), (AUJOURDHUI + timedelta(days=1)).isoformat()]  # page par défaut
    else:
        dates = [jour]
    return {'pagination': {'totalPages': 1}, 'results': [{
        'movie': {'internalId': 1, 'title': 'Film ' + code, 'originalTitle': 'Film', 'releases': [], 'credits': []},
        'showtimes': {'original': [{'startsAt': d + 'T20:00:00', 'diffusionVersion': 'ORIGINAL'} for d in dates]},
    }]}


class Programme(unittest.TestCase):
    def test_adresse_avec_date_complete(self):
        self.assertIn('/theater-P3757/d-2026-11-14/', robot.adresse_seances('P3757', AUJOURDHUI, 2))
        self.assertTrue(robot.adresse_seances('P3757', AUJOURDHUI, 0, 2).endswith('/d-2026-11-12/p-2/'))

    def test_sept_jours_de_seances(self):
        films = robot.lire_programme(faux_allocine, AUJOURDHUI, salles=[('P3757', 'Comœdia')], pause=0)
        jours = {q[:10] for f in films.values() for s in f['salles'].values() for q, v in s}
        self.assertEqual(jours, {(AUJOURDHUI + timedelta(days=j)).isoformat() for j in range(7)})

    def test_programme_vide_refuse(self):
        # AlloCiné qui ne répond plus rien : on ne publie pas un fichier vide
        with self.assertRaises(SystemExit):
            robot.verifier_programme({})
        robot.verifier_programme(robot.lire_programme(faux_allocine, AUJOURDHUI, salles=[('P3757', 'Comœdia')], pause=0))

    def test_L2_champs_de_travail_pas_publies(self):
        # titre original, années, réalisateurs : pas lus par le site, donc pas republiés
        films = robot.lire_programme(faux_allocine, AUJOURDHUI, salles=[('P3757', 'Comœdia')], pause=0)
        d = json.loads(robot.contenu_fichier(films, AUJOURDHUI, datetime(2026, 11, 12, 12, tzinfo=timezone.utc)))
        for champ in ('titre_vo', 'annees', 'realisateurs'):
            self.assertNotIn(champ, d['films'][0])
        self.assertEqual(d['films'][0]['titre'], 'Film P3757')
        self.assertTrue(d['films'][0]['salles']['P3757'])


class Passages(unittest.TestCase):
    def test_un_passage_par_jour_vers_7_h_a_paris(self):
        # Choix du propriétaire (2026-11-17) : un seul passage, le matin vers 7 h.
        # GitHub part avec 6 h à 8 h 40 de retard sur ce dépôt : programmé
        # la veille au soir (UTC). Le passage du mardi matin prend la semaine
        # suivante, publiée par les salles le lundi après-midi ou le mardi.
        from pathlib import Path
        yml = (Path(__file__).resolve().parents[1] / 'workflows' / 'cinemas-lyon.yml').read_text(encoding='utf-8')
        heures = [int(h) for h in re.findall(r"cron:\s*'\d+ (\d+) \* \* \*'", yml)]
        self.assertEqual(len(heures), 1, heures)
        self.assertIn(heures[0], (21, 22, 23), "programmé à %d h UTC : avec le retard de GitHub, pas vers 7 h à Paris" % heures[0])

    def test_un_second_passage_le_mardi_soir(self):
        # Choix du propriétaire (2026-12-24) : le passage de la nuit de lundi à
        # mardi peut précéder la nouvelle semaine (le 22/12, à 4 h 26, il
        # manquait les deux Pathé). Avec 3 h à 8 h 40 de retard, un départ prévu
        # entre 13 h et 15 h UTC tombe le mardi soir à Paris.
        from pathlib import Path
        yml = (Path(__file__).resolve().parents[1] / 'workflows' / 'cinemas-lyon.yml').read_text(encoding='utf-8')
        mardi = [int(h) for h in re.findall(r"cron:\s*'\d+ (\d+) \* \* 2'", yml)]
        self.assertEqual(len(mardi), 1, mardi)
        self.assertIn(mardi[0], (13, 14, 15))


if __name__ == '__main__':
    unittest.main()
