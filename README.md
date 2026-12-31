# \*films · ma collection de films

Site personnel de suivi de films et séries, sur GitHub Pages, sans build ni serveur : `index.html`, `style.css`, `app.js` (JavaScript sans librairie), `fond.js` pour le fond animé, et `annee.js`, `annee.css` pour les stories de l'année. Les données sont dans `films.json`, lu et écrit depuis le navigateur par l'API GitHub. Les fiches viennent de TMDB.

## Fonctionnalités

- **Collection** : pages « à voir » (ordre d'ajout) et « vus » (date de visionnage), recherche, filtres (genre, lieu, décennie, année et mois vus, pays du film, pays du réal, réalisé par une femme ou un homme, premier rôle, notes), tris.
- **Fiche** : affiche, synopsis, casting cliquable, la note face à la moyenne TMDB, bande-annonce, « où le voir » (salles de Lyon, plateformes en France via JustWatch).
- **Filmographie** : un clic sur un nom ouvre ses films, « vu X sur Y ».
- **Découvrir** : à lyon, au cinéma, tendances, prochainement, tout ; la recherche cherche dans la catégorie affichée ; au plus un film américain sur trois en tri par popularité. « tout » cherche dans tout TMDB (films, séries, personnes) ou, sans texte, parcourt le catalogue ; ses filtres sont à part.
- **Chercher** : la loupe du menu épingle en haut de l'écran la recherche et les filtres de la page (`#recherche`) ; depuis reco, stats et une filmographie, elle ouvre « tout ». Ils sont cachés sans elle, et un rappel dit ce qui est resté actif.
- **Reco** : 24 films proches des films aimés récents, renouvelés chaque mois, la moitié réalisés par des femmes quand c'est possible.
- **Stats** : chiffres clés, bilan de l'année (top 5, flop 5, tour du monde), par mois, par année, notes, genres, pays (une coproduction compte pour chacun), tops réals et acteurs, parité, coups de cœur. Presque tout est cliquable et ouvre les films vus correspondants.
- **L'année en films** : bouton du bilan, 14 écrans animés façon stories (12 pour une année sans mois de visionnage).
- **Style « halo »** sur tout le site : nuit noire, verre dépoli, un dégradé vivant et quatre couleurs par page (`--g1` à `--g4` dans `style.css`, les mêmes dans `fond.js`), affiches qui éclairent la page de leurs couleurs. Le haut de page est un seul bloc, le même partout : le nom du site en enseigne, le cadenas, le nombre et le nom de la page en grand (`majHabillage`), et deux bannières qui défilent (les chiffres, les derniers films vus) croisées sur son bord bas, qui se fond dans la page. Un petit menu flottant en verre en bas de l'écran, une icône par page (à voir, vus, découvrir, reco, stats) et la loupe, reste visible partout. Les infos du film sont posées sur l'affiche, les étiquettes restent à l'intérieur. La fiche montre les notes en duel. Les stories gardent leur propre style.
- **Fond animé** (`fond.js`, WebGL2) : sans carte graphique, un dégradé fixe ; mouvements réduits, une image fixe ; sur téléphone, rien n'est dessiné pendant un défilement rapide. Partout, un bloc hors de l'écran arrête ses animations (`.hors-ecran`).
- **Textes neutres** : le site ne dit jamais « tu » (« films à voir », « réessayer plus tard »).
- **Mode édition** (cadenas) : ajouter, noter, modifier, supprimer, re-matcher.
- **Application** : s'installe sur l'écran d'accueil (manifeste et icône « \*F » vert acide décalé de rose et de bleu, comme l'aperçu de partage et l'icône d'onglet). Le bouton « précédent » referme ce qui a été ouvert en dernier.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css`, `app.js` | Le site |
| `fond.js` | Le fond animé et les couleurs de chaque page |
| `annee.js`, `annee.css` | Les stories « l'année en films », chargées seulement avec la page Stats |
| `films.json` | La base de données vivante |
| `cinemas_lyon.json` | Écrit chaque jour par le robot |
| `fonts/` | Les polices (licence OFL), `polices.css` : Unbounded, Bodoni Moda, Geist et Geist Mono pour le site, Bungee, Bricolage Grotesque et JetBrains Mono pour les stories |
| `manifest.webmanifest`, `icone-*.png`, `apple-touch-icon.png`, `apercu.png`, `tmdb.svg` | Application, aperçu de partage, logo TMDB |
| `.github/workflows/`, `.github/scripts/` | Robot des cinémas de Lyon et lancement des tests |
| `tests/` | Tests, à côté du site (le site n'en dépend pas) |

## Règles à respecter

- **Pousser ensemble** les fichiers modifiés, en un seul envoi.
- **Numéros de version** : à chaque changement de `style.css`, `app.js`, `fond.js`, `annee.js` ou `annee.css`, augmenter `?v=…` dans `index.html` et pousser `index.html` avec. Pour une nouvelle icône ou un nouvel aperçu, augmenter aussi le `?v=` des images (`index.html` et `manifest.webmanifest`).
- **Ne jamais pousser** une copie locale de `films.json` ou `cinemas_lyon.json` : ce sont les données vivantes du dépôt.
- **Sécurité (CSP d'`index.html`)** : seuls `app.js`, `fond.js` et `annee.js` exécutent du code (pas de `<script>` ni d'`onclick` dans la page), styles seulement dans `style.css` et `annee.css` (les attributs `style=` sont permis). Toute nouvelle ressource externe doit être ajoutée à la CSP.
- Tout texte venant de TMDB ou de `films.json` passe par `escapeHtml`, toute adresse par `safeUrl`.
- Mettre ce README à jour à chaque changement, en restant court.

## Données

Un film : `id` (`movie-123`), `tmdb_id`, `type`, titres, `year`, `release_date`, `director` et `director_genders`, `director_countries`, `cast` et `cast_genders`, `runtime`, `genres`, `country` (noms anglais séparés par « · », traduits à l'affichage par `countryFr`), `poster`, `synopsis`, `tmdb_rating`, `source` (dates d'ajout et de lecture TMDB), et `user` : `statut` (`a_voir` ou `vu`), `rating`, `favorite`, `lieu`, `date_vue`.

- **Ordre du tableau = ordre d'ajout** (insertion en tête).
- **Note** : 1 à 5 étoiles, ou 6 = coup de cœur (❤). Sur 10 : 2, 4, 6, 8, 9,5, 10.
- **`date_vue`** : `AAAA`, `AAAA-MM` ou `before-2022`.
- **Genres des personnes** : 0 inconnu, 1 femme, 2 homme (TMDB). Un film « réalisé par une femme » compte au moins une femme à la réalisation (`genreReal`).
- **Téléchargements** : `films.json` n'est repris que si sa version en ligne a changé (`lireFilms`) ; ce que TMDB sait d'un film est demandé en une fois (`append_to_response`, `lireInfos`).
- **Règle TMDB des 6 mois** : rien de TMDB n'est gardé plus de 6 mois. Le mode édition relit les fiches de plus de 5 mois à son ouverture (pas de ticket de rappel).

## Robots

- **Cinémas de Lyon** (`cinemas-lyon.yml`, programmé à 22 h 30 UTC pour être prêt le matin : GitHub part avec un retard très variable, 3 à 5 h depuis le 17/12, jusqu'à 23 h début décembre ; second passage le mardi soir, quand les salles ont publié la nouvelle semaine) : le programme des 7 prochains jours de 10 salles (Lumière, Comœdia, UGC, Pathé) lu sur AlloCiné, retrouvé chez TMDB, dans `cinemas_lyon.json`. Une salle qui n'a plus aucune séance met le passage en erreur, donc un mail de GitHub, une seule fois ; le reste du programme est déposé. La lecture d'AlloCiné n'est pas un service officiel : en cas de demande, désactiver le robot.
- **Tests** (`tests.yml`) : à chaque envoi qui touche au code, les écrans partagés entre quatre machines.
- Lancer un robot à la main : onglet Actions, choisir le robot, Run workflow. GitHub suspend les robots d'un dépôt inactif 60 jours.

## Mode édition et sécurité

- Token GitHub fine-grained (Contents, ce seul dépôt), chiffré avec un code choisi (PBKDF2 + AES-GCM) et une clé propre à chaque appareil (IndexedDB, illisible par un script) ; le code le déverrouille à chaque session. Le token chiffré copié seul ne sert à rien. Si le navigateur efface cette clé, il faut recoller un token.
- Actif seulement sur `*.github.io`. Le dépôt est public, `films.json` compris.
- `ricojrlyon.github.io` peut héberger d'autres sites, qui partagent le même stockage du navigateur.
- Conflit entre deux appareils (409) : fusion film par film ; un film modifié ici depuis le dernier enregistrement garde sa version.

## Tests

```
node --test tests/*.test.mjs                                   # fonctions du JavaScript, et styles
python -m unittest discover -s .github/scripts -p "test_*.py"  # robots, sans réseau
python -m unittest discover -s tests/navigateur                # écrans dans un vrai navigateur (Playwright)
```

Les tests navigateur simulent TMDB (`tests/navigateur/banc.py`) et bloquent toute écriture vers GitHub ; le mode édition y est testé avec un faux GitHub, et les chiffres des Stats y sont recalculés à part depuis `films.json`. `FILMS_APP_JS`, `FILMS_STYLE_CSS`, `FILMS_FOND_JS`, `FILMS_ANNEE_JS`, `FILMS_ANNEE_CSS`, `FILMS_INDEX_HTML=<chemin>` font tester une autre copie. Chaque correction arrive avec un test qui échouait avant. `tests/styles.test.mjs` refuse, dans les deux feuilles de style, un réglage remplacé plus bas, une couleur ou une classe inutilisée : modifier la règle existante plutôt que d'en ajouter une.

## En local

`python -m http.server 8000` dans le dossier : tout marche sauf le mode édition.
