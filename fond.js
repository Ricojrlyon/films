// Le fond animé du site, dessiné par la carte graphique (WebGL2, sans
// librairie) : la nappe de couleurs du bandeau, qui s'éteint sous les
// bannières ; des lueurs très sombres derrière toute la page ; et, sur
// téléphone, la lueur des affiches. Le site marche sans lui : sans carte
// graphique, le bandeau prend un dégradé fixe (.sans-dessin, style.css).
(() => {
const calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
const petit = innerWidth <= 760; // téléphone : moins de détail, et rien pendant le défilement

// ---- Les dessins. v : position dans l'image (0 à 1), uR : sa taille, uT : le
// temps, uC : les six couleurs de la page (la première ne sert pas), uM : la
// souris, uD : pixels par point, uS : le défilement, uH : hauteur du bandeau,
// puis début et fin du fondu
const POINTS = `#version 300 es
in vec2 p; out vec2 v; void main() { v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const COMMUN = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform vec2 uR, uM; uniform float uT, uS, uD; uniform vec3 uH, uC[6];
float hasard(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bruit(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hasard(i), hasard(i + vec2(1, 0)), f.x), mix(hasard(i + vec2(0, 1)), hasard(i + 1.), f.x), f.y);
}
float nuage(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * bruit(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= .5; }
  return s;
}
// Cinq taches de couleur qui dérivent et se mélangent
vec3 nappe(vec2 p) {
  p += .34 * vec2(sin(p.y * 2.1 + uT * .23) + (nuage(p * 1.1 + uT * .05) - .5) * 1.8,
                  cos(p.x * 1.7 - uT * .19) + (nuage(p * 1.1 + 7. - uT * .06) - .5) * 1.8);
  vec3 s = vec3(0.); float w = 0.;
  for (int i = 1; i < 6; i++) {
    float f = float(i);
    vec2 c = vec2(sin(uT * (.09 + .013 * f) + f * 2.4), cos(uT * (.08 + .017 * f) + f * 1.7)) * vec2(1.05, .62);
    float k = exp(-dot(p - c, p - c) * 3.4); s += uC[i] * k; w += k;
  }
  return s / max(w, 1e-3);
}
`;
const BANDEAU = COMMUN + `
// Trame de points, à droite, là où la couleur passe au noir
float trame(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.)); int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[i.x + i.y * 4]) + .5) / 16.;
}
float lisse(float x) { x = clamp(x, 0., 1.); return x * x * x * (x * (x * 6. - 15.) + 10.); }
void main() {
  float py = (1. - v.y) * uR.y / uD, vy = 1. - py / uH.x;
  vec2 a = vec2(uR.x / (uH.x * uD), 1.), q = (vec2(v.x, vy) - .5) * a; q += (uM - .5) * -.25;
  vec3 c = nappe(q);
  float bord = vy * 1.5 + (nuage(q * 1.4 + uT * .05) - .5) * 1.5 + .12, lum = smoothstep(.0, .75, bord);
  vec2 g = floor(v * uR / (3. * uD)); float tr = smoothstep(.45, 1., v.x + (nuage(q * 2. - uT * .04) - .5));
  lum = mix(lum, step(trame(g), lum), tr * .85); c *= lum;
  c += (hasard(floor(v * uR / uD) + fract(uT) * 91.) - .5) * .13 * (.35 + lum); // le grain
  float A = 1. - lisse((py + (nuage(q * 1.8 + 3. + uT * .03) - .5) * 90. - uH.y) / (uH.z - uH.y));
  o = vec4(max(c, 0.) * A, A);
}`;
const PAGE = COMMUN + `
void main() {
  vec2 a = vec2(uR.x / uR.y, 1.), q = (v - .5) * a; vec3 c = nappe(q * .8 + vec2(0., uS));
  float b = nuage(q * .9 + vec2(uT * .02, uS * .8)), l = smoothstep(.52, .86, b + .22 * sin(q.x * 1.6 + uS * 2. + uT * .06));
  c *= l * .62; c += (hasard(v * uR + fract(uT)) - .5) * .05 * l;
  o = vec4(max(c, 0.) + vec3(.02, .016, .035), 1.);
}`;
// Une suite de couleurs par page (les mêmes teintes que --g1 à --g4, style.css)
const COULEURS = {
  a_voir: ['#1b3bff', '#38c6ff', '#ff7ad9', '#ff9a2e', '#7a3bff'],
  vu: ['#ff1fd6', '#ff3b1f', '#ff9a00', '#9dff1f', '#46b8ff'],
  discover: ['#00d084', '#c6ff2e', '#ffe14a', '#ff7a2e', '#00a7ff'],
  reco: ['#8b3bff', '#ff4fa8', '#ffb199', '#3b5bff', '#ff2e4f'],
  stats: ['#ff6a00', '#ff2e8a', '#7a2eff', '#2e7bff', '#ffd23b'],
};
const nombres = page => new Float32Array([0, 0, 0,
  ...(COULEURS[page] || COULEURS.reco).flatMap(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255))]);

// ---- Une image et son dessin
const couleurs = new Float32Array(18), souris = { x: 0.5, y: 0.5, vx: 0.5, vy: 0.5 };
class Toile {
  constructor(classe, dessin, echelle) {
    this.el = Object.assign(document.createElement('canvas'), { className: classe });
    this.el.setAttribute('aria-hidden', 'true');
    this.dessin = dessin; this.echelle = echelle; this.haut = [1, 0, 1]; this.defile = 0;
    // failIfMajorPerformanceCaveat : sans vraie carte graphique, mieux vaut le dégradé fixe
    this.gl = this.el.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
    if (!this.gl) return;
    this.preparer();
    // Le navigateur peut reprendre la carte graphique (onglet resté en arrière-plan), puis la rendre
    this.el.addEventListener('webglcontextlost', e => { e.preventDefault(); this.prog = null; });
    this.el.addEventListener('webglcontextrestored', () => this.preparer());
  }
  preparer() {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, texte] of [[gl.VERTEX_SHADER, POINTS], [gl.FRAGMENT_SHADER, this.dessin]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, texte); gl.compileShader(s); gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error('fond : ' + gl.getProgramInfoLog(p)); this.prog = null; return; }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.useProgram(p); this.prog = p; this.u = {};
    for (const n of ['uR', 'uM', 'uT', 'uS', 'uD', 'uH', 'uC']) this.u[n] = gl.getUniformLocation(p, n);
  }
  dessiner(t) {
    if (!this.prog) return;
    const { gl, el, u, echelle: d } = this;
    const l = Math.max(2, Math.round(el.clientWidth * d)), h = Math.max(2, Math.round(el.clientHeight * d));
    if (el.width !== l || el.height !== h) { el.width = l; el.height = h; }
    gl.viewport(0, 0, l, h);
    gl.uniform2f(u.uR, l, h); gl.uniform2f(u.uM, souris.x, souris.y);
    gl.uniform1f(u.uT, t); gl.uniform1f(u.uS, this.defile); gl.uniform1f(u.uD, d);
    gl.uniform3fv(u.uH, this.haut); gl.uniform3fv(u.uC, couleurs);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
const densite = plafond => Math.min(devicePixelRatio || 1, plafond);
const bandeau = new Toile('fond-hero', BANDEAU, densite(petit ? 1 : 1.5));
const fond = new Toile('fond-page', PAGE, densite(1) * 0.4);
if (!bandeau.prog || !fond.prog) document.documentElement.classList.add('sans-dessin');
document.body.prepend(fond.el);

// ---- La page affichée : ses couleurs, et le bandeau où poser le dessin
let page = '', but = couleurs, bloc = null, elan = 0;
function suivrePage() {
  const stats = document.body.classList.contains('vue-stats');
  const p = stats ? 'stats' : typeof state === 'undefined' ? 'a_voir' : state.view; // state : app.js
  if (p !== page) {
    but = nombres(p); elan = 45; // images pour passer d'une suite de couleurs à l'autre
    if (!page || calme) couleurs.set(but);
    page = document.documentElement.dataset.page = p;
  }
  const b = stats ? document.querySelector('#stats-page .stats-hero') : document.getElementById('bandeau-page');
  if (b !== bloc) { bloc = b; b.prepend(bandeau.el); }
}
// Le dessin dépasse du bandeau : sa hauteur d'origine, puis où il commence et finit de s'éteindre
function placerFondu() {
  const h = bloc.clientHeight;
  bandeau.haut = [h + 60, h - 70, bandeau.el.clientHeight - 10];
}

// ---- L'animation. Sur téléphone, le bandeau est dessiné une image sur deux,
// jamais pendant un défilement rapide, et tout se repose quand il est hors de l'écran
let n = 0, repos = 0, vitesse = 0, yAvant = scrollY, enVue = true;
function image(ms) {
  requestAnimationFrame(image);
  if (petit && !enVue && repos++ % 12) return;
  const t = ms / 1000;
  souris.x += (souris.vx - souris.x) * 0.08; souris.y += (souris.vy - souris.y) * 0.08;
  vitesse += ((scrollY - yAvant) / 40 - vitesse) * 0.15; yAvant = scrollY;
  suivrePage(); n++;
  const r = bloc.getBoundingClientRect();
  enVue = r.height > 0 && r.bottom > -40;
  if (enVue && !(petit && (n % 2 || Math.abs(vitesse) > 0.12))) { placerFondu(); bandeau.dessiner(t); }
  if (petit && elan-- <= 0) return;
  for (let i = 0; i < 18; i++) couleurs[i] += (but[i] - couleurs[i]) * 0.04;
  fond.defile = scrollY / 2600;
  if (n % 2) fond.dessiner(t);
}
// Mouvements réduits : une image fixe, refaite au changement de page ou de taille
let cle = '';
function imageFixe() {
  suivrePage();
  const k = [page, innerWidth, innerHeight, bloc.clientHeight].join();
  if (k === cle) return;
  cle = k; placerFondu(); bandeau.dessiner(12); fond.dessiner(12);
}
addEventListener('pointermove', e => { souris.vx = e.clientX / innerWidth; souris.vy = 1 - e.clientY / innerHeight; }, { passive: true });
if (calme || !bandeau.prog) { imageFixe(); setInterval(imageFixe, 250); } else { suivrePage(); requestAnimationFrame(image); }

// ---- Téléphone : la lueur d'une affiche est une vignette de 4 × 6 points
// agrandie, sans flou à calculer (sur ordinateur, .card .poster::after)
if (petit) {
  const lueur = async (carte, essai = 0) => {
    const affiche = carte.querySelector('.poster');
    const m = affiche && /url\(["']?([^"')]+\/w\d+\/[^"')]+)/.exec(getComputedStyle(affiche).backgroundImage);
    // L'affiche n'est pas encore posée (chargée à l'approche) : un peu plus tard
    if (!m) { if (essai < 12 && carte.isConnected) setTimeout(lueur, 350, carte, essai + 1); return; }
    const vignette = new Image();
    vignette.crossOrigin = 'anonymous'; vignette.src = m[1].replace(/\/w\d+\//, '/w92/');
    try { await vignette.decode(); } catch { return; }
    const mini = Object.assign(document.createElement('canvas'), { width: 4, height: 6 });
    mini.getContext('2d').drawImage(vignette, 0, 0, 4, 6);
    const l = Object.assign(document.createElement('canvas'), { width: 48, height: 66, className: 'lueur' });
    l.setAttribute('aria-hidden', 'true');
    const x = l.getContext('2d');
    x.imageSmoothingQuality = 'high'; x.drawImage(mini, 0, 0, 48, 66);
    x.globalCompositeOperation = 'destination-in'; // les bords s'effacent, en largeur puis en hauteur
    for (const bord of [x.createLinearGradient(0, 0, 48, 0), x.createLinearGradient(0, 0, 0, 66)]) {
      for (const [ou, force] of [[0, 0], [0.07, 0.12], [0.14, 0.5], [0.24, 1], [0.76, 1], [0.86, 0.5], [0.93, 0.12], [1, 0]]) bord.addColorStop(ou, `rgb(0 0 0 / ${force})`);
      x.fillStyle = bord; x.fillRect(0, 0, 48, 66);
    }
    carte.append(l);
  };
  const suivies = new WeakSet();
  const guetteur = new IntersectionObserver(l => l.forEach(e => {
    if (e.isIntersecting) { guetteur.unobserve(e.target); lueur(e.target); }
  }), { rootMargin: '300px' });
  const guetter = grille => grille.querySelectorAll('.card').forEach(c => { if (!suivies.has(c)) { suivies.add(c); guetteur.observe(c); } });
  document.querySelectorAll('.grid').forEach(grille => {
    guetter(grille);
    new MutationObserver(() => guetter(grille)).observe(grille, { childList: true });
  });
}
})();
