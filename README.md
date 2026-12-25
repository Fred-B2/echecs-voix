# Échecs voix

Jeu d'échecs en 3D, à deux en ligne, à la voix ou au doigt. À chaque prise, l'attaquant frappe et brise réellement la pièce adverse : épée du pion, coup de sabot du cavalier, arbalète du fou (coups de crosse si la cible est sur une case voisine), canon de la tour (huile bouillante versée des remparts sur une case voisine), éventail d'acier de la dame (gardé en main sur une case voisine), masse du roi.

**Jouer : https://fred-b2.github.io/echecs-voix/**

## Jouer en ligne

1. « Jouer en ligne », puis envoyer le lien.
2. Revenir sur la page et la garder ouverte : votre ami rejoint la partie en ouvrant le lien.

Chaque appareil garde la partie en mémoire. Après une coupure, rouvrir le même lien suffit, dès que les deux joueurs sont de nouveau sur la page.

## Jouer en local

« Jouer en local » : deux joueurs sur le même appareil, chacun son tour, sans adversaire en ligne. L'échiquier se tourne vers celui qui doit jouer (réglable dans le menu).

## Voir les combats

« Voir les combats », à l'accueil, joue chaque attaque à la demande : choisir la cible, le camp, puis l'attaque, ou « Tout enchaîner ».

## Dicter un coup

« cavalier f3 », « e2 e4 », « fou prend f7 », « dame prend cavalier », « tour a en d1 », « petit roque », « e8 dame ».
Le clavier de l'interface accepte les mêmes phrases.

La reconnaissance vocale est celle du navigateur (Safari, Chrome, Edge) : la voix est transcrite par Apple, Google ou Microsoft. Firefox ne la propose pas.

## Fonctionnement

Site statique, sans compilation ni serveur à gérer : GitHub Pages publie la branche `main` telle quelle.

Les deux navigateurs sont reliés directement (WebRTC). Le [service public gratuit de PeerJS](https://peerjs.com) sert à la mise en relation et, sur certains réseaux, de relais. Il n'offre aucune garantie de disponibilité.

| Fichier | Rôle |
| --- | --- |
| `js/main.js` | Interface et déroulement d'une partie |
| `js/match.js` | État de la partie et synchronisation entre joueurs |
| `js/net.js` | Liaison entre les deux navigateurs, reconnexion |
| `js/parser.js` | Compréhension des coups en français |
| `js/voice.js` | Micro et annonces parlées |
| `js/stage.js` | Scène 3D, caméra, déplacements |
| `js/fight.js` | Chorégraphie des combats |
| `js/gallery.js` | Écran « Voir les combats » |
| `js/pieces.js`, `js/shatter.js`, `js/fx.js` | Pièces et armes, découpe en morceaux, éclats et étincelles |

```sh
npm start   # ouvre un serveur local
npm test    # tests des coups dictés, de la synchronisation et de la casse des pièces
```

Bibliothèques incluses dans `vendor/` : three.js, chess.js, PeerJS. Leurs licences sont dans `vendor/licenses/`.
