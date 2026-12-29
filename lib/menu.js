// Le menu à boutons : ses rubriques, ses lignes et ses fiches. L'envoi et les clics : commands/help.js. « .menu texte » : lib/menuListe.js.
// Une ligne : fiche(id, titre, phrase d'explication, exemples, { … }). Le premier exemple est écrit sous le titre, dans la liste.
//   does    ce que les exemples lancent (vérifié par tests/menu.test.js)       covers  les fonctions présentées : titre, sinon commande, de leur « help »
//   short   la commande courte      needs  la phrase s'écrit en réponse à un message      toggle  un réglage à activer ou désactiver (SWITCHES)
//   again   déjà présentée dans une autre rubrique : pas comptée deux fois
// Rien ne doit être coupé à l'écran : LIMITS, vérifié par les tests. Trop de lignes : des sous-rubriques (« parts »), jamais une ligne en moins.
const settings = require('../settings');

const LIMITS = { rows: 12, title: 24, description: 72, button: 20, section: 24 };
const fiche = (id, title, text, examples, more) => ({ id, title, text, examples, covers: [], ...more });

const RUBRIQUES = [
    {
        id: 'musique', emoji: '🎵', title: 'Musique & vidéo', about: 'Chansons, vidéos, TikTok, Instagram',
        names: ['musique', 'musiques', 'musique et vidéo', 'musique vidéo'], also: ['video', 'videos'],
        groups: [
            ['Chansons', [fiche('chanson', 'Télécharger une chanson', 'Écris le titre, même avec des fautes : je t\'envoie la chanson.', ['joue Himra Djorobité', 'télécharge la chanson Calm Down', 'joue Cœur de pirate'], { short: '.play', does: 'play', covers: ['play'] })]],
            ['Vidéos', [fiche('video', 'Télécharger une vidéo', 'Écris le titre : je t\'envoie la vidéo YouTube.', ['joue la vidéo Himra Djorobité', 'envoie-moi le clip de Calm Down'], { short: '.video', does: 'play', covers: ['video'] })]],
            ['TikTok', [
                fiche('tiktok', 'Chercher sur TikTok', 'Dis ce que tu cherches : je t\'envoie la vidéo TikTok.', ['cherche tiakola speed sur tiktok', 'cherche himra djorobité sur tiktok'], { short: '.tiktok', does: '.tiktok', covers: ['tiktok'] })]],
            ['Instagram', [fiche('instagram', 'Photo ou reel Instagram', 'Colle le lien : je t\'envoie la photo, la vidéo ou le reel.', ['télécharge https://www.instagram.com/reel/…', 'télécharge https://www.instagram.com/p/…'], { short: '.instagram', does: 'download', covers: ['instagram'] })]],
            ['Depuis un lien', [
                fiche('lientiktok', 'Vidéo TikTok par lien', 'Colle le lien TikTok : je t\'envoie la vidéo.', ['télécharge https://vm.tiktok.com/…', 'envoie-moi cette vidéo https://vm.tiktok.com/…'], { short: '.tiktok', does: 'download', covers: ['tiktok'], again: true }),
                fiche('facebook', 'Vidéo Facebook par lien', 'Colle le lien Facebook : je t\'envoie la vidéo.', ['télécharge https://www.facebook.com/…', 'envoie-moi cette vidéo https://www.facebook.com/…'], { short: '.facebook', does: 'download', covers: ['facebook'] })]]
        ]
    },
    {
        id: 'echappe', emoji: '🔔', title: 'Rien ne t\'échappe', about: 'Supprimés, alertes, promesses, souvenirs',
        names: ['rien ne t\'échappe', 'rien ne m\'échappe'],
        also: ['vuesuniques', 'vueunique', 'vv', 'messages', 'messagessupprimes', 'supprimes', 'memoire', 'archive', 'recherche', 'mytho', 'modifies', 'promesses', 'dettes', 'rapport', 'radar', 'alertes', 'vu', 'lu', 'reponse'],
        groups: [
            ['Effacé ou modifié', [
                fiche('supprimes', 'Voir les supprimés', 'La liste des messages que quelqu\'un a supprimés, avec leur date.', ['montre-moi tout ce que Awa a supprimé cette semaine', 'montre-moi les messages supprimés ici'], { does: 'archive_deleted', covers: ['Messages supprimés : la liste'] }),
                fiche('modifies', 'Voir les modifiés', 'Ce qui était écrit avant, et ce qui est écrit maintenant.', ['montre-moi les messages modifiés de Awa', 'montre-moi les messages modifiés ici'], { does: 'message_edited', covers: ['Messages modifiés'] }),
                fiche('vue', 'Revoir une vue unique', 'Réponds à la vue unique avec cette phrase : je te la renvoie.', ['récupère cette vue unique', 'montre-moi cette vue unique'], { short: '.vv', does: 'view_once', needs: 'vv', covers: ['vv'] })]],
            ['Être prévenu', [
                fiche('mot', 'Quand on dit un mot', 'Je te préviens quand quelqu\'un écrit ce mot ou ton nom, même en sourdine.', ['préviens-moi si quelqu\'un dit mon nom', 'mes alertes', 'arrête de me prévenir pour mawulabs'], { does: 'radar_add|radar_list|radar_off', covers: ['Radar'] }),
                fiche('repond', 'Quand il me répond', 'Une seule alerte, à son premier message.', ['préviens-moi dès que Awa me répond', 'arrête de me prévenir quand Awa me répond'], { does: 'radar_add|radar_off', covers: ['Dès qu\'il répond'] }),
                fiche('vu', 'Vu sans réponse', 'Ceux qui ont lu ton message et n\'ont rien écrit depuis.', ['qui a lu mon message sans répondre ?', 'qui a lu mon message dans le groupe Famille ?'], { does: 'seen_show', covers: ['Vu sans réponse'] })]],
            ['Retrouver', [
                fiche('retrouver', 'Retrouver un message', 'Je cherche dans tes discussions, même avec des fautes.', ['qu\'est-ce que Awa m\'a dit sur le loyer ?', 'retrouve le lien que Awa a envoyé hier', 'cherche les messages sur le loyer'], { does: 'archive_search', covers: ['Retrouver un message'] }),
                fiche('mytho', 'Détecteur de mytho', 'Tout ce qu\'une personne a dit sur un sujet, dans l\'ordre des dates.', ['détecteur de mytho sur Awa : samedi', 'détecteur de mytho sur Paul : argent'], { does: 'archive_search', covers: ['Détecteur de mytho'] })]],
            ['Au quotidien', [
                fiche('rapport', 'Ce que j\'ai raté', 'Un seul message avec tout ce que tu as raté.', ['qu\'est-ce que j\'ai raté cette nuit ?', 'envoie-moi un rapport tous les matins à 7h', 'arrête le rapport du matin'], { does: 'report_now|report_set', covers: ['Rapport du matin'] }),
                fiche('promesses', 'Promesses et dettes', 'Je note ce qu\'on te doit et je te le rappelle le jour dit.', ['qui me doit quoi ?', 'note que Jonathan me doit 5000 le 30', 'Jonathan m\'a remboursé'], { does: 'promise_list|promise_add|promise_done', covers: ['Promesses et dettes'] })]]
        ]
    },
    {
        id: 'statuts', emoji: '🟢', title: 'Statuts', about: 'Reposter, publier, choisir qui voit', names: ['statuts'], also: ['statut', 'liste', 'listes'],
        groups: [
            ['Ceux des autres', [
                fiche('reposter', 'Reposter un statut', 'Je remets le statut de quelqu\'un sur le tien.', ['republie le dernier statut de Awa', 'republie les 2 derniers statuts de Awa', 'supprime le dernier repost'], { short: '.repost', does: 'repost|repost_cancel', covers: ['repost'] }),
                fiche('enregistrer', 'Garder ses statuts', 'Chaque nouveau statut de cette personne arrive chez toi.', ['enregistre les statuts de Awa', 'envoie-moi le dernier statut de Awa', 'arrête d\'enregistrer les statuts de Awa'], { short: '.statutsave', does: 'status_save', covers: ['statutsave'] }),
                fiche('supprimes', 'Statuts supprimés', 'Quand un statut est supprimé, tu le reçois.', ['récupère les statuts supprimés de Awa', 'désactive les statuts supprimés de Awa'], { short: '.statutsup', does: 'status_deleted', covers: ['statutsup'] })]],
            ['Publier', [
                fiche('qui', 'Choisir qui voit', 'Réponds à une photo ou un texte : seuls ceux que tu choisis le verront.', ['publie ça en statut seulement pour Awa et Paul', 'publie ça pour tout le monde sauf ma famille'], { does: 'post_send', needs: 'image', covers: ['Statut pour certaines personnes'] }),
                fiche('listes', 'Mes listes de personnes', 'Une liste évite de réécrire les mêmes noms à chaque statut.', ['crée la liste famille avec Awa et Paul', 'ajoute Paul à la liste famille', 'mes listes'], { does: 'lists_create|lists_add|lists_show', covers: ['Statut pour certaines personnes'], again: true }),
                fiche('programmer', 'Programmer un statut', 'Réponds à une photo ou un texte : je le publie à l\'heure dite.', ['publie ça en statut demain à 7h', 'mes statuts programmés', 'annule le statut programmé'], { does: 'plan_add|plan_list|plan_cancel', needs: 'image', covers: ['Statut programmé'] }),
                fiche('verrouille', 'Statut verrouillé', 'Image floue : la vraie part en privé à qui répond le code.', ['publie ça en statut verrouillé, code 🔥', 'combien de places il reste ?', 'arrête le statut verrouillé'], { does: 'post_send|lock_show|lock_stop', needs: 'image', covers: ['Statut verrouillé'] }),
                fiche('question', 'Poser une question', 'Ta question en statut, puis toutes les réponses en un message.', ['demande en statut : quel est mon meilleur défaut ?', 'les réponses à ma question', 'fais une image des réponses'], { does: 'post_send|survey_show|survey_image', covers: ['Question en statut'] })]],
            ['Mes statuts', [
                fiche('envoyer', 'Envoyer mon statut', 'Ton statut part en privé, avec sa légende.', ['envoie mon dernier statut à Awa', 'envoie mes 3 derniers statuts à Awa et Paul'], { does: 'status_send', covers: ['Envoyer mon statut à quelqu\'un'] }),
                fiche('signature', 'Ma signature', 'Ton nom tout en bas de tes statuts, même quand on les reposte.', ['ma signature est mawulabs', 'publie ça en statut avec ma signature', 'signe tous mes statuts'], { short: '.signature', does: '.signature', needs: 'image', covers: ['signature'] })]]
        ]
    },
    {
        id: 'stats', emoji: '📊', title: 'Mes stats', about: 'Wrapped, bilan, carte, statuts, fans', names: ['mes stats', 'stats', 'mes statistiques', 'statistiques'], also: ['miroir', 'wrapped', 'bilan', 'carte', 'amitie', 'flammes'],
        groups: [
            ['En plusieurs images', [
                fiche('wrapped', 'Mon Wrapped', 'Ton année, ton mois ou ta semaine en 8 images, chacune son style.', ['fais mon wrapped', 'fais mon wrapped de la semaine', 'fais mon wrapped en noir'], { does: 'wrap_make', covers: ['Mon Wrapped'] })]],
            ['En image', [
                fiche('contacts', 'Mes 10 contacts', 'Ceux avec qui tu échanges le plus, en podium.', ['mes 10 contacts', 'mes 10 contacts du mois'], { does: 'wrap_make', covers: ['Mon Wrapped'], again: true }),
                fiche('groupes', 'Mes 10 groupes', 'Les groupes où tu écris le plus.', ['mes 10 groupes', 'mes 10 groupes de la semaine'], { does: 'wrap_make', covers: ['Mon Wrapped'], again: true }),
                fiche('statuts', 'Bilan de mes statuts', 'Tes vues, tes plus grands fans, ton statut star et ta meilleure heure.', ['fais le bilan de mes statuts', 'fais le bilan de mes statuts de la semaine'], { does: 'wrap_make', covers: ['Le bilan de mes statuts'] }),
                fiche('bilan', 'Mon bilan', 'Tes messages, ton top 5 et ton emoji préféré.', ['fais mon bilan', 'fais mon bilan en noir', 'fais mon bilan sans les noms'], { does: 'recap_make', covers: ['Mon bilan'] }),
                fiche('carte', 'Ma carte de joueur', 'Une carte comme au foot, avec ta note sur 99.', ['fais ma carte', 'fais ma carte de la semaine', 'fais ma carte 2026'], { does: 'card_make', covers: ['Ma carte de joueur'] }),
                fiche('amitie', 'Mon amitié avec lui', 'Qui écrit le plus, qui répond le plus vite, qui fait rire.', ['analyse mon amitié avec Awa', 'qui fait le plus d\'efforts entre Awa et moi ?'], { does: 'bond_show', covers: ['Mon amitié avec quelqu’un'] }),
                fiche('flammes', 'Mes flammes', 'Les jours de suite où vous vous êtes écrit tous les deux.', ['mes flammes', 'ma flamme avec Awa', 'mes flammes en noir'], { does: 'flames_show', covers: ['Mes flammes'] })]],
            ['En chiffres', [
                fiche('proches', 'Mes proches', 'Qui t\'oublie, qui t\'écrit en premier, qui te fait rire.', ['qui ne m\'écrit plus ?', 'à qui je parle le plus tard ?', 'qui me fait le plus rire ?'], { does: 'close_show', covers: ['Mes proches'] }),
                fiche('fans', 'Mes fans', 'Ceux qui regardent le plus tes statuts, sur 30 jours.', ['qui regarde le plus mes statuts ?', 'qui a vu mon dernier statut ?', 'est-ce que Awa regarde mes statuts ?'], { does: 'fans_show', covers: ['Mes fans'] })]]
        ]
    },
    {
        id: 'stickers', emoji: '🧩', title: 'Stickers', about: 'Créer et transformer', names: ['stickers'], also: ['sticker'],
        groups: [
            ['Créer', [
                fiche('creer', 'Faire un sticker', 'Réponds à une photo ou une vidéo avec cette phrase.', ['fais un sticker', 'transforme cette vidéo en sticker', 'fais un sticker sans son'], { short: '.sticker', does: '.sticker', needs: 'image', covers: ['sticker'] }),
                fiche('carre', 'Faire un sticker carré', 'Réponds à une photo : elle remplit tout le sticker.', ['fais un sticker carré', 'fais un sticker carré sans son'], { short: '.crop', does: '.crop', needs: 'image', covers: ['crop'] }),
                fiche('texte', 'Sticker avec un texte', 'Ton texte devient un sticker qui clignote.', ['fais un sticker avec le texte Bonjour', 'fais un sticker avec le texte Bon anniversaire'], { short: '.attp', does: '.attp', covers: ['attp'] })]],
            ['Depuis Instagram', [
                fiche('instagram', 'Sticker Instagram', 'Colle le lien : la publication devient un sticker.', ['fais un sticker avec https://www.instagram.com/p/…', 'fais un sticker avec https://www.instagram.com/reel/…'], { short: '.igs', does: '.igs', covers: ['igs'] }),
                fiche('instagramcarre', 'Sticker Instagram carré', 'Pareil, mais l\'image remplit tout le sticker.', ['fais un sticker carré avec https://www.instagram.com/p/…', 'fais un sticker carré avec https://www.instagram.com/reel/…'], { short: '.igsc', does: '.igsc', covers: ['igsc'] })]],
            ['Transformer', [
                fiche('image', 'Sticker en image', 'Réponds à un sticker : il redevient une image.', ['transforme ce sticker en image', 'mets ce sticker en photo'], { short: '.simage', does: '.simage', needs: 'sticker', covers: ['simage'] }),
                fiche('nom', 'Mettre à mon nom', 'Réponds à un sticker : il porte ton nom.', ['mets ce sticker à mon nom', 'mets ce sticker au nom de Kofi', 'enlève le son de ce sticker'], { short: '.take', does: '.take', needs: 'sticker', covers: ['take'] })]]
        ]
    },
    {
        id: 'groupes', emoji: '👥', title: 'Groupes', about: 'Membres, messages, protection', names: ['groupes'], also: ['groupe'],
        parts: [
            {
                id: 'membres', title: 'Les membres', about: 'Exclure, nommer admin, avertir',
                groups: [
                    ['Entrer et sortir', [
                        fiche('exclure', 'Exclure quelqu\'un', 'La personne est retirée du groupe, après ton « oui ».', ['exclus Paul', 'retire Paul du groupe'], { short: '.kick', does: '.kick', covers: ['kick'] }),
                        fiche('departs', 'Savoir qui est parti', 'Départs et nouveaux admins, dits chez toi seulement.', ['qui a quitté le groupe ?', 'préviens-moi quand quelqu\'un part', 'arrête de me prévenir des départs'], { does: 'moves_show|radar_add|radar_off', covers: ['Sorties discrètes'] })]],
                    ['Admins', [
                        fiche('admins', 'Voir les admins', 'La liste des admins du groupe.', ['qui sont les admins ?', 'liste les admins'], { short: '.staff', does: '.staff', covers: ['staff'] }),
                        fiche('nommer', 'Nommer un admin', 'La personne devient admin du groupe.', ['nomme Awa admin', 'mets Awa admin'], { short: '.promote', does: '.promote', covers: ['promote'] }),
                        fiche('retirer', 'Retirer un admin', 'La personne redevient un membre comme les autres.', ['retire Paul des admins', 'Paul n\'est plus admin'], { short: '.demote', does: '.demote', covers: ['demote'] })]],
                    ['Discipline', [
                        fiche('avertir', 'Donner un avertissement', 'Au troisième, la personne est retirée du groupe.', ['avertis Paul', 'donne un avertissement à Paul'], { short: '.warn', does: '.warn', covers: ['warn'] }),
                        fiche('avertissements', 'Voir ses avertissements', 'Combien la personne en a déjà reçu.', ['combien d\'avertissements a Paul ?', 'montre les avertissements de Paul'], { short: '.warnings', does: '.warnings', covers: ['warnings'] }),
                        fiche('ignorer', 'Ignorer quelqu\'un', 'Le bot ne répond plus aux mentions de cette personne.', ['ignore Paul', 'bannis Paul'], { short: '.ban', does: '.ban', covers: ['ban'] }),
                        fiche('pardonner', 'Ne plus l\'ignorer', 'Le bot lui répond de nouveau.', ['débannis Paul', 'n\'ignore plus Paul'], { short: '.unban', does: '.unban', covers: ['unban'] })]],
                    ['Activité', [fiche('actifs', 'Voir qui parle le plus', 'Le classement des membres les plus actifs.', ['qui parle le plus ici ?', 'montre les membres les plus actifs'], { short: '.topmembers', does: '.topmembers', covers: ['topmembers'] })]]
                ]
            },
            {
                id: 'messages', title: 'Les messages', about: 'Mentionner tout le monde, supprimer',
                groups: [
                    ['Mentionner', [
                        fiche('tous', 'Mentionner tout le monde', 'La liste de tous les membres, chacun mentionné.', ['mentionne tout le monde', 'tague tout le monde'], { short: '.tagall', does: '.tagall', covers: ['tagall'] }),
                        fiche('message', 'Message à tous', 'Ton message part et prévient chaque membre.', ['dis à tout le monde : réunion à 18h', 'dis à tout le monde que la réunion commence'], { short: '.tag', does: '.tag', covers: ['tag'] }),
                        fiche('discret', 'Mention discrète', 'Tout le monde est prévenu, sans voir la liste des noms.', ['mentionne tout le monde discrètement : on commence', 'mentionne tout le monde discrètement : bonjour'], { short: '.hidetag', does: '.hidetag', covers: ['hidetag'] }),
                        fiche('nonadmins', 'Mentionner les membres', 'Seulement ceux qui ne sont pas admins.', ['mentionne ceux qui ne sont pas admins', 'mentionne les non admins'], { short: '.tagnotadmin', does: '.tagnotadmin', covers: ['tagnotadmin'] })]],
                    ['Nettoyer', [fiche('supprimer', 'Supprimer des messages', 'Réponds à un message, ou dis combien en supprimer.', ['supprime ce message', 'supprime les 5 derniers messages', 'supprime les 3 derniers messages de Paul'], { short: '.delete', does: '.delete', needs: 'texte', covers: ['delete'] })]],
                    ['Quand on me mentionne', [fiche('reponse', 'Choisir ma réponse', 'Réponds à un message : le bot l\'enverra quand on te mentionne.', ['réponds avec ça quand on me mentionne', 'envoie ça quand on me mentionne'], { short: '.setmention', does: '.setmention', needs: 'texte', covers: ['setmention'] })]]
                ]
            },
            {
                id: 'protection', title: 'Protection et accueil', about: 'Liens, gros mots, bienvenue',
                groups: [
                    ['Protéger', [
                        fiche('liens', 'Bloquer les liens', 'Le bot agit quand un membre envoie un lien.', ['bloque les liens', 'exclus ceux qui envoient des liens', 'autorise les liens'], { short: '.antilink', does: '.antilink', covers: ['antilink'] }),
                        fiche('mots', 'Bloquer les gros mots', 'Le bot agit quand un membre écrit un gros mot.', ['bloque les gros mots', 'exclus ceux qui disent des gros mots', 'autorise les gros mots'], { short: '.antibadword', does: '.antibadword', covers: ['antibadword'] }),
                        fiche('mentions', 'Bloquer les mentions', 'Le bot agit quand un membre mentionne tout le monde.', ['interdis de mentionner tout le monde', 'désactive l\'anti-mention'], { short: '.antitag', does: '.antitag', covers: ['antitag'] })]],
                    ['Accueillir', [
                        fiche('bienvenue', 'Message de bienvenue', 'Un message pour chaque nouveau membre.', ['active le message de bienvenue', 'change le message de bienvenue : Bienvenue {user}', 'coupe le message de bienvenue'], { short: '.welcome', does: '.welcome', covers: ['welcome'] }),
                        fiche('aurevoir', 'Message d\'au revoir', 'Un message quand un membre s\'en va.', ['active le message d\'au revoir', 'change le message d\'au revoir : Au revoir {user}', 'coupe le message d\'au revoir'], { short: '.goodbye', does: '.goodbye', covers: ['goodbye'] })]],
                    ['Vérifier', [fiche('etat', 'Voir ce qui est activé', 'Écris-la dans le groupe : ses protections, activées ou non.', ['montre mes réglages', 'montre les réglages du groupe'], { short: '.settings', does: '.settings', covers: ['settings'] })]]
                ]
            },
            {
                id: 'groupe', title: 'Le groupe lui-même', about: 'Ouvrir, fermer, nom, photo, lien',
                groups: [
                    ['Ouvrir et fermer', [
                        fiche('fermer', 'Fermer le groupe', 'Seuls les admins peuvent écrire.', ['ferme le groupe', 'ferme le groupe pendant 30 minutes'], { short: '.mute', does: '.mute', covers: ['mute'] }),
                        fiche('ouvrir', 'Rouvrir le groupe', 'Tout le monde peut écrire de nouveau.', ['rouvre le groupe', 'ouvre le groupe'], { short: '.unmute', does: '.unmute', covers: ['unmute'] })]],
                    ['Changer', [
                        fiche('nom', 'Changer le nom', 'Le nouveau nom, tout de suite.', ['renomme le groupe Famille', 'change le nom du groupe : Famille'], { short: '.setgname', does: '.setgname', covers: ['setgname'] }),
                        fiche('description', 'Changer la description', 'Le texte sous le nom du groupe.', ['change la description du groupe : Groupe de la famille', 'modifie la description du groupe : Bonjour'], { short: '.setgdesc', does: '.setgdesc', covers: ['setgdesc'] }),
                        fiche('photo', 'Changer la photo', 'Réponds à une photo : elle devient celle du groupe.', ['mets cette photo en photo du groupe', 'change la photo du groupe'], { short: '.setgpp', does: '.setgpp', needs: 'image', covers: ['setgpp'] }),
                        fiche('lien', 'Changer le lien', 'L\'ancien lien d\'invitation ne marche plus.', ['change le lien du groupe', 'réinitialise le lien du groupe'], { short: '.resetlink', does: '.resetlink', covers: ['resetlink'] })]],
                    ['S\'informer', [
                        fiche('infos', 'Infos du groupe', 'Nom, membres, admins et description.', ['donne les infos du groupe', 'montre les infos du groupe'], { short: '.groupinfo', does: '.groupinfo', covers: ['groupinfo'] }),
                        fiche('identifiant', 'Identifiant du groupe', 'Le code que WhatsApp donne à cette discussion.', ['donne l\'identifiant de cette discussion', 'donne l\'identifiant du groupe'], { short: '.jid', does: '.jid', covers: ['jid'] })]]
                ]
            }
        ]
    },
    {
        id: 'outils', emoji: '🛠️', title: 'Outils', about: 'Images, traduction, météo, coffre', names: ['outils'], also: ['outil'],
        groups: [
            ['Images', [
                fiche('imagine', 'Créer une image', 'Décris ce que tu veux : je dessine.', ['génère une image de coucher de soleil', 'dessine un lion avec une couronne'], { short: '.imagine', does: '.imagine', covers: ['imagine'] }),
                fiche('flou', 'Flouter une photo', 'Réponds à une photo : je te la rends floue.', ['floute cette photo', 'floute cette image'], { short: '.blur', does: '.blur', needs: 'image', covers: ['blur'] }),
                fiche('profil', 'Ma photo de profil', 'Réponds à une photo : elle devient ta photo de profil.', ['mets cette photo en photo de profil', 'change ma photo de profil'], { short: '.setpp', does: '.setpp', needs: 'image', covers: ['setpp'] })]],
            ['Textes', [
                fiche('traduire', 'Traduire un texte', 'Écris le texte, ou réponds à un message.', ['traduis bonjour en anglais', 'traduis ce message'], { short: '.translate', does: '.translate', needs: 'texte', covers: ['translate'] }),
                fiche('voix', 'Lire à voix haute', 'Ton texte devient un audio.', ['lis à voix haute : bonjour à tous', 'lis ce message à voix haute'], { short: '.tts', does: '.tts', needs: 'texte', covers: ['tts'] })]],
            ['Pratique', [
                fiche('meteo', 'Météo d\'une ville', 'Le temps qu\'il fait, maintenant.', ['météo à Lomé', 'quel temps fait-il à Kara ?'], { short: '.weather', does: '.weather', covers: ['weather'] })]],
            ['Mon coffre', [
                fiche('ranger', 'Ranger dans mon coffre', 'Réponds à un message : je le garde pour toujours, sous ce nom.', ['garde ça dans mon coffre sous le nom recettes', 'garde ça dans mon coffre sous le nom papiers'], { does: 'vault_put', needs: 'image', covers: ['Mon coffre'] }),
                fiche('coffre', 'Ouvrir mon coffre', 'Tout ce que tu as rangé. Toi seul peux l\'ouvrir.', ['ouvre mon coffre', 'sors recettes de mon coffre', 'supprime recettes de mon coffre'], { does: 'vault_list|vault_get|vault_drop', covers: ['Mon coffre'], again: true })]]
        ]
    },
    {
        id: 'reglages', emoji: '⚙️', title: 'Réglages', about: 'Activer ou désactiver', names: ['réglages', 'réglage'],
        groups: [
            ['Ce que je reçois', [
                fiche('sup', 'Messages supprimés', 'Chaque message supprimé arrive chez toi.', ['active les messages supprimés', 'désactive les messages supprimés'], { short: '.sup', does: 'message_deleted', toggle: 'sup', covers: ['sup'] }),
                fiche('modifies', 'Messages modifiés', 'L\'avant et l\'après de chaque message modifié arrivent chez toi.', ['active les messages modifiés', 'coupe les messages modifiés'], { does: 'message_edited', toggle: 'modifies', covers: ['Messages modifiés'], again: true }),
                fiche('vv', 'Vues uniques', 'Une copie de chaque vue unique arrive chez toi.', ['active les vues uniques', 'désactive les vues uniques'], { short: '.vv', does: 'view_once', toggle: 'vv', covers: ['vv'], again: true }),
                fiche('statutsup', 'Statuts supprimés', 'Chaque statut supprimé arrive chez toi.', ['active les statuts supprimés', 'désactive les statuts supprimés'], { short: '.statutsup', does: 'status_deleted', toggle: 'statutsup', covers: ['statutsup'], again: true }),
                fiche('statutsave', 'Tous les statuts', 'Chaque nouveau statut de tes contacts arrive chez toi.', ['enregistre les statuts de tout le monde', 'enregistre les statuts de tout le monde sauf Paul'], { short: '.statutsave', does: 'status_save', toggle: 'statutsave', covers: ['statutsave'], again: true }),
                fiche('rapport', 'Rapport du matin', 'Chaque matin, ce que tu as raté la nuit.', ['envoie-moi un rapport tous les matins à 7h', 'arrête le rapport du matin'], { does: 'report_set', toggle: 'rapport', covers: ['Rapport du matin'], again: true }),
                fiche('flammes', 'Rappel des flammes', 'Je te préviens avant qu\'une flamme s\'éteigne.', ['active les flammes', 'active les flammes avec Awa', 'coupe les flammes'], { does: 'flames_set', toggle: 'flammes', covers: ['Mes flammes'], again: true }),
                fiche('nouveautes', 'Annonces du bot', 'Les nouveautés du bot arrivent chez toi, une fois chacune.', ['active les nouveautés', 'coupe les nouveautés'], { does: 'news_set', toggle: 'nouveautes', covers: ['Nouveautés'], again: true })]],
            ['Ce que fait le bot', [
                fiche('appels', 'Refuser les appels', 'Je refuse les appels et je te préviens en privé.', ['refuse les appels sauf ceux de Awa', 'refuse les appels de Paul', 'accepte de nouveau les appels'], { short: '.anticall', does: 'calls', toggle: 'appels', covers: ['anticall'] }),
                fiche('mention', 'Réponse aux mentions', 'Je réponds à ta place quand on te mentionne dans un groupe.', ['réponds quand on me mentionne', 'ne réponds plus quand on me mentionne'], { short: '.mention', does: '.mention', toggle: 'mention', covers: ['mention'] }),
                fiche('credit', 'Mention de mon nom', 'Ton nom s\'ajoute quand un utilisateur du bot reposte ton statut.', ['active la mention quand on reposte mes statuts', 'désactive la mention quand on reposte mes statuts'], { short: '.credit', does: 'credit', toggle: 'credit', covers: ['credit'] }),
                fiche('signature', 'Signer mes statuts', 'Ta signature sur chaque statut publié avec le bot.', ['signe tous mes statuts', 'arrête de signer mes statuts'], { short: '.signature', does: '.signature', toggle: 'signature', covers: ['signature'], again: true })]]
        ]
    },
    {
        id: 'bot', emoji: '🤖', title: 'Le bot', about: 'Nouveautés, mes données, le créateur', names: ['le bot'], also: ['bot', 'donnees'], note: `👥 Notre groupe : ${settings.groupLink}`,
        groups: [
            ['Découvrir', [
                fiche('menu', 'Ouvrir le menu', 'Écris « bot », puis ce que tu veux, comme à une personne.', ['qu\'est-ce que tu sais faire ?', 'montre le menu des stickers'], { short: '.menu', does: '.menu', covers: ['menu', 'Me parler'] }),
                fiche('nouveautes', 'Les nouveautés', 'Ce que je sais faire de nouveau.', ['nouveautés', 'quoi de neuf dans le bot ?'], { does: 'news_show', covers: ['Nouveautés'] })]],
            ['Vérifier', [
                fiche('ping', 'Es-tu là ?', 'Je réponds avec mon temps de réponse.', ['tu es là ?', 'ping'], { short: '.ping', does: '.ping', covers: ['ping'] }),
                fiche('createur', 'Qui t\'a créé ?', 'Je t\'envoie le contact de mon créateur.', ['qui est ton propriétaire ?', 'qui t\'a créé ?'], { short: '.owner', does: '.owner', covers: ['owner'] })]],
            ['Ma mémoire', [
                fiche('donnees', 'Mes données', 'Ce que je garde sur toi, combien de temps, et comment l\'effacer.', ['qu\'est-ce que tu gardes sur moi ?', 'garde mes messages 7 jours', 'efface toutes mes données'], { does: 'data_show|data_keep|data_erase', covers: ['Mes données'] }),
                fiche('ratees', 'Phrases non comprises', 'Les phrases que je n\'ai pas comprises, sans les noms.', ['phrases ratées', 'oublie mes choix'], { does: 'missed_show|choices_forget', covers: ['Phrases ratées'] })]]
        ]
    },
    {
        id: 'admin', emoji: '👑', title: 'Administration', about: 'Visible par toi seul', names: [], also: ['admin', 'owner', 'administration'], ownerOnly: true,
        groups: [
            ['Les comptes', [
                fiche('comptes', 'Les comptes reliés', 'Qui est connecté, coupé, ou retiré de son téléphone.', ['montre les comptes', 'qui est connecté au bot'], { short: '.comptes', does: '.comptes', covers: ['comptes'] }),
                fiche('relier', 'Relier un numéro', 'Un guide et un code. Un compte coupé repart sans code.', ['relie le numéro 22890000000', 'reconnecte tout le monde'], { short: '.pair', does: '.pair', covers: ['pair'] }),
                fiche('couper', 'Couper des comptes', 'Un, plusieurs ou tous. Ils repartent ensuite sans code.', ['coupe le numéro 22890000000', 'déconnecte 22890000000 et 22891000000', 'déconnecte tout le monde'], { short: '.unpair', does: '.unpair', covers: ['unpair'] }),
                fiche('annoncer', 'Annoncer les nouveautés', 'Un aperçu d\'abord : rien ne part avant ton « envoie ».', ['annonce la mise à jour', 'annonce les nouveautés'], { does: 'news_send', covers: ['Annoncer les nouveautés'] })]],
            ['Le serveur', [
                fiche('redemarrer', 'Redémarrer le bot', 'Je vérifie le nouveau code, puis je redémarre.', ['redémarre', 'relance le bot'], { short: '.restart', does: '.restart', covers: ['restart'] }),
                fiche('vider', 'Vider les fichiers', 'Les fichiers temporaires du serveur sont effacés.', ['vide les fichiers temporaires', 'nettoie le serveur'], { short: '.cleartmp', does: '.cleartmp', covers: ['cleartmp'] }),
                fiche('tester', 'Tester les envois', 'Cinq messages partent vers ton second téléphone.', ['test envoi', 'test envoi 22890000000'], { short: '.testenvoi', does: '.testenvoi', covers: ['testenvoi'] })]]
        ]
    }
];

const HOME = 'home';
const mark = (on) => (on ? '✅' : '❌');
const visible = (owner) => RUBRIQUES.filter((one) => owner || !one.ownerOnly);
const fichesOf = (place) => (place.parts ? place.parts.flatMap(fichesOf) : place.groups.flatMap(([, list]) => list));

// Un écran -> { kind: 'list', heading, text, button, sections: [{ title, rows: [{ to, title, description }] }] }
//          ou { kind: 'fiche', heading, state, text, examples, short, buttons: [{ to, text }] } ; null s'il n'existe pas.
// id : 'home', 'musique', 'groupes-membres', 'musique-chanson', 'groupes-membres-exclure'. isOn(réglage). news : la dernière annonce.
function screen(id, { owner = false, isOn = () => false, news = null } = {}) {
    if (id === HOME) {
        const rows = visible(owner).map((one) => ({ to: one.id, title: `${one.emoji} ${one.title}`, description: one.about }));
        return {
            kind: 'list', heading: `🤖 *${settings.botName}*`, text: 'Que veux-tu faire ?', button: 'Voir les rubriques',
            sections: [...(news ? [{ title: 'Nouveau', rows: [{ to: 'nouveautes', title: '🆕 Nouveautés', description: news }] }] : []), { title: 'Rubriques', rows }]
        };
    }
    const [name, ...rest] = id.split('-');
    const rubrique = visible(owner).find((one) => one.id === name);
    const part = rubrique?.parts?.find((one) => one.id === rest[0]);
    const place = part || rubrique, wanted = rest[part ? 1 : 0];
    if (!place) return null;
    const { emoji } = rubrique, here = part ? `${name}-${part.id}` : name;
    if (!wanted) {
        const button = place.parts ? 'Choisir' : 'Voir les commandes';
        const sections = place.parts ? [{ title: place.title, rows: place.parts.map((one) => ({ to: `${name}-${one.id}`, title: one.title, description: one.about })) }]
            : place.groups.map(([title, list]) => ({
                title, rows: list.map((one) => ({ to: `${here}-${one.id}`, title: one.toggle ? `${mark(isOn(one.toggle))} ${one.title}` : one.title, description: `bot ${one.examples[0]}` }))
            }));
        return { kind: 'list', heading: `${emoji} *${place.title}*`, text: place.parts ? 'Choisis un sujet.' : `Touche une ligne pour voir comment faire.${place.note ? `\n${place.note}` : ''}`, button, sections };
    }
    const found = !place.parts && fichesOf(place).find((one) => one.id === wanted);
    if (!found) return null;
    const { title, text, examples, short, toggle } = found;
    const on = toggle ? isOn(toggle) : null;
    return {
        kind: 'fiche', heading: `${emoji} *${title}*`, state: toggle ? `${mark(on)} ${on ? 'Activé' : 'Désactivé'}` : null, text, examples: examples.map((one) => `bot ${one}`), short, toggle,
        // 3 boutons au plus : le réglage ne montre que celui qui change quelque chose
        buttons: [...(toggle ? [{ to: `${id}-${on ? 'off' : 'on'}`, text: on ? '❌ Désactiver' : '✅ Activer' }] : []), { to: here, text: '↩️ Retour' }, { to: HOME, text: '🏠 Menu' }]
    };
}

const ids = (owner) => [HOME, ...visible(owner).flatMap((one) => [one.id, ...(one.parts || []).map((part) => `${one.id}-${part.id}`),
    ...(one.parts ? one.parts.flatMap((part) => fichesOf(part).map(({ id }) => `${one.id}-${part.id}-${id}`)) : fichesOf(one).map(({ id }) => `${one.id}-${id}`))])];

const bodyOf = (view) => (view.kind === 'list' ? `${view.heading}\n${view.text}`
    : [view.state ? `${view.heading}\n${view.state}` : view.heading, view.text, view.examples.map((one) => `💬 ${one}`).join('\n'), view.short && `Commande courte : ${view.short}`].filter(Boolean).join('\n\n'));

// Le même écran en texte simple, si les boutons ne partent pas. Un sujet montre toutes ses lignes : sans bouton, rien ne les ouvrirait.
function plainText(id, options) {
    const view = screen(id, options);
    if (view.kind === 'fiche') return `${bodyOf(view)}\n\n↩️ Pour revenir : bot menu`;
    const sections = view.sections.flatMap(({ title, rows }) => (rows.some(({ to }) => screen(to, options)?.kind === 'list') && id !== HOME
        ? rows.flatMap(({ to }) => screen(to, options).sections) : [{ title, rows }]));
    const phrase = ({ to, description }) => (id !== HOME ? description : to === 'nouveautes' ? 'bot nouveautés' : `bot ${RUBRIQUES.find((one) => one.id === to).names[0] || 'menu admin'}`);
    const note = RUBRIQUES.find((one) => one.id === id)?.note;
    return [view.heading, ...sections.map(({ title, rows }) => `*${title}*\n${rows.map((row) => `• ${row.title} : ${phrase(row)}`).join('\n')}`), ...(note ? [note] : [])].join('\n\n');
}

// « Rien ne t'échappe » -> « riennetechappe »
const normalize = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// « .menu statut », « .menu bilan », et les rubriques des menus déjà envoyés
const find = (text, owner) => visible(owner).find(({ id, names, also = [] }) => [id, ...names, ...also].some((name) => normalize(name) === normalize(text)))?.id || null;
// « bot statuts », « bot menu statuts » : seulement le nom exact d'une rubrique. « stickers », en réponse à une photo, en fait un sticker.
function rubriqueIn(rest, { isReply, hasMedia } = {}) {
    if (String(rest || '').length > 60) return null;
    const words = normalize(String(rest || '').replace(/&/g, ' et ').replace(/^\s*menu\s+/i, ''));
    const found = RUBRIQUES.find(({ names }) => names.some((name) => normalize(name) === words));
    return found && !(found.id === 'stickers' && (isReply || hasMedia)) ? found.id : null;
}

module.exports = { RUBRIQUES, LIMITS, HOME, screen, ids, fichesOf, bodyOf, plainText, find, rubriqueIn };
