# Commandes du bot

État au 26/12/2026. **165 commandes réelles**, plus 49 raccourcis (liste à la fin). Rien n’a été supprimé.

| État | Nombre |
|---|---|
| ✅ Marche | 127 |
| ❌ Cassée | 26 |
| 👥 En double | 7 |
| 🗑️ Inutile | 5 |

Comment c’est testé : le vrai code du bot, avec un faux WhatsApp. Internet était ouvert pour les commandes marquées 🌐, et le contenu reçu a été contrôlé. Rien n’a été essayé sur un vrai téléphone. Un service gratuit peut tomber ou revenir à tout moment.

Une commande n’est comptée qu’une fois. « Marche » peut avoir un défaut : il est écrit dans la raison.

## ❌ Cassées (26)

| Commande | Raison | Piste |
|---|---|---|
| `.chatbot` | Le site d’IA `zellapi.autos` répond « vide ». Le bot dit seulement qu’il a « du mal à répondre ». | Autre IA, avec une clé à toi |
| `.gpt` | Même site vide. Le raccourci `.gemini` essaie plusieurs autres sites : tous morts, bloqués ou vides. | Autre IA, avec une clé à toi |
| `.translate` | Google bloque ce PC (trop de demandes), 6 essais sur 6. Peut revenir seul. Le site de secours renvoie une erreur en anglais, et le bot l’envoie comme si c’était la traduction. | Corriger le secours |
| `.facebook` | Le site `api.hanggts.xyz` n’existe plus. Les liens `fb.watch` sont aussi refusés. | Passer par yt-dlp, déjà installé : il lit les 2 vidéos essayées |
| `.url` | Les hébergeurs sont fermés ou injoignables (`telegra.ph`, `uguu.se`). | Autre hébergeur |
| `.remini` | Le service ne sait plus traiter l’image, même avec un lien direct. | Autre service |
| `.removebg` | Service en panne (erreur 503, 3 essais). Le message d’erreur est lui-même cassé : « chatId is not defined ». | Autre service |
| `.ss` | Même service en panne (erreur 503, 3 essais). | Autre service |
| `.lyrics` | Le site `lyricsapi.fly.dev` coupe la connexion (2 essais). | Autre site de paroles |
| `.spotify` | Le service répond par une erreur (3 essais). | `.play` fait déjà ce travail |
| `.sora` | Le service répond par une erreur (2 essais). | Aucune piste gratuite sûre |
| `.emojimix` | Google a fermé ce service (Tenor) pour de bon. | Aucune piste simple |
| `.tg` | Le robot Telegram de l’ancien auteur est refusé (erreur 401). | Mettre ton propre robot Telegram |
| `.igs` `.igsc` | Reel : rien n’arrive et le bot ne dit rien. Vidéo : sticker de 3 à 7 Mo, bien trop lourd pour WhatsApp (environ 500 Ko). Photo : pas essayée. | Passer par yt-dlp et réduire |
| `.warnings` | Affiche toujours 0, même après un `.warn` (audit, n° 14). | Lire le bon compteur |
| `.roseday` | Clé gratuite partagée épuisée (4 essais). Peut revenir demain. | À supprimer, à mon avis |
| `.pies` `.china` `.indonesia` `.japan` `.korea` `.india` `.malaysia` `.thailand` | Le site `api.shizo.top` n’existe plus. Les 7 pays doublent aussi `.pies`. | À supprimer, à mon avis |
| `.loli` | Le service n’a pas ce thème : la commande répond toujours « non pris en charge ». | À supprimer, à mon avis |

## 👥 En double (7)

| Commande | Double de | Raison |
|---|---|---|
| `.simpcard` | simp | Même image. `.simp` marche aussi sans photo de profil. |
| `.its-so-stupid` | stupid | Même image, avec le texte aussi. |
| `.face-palm` | facepalm | Exactement la même commande. |
| `.animu` | nom, poke, hug… | Fait la même chose avec le thème en plus : `.animu hug` = `.hug`. |
| `.hidetag` | tag | Même envoi. Seule différence : `.hidetag` ne notifie pas les admins, alors que le menu dit « tout le monde ». |
| `.move` | un chiffre seul | Au morpion, écrire `5` suffit. Sans partie en cours, `.move` ne répond rien. |
| `.surrender` | surrender (sans point) | Au morpion, le mot seul suffit. Sans partie en cours, ne répond rien. |

## 🗑️ Inutiles, à mon avis (5)

| Commande | Raison |
|---|---|
| `.clear` | Envoie un message puis le supprime. Ne vide rien, malgré son nom. |
| `.alive` | Fait moins que `.ping`, et affiche toujours « Public », même en mode privé. |
| `.flirt` | Marche, mais répond en hindi (4 essais sur 4). |
| `.shayari` | Marche, mais répond en hindi (4 essais sur 4). |
| `.goodnight` | Marche, mais répond presque toujours en hindi (3 essais sur 4). |

## ✅ Marchent (127)

🌐 = dépend d’un service en ligne.

| Thème | Commande | Raison |
|---|---|---|
| Musique et vidéos | `.play` | 🌐 Audio reçu 4 fois sur 5. Une fois, YouTube a refusé, puis accepté au nouvel essai. |
| Musique et vidéos | `.video` | 🌐 Vidéo reçue. |
| Musique et vidéos | `.tiktok` | 🌐 Vidéo reçue, par lien et par nom de chaîne. |
| Musique et vidéos | `.instagram` | 🌐 2 vidéos reçues sur 3 liens. Le troisième demande d’être connecté à Instagram, et le bot le dit. |
| Outils | `.imagine` | 🌐 Image reçue 3 fois sur 4 (une erreur du service). Défaut : les raccourcis `.flux` et `.dalle` mangent le début du texte (« red apple » devient « ed apple »). |
| Outils | `.tts` | 🌐 Audio reçu. La voix est anglaise, même pour un texte français. |
| Outils | `.weather` | 🌐 Météo de Lomé reçue. Utilise la clé de l’ancien auteur : elle peut être coupée. |
| Outils | `.news` | 🌐 Titres reçus (américains, en anglais). Utilise la clé de l’ancien auteur. |
| Outils | `.git` | 🌐 Fiche du dépôt reçue. |
| Outils | `.menu` `.bot` `.ping` `.owner` `.blur` | Répond bien. |
| Effets de texte | `.metallic` `.ice` `.snow` `.impressive` `.matrix` `.light` `.neon` `.devil` `.purple` `.thunder` `.leaves` `.1917` `.arena` `.hacker` `.sand` `.blackpink` `.glitch` `.fire` | 🌐 Les 18 images reçues, en 7 à 15 secondes. |
| Montages sur une photo | `.heart` `.horny` `.circle` `.lgbt` `.lolice` `.tonikawa` `.namecard` `.oogway` `.oogway2` `.tweet` `.ytcomment` `.comrade` `.gay` `.glass` `.jail` `.passed` `.triggered` | 🌐 Marche avec la photo de profil. Échoue si la personne n’a pas de photo visible, ou si tu réponds à une image (l’hébergeur `qu.ax` ne donne plus de lien direct). |
| Montages sur une photo | `.wasted` | 🌐 Image reçue. Échoue si la personne n’a pas de photo de profil visible. |
| Montages sur une photo | `.simp` | 🌐 Image reçue. En réponse à un message, prend une image neutre au lieu de la photo de la personne. |
| Montages sur une photo | `.stupid` | 🌐 Image reçue avec une mention. Échoue en réponse à un message. |
| Montages sur une photo | `.character` | 🌐 Répond bien. Sans photo de profil visible, envoie une image « supprimée ». |
| Anime | `.nom` `.poke` `.cry` `.kiss` `.pat` `.hug` `.wink` `.facepalm` | 🌐 Sticker animé reçu. |
| Anime | `.animuquote` | 🌐 Citation reçue (en anglais). |
| Jeux | `.dare` `.truth` `.quote` `.fact` `.joke` | 🌐 Texte reçu (en anglais). |
| Jeux | `.meme` | 🌐 Image reçue. |
| Jeux | `.trivia` | 🌐 Question reçue (en anglais). |
| Jeux | `.answer` | Corrige la réponse de `.trivia`. |
| Jeux | `.ttt` | Partie à deux jouée. Perdue si le bot redémarre (audit, n° 16). |
| Jeux | `.hangman` `.guess` | Partie jouée. Perdue si le bot redémarre (audit, n° 16). |
| Jeux | `.8ball` `.compliment` `.insult` `.ship` | Répond bien (en anglais). |
| Stickers | `.attp` `.sticker` `.crop` `.take` `.simage` | Sticker ou image valide. |
| Groupes | `.welcome` `.goodbye` | 🌐 Image et message reçus à l’arrivée et au départ d’un membre. |
| Groupes | `.groupinfo` `.staff` | 🌐 Répond bien. Si le groupe n’a pas de photo visible, envoie une image « supprimée ». |
| Groupes | `.antilink` `.antitag` `.antibadword` `.ban` `.unban` `.kick` `.promote` `.demote` `.warn` `.mute` `.unmute` `.resetlink` `.delete` `.setgname` `.setgdesc` `.setgpp` `.tag` `.tagall` `.tagnotadmin` `.topmembers` `.jid` | Répond bien. Essayé avec un faux WhatsApp. |
| Réglages | `.autostatus` | Marche. Défaut : `.autostatus react` ne fait rien si `.autostatus` est coupé, sans le dire (audit, n° 12). |
| Réglages | `.mode` `.settings` `.areact` `.autoread` `.autotyping` `.anticall` `.pmblocker` `.mention` `.setmention` `.setpp` | Répond bien. Essayé avec un faux WhatsApp. |
| Messages, statuts et comptes | `.sup` `.statutsup` `.statutsave` `.repost` `.credit` `.vv` | Répond bien, et déjà couvert par les anciens tests (faux WhatsApp). |
| Messages, statuts et comptes | `.pair` `.unpair` | Ici, seul le mode d’emploi a été essayé. Le reste est couvert par les anciens tests (faux WhatsApp). |
| Messages, statuts et comptes | `.cleartmp` | Vide bien les fichiers temporaires. |

## Raccourcis (49)

Un raccourci est un autre nom pour la même commande. Il n’est pas compté plus haut.

| Commande | Raccourcis |
|---|---|
| `.gpt` | `.gemini` |
| `.areact` | `.autoreact` `.autoreaction` |
| `.delete` | `.del` |
| `.emojimix` | `.emix` |
| `.facebook` | `.fb` |
| `.git` | `.github` `.sc` `.script` `.repo` |
| `.goodnight` | `.lovenight` `.gn` |
| `.groupinfo` | `.infogp` `.infogrupo` |
| `.menu` | `.help` |
| `.bot` | `.list` |
| `.imagine` | `.flux` `.dalle` |
| `.instagram` | `.insta` `.ig` |
| `.remini` | `.enhance` `.upscale` |
| `.removebg` | `.rmbg` `.nobg` |
| `.resetlink` | `.revoke` `.anularlink` |
| `.shayari` | `.shayri` |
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

## Fichiers sans commande

`commands/gif.js` et `commands/sticker-alt.js` ne déclarent aucune commande : personne ne peut s’en servir.
