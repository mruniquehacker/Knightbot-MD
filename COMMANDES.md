# Commandes du bot

État au 27/12/2026, avec les statuts pour certaines personnes. **65 commandes ouvertes**, 7 cachées (« Bientôt disponible »).

Seul le propriétaire du numéro relié lance des commandes. Chaque commande a au moins une phrase « .bot … ». « bot », « Bot » ou « bot, » marchent aussi sans le point, si c’est le tout premier mot et que la suite est clairement une demande ; sinon le bot ne dit rien.

**Comment c’est vérifié.** Chaque phrase du tableau est comprise par le bot : c’est testé à chaque fois (`node tests/phrases.test.js`). Quand elle lance une commande, la phrase et la commande courte envoient exactement la même chose. Ces tests utilisent un faux WhatsApp, sans Internet : ils ne disent pas si un service en ligne (🌐) répond aujourd’hui. **Rien n’a été essayé sur un vrai téléphone depuis ces corrections.**

**Ces phrases sont des modèles, pas des formules.** Dites autrement, le bot cherche la commande la plus proche : il la lance s’il est sûr, sinon il propose jusqu’à 3 choix. Pour publier, supprimer ou bloquer, il propose toujours.

## Commande, phrase, résultat

### Musique

| Commande | Phrase | Résultat |
|---|---|---|
| `.play` 🌐 | .bot joue Cœur de pirate<br>.bot télécharge la chanson Calm Down | Cherche une chanson, même mal écrite, et l’envoie en audio, jusqu’à 1 h 30. La vraie version d’abord ; un remix ou un live si tu le demandes, ou s’il n’y a rien d’autre. ⏳ : elle attend son tour. Pas la bonne ? Réponds-lui « pas le bon », « non » ou « autre » : la suivante la remplace. |

### Vidéos

| Commande | Phrase | Résultat |
|---|---|---|
| `.facebook` 🌐 | .bot télécharge https://www.facebook.com/… | Télécharge une vidéo Facebook. |
| `.instagram` 🌐 | .bot télécharge https://www.instagram.com/reel/… | Télécharge une photo, une vidéo ou un reel Instagram. |
| `.tiktok` 🌐 | .bot cherche tiakola speed sur tiktok<br>.bot télécharge https://vm.tiktok.com/… | Télécharge une vidéo TikTok, par lien ou par mots. Pas la bonne ? Réponds-lui « pas le bon » : la suivante la remplace. |
| `.video` 🌐 | .bot joue la vidéo La nocturne de Tiakola<br>.bot envoie-moi le clip de Cœur de pirate | Cherche une vidéo YouTube, même mal écrite, et l’envoie : 720p au plus, jusqu’à 1 h 30, en qualité plus basse si elle est lourde. ⏳ : elle attend son tour. Pas la bonne ? Réponds-lui « pas le bon », « non » ou « autre » : la suivante la remplace. |

### Stickers

| Commande | Phrase | Résultat |
|---|---|---|
| `.attp` | .bot fais un sticker avec le texte Bonjour | Sticker animé avec ton texte qui clignote. |
| `.igs` 🌐 | .bot fais un sticker avec https://www.instagram.com/p/… | Fait un sticker à partir d’une publication Instagram. |
| `.igsc` 🌐 | .bot fais un sticker carré avec https://www.instagram.com/p/… | Pareil, recadré en carré. |
| `.simage` | .bot transforme ce sticker en image | Transforme un sticker en image. |
| `.sticker` | .bot fais un sticker<br>.bot transforme cette vidéo en sticker<br>.bot fais un sticker avec ce son<br>.bot fais un sticker sans son | Transforme une photo ou une vidéo en sticker. Une vidéo garde son son. |
| `.crop` | .bot fais un sticker carré<br>.bot fais un sticker carré sans son | Fait un sticker recadré en carré. Une vidéo garde son son. |
| `.take` | .bot mets ce sticker à mon nom<br>.bot mets ce sticker au nom de Kofi<br>.bot enlève le son de ce sticker | Reprend un sticker sous ton propre nom de pack. Son son est gardé. |

### Statuts

| Commande | Phrase | Résultat |
|---|---|---|
| `.statutsup` | .bot active les statuts supprimés<br>.bot récupère les statuts supprimés de Godwin<br>.bot désactive les statuts supprimés de Godwin | Quand un statut (ou un statut de groupe) est supprimé, tu le reçois. |
| `.statutsave` | .bot enregistre les statuts de Godwin<br>.bot enregistre les statuts de tout le monde sauf Paul<br>.bot envoie-moi le dernier statut de Godwin<br>.bot n'enregistre plus les statuts de Godwin | Enregistre chaque statut dès sa publication dans ta discussion avec toi-même. Coupé au départ. |
| `.credit` | .bot active la mention quand on reposte mes statuts<br>.bot désactive la mention quand on reposte mes statuts | Ajoute « 🔁 repris chez &lt;ton nom> » quand un autre utilisateur du bot republie un de tes statuts. Coupé au départ. |
| `.repost` | .bot republie ce statut<br>.bot republie le dernier statut de Godwin<br>.bot republie les 2 derniers statuts de Godwin<br>.bot supprime le dernier repost | Republie sur ton statut un statut enregistré par le bot (moins de 24 h). |
| `.signature` | .bot ma signature est mawulabs<br>.bot publie ça en statut avec ma signature<br>.bot signe tous mes statuts<br>.bot arrête de signer mes statuts<br>.bot mets ma signature sur l’image<br>.bot publie ça en statut avec ma signature sur l’image | Met « 🔁 &lt;ta signature> » tout en bas de tes statuts, pour rester quand quelqu’un les reposte. Coupé au départ. |
| Envoyer mon statut à quelqu'un (phrase seulement) | .bot envoie mon dernier statut à Josias<br>.bot envoie mes 3 derniers statuts à Josias et Awa<br>.bot envoie tous mes statuts d'aujourd'hui à Kevin<br>.bot envoie ça à Josias | Envoie TES statuts des dernières 24 heures en privé, avec leur légende. « de Josias » : le statut de Josias. « à Josias » : c'est Josias qui le reçoit. |
| Statut pour certaines personnes (phrase seulement) | .bot publie ça en statut seulement pour Awa et Paul<br>.bot publie ça pour tout le monde sauf ma famille<br>.bot crée la liste famille avec maman, Kofi et Esi<br>.bot ajoute Paul à la liste famille<br>.bot mes listes | Un statut que seules les personnes choisies peuvent voir. Le bot montre qui le verra et attend « oui ». Un nom introuvable : rien ne part. |
| Statut verrouillé (phrase seulement) | .bot publie ça en statut verrouillé, code 🔥<br>.bot publie ça en statut verrouillé, code 🔥, seulement pour les 10 premiers<br>.bot combien de places il reste ?<br>.bot arrête le statut verrouillé | Une image floue et « Réponds 🔥 pour voir la suite ». Le vrai contenu part en privé, une seule fois, à qui répond 🔥 à ce statut. À la fin : combien l’ont débloqué, et qui a été le premier. |
| Mes fans (phrase seulement) | .bot qui regarde le plus mes statuts ?<br>.bot qui regarde mes statuts en premier ?<br>.bot qui ne regarde plus mes statuts ?<br>.bot qui a vu mon dernier statut ?<br>.bot est-ce que Awa regarde mes statuts ? | Le classement sur 30 jours, d’après les vues envoyées par WhatsApp. Le bot dit quels statuts ne sont pas comptés. |
| Mon coffre (phrase seulement) | En réponse à un statut ou un message : .bot garde ça dans mon coffre sous le nom recettes<br>.bot ouvre mon coffre<br>.bot sors recettes<br>.bot supprime recettes de mon coffre<br>.bot vide mon coffre | Garde pour toujours, dans ma discussion seulement. 200 Mo par utilisateur (`COFFRE_MAX_MB` dans `.env`). Effacer attend un « oui ». |
| Statut programmé (phrase seulement) | .bot publie ça en statut demain à 7h<br>.bot publie ça samedi à 18h30 seulement pour Awa et Paul<br>.bot mes statuts programmés<br>.bot annule le statut programmé<br>.bot publie-le maintenant | Heure GMT+0. Le bot montre qui le verra et attend « oui ». Bot éteint à l’heure prévue : il demande avant de publier en retard. |
| Question en statut (phrase seulement) | .bot demande en statut : c’est quoi mon meilleur défaut ?<br>.bot les réponses à ma question<br>.bot fais-en une image | Pose la question après ton « oui », puis rassemble les réponses en un seul message, dans ma discussion seulement. L’image ne montre aucun nom et n’est pas publiée. |
| Mon bilan (phrase seulement) | .bot fais mon bilan 2026<br>.bot fais mon bilan en noir<br>.bot fais mon bilan sans les noms<br>.bot fais mon bilan du mois | Une image 1080 × 1920, dans ma discussion seulement : messages, top 5 avec noms et photos, vocaux, heure, emoji, groupe le plus vivant. La date affichée est celle du plus ancien message compté. Jamais comptés : les messages du bot, les commandes, les réactions, les doublons. |
| Mon Wrapped (phrase seulement) | .bot fais mon wrapped<br>.bot mon wrapped de la semaine<br>.bot mes 10 contacts<br>.bot mes 10 groupes | Jusqu’à 8 images de styles différents, dans ma discussion seulement : total, 10 contacts, 10 groupes (là où j’écris le plus), rythme, émotions, mes gens, statuts, carte de joueur. Par année, mois ou semaine ; « en noir », « sans les noms ». Une image sans données n’est pas envoyée. |
| Le bilan de mes statuts (phrase seulement) | .bot fais le bilan de mes statuts<br>.bot le bilan de mes statuts de la semaine | Une image : vues, plus grands fans, statut star, meilleure heure, vue la plus rapide. Sur 30 jours au plus, d’après les vues que WhatsApp envoie. |
| Ma carte de joueur (phrase seulement) | .bot fais ma carte<br>.bot fais ma carte de la semaine<br>.bot fais ma carte 2026<br>.bot fais ma carte en noir<br>.bot fais ma carte sans mon nom | Une image dans ma discussion seulement : une note de 60 à 99, six statistiques avec leur vrai chiffre, un titre, bronze, argent, or ou légende, mes vues de statuts, mon numéro 1, mon record. D’après mes 30 derniers jours, ou la période demandée ; il faut 10 messages au moins. L’écart avec la semaine d’avant (ou les 30 jours d’avant) s’affiche quand elle est entièrement comptée. |
| Mon amitié avec quelqu’un (phrase seulement) | .bot analyse mon amitié avec Awa<br>.bot analyse mon amitié avec Awa sans les noms<br>.bot qui fait le plus d’efforts entre Awa et moi ? | Une image dans ma discussion seulement : messages de chacun, discussions lancées, temps de réponse, vocaux, rires, plus longue suite. Des chiffres, pas de conclusion ; noms et photos affichés, sauf « sans les noms ». |
| Mes flammes (phrase seulement) | .bot mes flammes<br>.bot ma flamme avec Awa<br>.bot active les flammes<br>.bot active les flammes avec Awa<br>.bot coupe les flammes | Une image dans ma discussion : les jours de suite où vous vous êtes écrit tous les deux (3 au moins). Rappel vers 20 h GMT si une flamme va s’éteindre : coupé au départ, dans ma discussion seulement. Le bot n’écrit pas à ma place. |
| Mes proches (phrase seulement) | .bot qui ne m’écrit plus ?<br>.bot mon premier message du matin ?<br>.bot à qui je parle le plus tard ?<br>.bot qui réagit le plus à mes messages ?<br>.bot qui me fait le plus rire ? | Une réponse courte avec de vrais chiffres, dans ma discussion seulement. « Ne m’écrit plus » : écrivait régulièrement, et rien depuis 14 jours. Le bot n’écrit à personne. |

### Messages supprimés

| Commande | Phrase | Résultat |
|---|---|---|
| `.sup` | .bot active les messages supprimés<br>.bot récupère les messages supprimés de Awa<br>.bot désactive les messages supprimés ici | Quand quelqu’un supprime un message, tu le reçois dans ta discussion avec toi-même. |

### Mémoire

| Commande | Phrase | Résultat |
|---|---|---|
| Messages supprimés : la liste (phrase seulement) | .bot montre-moi tout ce que Awa a supprimé cette semaine<br>.bot montre-moi les messages supprimés ici | Une liste datée, dans ta discussion avec toi-même. |
| Messages modifiés (phrase seulement) | .bot montre-moi les messages modifiés de Awa<br>.bot coupe les messages modifiés ici<br>.bot active les messages modifiés | Quand quelqu'un modifie un message, tu reçois AVANT et APRÈS. Activé au départ, à part des messages supprimés. |
| Retrouver un message (phrase seulement) | .bot qu'est-ce que Awa m'a dit sur le loyer ?<br>.bot retrouve le lien que Awa a envoyé hier<br>.bot cherche le loyer dans ce groupe | Cherche dans tes discussions gardées par le bot, même avec des fautes ou sans accents. |
| Détecteur de mytho (phrase seulement) | .bot détecteur de mytho sur Awa : samedi | Tout ce que la personne a dit sur un sujet, dans l'ordre des dates, modifié et supprimé compris. À toi de juger. |
| Mes données (phrase seulement) | .bot qu'est-ce que tu gardes sur moi ?<br>.bot garde mes messages 7 jours<br>.bot efface toutes mes données | Le texte de tes discussions est gardé 30 jours au départ. |
| Phrases ratées (phrase seulement) | .bot phrases ratées<br>.bot oublie mes choix | Les phrases que je n'ai pas comprises, gardées 30 jours sans les noms. « Oublie mes choix » : j'oublie tes réponses à « Tu voulais dire ». |

### Rien ne t'échappe

| Commande | Phrase | Résultat |
|---|---|---|
| Rapport du matin (phrase seulement) | .bot qu'est-ce que j'ai raté cette nuit ?<br>.bot envoie-moi un rapport tous les matins à 7h<br>.bot arrête le rapport du matin | Un seul message : supprimés, modifiés, vues uniques, messages pour toi dans les groupes, départs, statuts des proches. Coupé au départ. |
| Radar (phrase seulement) | .bot préviens-moi si quelqu'un dit mon nom<br>.bot préviens-moi si quelqu'un dit mawulabs<br>.bot préviens-moi dès que Awa publie un statut<br>.bot arrête de me prévenir pour mawulabs<br>.bot mes alertes | Une alerte dans ta discussion, même si le groupe est en sourdine. Mots entiers, une seule alerte par message. Vide au départ. |
| Vu sans réponse (phrase seulement) | .bot qui a lu mon message sans répondre ?<br>.bot qui a lu mon message dans le groupe Famille ? | Ceux qui ont lu ton message et n'ont rien écrit depuis. Réponds à ton message, sinon le bot prend ton dernier. Ceux qui ont coupé leurs confirmations de lecture n'apparaissent pas. |
| Sorties discrètes (phrase seulement) | .bot qui a quitté le groupe ?<br>.bot préviens-moi quand quelqu'un part<br>.bot qui est devenu admin ?<br>.bot préviens-moi de tout ce qui change dans ce groupe<br>.bot arrête de me prévenir des départs | Départs, exclusions (par qui), nouveaux admins, nom et photo changés. Chez toi seulement. Si tu n'es pas admin, WhatsApp peut cacher les départs volontaires. |
| Dès qu'il répond (phrase seulement) | .bot préviens-moi dès que Awa me répond<br>.bot arrête de me prévenir quand Awa me répond | Une seule alerte, au premier message de cette personne : en privé, ou dans un groupe si elle te répond ou te cite. Puis l'alerte s'éteint. Écris-la chez toi. |
| Promesses et dettes (phrase seulement) | .bot qui me doit quoi ?<br>.bot Jonathan me doit 5000 le 30<br>.bot rappelle-moi ce qu'on m'a promis<br>.bot Jonathan m'a remboursé | Note ce qu'on te doit et te le rappelle le jour dit. Montre aussi les « je te rends ça vendredi » qu'on t'a écrits. N'écrit jamais à la personne. |

### Vues uniques

| Commande | Phrase | Résultat |
|---|---|---|
| `.vv` | .bot récupère cette vue unique<br>.bot active les vues uniques<br>.bot désactive les vues uniques de Godwin<br>.bot désactive les vues uniques ici | Les vues uniques reçues arrivent dans ta discussion avec toi-même. En réponse à une vue unique, .vv la renvoie. |

### Groupes

| Commande | Phrase | Résultat |
|---|---|---|
| `.antibadword` | .bot bloque les gros mots<br>.bot exclus ceux qui disent des gros mots<br>.bot autorise les gros mots | Agit quand un membre écrit un gros mot. |
| `.antilink` | .bot bloque les liens<br>.bot exclus ceux qui envoient des liens<br>.bot autorise les liens | Agit quand un membre envoie un lien. |
| `.antitag` | .bot interdis de mentionner tout le monde<br>.bot désactive l'anti-mention | Agit quand un membre mentionne tout le monde. |
| `.ban` | .bot bannis Paul<br>.bot ignore Paul | Le bot ignore cette personne : plus de réponse à ses mentions, plus comptée dans .topmembers. |
| `.delete` | .bot supprime ce message<br>.bot supprime les 5 derniers messages<br>.bot supprime les 3 derniers messages de Paul | Supprime des messages récents. |
| `.demote` | .bot retire Paul des admins | Retire le rôle d’admin à une personne. |
| `.goodbye` 🌐 | .bot active le message d'au revoir<br>.bot change le message d'au revoir : Au revoir {user}<br>.bot coupe le message d'au revoir | Message quand un membre part. |
| `.groupinfo` | .bot donne les infos du groupe | Affiche les informations du groupe. |
| `.setgname` | .bot renomme le groupe Famille | Change le nom du groupe. |
| `.setgdesc` | .bot change la description du groupe : Groupe de la famille | Change la description du groupe. |
| `.setgpp` | .bot mets cette photo en photo du groupe | Change la photo du groupe. |
| `.hidetag` | .bot mentionne tout le monde discrètement : on commence | Envoie un texte qui notifie tout le monde sans afficher les mentions. |
| `.jid` | .bot donne l'identifiant de cette discussion | Affiche l’identifiant technique de la discussion. |
| `.kick` | .bot exclus Paul<br>.bot retire Paul du groupe | Retire une personne du groupe. |
| `.mute` | .bot ferme le groupe<br>.bot ferme le groupe pendant 30 minutes | Ferme le groupe : seuls les admins peuvent écrire. |
| `.promote` | .bot nomme Awa admin | Nomme une personne administratrice. |
| `.resetlink` | .bot change le lien du groupe | Annule le lien d’invitation et en crée un nouveau. |
| `.staff` | .bot qui sont les admins ? | Liste les administrateurs. |
| `.tag` | .bot dis à tout le monde que la réunion est à 18h | Envoie un message qui mentionne tout le monde. |
| `.tagall` | .bot mentionne tout le monde | Liste et mentionne tous les membres. |
| `.tagnotadmin` | .bot mentionne ceux qui ne sont pas admins | Mentionne les membres qui ne sont pas admins. |
| `.topmembers` | .bot qui parle le plus ici ? | Classement des membres les plus actifs. |
| `.unban` | .bot débannis Paul | Ne plus ignorer une personne. |
| `.unmute` | .bot rouvre le groupe | Rouvre le groupe à tout le monde. |
| `.warn` | .bot avertis Paul | Donne un avertissement. Au troisième, la personne est retirée. |
| `.warnings` | .bot combien d'avertissements a Paul ? | Affiche les avertissements d’une personne. |
| `.welcome` 🌐 | .bot active le message de bienvenue<br>.bot change le message de bienvenue : Bienvenue {user} dans {group}<br>.bot coupe le message de bienvenue | Message d’accueil des nouveaux membres. |

### Outils

| Commande | Phrase | Résultat |
|---|---|---|
| `.menu` | .bot qu'est-ce que tu sais faire ?<br>.bot montre le menu des stickers | Ouvre le menu à boutons, dans ta discussion avec toi-même. « bot statuts », « bot réglages »… ouvrent une rubrique directement ; `.menu texte` : tout en texte. |
| Me parler (phrase seulement) | .bot qu'est-ce que tu sais faire ? | Écris .bot, puis ce que tu veux. Seul, .bot ouvre le menu. |
| Nouveautés (phrase seulement) | .bot nouveautés<br>.bot coupe les nouveautés<br>.bot active les nouveautés | La dernière annonce. Chaque annonce arrive une seule fois, dans ta discussion avec toi-même ; « coupe » n’arrête que cet envoi. En haut du menu pendant 7 jours. |
| Annoncer les nouveautés 🔒 (phrase seulement, propriétaire du bot) | .bot annonce la mise à jour | L’aperçu de `NOUVEAUTES.md` et le nombre de comptes ; rien ne part sans « envoie ». Un compte par minute, entre 9 h et 20 h GMT, puis « Annonce envoyée à 12 comptes sur 14. » |
| `.imagine` 🌐 | .bot génère une image de coucher de soleil<br>.bot dessine un lion avec une couronne | Crée une image à partir d’une description. |
| `.blur` | .bot floute cette photo | Floute une photo. |
| `.owner` | .bot qui est ton propriétaire ? | Envoie le contact du propriétaire du bot. |
| `.ping` | .bot tu es là ? | Temps de réponse du bot. |
| `.translate` 🌐 | .bot traduis bonjour en anglais<br>.bot traduis ce message | Traduit un texte. |
| `.tts` 🌐 | .bot lis à voix haute : bonjour à tous<br>.bot lis ce message | Lit un texte à voix haute, en français. |
| `.weather` 🌐 | .bot météo à Lomé<br>.bot quel temps fait-il à Kara ? | Météo d’une ville. |

### Réglages

| Commande | Phrase | Résultat |
|---|---|---|
| `.anticall` | .bot refuse les appels sauf ceux de maman<br>.bot refuse les appels de Paul<br>.bot accepte de nouveau les appels | Refuse les appels et te prévient en privé. Ne bloque personne. |
| `.setmention` | .bot réponds avec ça quand on me mentionne | Choisit ce que le bot envoie quand on te mentionne. |
| `.mention` | .bot réponds quand on me mentionne<br>.bot ne réponds plus quand on me mentionne | Active ou coupe cette réponse aux mentions. Une réponse par personne et par heure. |
| `.setpp` | .bot mets cette photo en photo de profil | Change la photo de profil du compte. |
| `.settings` | .bot montre mes réglages | Affiche l’état des réglages. |

### Propriétaire du bot

| Commande | Phrase | Résultat |
|---|---|---|
| `.cleartmp` | .bot vide les fichiers temporaires | Vide les fichiers temporaires du serveur. |
| `.comptes` | .bot montre les comptes<br>.bot qui est connecté au bot | Montre qui est relié au bot : connecté, coupé, ou retiré de son téléphone. |
| `.pair` | .bot relie le numéro 22890000000<br>.bot reconnecte Awa et Paul<br>.bot reconnecte tout le monde | Relie un numéro : petit guide, puis le code seul. Un compte coupé repart sans code. |
| `.unpair` | .bot coupe le numéro 22890000000<br>.bot déconnecte Awa et Paul<br>.bot déconnecte tout le monde sauf Awa | Coupe des comptes par leur nom, leur pseudo ou leur numéro. Leur session est gardée, et ils restent coupés après un redémarrage. |
| `.restart` | .bot redémarre | Redémarre le bot avec le nouveau code, après l'avoir vérifié. S'il plante, la version d'avant revient toute seule. Le propriétaire du bot seul : pour les autres, rien ne se passe. |
| `.testenvoi` | .bot test envoi<br>.bot test envoi 22890000000 | Envoie à ton second téléphone un texte, un audio, une vidéo, un sticker et le menu. Puis te dit, dans ta discussion avec toi-même, ce qui est livré. |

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

## Raccourcis

| Commande | Raccourcis |
|---|---|
| `.delete` | `.del` |
| `.facebook` | `.fb` |
| `.restart` | `.reboot` |
| `.groupinfo` | `.infogp` `.infogrupo` |
| `.menu` | `.help` |
| `.bot` | `.list` |
| `.imagine` | `.flux` `.dalle` |
| `.instagram` | `.insta` `.ig` |
| `.resetlink` | `.revoke` `.anularlink` |
| `.play` | `.mp3` `.ytmp3` `.song` `.music` |
| `.staff` | `.admins` `.listadmin` |
| `.sticker` | `.s` |
| `.take` | `.steal` |
| `.tiktok` | `.tt` |
| `.translate` | `.trt` |
| `.video` | `.ytmp4` |
| `.sup` | `.antidelete` |

## 🗑️ Supprimées après les essais sur téléphone

Le code d’avant reste dans git, à l’étiquette `avant-corrections-telephone`.

| Groupe | Commandes |
|---|---|
| Dépôt | `.git` et `.github` `.repo` `.sc` `.script` |
| Effets de texte | `.neon`, `.1917` et les 16 autres |
| Montages | `.namecard`, `.ytcomment`, `.tweet`, `.oogway` et les autres, `.character` compris |
| Anime | `.poke`, `.cry`, `.hug` et les autres |
| Jeux | toute la rubrique, avec « Entre membres » et « Textes » |
| Réglage | `.mode` |

Les 32 commandes supprimées avant (ménage du 26/12) sont à l’étiquette `avant-menage-commandes`.

## Rien d’automatique n’est visible

Le bot ne marque rien comme vu ou lu, n’affiche ni « écrit… » ni « en ligne », et ne réagit à rien tout seul. Seule exception : une réaction 🔄 sur la commande tapée, pour `.facebook`, `.instagram`, `.tiktok`, `.igs` et `.igsc`. Test : `node tests/discret.test.js`.

## Fichiers sans commande

`commands/gif.js` et `commands/sticker-alt.js` ne déclarent aucune commande : personne ne peut s’en servir.
