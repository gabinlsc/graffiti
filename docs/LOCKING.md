# Système de verrou des murs

> Tant qu'un graff n'est pas publié et qu'une personne l'édite, personne d'autre ne peut éditer
> ce mur.

Code : `apps/server/src/modules/locks/` (service, routes), `apps/server/src/jobs/lockReaper.ts`,
`apps/server/src/realtime/gateway.ts`, `apps/web/src/editor/useWallLock.ts`.

## États d'un mur

```mermaid
stateDiagram-v2
    [*] --> FREE
    FREE --> LOCKED_EDITING: acquire()
    LOCKED_EDITING --> LOCKED_EDITING: heartbeat() / takeover()
    LOCKED_EDITING --> LOCKED_IDLE: bail expiré (ménage)
    LOCKED_IDLE --> LOCKED_EDITING: acquire() ou heartbeat() par l'éditeur
    LOCKED_IDLE --> FREE: délai de garde écoulé (ménage)
    LOCKED_EDITING --> FREE: release() / libération forcée
    LOCKED_EDITING --> PUBLISHED: publish() (phase 10)
    PUBLISHED --> LOCKED_EDITING: acquire() par l'auteur (nouvelle version)
```

| État             | En base                                                       | Affichage                                                         |
| ---------------- | ------------------------------------------------------------- | ----------------------------------------------------------------- |
| `FREE`           | `walls.status = FREE`, aucune ligne `wall_locks`              | libre                                                             |
| `LOCKED_EDITING` | ligne `wall_locks` en `EDITING`, bail valide                  | en cours                                                          |
| `LOCKED_IDLE`    | ligne `wall_locks` en `IDLE`, `hold_expires_at` dans le futur | en cours                                                          |
| `PUBLISHED`      | `walls.status = PUBLISHED`, version courante                  | publié (ou « en cours » si l'auteur prépare une nouvelle version) |

Un mur publié en cours de nouvelle version garde `walls.status = PUBLISHED` : la version publiée
reste visible, la présence d'une ligne `wall_locks` suffit à l'afficher « en cours ».

## Paramètres

| Variable                       | Défaut           | Rôle                                               |
| ------------------------------ | ---------------- | -------------------------------------------------- |
| `LOCK_LEASE_SECONDS`           | 90               | Bail : sans heartbeat, le verrou passe en attente  |
| (client)                       | 30 s             | Fréquence des heartbeats                           |
| `DRAFT_HOLD_MINUTES`           | 30               | Délai de garde d'un mur dont l'éditeur est parti   |
| `DRAFT_TTL_HOURS`              | 24               | Conservation d'un brouillon abandonné              |
| `MAX_ACTIVE_LOCKS_PER_USER`    | 1                | Verrous simultanés par personne                    |
| `ALLOW_OVERPAINT_AFTER_DAYS`   | vide (désactivé) | Reprise d'un mur publié par un autre après N jours |
| `LOCK_REAPER_INTERVAL_SECONDS` | 15               | Fréquence du ménage                                |

Toutes les heures sont celles du serveur (horloge injectable pour les tests), jamais celles du
navigateur.

## Garanties et comment elles sont obtenues

### Un seul verrou par mur

`wall_locks.wall_id` est la **clé primaire**. Quoi qu'il arrive (requêtes simultanées, plusieurs
instances, bug applicatif), la base refuse un second verrou sur un même mur.

### Acquisition atomique

Dans une transaction en `READ COMMITTED` :

1. `SELECT … FROM users WHERE id = ? FOR UPDATE` : les demandes d'une même personne passent une
   par une, ce qui rend la limite de verrous fiable même en parallèle ;
2. `SELECT … FROM walls WHERE code = ? FOR UPDATE` : les demandes sur un même mur passent une
   par une ;
3. contrôles : mur existant, mur publié par quelqu'un d'autre (refus `WALL_NOT_FREE`, sauf
   reprise autorisée), limite de verrous (`LOCK_LIMIT`) ;
4. `walls.lock_counter + 1` : nouvelle **version** (jeton de clôture), toujours croissante pour
   un mur, même après libération ;
5. selon l'existant :
   - aucun verrou → **un INSERT** ; un doublon sur la clé primaire donne `409 WALL_LOCKED` ;
   - verrou d'un autre → **un UPDATE conditionnel**, qui ne réussit que si le verrou est mort :
     ```sql
     UPDATE wall_locks SET user_id = ?, session_id = ?, token = ?, state = 'EDITING', …
     WHERE wall_id = ?
       AND ((state = 'IDLE' AND hold_expires_at < ?)
         OR (state = 'EDITING' AND lease_expires_at < ? - délai de garde))
     ```
     0 ligne modifiée → `409 WALL_LOCKED` (avec le pseudo de celui qui peint) ;
   - verrou à moi, ouvert et actif dans un autre onglet → `409 LOCK_HELD_ELSEWHERE` ;
   - verrou à moi sinon (onglet fermé, réseau coupé, même onglet rechargé) → reprise : nouveau
     jeton, nouvelle version.

L'ordre des verrous de ligne (utilisateur puis mur) est le même partout : pas d'interblocage.

### Jeton et version

Chaque attribution produit un **jeton** aléatoire (32 octets, base64url) renvoyé au navigateur
seulement. Heartbeat, abandon, sauvegarde et publication exigent `mur + jeton + utilisateur` dans
leur clause `WHERE` : un jeton périmé donne `409 LOCK_INVALID`. Les sauvegardes de brouillon
portent aussi la **version** et sont rejetées si elle ne correspond plus (`verify()`).

### Heartbeat et bail

L'éditeur envoie un heartbeat toutes les 30 s, par la connexion temps réel (`lock:heartbeat`,
avec accusé) ou par l'API (`POST /walls/:code/lock/heartbeat`) en secours. Une seule requête
conditionnelle prolonge le bail ; elle remet aussi en édition un verrou en attente si le réseau
est revenu avant la fin du délai de garde.

### Page quittée

À la fermeture de l'onglet ou en quittant l'atelier, le navigateur envoie
`POST /walls/:code/lock/pause` (avec `keepalive`) : le verrou passe tout de suite en `IDLE` avec
son délai de garde, sans attendre la fin du bail. Rouvrir le mur dans un nouvel onglet le reprend
alors directement, au lieu d'afficher « ouvert dans un autre onglet » pendant 90 secondes.

### Onglets multiples

Chaque onglet a un identifiant d'édition (`editSessionId`, UUID dans `sessionStorage`). Ouvrir le
même mur dans un second onglet donne `LOCK_HELD_ELSEWHERE` ; « Reprendre ici » appelle
`POST /walls/:code/lock/takeover` : nouveau jeton, nouvelle version, et l'ancien onglet reçoit
`lock:revoked` (room `edit:<editSessionId>`) puis passe en lecture seule. Ses requêtes
tardives sont refusées (jeton et version périmés).

### Ménage et redémarrage

`LockService.reap()` tourne toutes les 15 s, et une fois immédiatement au démarrage du serveur
(réconciliation). Il est idempotent et exclusif entre instances : il ne travaille que s'il obtient
`GET_LOCK('lock_reaper', 0)` sur la connexion de sa transaction.

1. `EDITING` dont le bail est expiré → `IDLE`, `hold_expires_at = maintenant + délai de garde` ;
2. `IDLE` dont le délai de garde est écoulé → verrou supprimé, mur non publié remis en `FREE`,
   brouillon `ABANDONED` (conservé 24 h), onglet prévenu (`lock:revoked`, raison `expired`) ;
3. bail qui expire dans moins de 30 s → `lock:expiring` à l'onglet.

Un verrou mort est aussi récupérable directement par l'UPDATE conditionnel, sans attendre le
ménage. Après une mise à jour du serveur, les clients se reconnectent et relancent un heartbeat :
leur bail reprend sans perte tant que le délai de garde n'est pas écoulé.

### Diffusion

Chaque changement émet `wall:status` aux rooms `floor:<bâtiment>:<étage>` et `building:<id>`.
Les clients mettent à jour l'étage en cache sans le recharger ; à la reconnexion, ils relisent
les étages par l'API pour rattraper ce qu'ils ont manqué. La connexion temps réel est
authentifiée par le cookie de session et refuse toute autre origine que le site.

### Administration

`GET /admin/locks` liste les verrous actifs ; `DELETE /admin/locks/:code` (raison obligatoire)
force la libération, journalisée dans `audit_logs` (`lock.force_release`). Un bannissement libère
tous les verrous de la personne (`releaseAllForUser`).

## Tests (`lock.service.int.test.ts`, `lock.routes.int.test.ts`, `gateway.int.test.ts`)

- 50 clients réservent le même mur au même instant : 1 succès, 49 `WALL_LOCKED`, 1 ligne.
- 5 réservations parallèles d'une même personne : 1 succès, 4 `LOCK_LIMIT`.
- Bail expiré : état `IDLE`, l'éditeur reprend, un autre est refusé, l'ancien jeton est rejeté.
- Délai de garde écoulé : un autre réserve, l'ancien jeton est rejeté partout (heartbeat, abandon,
  vérification), le brouillon est abandonné.
- Reprise d'onglet : l'ancienne version est rejetée, l'ancien onglet est prévenu.
- Redémarrage : un état laissé en plan est réconcilié au premier passage du ménage ; un verrou
  mort est récupérable sans ménage ; deux ménages ne tournent jamais en même temps.
- Murs publiés, reprise après N jours, abandon, libération forcée journalisée, bannissement.
- Temps réel : origine refusée, statut diffusé à l'étage, heartbeat par socket (et sa limite),
  révocation reçue par l'onglet dépossédé.
