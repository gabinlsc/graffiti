# Architecture

## Vue d'ensemble

```
Navigateur ──HTTPS──► Nginx ──► fichiers statiques (apps/web/dist)
                         ├────► /api/*        ──► Node (Fastify)
                         ├────► /socket.io/*  ──► Node (Socket.IO)
                         └────► /media/*      ──► dossier storage/
```

Le front et l'API partagent la même origine, en production (Nginx) comme en développement
(proxy Vite). Les cookies de session restent donc `SameSite=Lax` sans configuration CORS.

## Monorepo

- **pnpm workspaces + Turborepo** : `turbo run <tâche>` orchestre `dev`, `build`, `lint`,
  `typecheck` et `test` dans chaque paquet, avec cache.
- **`packages/shared`** : schémas Zod, types et constantes utilisés des deux côtés. Livré en
  TypeScript source (pas d'étape de build) ; Vite et tsup l'intègrent directement.
- **`apps/server`** : Fastify 5. `buildApp()` construit l'instance sans l'écouter, ce qui permet
  de la tester avec `fastify.inject`. Le build tsup produit un unique `dist/index.js`.
- **`apps/web`** : Vite + React 19, Tailwind CSS v4, TanStack Query pour les données serveur.

## Base de données

- **MariaDB 11** via **Prisma 7** et l'adaptateur `@prisma/adapter-mariadb` (pilote `mariadb`).
  Le client est généré dans `apps/server/src/generated/prisma` (non versionné, régénéré à
  l'installation et avant chaque tâche Turborepo).
- Tables et colonnes en `snake_case` (`wall_locks.lease_expires_at`…) pour que le SQL brut du
  système de verrou reste lisible ; les modèles Prisma restent en `camelCase`.
- Horodatages en `DATETIME(3)` (milliseconde), toujours en UTC.
- Un seul verrou par mur est garanti par la clé primaire `wall_locks.wall_id`.
- Identifiants de session et jetons envoyés par email stockés sous forme d'empreinte SHA-256.
- `audit_logs` n'a volontairement aucune clé étrangère : le journal survit aux suppressions.
- Le serveur refuse de démarrer si la base ne répond pas ; `/api/v1/health` renvoie
  `status: "degraded"` si elle tombe ensuite.

### Suppressions en cascade

| Supprimé        | Effet                                                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Utilisateur     | Sessions, jetons, verrous, brouillons, likes, signalements supprimés. Refusé s'il a des graffs publiés (anonymisation à faire d'abord). |
| Graff (version) | Likes et signalements supprimés ; le mur perd sa version courante (`NULL`).                                                             |
| Mur             | Verrou, brouillons et versions supprimés.                                                                                               |

## Le bâtiment

### Génération procédurale

`apps/server/src/modules/building/generator` est un module pur, sans base ni réseau :
`generateBuilding(seed)` renvoie le bâtiment complet, toujours identique pour une même graine
(PRNG mulberry32 à opérations entières, sous-flux indépendant par étage, sortie arrondie au mm).

- 15 niveaux : sous-sol (`FS1`), rez-de-chaussée (`F00`), étages `F01`…`F12`, toit (`F13`).
- Étage courant : couloir central est-ouest (`Z01`), cage d'escalier et gaine d'ascenseur
  alignées à l'ouest (`Z02`), 6 à 10 salles réparties au nord et au sud (`Z03`…), façade (`Z00`).
- Toit : murets, édicule de sortie d'escalier, cheminées, château d'eau.
- Environ 1 100 murs peignables selon la graine (40 à 72 intérieurs par étage, ~270 extérieurs).

Le générateur décrit des **murs physiques** (volume aligné sur un axe, percé de portes et de
fenêtres). On en déduit :

1. le **décor plein** (`structure`) : morceaux de mur, linteaux, allèges, dalles, volumes ;
2. les **faces peignables** : chaque côté de chaque mur est découpé aux ouvertures et aux
   limites de zones, chaque morceau est attribué à la zone sondée 5 cm devant lui, les morceaux
   contigus sont fusionnés, les trop étroits (< 1 m) ignorés, les trop larges (> 14 m) découpés.

Une toile est donc toujours posée exactement sur une surface réelle, et deux toiles ne se
superposent jamais (vérifié par test).

Codes : `B1-F07-Z03-W12`. Dans une zone, les murs sont numérotés par hauteur puis en tournant
autour du centre de la zone.

### Seed et lecture

- `pnpm db:seed` (dev) ou `node dist/seed.js` (prod) insère le bâtiment de `BUILDING_SEED`.
  Idempotent ; ne supprime jamais rien ; ne modifie jamais un mur peint, réservé ou publié ;
  refuse de changer la graine d'un bâtiment existant.
- Seuls les murs peignables sont en base. Le décor se recalcule depuis la graine au premier
  accès, puis reste en mémoire.
- `GET /api/v1/buildings/:id` (id ou slug) : résumé et compteurs par étage.
- `GET /api/v1/buildings/:id/floors/:index` : zones, décor et murs avec leur statut d'affichage
  (`free`, `in_progress`, `published`), l'auteur du verrou et la version publiée.

## Comptes et authentification

- **Mots de passe** : argon2id (19 Mio, 2 passes). En plus de la longueur (10 à 128), ils sont
  refusés s'ils figurent dans la liste embarquée (`common-passwords.ts`), s'ils dérivent d'un mot
  courant décoré (« Motdepasse2024! », « P@ssw0rd!! »), s'ils ont moins de 4 caractères
  distincts ou s'ils contiennent le pseudo ou l'email.
- **Sessions** : jeton aléatoire de 32 octets dans un cookie `httpOnly`, `SameSite=Lax`,
  `Secure` en production. La table `sessions` ne stocke que l'empreinte SHA-256. Nouvel
  identifiant à chaque connexion (l'ancienne session est détruite), expiration glissante de
  30 jours (prolongée au plus une fois par heure), déconnexion de toutes les sessions possible.
- **Jetons email** (`auth_tokens`) : vérification d'email (24 h) et réinitialisation (1 h),
  stockés hachés, consommés par une mise à jour conditionnelle (un lien ne sert qu'une fois,
  même cliqué deux fois en parallèle). Un nouveau jeton invalide les précédents.
- **Réinitialisation** : la robustesse du mot de passe est vérifiée avant de consommer le lien ;
  puis, en une transaction, mot de passe changé, email marqué vérifié, sessions fermées.
- **Mot de passe oublié** : réponse identique qu'un compte existe ou non. Connexion : même
  message et même coût (empreinte factice vérifiée) pour un compte inconnu ou un mauvais mot de
  passe.
- **Bannissement** : connexion refusée, sessions existantes inutilisables (`ACCOUNT_BANNED`).
- **Rôles** : `requireUser`, `requireVerifiedUser` (pour peindre) et `requireRole` (un admin est
  aussi modérateur). Premier admin : `node dist/set-role.js <pseudo> ADMIN` (journalisé).
- **Emails** : `MAIL_TRANSPORT=console` (affichés sur la sortie standard) ou `smtp`
  (`SMTP_URL`). Les logs structurés ne contiennent jamais d'adresse complète ni de lien.
- **CSRF** : toute requête autre que GET/HEAD/OPTIONS doit porter un `Origin` (ou à défaut un
  `Referer`) égal à `WEB_ORIGIN`, sinon `403 ORIGIN_REJECTED`.
- **Rate limit** : 5 tentatives par minute et par IP sur les routes d'authentification,
  3 renvois de lien par 10 minutes.

Pages front (URL françaises) : `/connexion`, `/inscription`, `/verifier-email`,
`/mot-de-passe-oublie`, `/reinitialiser-mot-de-passe`.

## Scène 3D (`apps/web/src/world`)

- **Chargement** : Three.js, R3F et drei sont dans un module chargé à la demande
  (`WorldCanvas`) ; aucun module hors de `world/scene` ne les importe (le fond de l'éditeur
  passe par `world/surfacePainters`, sans Three.js). L'éditeur et la modération sont eux aussi
  chargés à la demande.
- **Vue en plan** (`world/flat`) : sans WebGL, ou sur demande (bouton « Vue 2D », mémorisé dans
  le navigateur), le bâtiment s'affiche étage par étage : sélecteur d'étage, plan SVG dont
  chaque mur est un bouton, liste filtrable des murs (libres, en cours, publiés) avec leur
  vignette. Mêmes URL et même panneau latéral que la 3D, mises à jour en direct comprises : on
  peut tout faire sans 3D, peindre compris.
- **Vue extérieure** (accueil) : `GET /buildings/:id/exterior` donne en une requête les murs de
  façade et du toit, les fenêtres et les volumes du toit. Orbite lente (coupée avec « réduire les
  mouvements »), contrôles bornés (pas de passage sous le sol).
- **Vue intérieure** (`/batiment`, `/batiment/etage/:n`, `/mur/:code`) : seuls l'étage courant et
  ses voisins (±1) sont chargés en détail ; les autres sont des boîtes sombres. Les étages
  quittés sont démontés et leurs géométries et textures libérées (`dispose`).
- **Rendu** :
  - décor plein fusionné par matériau (`mergeGeometries`) ;
  - murs peignables en meshes individuels, qui partagent un matériau par type de surface ;
  - textures de surface générées dans un canvas, répétées tous les 2 m grâce à un second jeu
    d'UV ;
  - un graff publié charge sa texture en `thumb`, `medium` ou `full` selon la distance ;
  - lumières dynamiques limitées à l'étage courant, les autres n'ont que leur émissif ;
  - bloom, vignette et grain désactivables.
- **Déplacement** (logique pure, testée) :
  - touches lues par `KeyboardEvent.code` (ZQSD en AZERTY = WASD en QWERTY, sans détection) ;
  - collisions cercle contre volumes, en glissant le long des murs, par petits pas pour ne
    jamais traverser une cloison fine ;
  - sol : la surface la plus haute franchissable (dalles, volées d'escalier en rampe), avec
    gravité. Les escaliers se montent donc à pied, et la trémie se descend.
- **Interaction** : un rayon depuis le viseur (souris verrouillée) ou le curseur teste les murs
  et le décor plein (un mur caché derrière une cloison n'est jamais désigné). Le survol affiche
  l'étiquette, le clic ouvre le panneau latéral et met l'URL à `/mur/:code`.
- **Interface** : plan d'étage SVG cliquable (`M`), « Aller à l'étage » avec fondu de 300 ms,
  joystick et regard au doigt sur écran tactile, aide de première visite.

## Verrou des murs et temps réel

Voir [`LOCKING.md`](LOCKING.md) : machine à états, acquisition atomique, jeton et version,
ménage périodique, onglets multiples. La passerelle Socket.IO (`apps/server/src/realtime`)
partage le port de l'API (`/socket.io/`), s'authentifie par le cookie de session et limite le
débit de chaque événement par connexion.

## Moteur de pinceaux et format des traits

- **`packages/shared/src/strokes.ts`** : modèle d'un trait (outil, calque, graine, couleur,
  taille, opacité, embout, tolérance, pochoir, points `x, y, pression, temps`) et bornes dures
  (200 000 traits, 10 000 points par trait, 8 calques).
- **`packages/shared/src/stroke-codec.ts`** : format binaire `OGS1`. Coordonnées au quart de
  pixel, deltas en varints zigzag, pression sur un octet, temps en millisecondes, le tout en
  deflate (fflate, identique navigateur et Node). `quantizeStroke` applique la perte de
  précision dès la saisie : l'aperçu local et le re-rendu serveur partent des mêmes nombres.
  Le décodage valide tout et ne renvoie jamais un résultat partiel.
- **`packages/brush-engine`** : rasteriseur logiciel pur (aucun DOM, aucun canvas) qui peint
  dans des `Raster` RGBA. Il n'utilise que `+ − × ÷` et `√`, exactement arrondis par la norme
  IEEE 754 : les mêmes traits donnent **les mêmes pixels** dans tous les navigateurs, dans un
  Web Worker et sur le serveur. Le hasard (dispersion, coulures, irrégularités) vient d'un
  générateur entier initialisé par la graine du trait ; la loi normale est approchée par une
  somme d'uniformes (pas de `log` ni de `cos`, dont les derniers bits varient selon les moteurs).
- **Outils** :
  - bombe : nuage de gouttelettes, plus chargé quand le geste est lent ; embouts fin, moyen,
    large et calligraphique ; coulures quand le geste reste immobile plus de 400 ms ;
  - marqueur, pinceau (largeur et opacité selon la pression), rouleau ;
  - pochoir : la bombe à travers un masque de la bibliothèque ou importé ;
  - gomme, qui retire la peinture du calque ;
  - pot de peinture, par tolérance sur le calque courant.

  Le stabilisateur (`smoothPoints`) et les formes (`shapePoints`) produisent des points
  ordinaires, rendus comme n'importe quel trait.

- **Rendu d'un trait** : il est tracé dans une couverture (rectangle englobant), puis appliqué
  en une fois au calque : les dabs qui se chevauchent ne créent pas de surépaisseur.
- **Calques** : `compositeLayers` applique les modes normal, multiply, screen et overlay
  (formules W3C), avec opacité et visibilité.
- **Non-régression** : une scène de référence a une empreinte de pixels figée dans les tests ;
  si elle change, des graffs déjà publiés ne seraient plus rendus à l'identique.

## Éditeur (`apps/web/src/editor`)

- **Document** (`document.ts`, sans DOM) :
  - 8 calques au plus, rangés dans des emplacements stables (0 → 7) que les traits
    référencent : réordonner ne réécrit aucun trait ;
  - un calque « Esquisse », jamais publié ;
  - historique = liste des traits. Annuler reconstruit le seul calque concerné depuis son dernier
    instantané (pris tous les 50 traits du calque, 6 gardés au plus), donc au plus 49 traits à
    rejouer ; rétablir rejoue un trait. La suppression d'un calque ne s'annule pas (confirmation).
- **Saisie** (`canvas/EditorCanvas.tsx`) :
  - événements pointeur fusionnés (`getCoalescedEvents`), pression du stylet ;
  - stabilisateur appliqué en direct, Maj pour une ligne droite, formes, pochoir posé au premier
    appui, pipette (outil ou Alt), pot de peinture ;
  - le point de relâchement porte l'heure réelle : rester immobile avant de lever fait couler.
- **Aperçu exact** : le calque est copié au début du trait ; à chaque image, sa zone est restaurée
  puis le trait en cours est rejoué avec le moteur. Ce que l'on voit en traçant est donc
  exactement le rendu final, sans saut au relâchement. Seule la zone touchée est recomposée.
- **Vue** : zoom de 10 % à 800 % (molette, pincement), déplacement (espace + glisser, bouton du
  milieu, deux doigts), « Ajuster », mini-carte cliquable, image de référence locale (blob,
  jamais envoyée). La toile repose sur la texture du mur, qui transparaît légèrement à travers
  la peinture.
- **Web Worker** (`workers/render.worker.ts`) : rejoue tous les traits hors du fil principal
  (export PNG, ouverture d'un brouillon) ; les traits lui sont transférés au format binaire.
- **Raccourcis** (`shortcuts.ts`, testés) : outils par position de touche (B, M, P, R, S, L, E,
  G, I), `[`/`]` taille, `1`–`9`/`0` pression, Ctrl/Cmd+Z, Ctrl/Cmd+Maj+Z, Ctrl/Cmd+0, Tab, `?`.
- **Mobile** : barre d'outils en bas, réglages dans un panneau escamotable, gestes à deux doigts.

## Brouillons

- **Stockage** (`apps/server/src/storage`) : interface `StorageDriver`, implémentée sur disque
  local (`STORAGE_DIR`) avec écritures atomiques (fichier temporaire puis renommage) et clés
  vérifiées (aucune sortie du dossier possible). Un pilote S3 pourra la remplacer.
- **Format** : un fichier de traits binaire par brouillon (`drafts/<id>/strokes.bin`) et, pour
  certains calques, un instantané de pixels RGBA compressés sans perte (`layer-<slot>.bin`)
  associé au nombre de traits du calque qu'il contient.
- **Sauvegarde par delta** (`PATCH /walls/:code/draft`) : « garde les `keep` premiers traits,
  ajoute ceux-ci ». Une annulation raccourcit simplement `keep`. Le jeton et la version du
  verrou sont exigés et la ligne du verrou est bloquée pendant l'écriture : un onglet dépossédé
  ne peut plus rien enregistrer. Si le serveur a moins de traits que prévu, il répond
  `DRAFT_CONFLICT` avec son nombre de traits et le client renvoie depuis ce point.
- **Client** (`apps/web/src/drafts`) :
  - `DraftSync` (pur, testé) suit les traits enregistrés et le préfixe stable, enregistre toutes
    les 10 s, au passage en arrière-plan, à la fermeture (`keepalive`) et au retour du réseau ;
  - une seule sauvegarde à la fois, et ce qui est peint pendant l'envoi part au tour suivant ;
  - en cas d'échec, tout le document est gardé dans IndexedDB (`og-editor/pending`) et proposé
    à la réouverture : ajout des traits manquants, ou remplacement d'une version divergente ;
  - instantanés des calques modifiés toutes les 2 minutes, compressés hors du rendu ;
  - rechargement dans le Web Worker, qui repart des instantanés et recrée les points de reprise
    de l'undo ;
  - `BroadcastChannel` : l'onglet qui reprend un mur fait taire l'ancien aussitôt, qui range ses
    traits non enregistrés et prévient le nouveau.
- **Quitter la page** met le verrou en attente immédiatement (`POST /walls/:code/lock/pause`) :
  le mur reste réservé 30 minutes et se rouvre sans conflit dans un nouvel onglet.
- **Brouillons abandonnés** : conservés 24 h, listés dans « Mes brouillons » (`/mes-brouillons`),
  exportables en PNG, puis purgés par une tâche horaire.

## Publication

`POST /walls/:code/publish` publie le dernier brouillon enregistré (le client force une
sauvegarde juste avant) :

1. verrou vérifié (jeton + version), brouillon relu ;
2. **re-rendu serveur** avec le moteur de pinceaux, dans un `worker_thread` arrêté au-delà de
   20 s : seuls les calques visibles hors esquisse sont publiés. Le serveur ne reçoit jamais
   d'image du navigateur ;
3. trois WebP produits par sharp (`full` à la taille de la toile, `medium` 1024 px, `thumb`
   256 px), transparence conservée, sans métadonnées ; les traits publiés sont gardés pour le
   time-lapse ;
4. une transaction : nouvelle `GraffVersion`, mur `PUBLISHED` pointant dessus, verrou et
   brouillon supprimés. Les versions précédentes restent consultables
   (`GET /walls/:code/versions`) ;
5. diffusion de `wall:published` à tout le bâtiment, plus `wall:status` à l'étage.

Si le rendu échoue ou dépasse le délai, rien n'est modifié : le verrou reste valide. Dans la
scène, le graff est un second plan transparent posé devant la surface du mur, et chaque
visiteur le voit apparaître sans recharger. En production, Nginx sert `/media/` ; en
développement, une route du serveur s'en charge (images des graffs seulement, jamais les
brouillons).

## Social

- **J'aime** (`POST`/`DELETE /graffs/:id/like`) : un par personne et par graff. La ligne du graff
  est verrouillée en premier, puis `INSERT IGNORE` : ni doublon ni interblocage, et le compteur
  dénormalisé n'évolue que si la ligne a vraiment été créée ou supprimée.
- **Exploration** : derniers graffs visibles, plus aimés de la semaine (j'aime reçus ces
  7 derniers jours), « Trouve-moi un mur » (mur libre au hasard, hors faces extérieures).
- **Profils** `/graffeur/:pseudo` : bio modifiable par son propriétaire, murs peints avec leur
  étage, total des j'aime.
- **Time-lapse** : les traits publiés (`GET /graffs/:id/timelapse`) sont rejoués dans le
  navigateur au rythme réel du geste, de ×1 à ×32. Chaque version garde ses calques publiés
  (ordre, opacité, fusion) pour une recomposition fidèle.
- **Partage** : avec `WEB_INDEX_PATH`, le serveur répond à `/mur/:code` par l'`index.html` du
  front enrichi des balises Open Graph (titre, auteur, description, image moyenne). Nginx y envoie
  les adresses `/mur/` en production.

## Présence en direct

- **Positions** : dans la vue intérieure, le navigateur envoie sa position (`presence:update`)
  au plus 4 fois par seconde et seulement s'il a bougé (5 cm, 0,05 rad), plus un rappel toutes
  les 10 s. Le serveur oublie une position sans nouvelle depuis 30 s, et dès la déconnexion ou
  `presence:leave` (vue quittée).
- **Diffusion** : toutes les 250 ms, seuls les étages modifiés sont renvoyés à leurs rooms
  (`presence:floor`), 40 silhouettes au plus par étage (les plus récemment actives). Un étage
  rejoint reçoit tout de suite son état. Les compteurs du bâtiment (`presence:counts`) partent
  toutes les 5 s s'ils ont changé, et à chaque nouvelle connexion.
- **Affichage** : silhouette néon (couleur tirée de l'identifiant), visière dans le sens du
  regard, pseudo ou « Visiteur » dessiné sur un canevas ; le mouvement est lissé entre deux
  positions. L'identifiant montré est propre à la connexion, jamais celui du compte.
- **Mode discret** (bouton du HUD, mémorisé dans le navigateur) : compté, mais pas dessiné.
- Les positions restent en mémoire dans le processus Node : une seule instance en production.

## Modération

- **Signalement** (`POST /graffs/:id/report`, compte vérifié, 10 par heure) : un motif parmi
  haine, contenu sexuel, données personnelles, spam ou autre, et un commentaire facultatif. Un
  seul signalement par personne et par graff ; on ne signale pas son propre graff.
- **Masquage automatique** : au troisième signalement ouvert de personnes distinctes, le graff
  est masqué dans la même transaction (ligne du graff verrouillée, comme pour les j'aime) et
  l'action est journalisée sans auteur. Les étages reçoivent `wall:moderated` et retirent la
  texture ; le détail, le time-lapse et l'aperçu de partage ne le montrent plus qu'à l'équipe.
- **File de modération** (`/moderation`, rôle modérateur) : graffs ayant des signalements
  ouverts, masqués d'abord, puis par nombre de signalements. Masquer clôt les signalements
  (`ACTIONED`) ; rétablir les rejette (`DISMISSED`) : seuls de nouveaux signalements peuvent
  alors le masquer à nouveau. Chaque décision exige un motif, inscrit au journal.
- **Suspensions** : un modérateur suspend un graffeur, un administrateur aussi un modérateur ;
  jamais soi-même ni un rôle égal. Durée de 1 jour à 10 ans, ou définitive. Les sessions du
  compte sont supprimées, puis tous ses verrous libérés (`releaseAllForUser`, l'onglet d'édition
  reçoit `lock:revoked` avec la raison `banned`).
- **Rôles et journal** (administrateurs) : changement de rôle motivé, journal d'audit paginé
  et filtrable (graffs, comptes, verrous). Le journal n'a pas de clé étrangère : il survit à la
  suppression des comptes et des graffs.

## Accessibilité et performance

Mesures Lighthouse 12 sur le build de production (profil mobile simulé, décembre 2026) :

| Page      | Performance | Accessibilité | Bonnes pratiques | Référencement |
| --------- | ----------- | ------------- | ---------------- | ------------- |
| Accueil   | 55          | 100           | 100              | 100           |
| Connexion | 87          | 100           | 100              | 100           |
| Explorer  | 86          | 100           | 100              | 92            |

Le score de performance de l'accueil est mesuré sans carte graphique (rendu WebGL logiciel) :
chaque image de la vue 3D y compte comme une longue tâche. Le contenu, lui, s'affiche en
2,8 s (FCP) et 3,0 s (LCP), avant que la 3D ne démarre au repos du navigateur. Pour mesurer :
`pnpm build`, API lancée, `vite preview --port 5173` dans `apps/web`, puis
`npx lighthouse http://localhost:5173/`.

## Conventions transverses

- Toutes les routes REST sont sous `/api/v1`.
- Toute erreur a la forme `{ "error": { "code", "message", "details" } }` ; les codes sont
  définis dans `packages/shared/src/errors.ts`.
- Les variables d'environnement sont validées par Zod au démarrage : une variable manquante
  ou invalide empêche le serveur de démarrer.
- Les réponses de l'API sont revalidées côté front avec les mêmes schémas.
- Les en-têtes `cookie`, `authorization` et `set-cookie` sont masqués dans les logs.
