// Icônes et aperçu de partage : chaque image annoncée existe, à la taille
// annoncée, avec le même ?v= partout (téléphones et messageries gardent sinon l'ancienne)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lire = f => readFileSync(new URL('../' + f, import.meta.url));
const html = lire('index.html').toString();
const manifeste = JSON.parse(lire('manifest.webmanifest'));
const adresse = motif => html.match(motif)[1];
const fichier = a => a.replace(/^https:\/\/ricojrlyon\.github\.io\/films\//, '').replace(/\?.*/, '');
const taillePng = o => { assert.equal(o.toString('latin1', 1, 4), 'PNG'); return `${o.readUInt32BE(16)}x${o.readUInt32BE(20)}`; };
function tailleJpg(o) {
  for (let i = 2; i < o.length; i += 2 + o.readUInt16BE(i + 2))
    if (o[i] === 0xff && [0xc0, 0xc1, 0xc2].includes(o[i + 1])) return `${o.readUInt16BE(i + 7)}x${o.readUInt16BE(i + 5)}`;
  return null;
}
const iphone = adresse(/rel="apple-touch-icon" href="([^"]+)"/);
const apercu = adresse(/property="og:image" content="([^"]+)"/);

test('chaque icône du manifeste existe à la taille annoncée', () => {
  for (const i of manifeste.icons) assert.equal(taillePng(lire(fichier(i.src))), i.sizes, i.src);
  assert.deepEqual(manifeste.icons.map(i => i.purpose).sort(), ['any', 'any', 'maskable']);
  assert.equal(taillePng(lire(fichier(iphone))), '180x180');
});

test("l'icône de l'iPhone et celle à découper n'ont pas de transparence", () => {
  // Type de couleur 2 : rouge, vert, bleu, sans transparence (l'iPhone la remplirait de noir)
  for (const f of [fichier(iphone), fichier(manifeste.icons.find(i => i.purpose === 'maskable').src)]) assert.equal(lire(f)[25], 2, f);
});

test("l'aperçu de partage a la taille annoncée et reste léger", () => {
  const o = lire(fichier(apercu));
  assert.equal(tailleJpg(o), `${adresse(/og:image:width" content="(\d+)"/)}x${adresse(/og:image:height" content="(\d+)"/)}`);
  assert.ok(o.length < 300_000, `${o.length} octets : certaines messageries ignorent les aperçus trop lourds`);
});

test('toutes les images portent le même numéro de version', () => {
  const versions = [iphone, apercu, ...manifeste.icons.map(i => i.src)].map(a => a.match(/\?v=(\d+)$/)?.[1]);
  assert.equal(new Set(versions).size, 1, versions.join(', '));
  assert.ok(versions[0]);
});

test("l'icône d'onglet est un dessin valide, sans dièse brut", () => {
  const svg = adresse(/rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml;utf8,([^"]+)"/);
  assert.ok(!svg.includes('#'), 'un « # » brut couperait le dessin');
  assert.match(decodeURIComponent(svg), /^<svg [\s\S]*<\/svg>$/);
});
