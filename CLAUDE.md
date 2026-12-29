# MawuLabs Bot

## Règles
- Un réglage ne coupe QUE ce que son nom annonce. Ce que le bot reçoit est stocké à part, sans dépendre du réglage d'une autre fonction.
- Aucun échec silencieux : la vraie raison, en mots simples. « Fait » seulement après vérification.
- Rien d'important seulement en mémoire : tout survit à un redémarrage.
- Aucune action automatique visible par les autres sans demande. Dans le doute, rien ne part.
- Une question seulement avant de publier, supprimer ou bloquer. Sinon le bot envoie le meilleur résultat et se tait.
- Musique et vidéo : un seul message, le fichier ; ni liste, ni question, aucune demande refusée. En panne : une ligne, chez moi seulement.
  La note (`lib/notes.js`) n'élimine rien. YouTube en vrai : jamais dans les tests, jamais sans mon accord.
- Statuts : « mon/mes » = les miens, « de X » = ceux de X, « à/avec X » = qui reçoit. Les miens (genre `mine`) jamais mélangés aux autres.
- Un nouveau format de message n'est validé qu'une fois vu sur un AUTRE téléphone.

## Travailler vite
- Lire la carte ci-dessous, pas tout le code. Ne pas relire un fichier déjà lu, ne pas relancer un test déjà réussi.
- Bug signalé : d'abord un test qui échoue, puis la correction.
- Petite correction : `npm run test:vite` seulement (fichiers modifiés, moins de 30 s).
- `npm test` (tout) : une seule fois, à la fin d'un lot ou avant un redémarrage. Une suite : `node tests/lancer.js radar`.
- Fin de lot : écrire l'annonce en haut de `NOUVEAUTES.md` : titre court, 3 nouveautés au plus, chacune avec un emoji, une phrase qui dit à quoi ça sert
  et une phrase .bot à copier. Aucun mot technique, aucune correction de bug. Puis `node tests/lancer.js nouveautes`. Je l'envoie moi-même.
- Fin de tâche : 5 lignes au plus, avec les autres fonctions touchées. Ne jamais lancer ni arrêter le vrai bot.

## Carte
| Où | Quoi |
|---|---|
| `gardien.js` → `index.js` → `worker.js` | PM2 lance le gardien ; il tourne sur une copie, `versions/` (`lib/gardien/`) |
| `lib/connection.js` | un compte : connexion, événements reçus, qui les traite |
| `commands/pair.js`, `lib/comptes.js` | `.pair`, `.unpair`, `.comptes` : un, plusieurs ou tous ; retrouver un compte par nom, pseudo, numéro ou rang |
| `lib/coupures.js`, `retard.js` | compte déconnecté : me prévenir une fois ; demandes écrites pendant une coupure |
| `main.js`, `lib/commandLoader.js`, `lib/context.js` | message → commande ; toutes les options d'une commande |
| `commands/*.js` | une fonction par fichier, avec son texte de menu (`help`) |
| `commands/langage.js` | « .bot … » : lance ce que la phrase demande |
| `lib/langage.js`, `lib/langage<Fonction>.js` | comprend la phrase, fonction par fonction ; `langageProche.js` : ressemblance |
| `lib/langageBot.js`, `langageImage.js` | « bot » sans le point : est-ce clairement une demande ? ; « en noir », « sans les noms » pour les images |
| `data-langage/<commande>.txt` | les façons de dire (`=` phrase modèle, `=!` toujours proposée) |
| `lib/account.js`, `jsonFile.js`, `savedState.js` | données d'un compte : `accounts/<numéro>/data/*.json` |
| `lib/messageStore.js`, `archive.js`, `reserve.js` | messages et médias reçus ; textes (SQLite) ; fichiers confiés |
| `lib/envois.js`, `horloge.js`, `alerts.js` | ce que le bot m'écrit seul ; heures prévues ; fichiers abîmés |
| `lib/statusPost.js`, `commands/publier.js` | publier un statut |
| `lib/compteurs.js`, `cartes.js`, `miroir.js` | chiffres par contact (`archive.numbers`) ; dessiner une image (modèle : `tests/bilan-clair.png`) ; commun à bilan, carte, amitié, flammes, proches |
| `lib/affiches.js`, `statuts.js`, `commands/wrapped.js` | les images du Wrapped, un style chacune ; mes statuts en chiffres ; « fais mon wrapped », « mes 10 contacts » |
| `lib/marque.js` | reconnaître un message du bot à son numéro ; reconnaître une commande |
| `lib/menu.js`, `commands/help.js`, `lib/menuListe.js` | le menu à boutons : rubriques, lignes et fiches ; envoi et clics ; « .menu texte ». Il n'efface ni ne modifie jamais un message |
| `NOUVEAUTES.md`, `lib/nouveautes.js`, `commands/nouveautes.js` | l'annonce : la lire et la vérifier ; aperçu, envoi à chaque compte, menu (`accounts/annonce.json`) |
| `lib/youtube*.js`, `ytdlp.js`, `trouver.js`, `file.js` | musique et vidéo : chercher, noter, attendre, envoyer |
| `lib/nameSearch.js`, `identity.js` | contacts par nom ; numéro et `@lid` |
| `tests/banc.js`, `faux-whatsapp.js`, `lancer.js` | faux bot ; faux WhatsApp ; lanceur (`TOUCHES` : fichier → tests) |

- **Ajouter une phrase** : une ligne dans `data-langage/<commande>.txt`. Nouveau sens : règle dans `lib/langage<Fonction>.js`, puis `commands/langage.js`.
- **Jamais proposé sans raison** : publier, envoyer, supprimer, bloquer, régler demandent un verbe clair ; `tests/horssujet.test.js` le vérifie à chaque lot.
- **Fonction prévue, pas construite** : `lib/langageBientot.js` ; retirer sa ligne le jour où elle existe.
- **Ajouter une commande** : `commands/x.js` (`module.exports.commands` et `help`), `data-langage/x.txt` (60 façons au moins ; un nom s'écrit `{nom}`), sa ligne dans `lib/menu.js` (vérifiée par `tests/menu.test.js`), `COMMANDES.md`.
- **Ajouter un réglage** : son propre `x.json` (`account.dataPath`), son nom dans `NAMES` de `lib/alerts.js`, son essai dans `SETTINGS` et `FEATURES` de `tests/reglages.test.js`.
