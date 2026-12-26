# Commandes du bot

État au 26/12/2026, après le ménage. **133 commandes**, plus 42 raccourcis (liste à la fin). Avant : 165.

| État | Nombre |
|---|---|
| ✅ Marche | 126 |
| 🕓 Cachée, « Bientôt disponible » | 7 |
| 🗑️ Supprimée | 32 |

Comment c’est testé : le vrai code du bot, avec un faux WhatsApp. Internet était ouvert pour les commandes marquées 🌐, et le contenu reçu a été contrôlé. **Rien n’a été essayé sur un vrai téléphone.** Un service gratuit peut tomber ou revenir à tout moment.

« Marche » peut avoir un défaut : il est écrit dans la raison.

## ✅ Marchent (126)

🌐 = dépend d’un service en ligne. 🔧 = réparée ou refaite pendant ce ménage (43).

| Thème | Commande | Raison |
|---|---|---|
| Musique et vidéos | `.play` | 🌐 Audio reçu 4 fois sur 5. Une fois, YouTube a refusé, puis accepté au nouvel essai. |
| Musique et vidéos | `.video` | 🌐 Vidéo reçue. |
| Musique et vidéos | `.tiktok` | 🌐 Vidéo reçue, par lien et par nom de chaîne. |
| Musique et vidéos | `.instagram` | 🌐 2 vidéos reçues sur 3 liens. Le troisième demande d’être connecté à Instagram, et le bot le dit. |
| Musique et vidéos | `.facebook` | 🌐 🔧 Passe par yt-dlp. 2 vidéos reçues ; un lien mort est expliqué. |
| Outils | `.imagine` | 🌐 🔧 Garde tout le texte, sans clé. Limite du service gratuit : environ une image toutes les 45 s pour tout le bot, 3 personnes en attente au plus. |
| Outils | `.translate` | 🌐 🔧 Trois services l’un après l’autre. Si aucun ne répond, le bot le dit et n’envoie jamais l’erreur comme traduction. Vers le français par défaut. |
| Outils | `.weather` | 🌐 🔧 Open-Meteo, sans clé, en français. Essayé avec Lomé et Paris. |
| Outils | `.tts` | 🌐 🔧 Voix française par défaut. `.tts /en Hello` pour une autre langue. |
| Outils | `.git` | 🌐 Fiche du dépôt reçue. |
| Outils | `.menu` `.bot` `.ping` `.owner` `.blur` | Répond bien. |
| Effets de texte | `.metallic` `.ice` `.snow` `.impressive` `.matrix` `.light` `.neon` `.devil` `.purple` `.thunder` `.leaves` `.1917` `.arena` `.hacker` `.sand` `.blackpink` `.glitch` `.fire` | 🌐 Les 18 images reçues, en 7 à 15 secondes. |
| Montages sur une photo | `.heart` `.circle` `.lgbt` `.comrade` `.glass` `.jail` `.passed` `.triggered` `.wasted` `.simp` `.namecard` `.tweet` `.ytcomment` | 🔧 Fabriqués sur place, sans service en ligne. Sans photo de profil : image neutre. Marche aussi en réponse à une image. |
| Montages sur une photo | `.oogway` `.oogway2` `.tonikawa` `.stupid` | 🌐 🔧 Seul le décor vient d’un service en ligne ; la photo est collée sur place. |
| Montages sur une photo | `.character` | 🔧 Répond bien. Sans photo de profil : image neutre. |
| Anime | `.nom` `.poke` `.cry` `.kiss` `.pat` `.hug` `.wink` `.facepalm` | 🌐 Sticker animé reçu. |
| Anime | `.animuquote` | 🌐 Citation reçue (en anglais). |
| Jeux et textes | `.truth` `.dare` `.joke` `.quote` `.fact` `.8ball` `.compliment` | 🔧 En français, sans Internet : au moins 50 textes chacune, sans répétition avant la fin de la liste. |
| Jeux et textes | `.trivia` `.answer` | 🔧 58 questions en français, sans Internet. Réponse par numéro ou par mot. La question en cours survit à un redémarrage. |
| Jeux et textes | `.meme` | 🌐 🔧 Mèmes en français, sans clé. Ceux signalés « sensibles » sont écartés, mais l’humour noir peut passer. |
| Jeux et textes | `.ttt` | 🔧 Partie à deux jouée. Survit à un redémarrage ; effacée après un jour sans coup. |
| Jeux et textes | `.hangman` `.guess` | 🔧 Partie jouée. Survit à un redémarrage. |
| Jeux et textes | `.insult` `.ship` | Répond bien (`.insult` est encore en anglais). |
| Jeux et textes | `.move` `.surrender` | Marchent. Doublons gardés : au morpion, un chiffre seul ou « surrender » sans point suffit. |
| Stickers | `.attp` `.sticker` `.crop` `.take` `.simage` | Sticker ou image valide. |
| Stickers | `.igs` `.igsc` | 🌐 🔧 Passent par yt-dlp. Photo, vidéo, reel et album essayés : stickers de 63 à 495 Ko. |
| Groupes | `.welcome` `.goodbye` | 🌐 Image et message reçus à l’arrivée et au départ d’un membre. |
| Groupes | `.groupinfo` `.staff` | 🔧 Répond bien. Groupe sans photo : image neutre. |
| Groupes | `.warnings` | 🔧 Affiche le vrai nombre d’avertissements. |
| Groupes | `.antilink` `.antitag` `.antibadword` `.ban` `.unban` `.kick` `.promote` `.demote` `.warn` `.mute` `.unmute` `.resetlink` `.delete` `.setgname` `.setgdesc` `.setgpp` `.tag` `.tagall` `.hidetag` `.tagnotadmin` `.topmembers` `.jid` | Répond bien. Essayé avec un faux WhatsApp. |
| Réglages | `.anticall` | 🔧 Refuse les appels, sans bloquer ni écrire à la personne. Te prévient en privé. Exceptions par contact. Essayé avec un faux WhatsApp : à vérifier avec un vrai appel. |
| Réglages | `.mention` | 🔧 Répond quand on te mentionne dans un groupe, une fois par personne et par heure. Coupée au départ. |
| Réglages | `.mode` `.settings` `.setmention` `.setpp` | Répond bien. Essayé avec un faux WhatsApp. |
| Messages, statuts et comptes | `.sup` `.statutsup` `.statutsave` `.repost` `.credit` `.vv` | Répond bien, et déjà couvert par les anciens tests (faux WhatsApp). |
| Messages, statuts et comptes | `.pair` `.unpair` | Ici, seul le mode d’emploi a été essayé. Le reste est couvert par les anciens tests (faux WhatsApp). |
| Messages, statuts et comptes | `.cleartmp` | Vide bien les fichiers temporaires. |

## 🕓 Cachées (7)

Absentes du menu. Elles répondent « 🕓 Bientôt disponible. ». Pour en rouvrir une : réparer la commande, puis enlever `soon: true` dans son fichier.

| Commande | Raison | Ce qu’il faut |
|---|---|---|
| `.lyrics` | Le site de paroles coupe la connexion. | Autre site de paroles |
| `.ss` | Service en panne (erreur 503). | Autre service |
| `.removebg` | Service en panne (erreur 503). | Autre service |
| `.remini` | Le service ne sait plus traiter l’image. La clé de l’ancien auteur est retirée. | Autre service, ou une clé à toi (`REMINI_API_KEY` dans `.env`) |
| `.url` | Les hébergeurs sont fermés ou injoignables. | Autre hébergeur |
| `.tg` | Le robot Telegram de l’ancien auteur était refusé ; son jeton est retiré. | Ton propre robot, créé avec @BotFather (`TELEGRAM_BOT_TOKEN` dans `.env`) |
| `.news` | Titres américains, en anglais, avec la clé de l’ancien auteur. | Source en français, ou une clé à toi (`NEWS_API_KEY` dans `.env`) |

## 🗑️ Supprimées (32)

Le code d’avant reste dans git, à l’étiquette `avant-menage-commandes`.

| Commande | Raccourcis retirés | Raison |
|---|---|---|
| `.gpt` | `.gemini` | Le site d’IA répondait « vide ». |
| `.chatbot` | – | Même site vide. |
| `.spotify` | – | Service en panne. `.play` fait ce travail. |
| `.sora` | – | Service en panne. |
| `.emojimix` | `.emix` | Google a fermé ce service. |
| `.roseday` | – | Clé partagée épuisée. |
| `.pies` `.china` `.indonesia` `.japan` `.korea` `.india` `.malaysia` `.thailand` | – | Le site n’existe plus. |
| `.loli` | – | N’a jamais marché. |
| `.simpcard` | – | Double de `.simp`. |
| `.its-so-stupid` | – | Double de `.stupid`. |
| `.face-palm` | – | Double de `.facepalm`. |
| `.animu` | – | Double de `.hug`, `.poke`… |
| `.clear` | – | Ne vidait rien, malgré son nom. |
| `.alive` | – | Faisait moins que `.ping`. |
| `.flirt` `.shayari` `.goodnight` | `.shayri` `.lovenight` `.gn` | Répondaient en hindi. |
| `.horny` `.lolice` `.gay` | – | À ta demande. |
| `.autostatus` | – | Marquait les statuts comme vus et y réagissait : visible par les autres. |
| `.areact` | `.autoreact` `.autoreaction` | Réagissait à chaque commande. |
| `.autoread` | – | Marquait les messages comme lus. |
| `.autotyping` | – | Affichait « écrit… ». |
| `.pmblocker` | – | Bloquait toute personne qui t’écrivait en privé, même un contact. |

## Raccourcis (42)

Un raccourci est un autre nom pour la même commande. Il n’est pas compté plus haut.

| Commande | Raccourcis |
|---|---|
| `.delete` | `.del` |
| `.facebook` | `.fb` |
| `.git` | `.github` `.sc` `.script` `.repo` |
| `.groupinfo` | `.infogp` `.infogrupo` |
| `.menu` | `.help` |
| `.bot` | `.list` |
| `.imagine` | `.flux` `.dalle` |
| `.instagram` | `.insta` `.ig` |
| `.remini` | `.enhance` `.upscale` |
| `.removebg` | `.rmbg` `.nobg` |
| `.resetlink` | `.revoke` `.anularlink` |
| `.play` | `.mp3` `.ytmp3` `.song` `.music` |
| `.ss` | `.ssweb` `.screenshot` |
| `.staff` | `.admins` `.listadmin` |
| `.sticker` | `.s` |
| `.tg` | `.stickertelegram` `.tgsticker` `.telesticker` |
| `.stupid` | `.itssostupid` `.iss` |
| `.take` | `.steal` |
| `.ttt` | `.tictactoe` |
| `.tiktok` | `.tt` |
| `.translate` | `.trt` |
| `.url` | `.tourl` |
| `.video` | `.ytmp4` |
| `.wasted` | `.waste` |
| `.sup` | `.antidelete` |

## Rien d’automatique n’est visible

Le bot ne marque rien comme vu ou lu, n’affiche ni « écrit… » ni « en ligne », et ne réagit à rien tout seul. Seule exception : une réaction 🔄 sur la commande tapée, pour `.facebook`, `.instagram`, `.tiktok`, `.igs` et `.igsc`. Test : `node tests/discret.test.js`.

## Ajouter des textes

Les listes de `.truth`, `.dare`, `.joke`, `.quote`, `.fact`, `.trivia`, `.8ball` et `.compliment` sont dans `lib/textes/`. Une ligne de plus suffit.

## Fichiers sans commande

`commands/gif.js` et `commands/sticker-alt.js` ne déclarent aucune commande : personne ne peut s’en servir.
