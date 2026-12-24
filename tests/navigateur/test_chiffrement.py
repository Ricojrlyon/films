# Token chiffré avec le code : le chiffrement renforcé, et les tokens
# enregistrés par l'ancienne version, qui s'ouvrent toujours avec le même code.
import unittest
from banc import Banc

TOKEN = 'github_pat_FAUXJETONDETEST'
# L'ancien format, refait ici sans le code du site : sel (16) + iv (12) + AES-GCM,
# clé tirée du code seul par PBKDF2, 150 000 tours
ANCIEN = '''async ([token, code]) => {
  const e = new TextEncoder(), sel = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sel, iterations: 150000, hash: 'SHA-256' },
    await crypto.subtle.importKey('raw', e.encode(code), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, e.encode(token)));
  localStorage.setItem('films_encrypted_pat', btoa(String.fromCharCode(...sel, ...iv, ...c)));
}'''
SANS_CLE = '''() => new Promise((ok, non) => { const r = indexedDB.deleteDatabase('films'); r.onsuccess = ok; r.onerror = non; r.onblocked = non; })'''


class Chiffrement(Banc):
    def stocke(self):
        return self.js('localStorage.getItem("films_encrypted_pat")')

    def ouvre_cadenas(self, code, avant=''):
        """Recharge la page, tape le code ; True si le mode édition s'active."""
        # Fenêtre du code fermée et recul de l'historique fini : un rechargement
        # demandé au même instant était parfois annulé (ERR_ABORTED)
        self.attendre(lambda: self.js('!navPendingGo && !navIntent && !(admin.active && document.getElementById("admin-setup-backdrop").classList.contains("open"))'))
        self.page.reload()
        self.attendre(lambda: self.js('state.films.length > 0'))
        self.js('refreshTmdbData = async () => {};' + avant + ';0')  # 0 : rendue en dernier, une fonction serait appelée
        self.page.click('#nav-admin')
        self.page.wait_for_timeout(300)
        self.page.fill('#admin-unlock-code', code)
        self.page.click('#admin-unlock-btn')
        self.attendre(lambda: self.js('admin.active || !!document.querySelector("#admin-view-unlock .admin-err").textContent'))
        return self.js('admin.active && admin.ghToken') == TOKEN

    def erreur(self):
        return self.js('document.querySelector("#admin-view-unlock .admin-err").textContent')

    def test_le_code_actuel_marche_toujours_puis_le_token_est_rechiffre(self):
        self.ouvrir_en_ligne()
        self.page.evaluate(ANCIEN, [TOKEN, '1234'])
        ancien = self.stocke()
        self.assertTrue(self.ouvre_cadenas('1234'), 'le code d\'avant ne marche plus : ' + self.erreur())
        self.assertTrue(self.attendre(lambda: self.stocke() != ancien, 8), 'token pas rechiffré')
        self.assertTrue(self.stocke().startswith('v2k.'))
        nouveau = self.stocke()
        self.assertTrue(self.ouvre_cadenas('1234'), 'le même code après le rechiffrement : ' + self.erreur())
        self.page.wait_for_timeout(1500)
        self.assertEqual(self.stocke(), nouveau, 'rechiffré une seule fois')
        self.assertFalse(self.ouvre_cadenas('1235'))
        self.assertEqual(self.erreur(), 'code incorrect')

    def test_un_mauvais_code_ne_touche_pas_a_l_ancien_token(self):
        self.ouvrir_en_ligne()
        self.page.evaluate(ANCIEN, [TOKEN, '1234'])
        ancien = self.stocke()
        self.assertFalse(self.ouvre_cadenas('0000'))
        self.page.wait_for_timeout(1500)
        self.assertEqual([self.erreur(), self.stocke()], ['code incorrect', ancien])

    def test_une_copie_du_stockage_ne_suffit_plus(self):
        """Le texte chiffré volé, avec le bon code, sur un autre appareil : inutilisable."""
        self.ouvrir_en_ligne()
        self.js('encryptWithCode("%s", "1234").then(b => localStorage.setItem("films_encrypted_pat", b))' % TOKEN)
        self.assertTrue(self.ouvre_cadenas('1234'))
        self.page.evaluate(SANS_CLE)
        self.assertFalse(self.ouvre_cadenas('1234'))
        self.assertIn('la clé de cet appareil', self.erreur())
        self.assertIn('recommencer', self.erreur())
        # Un autre appareil a sa propre clé : le bon code n'y ouvre rien non plus
        self.js('creerCleAppareil().then(() => 1)')
        self.assertFalse(self.ouvre_cadenas('1234'), 'le code seul suffit à ouvrir la copie')
        self.assertEqual(self.erreur(), 'code incorrect')
        # La clé de l'appareil sert, mais ne peut pas être lue, même par un script de la page
        self.assertEqual(self.js('lireCleAppareil().then(k => [k.extractable, k.usages])'), [False, ['sign']])
        self.assertTrue(self.js('lireCleAppareil().then(k => crypto.subtle.exportKey("raw", k)).then(() => false, () => true)'))

    def sans_indexeddb(self):
        self.ctx.add_init_script("Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('interdit', 'SecurityError'); } })")

    def test_sans_indexeddb_le_mode_edition_marche_quand_meme(self):
        self.sans_indexeddb()
        self.ouvrir_en_ligne()
        self.page.evaluate(ANCIEN, [TOKEN, '1234'])
        self.assertTrue(self.ouvre_cadenas('1234'))
        self.assertTrue(self.attendre(lambda: self.stocke().startswith('v2.'), 8))
        self.assertTrue(self.ouvre_cadenas('1234'), self.erreur())

    def reinitialiser_pendant_le_rechiffrement(self):
        self.ouvrir_en_ligne()
        self.page.on('dialog', lambda d: d.accept())
        self.page.evaluate(ANCIEN, [TOKEN, '1234'])
        lent = 'const chiffre = encryptWithCode; encryptWithCode = async (...a) => { const b = await chiffre(...a); await new Promise(ok => setTimeout(ok, 1500)); window.__chiffre = 1; return b; };'
        self.assertTrue(self.ouvre_cadenas('1234', lent))
        self.page.wait_for_timeout(600)
        self.js('disableAdmin()')
        self.assertTrue(self.attendre(lambda: self.js('!!window.__chiffre')), 'rechiffrement pas lancé')
        self.page.wait_for_timeout(1000)
        self.assertIsNone(self.stocke(), 'le token est revenu après « tout réinitialiser »')

    def test_tout_reinitialiser_pendant_le_rechiffrement(self):
        self.reinitialiser_pendant_le_rechiffrement()
        self.assertIsNone(self.js('lireCleAppareil().then(k => k || null)'), 'clé de l\'appareil restée')

    def test_tout_reinitialiser_pendant_le_rechiffrement_sans_indexeddb(self):
        self.sans_indexeddb()
        self.reinitialiser_pendant_le_rechiffrement()

    def test_premiere_activation_avec_un_code_de_4_caracteres(self):
        self.ouvrir_en_ligne()
        self.js('refreshTmdbData = async () => {}')
        self.page.click('#nav-admin')
        self.page.wait_for_timeout(300)
        self.page.fill('#admin-setup-pat', TOKEN)
        self.page.fill('#admin-setup-code', '1234')
        self.page.fill('#admin-setup-code-confirm', '1234')
        self.page.click('#admin-setup-btn')
        self.assertTrue(self.attendre(lambda: self.js('admin.active')))
        self.assertTrue(self.stocke().startswith('v2k.'))
        self.assertTrue(self.ouvre_cadenas('1234'), self.erreur())


if __name__ == '__main__':
    unittest.main()
