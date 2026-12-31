// TON ANNÉE EN FILMS : les écrans façon stories (2026-11-24, redessinés le 2026-12-27)
// Fichier à part, demandé par chargerAnnee (app.js) quand le bilan s'affiche :
// il ne pèse rien au démarrage. Il se sert des fonctions d'app.js (donneesAnnee,
// escapeHtml, tmdbResize…) ; ses styles sont dans annee.css.
// 14 écrans, dessinés sur une toile de 300 × 640 agrandie à l'écran (annee-toile,
// transform). Toucher la droite avance, la gauche recule, glisser aussi ; rester
// appuyé met en pause ; flèches, Espace (pause), Échap (fermer) ; « précédent »
// ferme. Avec « réduire les animations » : tout est en place, rien n'avance seul.
// Un écran : { id, tete (couleur du haut), fond (couleur autour), duree (ms),
// entree (transition), resume (lecteurs d'écran), html, jouer (dessin animé) }.
// Style : le CSS décrit l'écran fini, chaque animation part d'ailleurs pour y arriver.

let annee = null; // { d, ecrans, i, pause, retour }
const anneeMouvementReduit = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ============================================================
// OUTILS DES ÉCRANS
// ============================================================
const NUIT = '#1a0b2e';
const anneeS = n => (n > 1 ? 's' : '');
const anneeTitreDe = f => escapeHtml(displayTitle(f.id, f.title));
const anneeImg = (f, taille, cls = '', style = '') => f && f.poster
  ? `<img class="${cls}" src="${safeUrl(tmdbResize(f.poster, taille))}" alt="" style="${style}" draggable="false">` : '';
const anneeDecor = (f, cls = '', style = '') => f && (f.backdrop || f.poster)
  ? `<img class="${cls}" src="${safeUrl(tmdbResize(f.backdrop || f.poster, f.backdrop ? 'w780' : 'w342'))}" alt="" style="${style}" draggable="false">` : '';
const anneeSec = s => `--d:${(+s).toFixed(2)}s`;
// Nombre qui défile, à partir de d secondes
const anneeCompte = (n, d = 0, suffixe = '', de = 0, duree = 1.3) =>
  `<span class="annee-compte" data-compte="${n}" data-de="${de}" data-delai="${d}" data-duree="${duree}" data-suffixe="${escapeHtml(suffixe)}">${n}${escapeHtml(suffixe)}</span>`;
// Texte qui monte mot à mot de derrière sa ligne
const anneeMots = (texte, d = 0, pas = 0.07) => String(texte).split(' ').map((m, i) =>
  `<span class="mot"><span style="${anneeSec(d + i * pas)}">${escapeHtml(m)}</span></span>`).join(' ');
// Étoile (rayons r1 et r2, n branches)
function anneeEtoile(cx, cy, r1, r2, n, rot = 0) {
  const pts = [];
  for (let i = 0; i < 2 * n; i++) {
    const r = i % 2 ? r2 : r1, a = Math.PI * i / n + rot;
    pts.push((cx + r * Math.cos(a)).toFixed(1) + ',' + (cy + r * Math.sin(a)).toFixed(1));
  }
  return pts.join(' ');
}
// Rayons de soleil (n branches pleines) autour de cx, cy
function anneeRayons(cx, cy, r, n, couleur) {
  let p = '';
  for (let i = 0; i < n; i++) {
    const a = 2 * Math.PI * i / n, b = a + Math.PI / n;
    p += `M${cx} ${cy}L${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}L${(cx + r * Math.cos(b)).toFixed(1)} ${(cy + r * Math.sin(b)).toFixed(1)}Z`;
  }
  return `<path d="${p}" fill="${couleur}"/>`;
}
// Confettis lancés depuis (x, y)
const anneeConfettis = (x, y, d, n = 34, force = 1) => `<div class="confettis" style="left:${x}px;top:${y}px">${Array.from({ length: n }, (_, i) => {
  const a = i * 2.399, r = (60 + (i * 37) % 110) * force; // angle d'or : réparti sans hasard
  const c = ['#c8ff3a', '#ff3d6e', '#36c9ff', '#f6ff3a', '#ff8a1f', '#fff', '#b18cff'][i % 7];
  return `<i style="${anneeSec(d + (i % 5) * 0.03)};--x:${(Math.cos(a) * r).toFixed(0)}px;--y:${(Math.sin(a) * r - 60).toFixed(0)}px;--t:${(i * 97) % 720 - 360}deg;background:${c};${i % 3 ? '' : 'border-radius:50%;'}${i % 4 ? '' : 'height:3px;width:12px;'}"></i>`;
}).join('')}</div>`;
// Ruban qui défile (même dessin que les bannières du haut du site)
const anneeRuban = (texte, cls, style) => `<div class="s-ruban ${cls}" style="${style}" aria-hidden="true"><span>${(escapeHtml(texte) + ' ✦ ').repeat(12)}</span></div>`;
// Nombre pseudo-aléatoire stable (même dessin à chaque passage)
function anneeHasard(graine) {
  let s = graine >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// Boucle d'animation d'un écran : suit la pause, s'arrête quand l'écran part.
// pas(t, dt) en secondes ; rend false pour finir. Sans animation : un seul dessin, à la fin.
function anneeBoucle(racine, pas, libre) { // libre : continue même en pause
  if (anneeMouvementReduit()) { pas(1e4, 0); return; }
  let t = 0, avant = performance.now();
  const image = maintenant => {
    if (!racine.isConnected) return;
    const dt = Math.max(0, Math.min(0.05, (maintenant - avant) / 1000));
    avant = maintenant;
    const arret = annee && annee.pause;
    if (!arret) t += dt;
    if ((!arret || libre) && pas(t, dt) === false) return;
    requestAnimationFrame(image);
  };
  requestAnimationFrame(image);
}

// ============================================================
// CE QUE LES ÉCRANS RACONTENT EN PLUS DE donneesAnnee
// ============================================================
// d : donneesAnnee(vus, Y) ; prec : la même chose pour l'année d'avant
function donneesStories(d, prec, maintenant = new Date()) {
  const Y = d.annee, fs = d.liste;
  const parNote = (a, b) => (b.user.rating - a.user.rating) || ((b.tmdb_rating || 0) - (a.tmdb_rating || 0));
  // L'année d'avant, à la même date quand l'année n'est pas finie
  const moisCourant = maintenant.getMonth() + 1;
  const fp = prec ? prec.liste.filter(f => !d.enCours || (/^\d{4}-\d{2}$/.test(f.user.date_vue) && +f.user.date_vue.slice(5, 7) <= moisCourant)) : [];
  const lieu = (l, x) => l.filter(f => f.user.lieu === x).length;
  // Durées
  const minutes = fs.filter(f => f.runtime).sort((a, b) => a.runtime - b.runtime);
  // Le meilleur film de chaque mois
  const parMois = d.mois.map((n, i) => {
    const m = `${Y}-${String(i + 1).padStart(2, '0')}`;
    return fs.filter(f => f.user.date_vue === m && f.user.rating).sort(parNote)[0] || null;
  });
  // Notes : ★1 … ★5, ♥
  const repartition = [1, 2, 3, 4, 5, 6].map(r => fs.filter(f => f.user.rating === r).length);
  // L'acteur ou l'actrice le plus vu
  const acteur = d.acteurs[0] ? { nom: d.acteurs[0][0], n: d.acteurs[0][1] } : null;
  // Traits du profil, de 0 à 100
  const part = (k, n) => (n ? Math.round(k * 100 / n) : 0);
  const reals = new Set(fs.flatMap(realsDe)).size;
  const traits = [
    ['grand écran', part(lieu(fs, 'Cinéma'), fs.length)],
    ['fraîcheur', part(d.nouveautes, fs.length)],
    ['voyage', Math.min(100, Math.round(d.production.n * 2.5))],
    ['curiosité', part(d.realsDecouverts, reals)],
    ['parité', Math.min(100, d.femmes * 2)],
    ['tendresse', d.note == null ? 0 : Math.round(d.note * 10)],
  ];
  const [salle, frais, voyage, curieux] = traits.map(t => t[1]);
  const profil = salle >= 50 && frais >= 50 ? ['premier rang', 'tu vois les films dès leur sortie, et de préférence sur grand écran']
    : frais < 35 ? ['fouille d\'archives', 'les sorties attendront : tu préfères remonter le temps']
    : voyage >= 75 ? ['sans frontières', 'ton cinéma change de pays presque à chaque séance']
    : curieux >= 75 ? ['tête chercheuse', 'tu passes ton temps à découvrir de nouveaux réals']
    : salle >= 50 ? ['salle obscure', 'rien ne remplace le noir, le fauteuil et le grand écran']
    : ['électron libre', 'aucune case ne te va, et c\'est très bien'];
  return {
    prec: prec && prec.films ? { films: fp.length, salle: lieu(fp, 'Cinéma'), note: prec.note, femmes: prec.femmes } : null,
    salle: { n: lieu(fs, 'Cinéma'), films: fs.filter(f => f.user.lieu === 'Cinéma' && f.backdrop).sort(parNote).slice(0, 4) },
    court: minutes[0] || null, long: minutes[minutes.length - 1] || null,
    parMois, repartition,
    acteur, femmesN: fs.filter(f => genreReal(f) === 'f').length,
    traits, profil,
  };
}

// ============================================================
// LES ÉCRANS
// ============================================================
// ---- 1. Ouverture
function storyOuverture(d) {
  const Y = d.annee, mur = d.liste.filter(f => f.poster);
  const colonnes = [0, 1, 2, 3, 4].map(c => {
    const l = Array.from({ length: 6 }, (_, i) => mur[(c * 6 + i) % mur.length]).map(f => anneeImg(f, 'w154')).join('');
    return `<div class="${c % 2 ? 'descend' : 'monte'}">${l}${l}</div>`;
  }).join('');
  return { id: 'ouverture', tete: '#fff', fond: '#120a1f', duree: 8000, entree: 'zap', resume: `ton année ${Y} en films`, html: `
    <div class="annee-ecran s-ouv">
      <div class="ouv-trou"><div class="ouv-mur">${colonnes}</div>
        <div class="ouv-pochoir"><span style="--d:2.15s">${Y.slice(0, 2)}</span><span style="--d:2.35s">${Y.slice(2)}</span></div></div>
      <div class="ouv-fantome rose" aria-hidden="true"><span>${Y.slice(0, 2)}</span><span>${Y.slice(2)}</span></div>
      <div class="ouv-fantome bleu" aria-hidden="true"><span>${Y.slice(0, 2)}</span><span>${Y.slice(2)}</span></div>
      <div class="ouv-enseigne" style="--d:2.9s">*films</div>
      ${anneeRuban('ton année en films', 'r-rose', 'top:516px;--r:3.2deg;--d:3.1s')}
      ${anneeRuban('ton année en films', 'r-vert', 'top:510px;--r:-4deg;--d:2.9s')}
      <div class="ouv-pied k" style="--d:3.4s">installe-toi,<br>la séance commence</div>
      <div class="ouv-amorce" aria-hidden="true"><i class="balai"></i><i class="croix"></i>
        <b style="--d:0s">3</b><b style="--d:.7s">2</b><b style="--d:1.4s">1</b><i class="rayures"></i></div>
      <div class="eclair" style="--d:2.05s"></div>
    </div>` };
}

// ---- 2. Films vus
// Chaque film est une affiche ; ensemble, elles dessinent le nombre, écrit aussi en chiffres dessous
function anneePointsDuNombre(texte, n, L, H) {
  const c = document.createElement('canvas'), k = 2;
  c.width = L * k; c.height = H * k;
  const x = c.getContext('2d', { willReadFrequently: true });
  let taille = 400;
  x.font = `${taille}px Bungee, sans-serif`;
  const m = x.measureText(texte);
  taille = Math.min(taille * c.width / m.width, taille * c.height / ((m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) || taille * 0.72));
  x.font = `${taille}px Bungee, sans-serif`;
  const m2 = x.measureText(texte), haut = m2.actualBoundingBoxAscent + m2.actualBoundingBoxDescent;
  const etire = Math.min(1.9, c.height / haut); // chiffres étirés : ils remplissent la hauteur
  x.setTransform(1, 0, 0, etire, 0, (c.height - haut * etire) / 2);
  x.fillText(texte, (c.width - m2.width) / 2, m2.actualBoundingBoxAscent);
  const px = x.getImageData(0, 0, c.width, c.height).data;
  const encre = (a, b) => { const i = (Math.round(b * k) * c.width + Math.round(a * k)) * 4 + 3; return px[i] > 100; };
  let mieux = null;
  for (let w = 40; w > 5; w -= 0.25) {
    const h = w * 1.42;
    for (let o = 0; o < 9; o++) {
      const pts = [], ox = (o % 3) * w / 3, oy = Math.floor(o / 3) * h / 3;
      for (let b = oy + h / 2; b < H; b += h) for (let a = ox + w / 2; a < L; a += w) {
        let dedans = 0;
        for (const [i, j] of [[0, 0], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) dedans += encre(Math.max(0, Math.min(L - 1, a + i * w)), Math.max(0, Math.min(H - 1, b + j * h)));
        if (dedans >= 3) pts.push([a, b]);
      }
      const ecart = Math.abs(pts.length - n);
      if (pts.length >= n && (!mieux || ecart < mieux.ecart)) mieux = { ecart, pts, w, h };
    }
    if (mieux && mieux.ecart === 0) break;
    if (mieux && w < mieux.w - 3) break;
  }
  return mieux;
}
function storyFilms(d, x) {
  const Y = d.annee, affiches = d.liste.filter(f => f.poster);
  const n = Math.max(d.films, d.films > 99 ? 180 : 60); // assez d'affiches pour un nombre lisible : certaines reviennent
  const plus = x.prec ? d.films - x.prec.films : 0;
  return { id: 'films', tete: NUIT, fond: '#ff5a36', duree: 8500, entree: 'iris', resume: `${d.films} film${anneeS(d.films)} vu${anneeS(d.films)} en ${Y}`, html: `
    <div class="annee-ecran s-films">
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true"><g class="tourne-lent" style="transform-origin:150px 250px">${anneeRayons(150, 250, 520, 14, '#ff7448')}</g></svg>
      <div class="films-nombre" data-n="${n}" aria-hidden="true"></div>
      <div class="films-bas">
        <div class="films-ligne${d.films > 99 ? ' long' : ''}"><b class="k" style="--d:2.6s">${anneeCompte(d.films, 2.6)}</b><div class="annee-titre annee-noir">${anneeMots(`film${anneeS(d.films)} vu${anneeS(d.films)}`, 2.8)}<br>${anneeMots(`en ${Y}`, 3)}</div></div>
        <div class="s-pilule k" style="--d:3.3s;background:${NUIT};color:#f6ff3a">${d.tousLes === 1 ? 'un par jour' : `un tous les ${d.tousLes} jours`}</div>
        ${plus ? `<div class="s-pilule k" style="--d:3.7s;background:#fff;color:${NUIT}">${plus > 0 ? '▲' : '▼'} ${Math.abs(plus)} de ${plus > 0 ? 'plus' : 'moins'} qu'en ${+Y - 1}${d.enCours ? ' à cette date' : ''}</div>` : ''}
      </div>
    </div>`,
    jouer(ecran) {
      const boite = ecran.querySelector('.films-nombre');
      const poser = () => {
        const p = anneePointsDuNombre(String(d.films), n, 272, 270);
        if (!p || !affiches.length) return;
        const h = anneeHasard(7);
        // Les places en trop (nombre inexact à la taille trouvée) restent vides
        const saut = p.pts.length / n;
        boite.innerHTML = Array.from({ length: n }, (_, i) => {
          const [a, b] = p.pts[Math.floor(i * saut)], ang = h() * 6.28, r = 330 + h() * 160;
          const place = `left:${(a - p.w / 2).toFixed(1)}px;top:${(b - p.h / 2).toFixed(1)}px;width:${(p.w - 1.2).toFixed(1)}px;height:${(p.h - 1.2).toFixed(1)}px`;
          const depart = `--x:${(136 - a + Math.cos(ang) * r).toFixed(0)}px;--y:${(150 - b + Math.sin(ang) * r).toFixed(0)}px;--t:${(h() * 500 - 250).toFixed(0)}deg`;
          const tas = `--cx:${(136 - a + (h() - 0.5) * 130).toFixed(0)}px;--cy:${(140 - b + (h() - 0.5) * 170).toFixed(0)}px;--u:${(h() * 60 - 30).toFixed(0)}deg`;
          return `<span style="${place};${depart};${tas};${anneeSec(h() * 0.6)};--v:${((a + b) / 260).toFixed(2)}s">${anneeImg(affiches[i % affiches.length], 'w154')}</span>`;
        }).join('');
      };
      // La police d'abord : sans elle, le nombre serait dessiné avec une autre
      document.fonts.load('40px Bungee').catch(() => {}).then(() => { if (ecran.isConnected) poser(); });
    } };
}

// ---- 3. Heures
function storyHeures(d, x) {
  if (!d.heures) return null;
  const j = Math.floor(d.minutes / 1440), h = Math.round((d.minutes % 1440) / 60);
  const hm = f => (f.runtime < 60 ? `${f.runtime} min` : `${Math.floor(f.runtime / 60)} h ${String(f.runtime % 60).padStart(2, '0')}`);
  const bande = (f, cls, lib, dd) => f ? `<div class="bobine ${cls}" style="--l:${Math.round(150 + 110 * f.runtime / x.long.runtime)}px;--d:${dd}s"><div>${anneeDecor(f)}</div><p><b>${lib} · ${hm(f)}</b><span>${anneeTitreDe(f)}</span></p></div>` : '';
  const mais = Array.from({ length: 12 }, (_, i) => `<circle class="pop" cx="${196 + (i * 7) % 26}" cy="446" r="${3 + i % 3}" fill="${i % 3 ? '#fff6d6' : '#ffd34d'}" style="--x:${(i * 29) % 70 - 35}px;--y:${-50 - (i * 17) % 60}px;${anneeSec(1 + (i * 0.37) % 2.4)}"/>`).join('');
  return { id: 'heures', tete: NUIT, fond: '#c8ff3a', duree: 9000, entree: 'volets', resume: `${d.heures} heures devant l'écran`, html: `
    <div class="annee-ecran s-heures">
      <div class="heures-nuit"></div>
      <div class="heures-roue"><i class="soleil"></i><i class="lune"></i></div>
      <div class="annee-bloc k heures-titre" style="--d:.1s">tu as passé</div>
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true">
        <path d="M-10 470H310V650H-10z" fill="#ff5a36"/><path d="M-10 470H310" stroke="${NUIT}" stroke-width="5"/>
        <g class="tele"><path d="M112 172L88 128M188 172L214 122" stroke="${NUIT}" stroke-width="6" stroke-linecap="round"/><circle cx="88" cy="126" r="6" fill="#ff3d6e"/><circle cx="214" cy="120" r="6" fill="#ff3d6e"/>
          <path d="M78 392L60 470M222 392L240 470" stroke="${NUIT}" stroke-width="10" stroke-linecap="round"/>
          <rect x="22" y="168" width="256" height="232" rx="30" fill="#7b2ff7" stroke="${NUIT}" stroke-width="6"/>
          <rect x="38" y="184" width="224" height="180" rx="24" fill="#120a1f"/>
          <circle cx="66" cy="382" r="7" fill="#f6ff3a"/><circle cx="90" cy="382" r="7" fill="#ff3d6e"/><path d="M170 376h80M170 386h80" stroke="${NUIT}" stroke-width="4"/></g>
      </svg>
      <div class="heures-ecran"><div class="heures-n">${anneeCompte(d.heures, 0.6, '', 0, 2.6)}</div><div class="heures-mot">heures<br>devant l'écran</div><i class="lignes"></i></div>
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true" style="z-index:3">${mais}
        <g class="k" style="--d:.5s"><path d="M184 446h52l-8 50h-36z" fill="#fff"/><path d="M196 446l3 50M210 446v50M224 446l-3 50" stroke="#ff3d6e" stroke-width="6"/><path d="M184 446q6-12 14-6q6-12 14-3q8-9 13 2q10-5 11 7z" fill="#ffe9a8"/></g></svg>
      ${j ? `<div class="heures-soit k" style="--d:3.1s">soit <b>${j} jour${anneeS(j)}${h ? ` et ${h} heure${anneeS(h)}` : ''}</b><br>sans t'arrêter</div>` : ''}
      ${x.long && x.court !== x.long ? bande(x.court, 'court', 'le plus court', 4) + bande(x.long, 'long', 'le plus long', 4.35) : ''}
    </div>` };
}

// ---- 4. Sorties et rattrapages
function storyTemps(d) {
  if (!(d.nouveautes + d.rattrapages)) return null;
  const Y = d.annee, pa = d.plusAncien;
  const frais = d.liste.filter(f => String(f.year) === Y && f.poster).slice(0, 3);
  const max = Math.max(1, ...d.decennies.map(([, n]) => n));
  const barres = d.decennies.map(([dec, n], i) => {
    const blocs = Math.max(1, Math.round(n / max * 9));
    return `<div class="dec"><b class="k" style="${anneeSec(4.6 + i * 0.09)}">${n}</b>${Array.from({ length: blocs }, (_, k) => `<i style="${anneeSec(4 + i * 0.09 + (blocs - k) * 0.05)}"></i>`).join('')}<span>${dec < 2000 ? String(dec).slice(2) : dec}</span></div>`;
  }).join('');
  return { id: 'temps', tete: NUIT, fond: '#7b2ff7', duree: 9500, entree: 'diagonale', resume: `${d.nouveautes} film${anneeS(d.nouveautes)} de l'année, ${d.rattrapages} rattrapage${anneeS(d.rattrapages)}`, html: `
    <div class="annee-ecran s-temps">
      <div class="temps-grille" aria-hidden="true"><i></i></div>
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true"><polygon class="volet-haut" points="0,0 300,0 300,262 0,318" fill="#c8ff3a"/><path class="volet-haut" d="M0 320L300 264" stroke="${NUIT}" stroke-width="5"/></svg>
      <div class="annee-bloc" style="top:62px;left:22px">
        <div class="annee-enorme annee-noir bloc3d k" style="font-size:104px;--d:.2s">${anneeCompte(d.nouveautes, 0.3)}</div>
        <div class="annee-titre annee-noir" style="font-size:25px">${anneeMots(`film${anneeS(d.nouveautes)} de l'année`, 0.7)}</div>
        <div class="annee-petit annee-noir k" style="--d:1.1s">vus dès leur sortie, en ${Y}</div>
      </div>
      ${frais.map((f, i) => anneeImg(f, 'w342', 'carte tombe', `width:54px;left:${[166, 200, 233][i]}px;top:${[68, 58, 74][i]}px;--r:${[-11, 3, 13][i]}deg;${anneeSec(0.8 + i * 0.16)}`)).join('')}
      <svg class="temps-frais" viewBox="-50 -50 100 100" aria-hidden="true"><g class="tourne-lent"><polygon points="${anneeEtoile(0, 0, 48, 39, 18)}" fill="#ff3d6e"/></g><text y="-3">tout</text><text y="13">frais</text></svg>
      ${d.rattrapages ? `<div class="annee-bloc" style="top:330px;left:22px;right:22px;color:#fff">
        <div class="annee-titre" style="font-size:25px;color:#f6ff3a">${anneeMots(`et ${d.rattrapages} rattrapage${anneeS(d.rattrapages)}`, 1.9)}</div></div>
      ${pa ? `<div class="temps-cadran k" style="--d:2.3s"><small>destination</small><b>${anneeCompte(+pa.year, 2.7, '', +Y, 1.5)}</b><i></i></div>
      ${anneeImg(pa, 'w342', 'carte sort', 'width:66px;left:206px;top:374px;--r:6deg;--d:4s')}
      <div class="annee-bloc annee-petit k" style="top:470px;left:22px;right:104px;color:#fff;font-size:12.5px;line-height:1.25;--d:4.3s">ton plus vieux film&nbsp;:<br><b style="color:#f6ff3a">${anneeTitreDe(pa)}</b></div>` : ''}
      <div class="temps-decennies">${barres}</div>` : ''}
    </div>` };
}

// ---- 5. En salle
function storySalle(d, x) {
  const n = x.salle.n;
  if (n < 3) return null;
  const parRang = n <= 24 ? 6 : n <= 48 ? 8 : n <= 80 ? 10 : 12, rangs = Math.ceil(n / parRang);
  let sieges = '';
  for (let r = 0, k = 0; r < rangs; r++) {
    const dansRang = Math.min(parRang, n - k), y = 312 + r * Math.min(31, 184 / rangs), pas = (190 + r * (78 / rangs)) / parRang, t = pas * 0.86;
    for (let c = 0; c < dansRang; c++, k++) {
      const gx = 150 + (c - (dansRang - 1) / 2) * pas;
      sieges += `<g class="siege" style="transform-origin:${gx.toFixed(1)}px ${(y + t).toFixed(1)}px;${anneeSec(1.7 + k * (2.2 / n))}"><rect x="${(gx - t / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${t.toFixed(1)}" height="${(t * 1.05).toFixed(1)}" rx="${(t * 0.28).toFixed(1)}" fill="${r % 2 ? '#e8264f' : '#ff3d6e'}"/><rect x="${(gx - t / 2 - 1).toFixed(1)}" y="${(y + t * 0.62).toFixed(1)}" width="${(t + 2).toFixed(1)}" height="${(t * 0.5).toFixed(1)}" rx="${(t * 0.18).toFixed(1)}" fill="#8f0f33"/></g>`;
    }
  }
  const pct = d.cine, plus = x.prec ? n - x.prec.salle : 0;
  const ailleurs = d.films - n;
  return { id: 'salle', tete: '#fff', fond: '#3a0616', duree: 9500, entree: 'rideau', resume: `${n} séances au cinéma, ${pct} % de ton année`, html: `
    <div class="annee-ecran s-salle">
      <div class="salle-ecran">${x.salle.films.map((f, i) => anneeDecor(f, 'plan', anneeSec(1.2 + i * 1.7))).join('')}
        <div class="salle-texte"><div class="salle-n">${anneeCompte(n, 1.7, '', 0, 2.2)}</div><div>séances en salle</div></div></div>
      <div class="salle-lumiere"></div>
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true">${sieges}</svg>
      <div class="salle-billet k" style="--d:4.3s"><b>${pct}&nbsp;%</b><span>de ton année sur grand écran${plus ? `<br><small>${Math.abs(plus)} séance${anneeS(Math.abs(plus))} de ${plus > 0 ? 'plus' : 'moins'} qu'en ${+d.annee - 1}</small>` : ''}</span></div>
      ${ailleurs ? `<div class="annee-bloc annee-petit k" style="bottom:14px;left:0;right:0;text-align:center;font-size:11px;color:#ffb3c4;--d:4.8s">et ${ailleurs} hors des salles</div>` : ''}
      <div class="rideau g"></div><div class="rideau dr"></div><div class="salle-fronton"></div>
    </div>` };
}

// ---- 6. Mois le plus chargé
function storyMois(d) {
  if (d.moisTop < 0) return null;
  const R = 122, teintes = ['#ff3d6e', '#ff8a1f', '#f6ff3a', '#39e07a', '#36c9ff', '#7b2ff7'];
  const pt = (r, a) => `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`;
  const part = (r0, r1, a, b) => `M${pt(r0, a)}L${pt(r1, a)}A${r1} ${r1} 0 0 1 ${pt(r1, b)}L${pt(r0, b)}A${r0} ${r0} 0 0 0 ${pt(r0, a)}Z`;
  let roue = '';
  d.mois.forEach((n, i) => {
    const a = -Math.PI / 2 + (i - 0.5) * Math.PI / 6, b = a + Math.PI / 6, m = (a + b) / 2;
    const r = 34 + (R - 58) * n / d.moisMax, c = teintes[i % 6];
    roue += `<path d="${part(32, R, a, b)}" fill="${NUIT}" stroke="#b8b2ff" stroke-width="1.5"/>${n ? `<path d="${part(32, r, a, b)}" fill="${c}"/>` : ''}
      <text transform="rotate(${(m * 180 / Math.PI + 90).toFixed(1)}) translate(0 ${-(R - 9)})">${MOIS_COURT[i].replace('.', '')}</text>
      ${n ? `<text class="n" transform="rotate(${(m * 180 / Math.PI + 90).toFixed(1)}) translate(0 ${-(Math.max(46, r - 9))})" fill="${NUIT}">${n}</text>` : ''}`;
  });
  const ampoules = Array.from({ length: 24 }, (_, i) => `<circle class="ampoule" cx="${(133 * Math.cos(i * Math.PI / 12)).toFixed(1)}" cy="${(133 * Math.sin(i * Math.PI / 12)).toFixed(1)}" r="4" style="${anneeSec((i % 2) * 0.35)}"/>`).join('');
  const nom = MOIS_FR[d.moisTop], f = d.filmDuMois;
  return { id: 'mois', tete: NUIT, fond: '#b8b2ff', duree: 9000, entree: 'iris', resume: `ton mois le plus chargé : ${nom}, ${d.moisMax} films`, html: `
    <div class="annee-ecran s-mois">
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true"><g class="tourne-lent" style="transform-origin:150px 268px">${anneeRayons(150, 268, 520, 18, '#c9c4ff')}</g></svg>
      <div class="annee-bloc" style="top:62px;left:0;right:0;text-align:center"><div class="annee-titre annee-noir" style="font-size:25px">${anneeMots('ton mois le plus chargé', 0.2)}</div></div>
      <svg class="mois-roue" viewBox="-150 -150 300 300" role="img" aria-label="films vus chaque mois">
        <circle r="144" fill="#ff3d6e" stroke="${NUIT}" stroke-width="4"/><circle r="124" fill="${NUIT}"/>${ampoules}
        <g class="roue" style="--fin:${1440 - d.moisTop * 30}deg">${roue}</g>
        <circle r="32" fill="#f6ff3a" stroke="${NUIT}" stroke-width="4"/><text class="moyeu" y="1">${d.annee}</text>
        <path class="fleche" d="M-15 -158H15L0 -122Z" fill="#fff" stroke="${NUIT}" stroke-width="4" stroke-linejoin="round"/>
      </svg>
      ${anneeConfettis(150, 300, 3.5, 40, 1.25)}
      <div class="mois-gagne" style="--d:3.5s"><b>${nom}</b></div>
      ${f ? anneeImg(f, 'w342', 'carte tombe', 'width:88px;left:26px;top:488px;--r:-6deg;--d:4s') : ''}
      <div class="annee-bloc annee-noir k" style="top:500px;left:${f ? 132 : 20}px;right:18px;${f ? '' : 'text-align:center;'}--d:4.2s">
        <div class="annee-enorme" style="font-size:52px">${anneeCompte(d.moisMax, 4.1)}</div><div class="annee-titre" style="font-size:20px">film${anneeS(d.moisMax)} ce mois-là</div>
        ${f ? `<div class="annee-petit" style="font-size:12px;margin-top:6px">le meilleur : <b>${anneeTitreDe(f)}</b></div>` : ''}
      </div>
    </div>` };
}

// ---- 7. Douze mois, douze films
function storyTableau(d, x) {
  const lignes = x.parMois.map((f, i) => [i, f]).filter(([, f]) => f);
  if (lignes.length < 4) return null;
  // Titre coupé en deux lignes de 14 cases, sans couper les mots
  const deux = t => {
    const l = ['', '']; let k = 0;
    for (const m of t.toUpperCase().replace(/[’]/g, '\'').split(/\s+/)) {
      if ((l[k] + (l[k] ? ' ' : '') + m).length > 14 && l[k]) { if (k === 1) { l[1] = l[1].slice(0, 13) + '…'; break; } k = 1; }
      l[k] = (l[k] + (l[k] ? ' ' : '') + m).slice(0, 14);
    }
    return l.map(s => s.padEnd(14));
  };
  const cases = (s, cls) => [...s].map(c => `<i class="${cls}" data-c="${escapeHtml(c)}">${escapeHtml(c)}</i>`).join('');
  return { id: 'tableau', tete: '#fff', fond: '#0d0d10', duree: 10500, entree: 'volets', resume: `ton meilleur film de chaque mois : ${lignes.map(([i, f]) => `${MOIS_FR[i]}, ${displayTitle(f.id, f.title)}`).join(' ; ')}`, html: `
    <div class="annee-ecran s-tableau">
      <div class="tab-tete k" style="--d:0s"><span>◷ ${d.annee}</span><b>le meilleur de chaque mois</b></div>
      <div class="tab-lignes" aria-hidden="true" style="--h:${Math.min(44, Math.floor(528 / lignes.length))}px">${lignes.map(([i, f]) => { const [a, b] = deux(displayTitle(f.id, f.title)); return `
        <div class="tab-ligne"><div class="tab-mois">${cases(MOIS_COURT[i].replace('.', '').toUpperCase().padEnd(4), 'm')}</div>
          <div class="tab-titre"><div>${cases(a, 't')}</div><div>${cases(b, 't')}</div></div>${anneeImg(f, 'w154', 'tab-affiche', anneeSec(0.9 + i * 0.22))}</div>`; }).join('')}</div>
    </div>`,
    jouer(ecran) {
      const signes = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', h = anneeHasard(11);
      const rangs = [...ecran.querySelectorAll('.tab-ligne')].map(l => [...l.querySelectorAll('i')]);
      const cases = rangs.flatMap((l, r) => l.map((el, c) => ({ el, fin: el.dataset.c, a: 0.3 + r * 0.22 + (c % 14) * 0.045, b: 0.9 + r * 0.22 + (c % 14) * 0.055 + h() * 0.3 })));
      if (!anneeMouvementReduit()) cases.forEach(k => { k.el.textContent = ' '; });
      let dernier = 0;
      anneeBoucle(ecran, t => {
        if (t < 1e3 && t - dernier < 0.055) return true;
        dernier = t;
        let reste = false;
        for (const k of cases) {
          if (k.pose) continue;
          if (t >= k.b) { k.el.textContent = k.fin; k.el.classList.add('pose'); k.pose = true; continue; }
          reste = true;
          if (t >= k.a) k.el.textContent = signes[Math.floor(h() * signes.length)];
        }
        return reste;
      });
    } };
}

// ---- 8. Genres, en burger
function storyGenres(d) {
  if (!d.genres.length) return null;
  const max = d.genres[0][1], L = 236, x0 = 32, x1 = x0 + L;
  const trait = `stroke="${NUIT}" stroke-width="4" stroke-linejoin="round"`;
  const ligne = (a, b, y, c, e = 3) => `<path d="M${a} ${y}H${b}" stroke="${c}" stroke-width="${e}" stroke-linecap="round"/>`;
  // Une couche (y : son haut, h : sa hauteur) descend un peu sur celle du dessous : jamais de vide entre elles
  const formes = [
    // Le steak
    (y, h) => `<rect x="${x0 - 2}" y="${y}" width="${L + 4}" height="${h + 3}" rx="20" fill="#6b2f1a" ${trait}/><rect x="${x0 + 4}" y="${y + 5}" width="${L - 8}" height="${h * 0.24}" rx="8" fill="#8d4527"/>${[[0.36, 0.52], [0.5, 0.78], [0.64, 0.5], [0.24, 0.84], [0.74, 0.84]].map(([a, b]) => `<ellipse cx="${x0 + L * a}" cy="${y + h * b}" rx="7" ry="2.6" fill="#4a1d0d"/>`).join('')}`,
    // Le fromage : une tranche posée sur le steak, qui fond et coule dessus
    (y, h) => {
      const b = y + h + 2, goutte = (a, l, long, k) => `<g class="coule" style="transform-origin:0 ${b - 2}px;--c:${k}s"><path d="M${a} ${b - 2}V${b + long - l / 2}a${l / 2} ${l / 2} 0 0 0 ${l} 0V${b - 2}" fill="#ffc61a" ${trait}/><path d="M${a + 2} ${b - 4}h${l - 4}v6h${4 - l}Z" fill="#ffc61a"/></g>`;
      return `<path d="M${x0 - 9} ${b}V${y + 8}q0 -8 8 -8H${x1 + 1}q8 0 8 8V${b}Z" fill="#ffc61a" ${trait}/>${ligne(x0 + 4, x1 - 4, y + 6, '#ffe98a')}${goutte(x0 - 9, 22, 22, 0)}${goutte(x0 + 70, 30, 24, 0.12)}${goutte(x0 + 118, 20, 15, 0.2)}${goutte(x0 + 158, 26, 26, 0.06)}${goutte(x1 - 13, 22, 19, 0.16)}`;
    },
    // La tomate, ses pépins
    (y, h) => `<rect x="${x0 + 1}" y="${y}" width="${L - 2}" height="${h + 3}" rx="${h / 2.2}" fill="#ff3d4e" ${trait}/>${ligne(x0 + 18, x1 - 18, y + 6, '#ff9aa2')}${[146, 163, 180].map((a, i) => `<ellipse cx="${x0 + a}" cy="${y + h * (i % 2 ? 0.7 : 0.55)}" rx="4.5" ry="2.6" fill="#ffd9a0" transform="rotate(${[-20, 15, -10][i]} ${x0 + a} ${y + h * (i % 2 ? 0.7 : 0.55)})"/>`).join('')}`,
    // La salade, son bord frisé
    (y, h) => {
      const n = 9, l = (L + 20) / n;
      return `<path d="M${x0 - 4} ${y}H${x1 + 4}Q${x1 + 18} ${y + h / 2} ${x1 + 10} ${y + h}${Array.from({ length: n }, (_, i) => `q${-l / 2} ${i % 2 ? 9 : 20} ${-l} 0`).join('')}Q${x0 - 18} ${y + h / 2} ${x0 - 4} ${y}Z" fill="#4fd44a" ${trait}/>${ligne(x0 + 6, x1 - 6, y + 6, '#b4f79c')}`;
    },
    // L'oignon
    (y, h) => `<rect x="${x0 + 4}" y="${y}" width="${L - 8}" height="${h + 3}" rx="${h / 2.2}" fill="#f1dcff" ${trait}/>${ligne(x0 + 18, x1 - 18, y + 5.5, '#c77dff')}${ligne(x0 + 18, x1 - 18, y + h - 2.5, '#d9a8ff', 2)}`,
  ];
  // De bas en haut : le genre le plus vu porte tout le reste. Hauteurs réduites
  // ensemble si le burger devait toucher le titre
  const brut = d.genres.map(([, n]) => 24 + 44 * n / max), serre = Math.min(1, 262 / brut.reduce((a, b) => a + b, 0));
  let y = 546, couches = '';
  const pose = (html, bas, d) => `<g class="couche" style="transform-origin:150px ${bas}px;${anneeSec(d)}">${html}</g>`;
  couches += pose(`<path d="M${x0 - 6} ${y + 6}q0 -6 6 -6H${x1}q6 0 6 6V${y + 14}q0 26 -34 26H${x0 + 28}q-34 0 -34 -26Z" fill="#f2a33a" ${trait}/>${ligne(x0 + 1, x1 - 1, y + 5.5, '#ffe0a3', 6)}<path d="M${x0 + 22} ${y + 33}H${x1 - 22}" stroke="#d98522" stroke-width="5" stroke-linecap="round"/>`, y + 40, 0.3);
  d.genres.forEach(([g, n], i) => {
    const h = Math.round(brut[i] * serre), c = i ? NUIT : '#fff', milieu = y - h / 2 + (i ? 3 : 6);
    y -= h;
    couches += pose(formes[i](y, h) + `<text x="${x0 + 14}" y="${milieu}" class="g" fill="${c}">${escapeHtml(g.toLowerCase())}</text><text x="${x1 - 14}" y="${milieu}" class="gn" fill="${i ? c : '#ffc61a'}">${n}</text>`, y + h, 0.75 + i * 0.42);
  });
  const dPain = 0.75 + d.genres.length * 0.42, haut = y - 90;
  const sesames = [[96, 34, -25], [124, 16, 12], [152, 38, 5], [182, 18, -18], [208, 36, 24], [234, 52, 38], [118, 56, 18], [180, 58, -8], [72, 58, -40]];
  couches += pose(`<path d="M${x0 - 8} ${y - 4}V${y - 16}C${x0 - 6} ${y - 66} ${x0 + 48} ${haut} 150 ${haut}S${x1 + 6} ${y - 66} ${x1 + 8} ${y - 16}V${y - 4}q0 7 -7 7H${x0 - 1}q-7 0 -7 -7Z" fill="#f2a33a" ${trait}/><path d="M${x0 + 8} ${y - 34}Q${x0 + 24} ${y - 66} ${x0 + 62} ${y - 77}" stroke="#ffd58a" stroke-width="7" stroke-linecap="round" fill="none"/>${ligne(x0, x1, y - 3.5, '#d98522', 5)}${sesames.map(([a, b, r]) => `<ellipse cx="${a}" cy="${haut + b}" rx="5.5" ry="3.2" fill="#fff6d6" transform="rotate(${r} ${a} ${haut + b})"/>`).join('')}<ellipse cx="150" cy="${haut + 9}" rx="8" ry="3" fill="#b96a14"/>`, y, dPain);
  return { id: 'genres', tete: '#fff', fond: '#5a18c9', duree: 9000, entree: 'diagonale', resume: `tes genres : ${d.genres.map(([g, n]) => g + ' ' + n).join(', ')}`, html: `
    <div class="annee-ecran s-genres">
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true"><g class="tourne-lent" style="transform-origin:150px 400px">${anneeRayons(150, 400, 560, 16, '#6d2be0')}</g>
        <ellipse cx="150" cy="596" rx="142" ry="15" fill="#3b0c8f"/><ellipse cx="150" cy="587" rx="138" ry="14" fill="#fff" ${trait}/><ellipse cx="150" cy="585" rx="112" ry="8" fill="#e4dcff"/></svg>
      <div class="annee-bloc" style="top:60px;left:20px;right:20px;color:#fff"><div class="annee-titre" style="font-size:32px;line-height:.95">${anneeMots('ton menu de l\'année', 0.1)}</div></div>
      <svg class="annee-fond" viewBox="0 0 300 640" role="img" aria-label="${escapeHtml(d.genres.map(([g, n]) => g + ' ' + n).join(', '))}">
        ${couches}
        <g class="pique" style="--d:${(dPain + 0.55).toFixed(2)}s"><path d="M150 ${haut + 8}V${haut - 42}" stroke="${NUIT}" stroke-width="8" stroke-linecap="round"/><path class="drapeau" d="M152 ${haut - 43}h84l-13 15l13 15h-84z" fill="#ff3d6e" ${trait}/><path d="M150 ${haut + 8}V${haut - 42}" stroke="#ffe9a8" stroke-width="4" stroke-linecap="round"/><text x="189" y="${haut - 27}" class="dr">bien garni</text></g>
        <g class="fumee" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round">${[60, 102, 256].map((a, i) => `<path d="M${a} ${haut + [4, -10, 16][i]}q-10 -12 0 -24t0 -24" style="${anneeSec(dPain + 0.6 + i * 0.5)}"/>`).join('')}</g>
      </svg>
    </div>` };
}

// ---- 9. Parité
function storyParite(d, x) {
  const n = d.films, k = x.femmesN, N = d.notesReal;
  let col = 8;
  while (Math.ceil(n / col) * 260 / col > 215) col++;
  const pas = 260 / col;
  const points = Array.from({ length: n }, (_, i) => {
    const c = i % col, r = Math.floor(i / col);
    return `<circle class="${i < k ? 'f' : 'h'}" cx="${((c + 0.5) * pas).toFixed(1)}" cy="${((r + 0.5) * pas).toFixed(1)}" r="${(pas * 0.4).toFixed(1)}" style="--a:${((c + r) * 0.035).toFixed(2)}s;${anneeSec(1.5 + i * (1.4 / Math.max(1, k)))};transform-origin:${((c + 0.5) * pas).toFixed(1)}px ${((r + 0.5) * pas).toFixed(1)}px"/>`;
  }).join('');
  const H = Math.ceil(n / col) * pas, ecart = x.prec && x.prec.films >= 10 ? d.femmes - x.prec.femmes : 0;
  const carte = (t, html, dd) => `<div class="par-carte k" style="--d:${dd}s"><b>${t}</b><span>${html}</span></div>`;
  return { id: 'parite', tete: '#fff', fond: '#120a1f', duree: 9000, entree: 'volets', resume: `${d.femmes} % de tes films réalisés par des femmes`, html: `
    <div class="annee-ecran s-parite">
      <div class="annee-bloc" style="top:54px;left:20px;right:20px;color:#fff;display:flex;align-items:flex-end;gap:10px">
        <div class="annee-enorme" style="font-size:80px;color:#39e07a">${anneeCompte(d.femmes, 1.5, '%', 0, 1.5)}</div></div>
      <div class="annee-bloc annee-titre" style="top:132px;left:20px;right:20px;font-size:21px;color:#fff;line-height:1.1">${anneeMots('de tes films sont réalisés par une femme', 0.3, 0.05)}</div>
      <svg class="par-points" style="top:192px" viewBox="0 0 260 ${H.toFixed(1)}" width="260" height="${H.toFixed(1)}" aria-hidden="true">${points}</svg>
      <div class="par-cartes" style="top:${Math.round(204 + H)}px">
        ${ecart ? `<div class="par-ecart k" style="--d:3.2s">${ecart > 0 ? '▲ +' : '▼ '}${ecart} points par rapport à ${+d.annee - 1}</div>` : ''}
        ${carte('premier rôle féminin', `<em class="vert">${d.premierRoleFeminin} %</em> de tes films`, 3.5)}
        ${N.femmes.n >= 3 && N.hommes.n >= 3 ? carte('ta note', `<em class="vert">${virgule(N.femmes.note)}</em> réalisatrices · <em class="violet">${virgule(N.hommes.note)}</em> réalisateurs`, 3.7) : ''}
        ${d.realisatricesDecouvertes ? carte('découvertes', `<em class="vert">${d.realisatricesDecouvertes}</em> réalisatrice${anneeS(d.realisatricesDecouvertes)} jamais vue${anneeS(d.realisatricesDecouvertes)} avant`, 3.9) : ''}
      </div>
    </div>` };
}

// ---- 10. Tour du monde : globe de points
// Contours des terres, grossiers (longitude, latitude) : assez pour un globe en pointillés
const ANNEE_TERRES = [
  [-168,66,-156,71,-125,70,-95,71,-82,72,-94,60,-92,57,-82,54,-79,52,-78,61,-65,59,-56,52,-65,47,-70,43,-75,38,-81,31,-80,25,-83,29,-90,30,-97,27,-97,21,-91,18,-87,21,-88,16,-83,10,-78,8,-85,11,-95,16,-105,20,-112,28,-116,32,-122,37,-124,46,-132,55,-145,60,-158,57,-165,61],
  [-73,78,-55,70,-45,60,-38,65,-22,71,-18,80,-35,83,-60,82], [-78,8,-72,12,-62,10,-50,1,-35,-6,-39,-15,-41,-22,-48,-27,-57,-37,-65,-42,-68,-50,-69,-55,-74,-50,-73,-38,-71,-20,-76,-14,-81,-5,-80,1],
  [-6,35,10,37,20,32,32,31,37,20,43,12,51,12,42,0,40,-10,35,-20,32,-28,20,-35,17,-30,12,-16,13,-5,9,3,-4,5,-9,5,-17,14,-17,21,-10,30], [44,-16,50,-14,48,-25,44,-24],
  [-9,37,-9,43,-2,44,-4,48,2,51,8,54,9,57,12,54,20,55,24,59,30,60,22,61,25,65,20,64,17,60,16,56,11,59,5,59,6,62,14,67,25,71,40,67,45,68,60,69,70,73,80,73,105,77,115,73,140,72,160,70,180,68,178,64,163,60,162,56,156,51,155,59,142,59,137,54,141,52,135,44,130,42,129,35,126,35,125,39,121,39,119,37,122,31,118,24,110,21,106,19,109,12,105,9,100,13,103,2,99,8,98,16,94,16,90,22,85,20,80,15,80,10,77,8,73,17,72,21,67,25,57,27,50,30,48,31,36,33,36,36,27,37,27,41,23,38,20,40,14,45,18,40,16,38,10,44,3,42,0,39,-5,36],
  [35,28,39,20,43,13,52,16,59,22,55,25,50,28,48,31,36,33], [-5,50,1,51,0,53,-2,56,-3,58,-6,57,-4,54], [-10,52,-6,52,-6,55,-10,54], [-24,65,-14,64,-15,66,-23,66], [130,32,136,34,141,36,142,40,145,43,141,45,140,41,137,37,131,34],
  [109,1,117,6,118,0,115,-4,110,-3], [95,5,104,-2,106,-6,100,0], [131,-1,141,-3,150,-9,143,-9,135,-4], [120,18,122,14,126,7,122,7,120,14],
  [114,-22,122,-18,130,-12,136,-12,140,-17,142,-11,146,-19,153,-27,150,-37,144,-39,137,-34,130,-32,116,-35], [173,-35,178,-38,170,-46,167,-45,172,-41], [-85,22,-75,20,-77,22], [-74,18,-69,18,-70,20,-73,20],
];
const ANNEE_PAYS = {
  'Afghanistan': [34, 66], 'Afrique du Sud': [-30, 25], 'Albanie': [41, 20], 'Algérie': [28, 3], 'Allemagne': [51, 10], 'Allemagne de l\'Est': [52, 13],
  'Andorre': [42, 1], 'Angola': [-12, 18], 'Arabie saoudite': [24, 45], 'Argentine': [-34, -64], 'Arménie': [40, 45], 'Australie': [-25, 134], 'Autriche': [47, 14],
  'Azerbaïdjan': [40, 48], 'Bangladesh': [24, 90], 'Belgique': [51, 4], 'Bhoutan': [27, 90], 'Birmanie': [21, 96], 'Biélorussie': [53, 28], 'Bolivie': [-17, -65],
  'Bosnie-Herzégovine': [44, 18], 'Brésil': [-10, -52], 'Bulgarie': [43, 25], 'Burkina Faso': [12, -2], 'Bénin': [9, 2], 'Cambodge': [12, 105], 'Cameroun': [5, 12],
  'Canada': [56, -106], 'Chili': [-33, -71], 'Chine': [35, 104], 'Chypre': [35, 33], 'Colombie': [4, -73], 'Congo': [-1, 15], 'Corée du Nord': [40, 127],
  'Corée du Sud': [36, 128], 'Costa Rica': [10, -84], 'Croatie': [45, 16], 'Cuba': [22, -79], 'Côte d\'Ivoire': [7, -5], 'Danemark': [56, 9], 'Égypte': [26, 30],
  'Émirats arabes unis': [24, 54], 'Équateur': [-1, -78], 'Espagne': [40, -4], 'Estonie': [59, 26], 'États-Unis': [39, -98], 'Éthiopie': [9, 40], 'Finlande': [63, 26],
  'France': [46, 2], 'Gabon': [-1, 12], 'Ghana': [8, -1], 'Groenland': [70, -42], 'Grèce': [39, 22], 'Guatemala': [15, -90], 'Géorgie': [42, 43], 'Haïti': [19, -72],
  'Hong Kong': [22, 114], 'Hongrie': [47, 19], 'Inde': [22, 79], 'Inde britannique': [24, 77], 'Indonésie': [-2, 113], 'Irak': [33, 44], 'Iran': [32, 53],
  'Irlande': [53, -8], 'Irlande du Nord': [55, -7], 'Islande': [65, -18], 'Israël': [31, 35], 'Italie': [43, 12], 'Jamaïque': [18, -77], 'Japon': [36, 138],
  'Jordanie': [31, 36], 'Kazakhstan': [48, 67], 'Kenya': [0, 38], 'Kirghizistan': [41, 75], 'Kosovo': [43, 21], 'Koweït': [29, 48], 'Laos': [18, 104],
  'Lettonie': [57, 25], 'Liban': [34, 36], 'Libye': [27, 17], 'Lituanie': [55, 24], 'Luxembourg': [50, 6], 'Macao': [22, 113], 'Macédoine du Nord': [42, 22],
  'Madagascar': [-19, 47], 'Malaisie': [4, 102], 'Mali': [17, -4], 'Malte': [36, 14], 'Maroc': [32, -6], 'Maurice': [-20, 57], 'Mauritanie': [20, -11],
  'Mexique': [23, -102], 'Moldavie': [47, 29], 'Monaco': [44, 7], 'Mongolie': [47, 104], 'Monténégro': [43, 19], 'Mozambique': [-18, 35], 'Namibie': [-22, 17],
  'Niger': [17, 8], 'Nigeria': [9, 8], 'Norvège': [62, 10], 'Nouvelle-Zélande': [-41, 174], 'Népal': [28, 84], 'Ouganda': [1, 32], 'Ouzbékistan': [41, 64],
  'Pakistan': [30, 70], 'Palestine': [32, 35], 'Panama': [9, -80], 'Paraguay': [-23, -58], 'Pays-Bas': [52, 5], 'Philippines': [13, 122], 'Pologne': [52, 19],
  'Polynésie française': [-18, -149], 'Porto Rico': [18, -66], 'Portugal': [39, -8], 'Pérou': [-10, -76], 'Qatar': [25, 51], 'Roumanie': [46, 25],
  'Royaume-Uni': [54, -2], 'Russie': [60, 90], 'Rwanda': [-2, 30], 'République dominicaine': [19, -70], 'Serbie': [44, 21], 'Serbie-et-Monténégro': [44, 20],
  'Singapour': [1, 104], 'Slovaquie': [49, 19], 'Slovénie': [46, 15], 'Soudan': [15, 30], 'Sri Lanka': [7, 81], 'Suisse': [47, 8], 'Suède': [62, 15], 'Syrie': [35, 38],
  'Sénégal': [14, -14], 'Tadjikistan': [39, 71], 'Tanzanie': [-6, 35], 'Taïwan': [24, 121], 'Tchad': [15, 19], 'Tchécoslovaquie': [49, 17], 'Tchéquie': [50, 15],
  'Thaïlande': [15, 101], 'Togo': [8, 1], 'Tunisie': [34, 9], 'Turquie': [39, 35], 'URSS': [58, 60], 'Ukraine': [49, 32], 'Uruguay': [-33, -56], 'Venezuela': [7, -66],
  'Vietnam': [16, 108], 'Yougoslavie': [44, 19],
};
const anneeTerre = { i: 0, pts: [] };
function storyMonde(d) {
  if (!d.production.n) return null;
  const etapes = d.affichesMonde.filter(e => ANNEE_PAYS[e.pays]).sort((a, b) => ANNEE_PAYS[a.pays][1] - ANNEE_PAYS[b.pays][1]);
  const nouv = d.production.nouveaux, T0 = 1.1, PAS = 1.15;
  const places = [[18, 92, -8], [206, 96, 9], [14, 352, 7], [212, 350, -7], [112, 402, 3]];
  const fin = T0 + etapes.length * PAS + 0.3;
  const tampons = nouv.slice(0, 6).map((p, i) => {
    const c = ['#39e07a', '#f6ff3a', '#36c9ff', '#ff7ad9'][i % 4], X = [54, 150, 246][i % 3] + (i % 2 ? 4 : -4), Y = 548 + Math.floor(i / 3) * 48;
    // Un nom long passe sur deux lignes, plus petites
    const deux = p.length > 11 && p.includes(' '), coupe = deux ? p.indexOf(' ', p.length / 3) : p.length;
    const nom = [p.slice(0, coupe), p.slice(coupe)].filter(Boolean).map((l, k) =>
      `<text y="${deux ? -7 + k * 10 : -1}" style="font-size:${Math.min(deux ? 9 : 11.5, 105 / Math.max(coupe, p.length - coupe)).toFixed(1)}px" fill="${c}">${escapeHtml(l.trim())}</text>`).join('');
    return `<g transform="translate(${X} ${Y}) rotate(${[-9, 5, -4, 7, -6, 10][i]})"><g class="tampon" style="${anneeSec(fin + 0.4 + i * 0.2)}"><rect x="-44" y="-19" width="88" height="38" rx="${i % 2 ? 19 : 5}" fill="none" stroke="${c}" stroke-width="3"/><rect x="-39" y="-14" width="78" height="28" rx="${i % 2 ? 14 : 3}" fill="none" stroke="${c}" stroke-width="1"/>${nom}<text y="${deux ? 13 : 10}" class="v" fill="${c}">première fois</text></g></g>`;
  }).join('');
  return { id: 'monde', tete: '#fff', fond: '#0b1a6b', duree: 11500, entree: 'iris', resume: `ton cinéma t'a emmené dans ${d.production.n} pays`, html: `
    <div class="annee-ecran s-monde">
      <div class="monde-ciel" aria-hidden="true"></div>
      <canvas class="monde-globe" width="600" height="600" aria-hidden="true"></canvas>
      <div class="monde-titre k" style="--d:.2s">ton cinéma t'a emmené dans</div>
      ${etapes.map((e, i) => `<div class="monde-carte" style="left:${places[i][0]}px;top:${places[i][1]}px;--r:${places[i][2]}deg;${anneeSec(T0 + 0.55 + i * PAS)}">${anneeImg(e.film, 'w342')}<span${e.pays.length > 12 ? ' style="font-size:9px"' : ''}>${escapeHtml(e.pays)}</span></div>`).join('')}
      <div class="monde-n" style="${anneeSec(fin)}"><b>${anneeCompte(d.production.n, fin, '', 0, 0.9)}</b> pays</div>
      <svg class="annee-fond" viewBox="0 0 300 640" style="z-index:5" aria-hidden="true">${tampons}</svg>
    </div>`,
    jouer(ecran) {
      const cv = ecran.querySelector('canvas'), c = cv.getContext('2d'), R = 246, rad = Math.PI / 180;
      const dansTerre = (lo, la) => ANNEE_TERRES.some(p => { let k = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > la) !== (p[j + 1] > la) && lo < (p[j] - p[i]) * (la - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) k = !k; return k; });
      const pts = anneeTerre.pts;
      // Les points des continents se calculent par petits paquets, une seule fois
      const terre = combien => {
        for (const bout = Math.min(4200, anneeTerre.i + combien); anneeTerre.i < bout; anneeTerre.i++) {
          const i = anneeTerre.i, la = Math.asin(1 - 2 * (((i * 1597) % 4200) + 0.5) / 4200) / rad, lo = ((((i * 1597) % 4200) * 137.50776) % 360) - 180;
          if (la > -60 && dansTerre(lo, la)) pts.push([Math.cos(la * rad) * Math.sin(lo * rad), Math.sin(la * rad), Math.cos(la * rad) * Math.cos(lo * rad)]);
        }
      };
      const vus = [...new Set(d.liste.flatMap(paysDeProduction))].filter(p => ANNEE_PAYS[p]).map(p => { const [la, lo] = ANNEE_PAYS[p]; return { p, nouveau: nouv.includes(p), v: [Math.cos(la * rad) * Math.sin(lo * rad), Math.sin(la * rad), Math.cos(la * rad) * Math.cos(lo * rad)] }; });
      const arrets = [[0, -150, 10], ...etapes.map((e, i) => [T0 + 0.5 + i * PAS, ANNEE_PAYS[e.pays][1], ANNEE_PAYS[e.pays][0] * 0.6]), [fin + 0.6, 380, 25]];
      const teinte = c.createRadialGradient(230, 210, 40, 300, 300, R);
      teinte.addColorStop(0, '#3a4fe0'); teinte.addColorStop(1, '#0d1450');
      anneeBoucle(ecran, t => {
        terre(t > 1e3 ? 4200 : 160);
        const u = Math.min(t, 1e3);
        let i = arrets.findIndex(a => a[0] > u); if (i < 0) i = arrets.length;
        let lo, la;
        if (i >= arrets.length) { lo = arrets[i - 1][1] + (t > 1e3 ? 0 : (u - arrets[i - 1][0]) * 14); la = 25; }
        else { const A = arrets[i - 1], B = arrets[i], k = Math.min(1, (u - A[0]) / (B[0] - A[0]) * 1.25), e = k * k * (3 - 2 * k); lo = A[1] + (B[1] - A[1]) * e; la = A[2] + (B[2] - A[2]) * e; }
        const cl = Math.cos(lo * rad), sl = Math.sin(lo * rad), ca = Math.cos(la * rad), sa = Math.sin(la * rad);
        const proj = ([X, Y, Z]) => { const a = X * cl - Z * sl, b = X * sl + Z * cl; return [300 + R * a, 300 - R * (Y * ca - b * sa), Y * sa + b * ca]; };
        c.clearRect(0, 0, 600, 600);
        c.beginPath(); c.arc(300, 300, R + 9, 0, 7); c.fillStyle = 'rgba(200,255,58,.9)'; c.fill();
        c.beginPath(); c.arc(300, 300, R + 3, 0, 7); c.fillStyle = teinte; c.fill();
        c.fillStyle = '#b9c4ff';
        for (const p of pts) { const [a, b, z] = proj(p); if (z > 0.02) { const s = 2 + 3.4 * z; c.globalAlpha = 0.35 + 0.65 * z; c.fillRect(a - s / 2, b - s / 2, s, s); } }
        c.globalAlpha = 1;
        const allumes = Math.min(vus.length, Math.floor(u * vus.length / 3));
        vus.forEach((q, k) => {
          if (k > allumes) return;
          const [a, b, z] = proj(q.v); if (z < 0.05) return;
          const onde = (u * 0.9 + k * 0.37) % 1;
          c.strokeStyle = q.nouveau ? '#f6ff3a' : '#c8ff3a'; c.globalAlpha = (1 - onde) * z; c.lineWidth = 3;
          c.beginPath(); c.arc(a, b, 5 + onde * (q.nouveau ? 30 : 16), 0, 7); c.stroke();
          c.globalAlpha = 1; c.fillStyle = q.nouveau ? '#f6ff3a' : '#c8ff3a';
          c.beginPath(); c.arc(a, b, (q.nouveau ? 9 : 6) * (0.5 + 0.5 * z), 0, 7); c.fill();
        });
      });
    } };
}

// ---- 11. Verdict : l'applaudimètre
function storyVerdict(d, x) {
  if (d.note == null || d.notes < 5) return null;
  const max = Math.max(...x.repartition), par = Math.max(1, Math.ceil(max / 13));
  const noms = ['★1', '★2', '★3', '★4', '★5', '♥'], coul = ['#36c9ff', '#39e07a', '#c8ff3a', '#f6ff3a', '#ff8a1f', '#ff3d6e'];
  const colonnes = x.repartition.map((n, i) => {
    const k = n ? Math.max(1, Math.round(n / par)) : 0;
    return `<div class="ver-col"><b class="k" style="${anneeSec(2.4 + i * 0.1)}">${n}</b><div>${Array.from({ length: 13 }, (_, j) => `<i class="${j < k ? 'on' : ''}" style="--c:${coul[i]};${anneeSec(1.2 + i * 0.08 + j * 0.07)};--b:${(0.5 + ((i * 7 + j * 3) % 5) * 0.13).toFixed(2)}s"></i>`).join('')}</div><span style="color:${coul[i]}">${noms[i]}</span></div>`;
  }).join('');
  const angle = -80 + 160 * (d.note / 10), ec = x.prec && x.prec.note != null ? d.note - x.prec.note : 0;
  const arc = (a, b, r) => { const p = t => `${(150 + r * Math.sin(t * Math.PI / 180)).toFixed(1)} ${(240 - r * Math.cos(t * Math.PI / 180)).toFixed(1)}`; return `M${p(a)}A${r} ${r} 0 0 1 ${p(b)}`; };
  const reperes = Array.from({ length: 11 }, (_, i) => { const t = (-80 + 16 * i) * Math.PI / 180; return `<path d="M${(150 + 98 * Math.sin(t)).toFixed(1)} ${(240 - 98 * Math.cos(t)).toFixed(1)}L${(150 + 108 * Math.sin(t)).toFixed(1)} ${(240 - 108 * Math.cos(t)).toFixed(1)}" stroke="${NUIT}" stroke-width="3"/><text x="${(150 + 86 * Math.sin(t)).toFixed(1)}" y="${(243 - 86 * Math.cos(t)).toFixed(1)}">${i}</text>`; }).join('');
  return { id: 'verdict', tete: '#fff', fond: '#ff8a1f', duree: 9000, entree: 'zap', resume: `ta note moyenne : ${virgule(d.note)} sur 10`, html: `
    <div class="annee-ecran s-verdict">
      <div class="annee-bloc" style="top:56px;left:0;right:0;text-align:center;color:#fff"><div class="annee-titre" style="font-size:29px">${anneeMots('l\'applaudimètre', 0.2)}</div></div>
      <svg class="annee-fond" viewBox="0 0 300 640" aria-hidden="true">
        <g class="ver-cadran"><rect x="20" y="106" width="260" height="164" rx="22" fill="#fff3d0" stroke="${NUIT}" stroke-width="6"/>
          <path d="${arc(-80, -16, 118)}" stroke="#36c9ff" stroke-width="10" fill="none"/><path d="${arc(-16, 48, 118)}" stroke="#39e07a" stroke-width="10" fill="none"/><path d="${arc(48, 80, 118)}" stroke="#ff3d6e" stroke-width="10" fill="none"/>${reperes}
          <g class="aiguille" style="transform:rotate(${angle.toFixed(1)}deg)"><path d="M147 240L150 128L153 240Z" fill="#ff3d6e" stroke="#ff3d6e" stroke-width="2" stroke-linejoin="round"/></g>
          <circle cx="150" cy="240" r="17" fill="${NUIT}"/><circle cx="150" cy="240" r="6" fill="#ff8a1f"/></g></svg>
      <div class="ver-note k" style="--d:2.2s"><b>${virgule(d.note)}</b><span>sur 10 en moyenne${Math.abs(ec) >= 0.05 ? `<br><em>${ec > 0 ? 'plus tendre' : 'plus sévère'} qu'en ${+d.annee - 1} (${virgule(x.prec.note)})</em>` : ''}</span></div>
      <div class="ver-colonnes">${colonnes}</div>
    </div>` };
}

// ---- 12. Film de l'année : l'enveloppe
function storyFilmAnnee(d) {
  const f = d.top[0];
  if (!f) return null;
  const titre = displayTitle(f.id, f.title), Y = d.annee;
  return { id: 'film', tete: '#fff', fond: '#120a1f', duree: 10000, entree: 'iris', resume: `ton film de l'année : ${titre}`, html: `
    <div class="annee-ecran s-film">
      ${anneeDecor(f, 'film-decor')}
      <div class="film-faisceau g"></div><div class="film-faisceau dr"></div>
      <svg class="annee-fond film-etoiles" viewBox="0 0 300 640" aria-hidden="true">
        <circle cx="150" cy="248" r="146" fill="#7b2ff7"/>
        <polygon class="tourne-lent" style="transform-origin:150px 248px" points="${anneeEtoile(150, 248, 158, 112, 22)}" fill="#f6ff3a"/>
        <polygon class="tourne-lent" style="transform-origin:150px 248px;animation-direction:reverse;animation-duration:28s" points="${anneeEtoile(150, 248, 136, 102, 22, .14)}" fill="#ff8a1f"/></svg>
      <div class="film-attente">et ton film de l'année est…</div>
      <div class="film-enveloppe" aria-hidden="true"><i class="dos"></i><i class="devant"></i><i class="rabat"></i><b>♥</b></div>
      <div class="film-affiche">${anneeImg(f, 'w500')}<i></i></div>
      ${anneeConfettis(150, 250, 3.05, 56, 1.35)}
      <div class="annee-bloc film-texte">
        <div class="annee-petit k" style="--d:3.3s;color:#f6ff3a">ton film de l'année</div>
        <div class="annee-titre" style="font-size:${titre.length > 26 ? 25 : 33}px;line-height:1">${anneeMots(titre, 3.4, 0.12)}</div>
        ${f.director ? `<div class="annee-petit k" style="--d:3.9s;margin-top:7px">${escapeHtml(f.director)}</div>` : ''}
        ${f.user.favorite ? `<div class="k" style="--d:4.2s"><span class="annee-coeur film-coeur">♥ ${d.coeurs === 1 ? `ton seul coup de cœur de ${Y}` : `un de tes ${d.coeurs} coups de cœur`}</span></div>` : ''}
      </div>
    </div>` };
}

// ---- 13. Ta carte de l'année
function storyCarte(d, x) {
  if (d.films < 5) return null;
  const [nom, phrase] = x.profil, n = x.traits.length;
  const p = (i, r) => { const a = -Math.PI / 2 + 2 * Math.PI * i / n; return [r * Math.cos(a), r * Math.sin(a)]; };
  const poly = r => x.traits.map((_, i) => p(i, r).map(v => v.toFixed(1)).join(',')).join(' ');
  const forme = x.traits.map(([, v], i) => p(i, 12 + 50 * v / 100).map(k => k.toFixed(1)).join(',')).join(' ');
  return { id: 'carte', tete: '#fff', fond: '#1a0b2e', duree: 10000, entree: 'zap', resume: `ta carte de l'année : ${nom}, ${phrase}`, html: `
    <div class="annee-ecran s-carte">
      <div class="carte-halo" aria-hidden="true"></div>
      <div class="annee-bloc" style="top:58px;left:0;right:0;text-align:center;color:#fff"><div class="annee-titre" style="font-size:24px">${anneeMots('ta carte de l\'année', 0.1)}</div></div>
      <div class="carte-scene"><div class="carte-vol"><div class="carte-holo">
        <div class="carte-face">
          <div class="carte-tete"><span>*films</span><span>série ${d.annee}</span></div>
          <div class="carte-image">${anneeDecor(d.top[0])}
            <svg viewBox="-118 -92 236 184" role="img" aria-label="${escapeHtml(x.traits.map(([t, v]) => `${t} ${v}`).join(', '))}">
              <polygon points="${poly(62)}" fill="rgba(18,10,31,.72)" stroke="#fff" stroke-width="1.5"/><polygon points="${poly(37)}" fill="none" stroke="rgba(255,255,255,.35)"/>
              ${x.traits.map((_, i) => { const [a, b] = p(i, 62); return `<path d="M0 0L${a.toFixed(1)} ${b.toFixed(1)}" stroke="rgba(255,255,255,.25)"/>`; }).join('')}
              <polygon class="carte-radar" points="${forme}" fill="rgba(200,255,58,.75)" stroke="#c8ff3a" stroke-width="2.5" stroke-linejoin="round"/>
              ${x.traits.map(([t], i) => { const [a, b] = p(i, 74); return `<text x="${a.toFixed(1)}" y="${(b + 3).toFixed(1)}" text-anchor="${Math.abs(a) < 5 ? 'middle' : a > 0 ? 'start' : 'end'}" dx="${Math.abs(a) < 5 ? 0 : a > 0 ? -8 : 8}">${escapeHtml(t)}</text>`; }).join('')}
            </svg></div>
          <div class="carte-nom">${escapeHtml(nom)}</div>
          <div class="carte-phrase">${escapeHtml(phrase)}</div>
          <div class="carte-bas"><span><b>${d.films}</b>films</span><span><b>${d.heures}</b>heures</span><span><b>${d.production.n}</b>pays</span><span><b>${virgule(d.note || 0)}</b>/ 10</span></div>
          <i class="carte-reflet"></i><i class="carte-grain"></i>
        </div><div class="carte-dos"><span>*films</span></div></div></div></div>
    </div>`,
    jouer(ecran) {
      const holo = ecran.querySelector('.carte-holo');
      let px = null, x1 = 0, y1 = 0;
      const bouge = e => { if (!ecran.isConnected) { cadre.removeEventListener('pointermove', bouge); return; } const r = ecran.getBoundingClientRect(); px = [(e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5]; };
      const cadre = ecran.closest('.annee-toile') || ecran;
      cadre.addEventListener('pointermove', bouge);
      anneeBoucle(ecran, t => {
        if (t > 1e3) return false;
        const but = px || [Math.sin(t * 1.1) * 0.32, Math.cos(t * 0.8) * 0.2];
        x1 += (but[0] - x1) * 0.08; y1 += (but[1] - y1) * 0.08;
        holo.style.transform = `rotateY(${(x1 * 38).toFixed(2)}deg) rotateX(${(-y1 * 26).toFixed(2)}deg)`;
        holo.style.setProperty('--mx', (50 + x1 * 130).toFixed(1) + '%'); holo.style.setProperty('--my', (50 + y1 * 130).toFixed(1) + '%');
      }, true);
    } };
}

// ---- 14. Récapitulatif
function storyRecap(d, x) {
  const top = d.top[0], Y = d.annee;
  const tuile = (cls, dd, html) => `<div class="tuile ${cls}" style="${anneeSec(dd)}">${html}</div>`;
  return { id: 'recap', tete: '#fff', fond: '#120a1f', duree: 0, entree: 'volets', resume: `récapitulatif de ${Y}`, html: `
    <div class="annee-ecran s-recap">
      ${anneeRuban(`${Y} ✦ *films ✦ ton année en films`, 'r-rose', 'top:300px;--r:-32deg;opacity:.35;z-index:0')}
      ${anneeRuban(`${Y} ✦ *films ✦ ton année en films`, 'r-vert', 'top:330px;--r:28deg;opacity:.35;z-index:0')}
      <div class="recap-grille">
        ${tuile('t-film', 0.2, `${anneeImg(top, 'w342')}<span>film de l'année</span>`)}
        ${tuile('t-films', 0.35, `<b>${anneeCompte(d.films, 0.6)}</b>film${anneeS(d.films)}`)}
        ${tuile('t-heures', 0.45, `<b>${anneeCompte(d.heures, 0.7)}</b>heures`)}
        ${tuile('t-pays', 0.55, `<b>${anneeCompte(d.production.n, 0.8)}</b>pays`)}
        ${tuile('t-note', 0.65, `<b>${d.note == null ? '—' : virgule(d.note)}</b>sur 10`)}
        ${tuile('t-top', 0.8, `<h4>top films</h4>${d.top.map((f, k) => `<p><b>${k + 1}</b><span>${anneeTitreDe(f)}</span><em>${f.user.favorite ? '♥' : '★' + f.user.rating}</em></p>`).join('')}`)}
        ${tuile('t-genres', 0.95, `<h4>genres</h4>${d.genres.slice(0, 3).map(([g, n]) => `<p><span>${escapeHtml(g)}</span><em>${n}</em></p>`).join('')}`)}
        ${tuile('t-acteur', 1.05, x.acteur ? `<h4>à l'écran</h4><strong>${escapeHtml(x.acteur.nom)}</strong><p>${x.acteur.n} films</p>` : `<h4>réals</h4><strong>${d.realsDecouverts}</strong><p>jamais vus avant</p>`)}
      </div>
      <div class="annee-fin">
        <button class="annee-fin-btn" data-annee-action="revoir">↺ revoir</button>
        <button class="annee-fin-btn" data-annee-action="fermer">le bilan détaillé</button>
      </div>
      <div class="annee-logo" style="bottom:16px;color:#fff;font-size:13px">*films · ${Y}</div>
    </div>` };
}

// Tous les écrans, dans l'ordre ; ceux qui n'ont rien à dire sont sautés
function anneeEcrans(d, x) {
  return [storyOuverture(d), storyFilms(d, x), storyHeures(d, x), storyTemps(d), storySalle(d, x), storyMois(d), storyTableau(d, x), storyGenres(d),
    storyParite(d, x), storyMonde(d), storyVerdict(d, x), storyFilmAnnee(d), storyCarte(d, x), storyRecap(d, x)].filter(Boolean);
}

// ============================================================
// LE LECTEUR
// ============================================================
function anneeEchelle() {
  const cadre = document.getElementById('annee-cadre');
  const s = Math.min(window.innerWidth / 300, window.innerHeight / 640, 1.5);
  cadre.style.width = Math.floor(300 * s) + 'px'; cadre.style.height = Math.floor(640 * s) + 'px';
  document.getElementById('annee-toile').style.transform = `scale(${s})`;
}
function anneeNombres(ecran) {
  if (anneeMouvementReduit()) return;
  ecran.querySelectorAll('.annee-compte').forEach(el => {
    const fin = +el.dataset.compte, de = +el.dataset.de, delai = +el.dataset.delai, duree = +el.dataset.duree, suffixe = el.dataset.suffixe || '';
    if (fin === de) return;
    el.textContent = de + suffixe;
    anneeBoucle(el, t => {
      const k = Math.max(0, Math.min(1, (t - delai) / duree));
      el.textContent = Math.round(de + (fin - de) * (1 - Math.pow(1 - k, 3))) + suffixe;
      return k < 1;
    });
  });
}
function anneeMontrer(i, sens = 1) {
  if (!annee) return;
  annee.i = Math.max(0, Math.min(annee.ecrans.length - 1, i));
  const e = annee.ecrans[annee.i], scene = document.getElementById('annee-scene');
  // L'écran d'avant reste dessous le temps de la transition
  scene.querySelectorAll('.annee-ecran.parti').forEach(x => x.remove());
  const avant = scene.lastElementChild;
  scene.insertAdjacentHTML('beforeend', e.html);
  const ecran = scene.lastElementChild;
  if (avant) {
    avant.classList.add('parti');
    if (!anneeMouvementReduit()) ecran.classList.add('entre-' + (sens > 0 ? e.entree : 'retour'));
    setTimeout(() => avant.remove(), anneeMouvementReduit() ? 0 : 750);
  }
  if (e.jouer) e.jouer(ecran);
  anneeNombres(ecran);
  document.getElementById('annee-backdrop').style.backgroundColor = e.fond;
  document.getElementById('annee-tete').style.color = e.tete;
  document.getElementById('annee-barres').style.color = e.tete;
  document.getElementById('annee-annonce').textContent = `écran ${annee.i + 1} sur ${annee.ecrans.length} : ${e.resume}`;
  const derniere = annee.i === annee.ecrans.length - 1;
  document.getElementById('annee-barres').innerHTML = annee.ecrans.map((_, k) =>
    `<i class="${k < annee.i ? 'vu' : k === annee.i ? 'en-cours' : ''}"><span${k === annee.i && !derniere && !anneeMouvementReduit() ? ` style="animation-duration:${e.duree}ms"` : ''}></span></i>`).join('');
  // Images de l'écran suivant, déjà demandées
  const suite = annee.ecrans[annee.i + 1];
  if (suite) for (const [, u] of suite.html.matchAll(/<img[^>]* src="([^"]+)"/g)) { new Image().src = u.replace(/&amp;/g, '&'); }
}
function anneeSuivant() { if (annee && annee.i < annee.ecrans.length - 1) anneeMontrer(annee.i + 1); }
function anneePrecedent() { if (annee && annee.i) anneeMontrer(annee.i - 1, -1); }
function anneePause(forcer) {
  if (!annee) return;
  annee.pause = forcer == null ? !annee.pause : forcer;
  document.getElementById('annee').classList.toggle('pause', annee.pause);
  const b = document.getElementById('annee-pause');
  b.textContent = annee.pause ? '▶' : '❚❚';
  b.setAttribute('aria-label', annee.pause ? 'reprendre' : 'mettre en pause');
}
// Ouverture par ouvrirAnnee (app.js), une fois ce fichier chargé
function montrerAnnee(Y) {
  const bd = document.getElementById('annee-backdrop');
  // Page quittée pendant le chargement : rien à ouvrir
  if (bd.classList.contains('open') || !document.getElementById('stats-page').classList.contains('active')) return;
  const vus = state.films.filter(f => f.user?.statut === 'vu');
  const d = donneesAnnee(vus, Y || yearReviewYear);
  if (!d.films) return;
  annee = { d, ecrans: anneeEcrans(d, donneesStories(d, donneesAnnee(vus, String(+d.annee - 1)))), i: 0, pause: false, retour: document.activeElement };
  bd.classList.add('open');
  document.body.style.overflow = 'hidden';
  anneeEchelle();
  anneePause(false);
  anneeMontrer(0);
  document.getElementById('annee-suiv').focus({ preventScroll: true });
  navLater('open');
}
function fermerAnnee() {
  const bd = document.getElementById('annee-backdrop');
  if (!bd.classList.contains('open')) return;
  bd.classList.remove('open');
  majFenetres();
  document.getElementById('annee-scene').innerHTML = '';
  document.body.style.overflow = '';
  const retour = annee && annee.retour;
  annee = null;
  if (retour && document.contains(retour)) retour.focus({ preventScroll: true });
  navLater('close');
}

function brancherAnnee() {
  const $ = id => document.getElementById(id);
  // Rester appuyé met en pause, relâcher reprend. Un appui court change d'écran, un glissement est géré plus bas
  let appui = 0, tenu = false, xa = null;
  const zone = (id, f) => {
    const z = $(id);
    z.addEventListener('pointerdown', e => { if (e.button) return; tenu = false; xa = e.clientX; clearTimeout(appui); if (annee && !annee.pause) appui = setTimeout(() => { tenu = true; anneePause(true); }, 280); });
    z.addEventListener('pointermove', e => { if (xa != null && Math.abs(e.clientX - xa) > 8) clearTimeout(appui); });
    const fin = e => {
      clearTimeout(appui);
      const court = xa != null && e.type === 'pointerup' && Math.abs(e.clientX - xa) < 15; xa = null;
      if (tenu) { if (annee) anneePause(false); } else if (court) f();
    };
    z.addEventListener('pointerup', fin); z.addEventListener('pointercancel', fin);
    z.addEventListener('contextmenu', e => e.preventDefault());
    z.addEventListener('click', e => { if (!e.detail) f(); }); // clavier et lecteurs d'écran
  };
  zone('annee-suiv', anneeSuivant); zone('annee-prec', anneePrecedent);
  $('annee-fermer').addEventListener('click', fermerAnnee);
  $('annee-pause').addEventListener('click', () => anneePause());
  $('annee-barres').addEventListener('animationend', e => {
    if (!anneeMouvementReduit() && e.target.parentElement && e.target.parentElement.classList.contains('en-cours')) anneeSuivant();
  });
  $('annee-scene').addEventListener('click', e => {
    const b = e.target.closest('[data-annee-action]');
    if (b) { if (b.dataset.anneeAction === 'revoir') anneeMontrer(0); else fermerAnnee(); }
  });
  let x0 = null;
  $('annee-cadre').addEventListener('touchstart', e => { x0 = e.touches[0].clientX; tenu = false; }, { passive: true });
  $('annee-cadre').addEventListener('touchend', e => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) < 50 || tenu) return; // rester appuyé puis glisser ne change pas d'écran
    e.preventDefault(); if (dx < 0) anneeSuivant(); else anneePrecedent();
  });
  document.addEventListener('keydown', e => {
    if (!annee) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); anneeSuivant(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); anneePrecedent(); }
    else if (e.key === ' ') { e.preventDefault(); anneePause(); }
  });
  window.addEventListener('resize', () => { if (annee) anneeEchelle(); });
}
brancherAnnee();
