# Le partage des tests d'écrans entre plusieurs machines (tests.yml) n'en
# oublie aucun : autant de machines que de parts, numérotées à partir de 0
import re, unittest
from pathlib import Path


class Partage(unittest.TestCase):
    def test_chaque_fichier_est_lance_une_fois(self):
        yml = (Path(__file__).resolve().parents[1] / 'workflows' / 'tests.yml').read_text(encoding='utf-8')
        parts = [int(p) for p in re.search(r'part: \[([^\]]+)\]', yml).group(1).split(',')]
        diviseur = int(re.search(r'NR % (\d+) == part', yml).group(1))
        self.assertEqual(parts, list(range(diviseur)))


if __name__ == '__main__':
    unittest.main()
