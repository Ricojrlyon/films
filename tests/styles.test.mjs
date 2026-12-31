// Accessibilité de style.css, et ménage dans style.css et annee.css : contraste du texte secondaire, repère du clavier
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// FILMS_STYLE_CSS=<chemin> : tester une autre copie (comme FILMS_APP_JS dans charger.mjs)
const css = fs.readFileSync(process.env.FILMS_STYLE_CSS || new URL('../style.css', import.meta.url), 'utf8');
const couleur = nom => css.match(new RegExp('--' + nom + ':\\s*(#[0-9a-f]{6})', 'i'))[1];

// Contraste WCAG 2.x entre deux couleurs #rrggbb
function contraste(a, b) {
  const lum = h => {
    const [r, g, bl] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// --ink-mute, --bg-elev… sont des blancs plus ou moins transparents, « rgb(255 255 255 / 0.66) » :
// la couleur obtenue une fois posés sur un fond #rrggbb
function pose(nom, fond) {
  const a = css.match(new RegExp('--' + nom + ':\\s*rgb\\(255 255 255 / ([\\d.]+)\\)'));
  if (!a) return couleur(nom);
  return '#' + [1, 3, 5].map(i => Math.round(255 * a[1] + parseInt(fond.slice(i, i + 2), 16) * (1 - a[1])).toString(16).padStart(2, '0')).join('');
}

test('X1 : le texte gris (--ink-mute) atteint 4,5:1 sur les trois fonds', () => {
  for (const fond of ['bg', 'bg-elev', 'bg-elev-2']) {
    const dessous = pose(fond, couleur('bg')), r = contraste(pose('ink-mute', dessous), dessous);
    assert.ok(r >= 4.5, `--ink-mute sur --${fond} : ${r.toFixed(2)}:1`);
  }
});

test('X2 : les liens ont un repère du clavier visible', () => {
  const regle = css.match(/([^{}]*:focus-visible[^{}]*)\{\s*outline:\s*2px solid var\(--warm\)/);
  assert.ok(regle, 'règle de focus introuvable');
  assert.match(regle[1], /(^|[\s,])a:focus-visible/, 'les liens (a) n\'y sont pas');
  assert.match(regle[1], /\.edit-form input:focus-visible/, 'les champs du formulaire d\'édition n\'y sont pas');
});

test('X5 : section parité, une seule couleur pour les hommes et une pour les femmes', () => {
  // Toute règle .male / .female de la section prend --homme / --femme, jamais une couleur écrite à la main
  const regles = [...css.matchAll(/([^{}]*\.(?:male|female)\b[^{}]*)\{([^}]*)\}/g)];
  assert.ok(regles.length >= 4, 'règles introuvables');
  for (const [, sel, corps] of regles) {
    const fond = (corps.match(/background:\s*([^;]+)/) || [])[1] || '';
    const attendu = /\.female\b/.test(sel) ? 'var(--femme)' : 'var(--homme)';
    assert.equal(fond.trim(), attendu, sel.trim());
  }
  // Texte foncé lisible sur les segments
  for (const nom of ['homme', 'femme']) {
    const r = contraste(couleur(nom), couleur('bg'));
    assert.ok(r >= 4.5, `--bg sur --${nom} : ${r.toFixed(2)}:1`);
  }
});

// ---- Ménage : rien d'écrit deux fois, rien d'inutilisé, dans les deux feuilles
const lire = (env, nom) => fs.readFileSync(process.env[env] || new URL('../' + nom, import.meta.url), 'utf8');
const feuilles = [['style.css', css], ['annee.css', lire('FILMS_ANNEE_CSS', 'annee.css')]];
// Les règles d'une feuille : [{ contexte (@media…), selecteurs, reglages: [[nom, valeur]] }]
function regles(texte) {
  const out = [];
  (function lis(s, contexte) {
    for (let i = 0; i < s.length;) {
      const o = s.indexOf('{', i);
      if (o < 0) return;
      let n = 1, f = o + 1;
      for (; n; f++) n += s[f] === '{' ? 1 : s[f] === '}' ? -1 : 0;
      const tete = s.slice(i, o).split(';').pop().trim().replace(/\s+/g, ' '), corps = s.slice(o + 1, f - 1);
      if (/^@(media|supports)/.test(tete)) lis(corps, contexte + tete);
      else if (tete[0] !== '@') {
        out.push({ contexte, selecteurs: tete.split(/,(?![^(]*\))/).map(x => x.trim()),
          reglages: corps.split(/;(?![^(]*\))/).map(d => d.trim()).filter(Boolean).map(d => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]) });
      }
      i = f;
    }
  })(texte.replace(/\/\*[\s\S]*?\*\//g, ''), '');
  return out;
}

for (const [nomFeuille, texte] of feuilles) test(`M7.1 : ${nomFeuille}, aucun réglage remplacé plus bas pour le même sélecteur`, () => {
  const toutes = regles(texte);
  // « background » remplace aussi « background-color », « font » « font-size », etc.
  const remplace = (nom, ancien) => nom === ancien || (/^(background|border|border-radius|font|margin|padding|transition|animation|inset|outline)$/.test(nom) && ancien.startsWith(nom + '-') && !(nom === 'border' && /radius|collapse|spacing/.test(ancien)));
  const morts = [];
  toutes.forEach((r, i) => {
    const suite = toutes.slice(i + 1).filter(x => x.contexte === r.contexte);
    for (const [nom, valeur] of r.reglages) {
      const perdu = sel => suite.some(x => x.selecteurs.includes(sel) && x.reglages.some(([n, v]) => remplace(n, nom) && (/!important/.test(v) || !/!important/.test(valeur))));
      if (r.selecteurs.every(perdu)) morts.push(`${r.contexte} ${r.selecteurs.join(', ')} { ${nom} }`);
    }
  });
  assert.deepEqual(morts, [], morts.length + ' réglage(s) sans effet');
});

for (const [nomFeuille, texte] of feuilles) test(`M7.2 : ${nomFeuille}, chaque variable de couleur et chaque classe servent`, () => {
  const toutes = regles(texte);
  const page = lire('FILMS_INDEX_HTML', 'index.html') + lire('FILMS_APP_JS', 'app.js') + lire('FILMS_ANNEE_JS', 'annee.js') + lire('FILMS_FOND_JS', 'fond.js');
  const variables = new Set([...texte.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map(m => m[1]));
  assert.deepEqual([...variables].filter(v => !(texte + page).includes(`var(${v}`)), [], 'variables jamais lues');
  // Classes composées : « note-f » et « note-h » (parité), « entre-… » (transition d'un écran des stories)
  const composees = new Set(['note-f', 'note-h', 'entre-retour', ...[...page.matchAll(/entree: '(\w+)'/g)].map(m => 'entre-' + m[1])]);
  const classes = new Set(toutes.flatMap(r => r.selecteurs).flatMap(s => [...s.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1])));
  const mots = new Set(page.match(/[\w-]+/g));
  assert.deepEqual([...classes].filter(k => !mots.has(k) && !composees.has(k)), [], 'classes que la page n\'utilise pas');
});
