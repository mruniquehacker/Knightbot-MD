// Le menu : tous ses écrans, rien d'autre. L'affichage est dans lib/menuAffichage.js, l'envoi et les réponses dans commands/help.js.
//   accueil -> rubrique (6 choix au plus) -> fiche : une phrase, un exemple, la commande courte
//   does   ce que l'exemple doit lancer (vérifié par tests/menu.test.js)     needs   ce à quoi l'exemple répond : 'image', 'sticker', 'vv'
//   covers les fonctions que la fiche présente : le titre, sinon la commande, de leur « help »     toggle   un réglage à allumer ou couper (SWITCHES)
//   names  « bot statuts » ouvre la rubrique ; also : aussi compris par « .menu … »
const settings = require('../settings');

const RUBRIQUES = [
    {
        id: 'musique', emoji: '🎵', title: 'Musique & vidéo', names: ['musique', 'musiques', 'musique et vidéo', 'musique vidéo'], also: ['video', 'videos'],
        fiches: [
            { id: 'chanson', emoji: '🎧', title: 'Chanson', text: 'Donne un titre, tu reçois la chanson.', example: 'joue Calm Down', short: '.play', does: 'play', covers: ['play'] },
            { id: 'video', emoji: '🎬', title: 'Vidéo', text: 'Donne un titre, tu reçois la vidéo.', example: 'joue la vidéo Calm Down', short: '.video', does: 'play', covers: ['video'] },
            { id: 'tiktok', emoji: '🕺', title: 'TikTok', text: 'Dis ce que tu cherches, tu reçois la vidéo TikTok.', example: 'cherche tiakola speed sur tiktok', short: '.tiktok', does: '.tiktok', covers: ['tiktok'] },
            { id: 'lien', emoji: '🔗', title: 'Lien à télécharger', text: 'Colle un lien Instagram, TikTok ou Facebook, tu reçois la vidéo.', example: 'télécharge https://www.instagram.com/reel/…', short: '.instagram, .tiktok, .facebook', does: 'download', covers: ['instagram', 'facebook'] },
            { id: 'voix', emoji: '🗣️', title: 'Texte en voix', text: 'Écris un texte, je le lis à voix haute.', example: 'lis à voix haute : bonjour à tous', short: '.tts', does: '.tts', covers: ['tts'] }
        ]
    },
    {
        id: 'echappe', emoji: '🔔', title: 'Rien ne t\'échappe', names: ['rien ne t\'échappe', 'rien ne m\'échappe'],
        also: ['vuesuniques', 'vueunique', 'vv', 'messages', 'messagessupprimes', 'supprimes', 'sup', 'recherche', 'promesses', 'dettes', 'radar', 'alertes', 'vu', 'lu', 'reponse'],
        fiches: [
            { id: 'supprimes', emoji: '🗑️', title: 'Supprimés', text: 'Revois les messages que quelqu\'un a supprimés.', example: 'montre-moi tout ce que Awa a supprimé cette semaine', does: 'archive_deleted', covers: ['Messages supprimés : la liste'] },
            { id: 'vue', emoji: '👁️', title: 'Vue unique', text: 'Réponds à une vue unique avec cette phrase, tu la reçois de nouveau.', example: 'récupère cette vue unique', short: '.vv', does: 'view_once', needs: 'vv', covers: [] },
            { id: 'retrouver', emoji: '🔎', title: 'Retrouver', text: 'Retrouve ce qu\'on t\'a écrit, même avec des fautes.', example: 'qu\'est-ce que Awa m\'a dit sur le loyer ?', does: 'archive_search', covers: ['Retrouver un message'] },
            { id: 'alertes', emoji: '🚨', title: 'Alertes', text: 'Je te préviens quand quelqu\'un te répond, publie ou dit ton nom.', example: 'préviens-moi dès que Awa me répond', does: 'radar_add', covers: ['Radar', 'Dès qu\'il répond'] },
            { id: 'vu', emoji: '👀', title: 'Vu sans réponse', text: 'Vois qui a lu ton message sans te répondre.', example: 'qui a lu mon message sans répondre ?', does: 'seen_show', covers: ['Vu sans réponse'] },
            { id: 'promesses', emoji: '🤝', title: 'Promesses', text: 'Je note ce qu\'on te doit et je te le rappelle.', example: 'note que Jonathan me doit 5000 le 30', does: 'promise_add', covers: ['Promesses et dettes'] }
        ]
    },
    {
        id: 'statuts', emoji: '🟢', title: 'Statuts', names: ['statuts'], also: ['statut', 'liste', 'listes'],
        fiches: [
            { id: 'reposter', emoji: '🔁', title: 'Reposter', text: 'Remets le statut de quelqu\'un sur le tien.', example: 'republie le dernier statut de Awa', short: '.repost', does: 'repost', covers: ['repost'] },
            { id: 'sauvegarder', emoji: '💾', title: 'Sauvegarder', text: 'Reçois chez toi chaque nouveau statut de quelqu\'un.', example: 'enregistre les statuts de Awa', short: '.statutsave', does: 'status_save', covers: ['statutsave'] },
            { id: 'visible', emoji: '🙈', title: 'Choisir qui voit', text: 'Réponds à une photo ou un texte, seuls ceux que tu choisis le verront.', example: 'publie ça en statut seulement pour Awa et Paul', does: 'post_send', needs: 'image', covers: ['Statut pour certaines personnes'] },
            { id: 'supprimes', emoji: '🗑️', title: 'Supprimés', text: 'Reçois les statuts que les autres suppriment.', example: 'récupère les statuts supprimés de Awa', short: '.statutsup', does: 'status_deleted', toggle: 'statutsup', covers: ['statutsup'] },
            { id: 'programmer', emoji: '⏰', title: 'Programmer', text: 'Réponds à une photo ou un texte, il est publié à l\'heure dite.', example: 'publie ça en statut demain à 7h', does: 'plan_add', needs: 'image', covers: ['Statut programmé'] },
            { id: 'envoyer', emoji: '📤', title: 'Envoyer', text: 'Envoie ton statut à quelqu\'un, en privé.', example: 'envoie mon dernier statut à Awa', does: 'status_send', covers: ['Envoyer mon statut à quelqu\'un'] }
        ]
    },
    {
        id: 'stats', emoji: '📊', title: 'Mes stats', names: ['mes stats', 'stats', 'mes statistiques', 'statistiques'], also: ['miroir', 'bilan', 'carte', 'amitie', 'flammes'],
        fiches: [
            { id: 'bilan', emoji: '🏆', title: 'Mon bilan', text: 'Tes messages, ton top 5 et ton emoji préféré, en une image.', example: 'fais mon bilan', does: 'recap_make', covers: ['Mon bilan'] },
            { id: 'carte', emoji: '🃏', title: 'Ma carte', text: 'Ta carte de joueur, avec ta note sur 99.', example: 'fais ma carte', does: 'card_make', covers: ['Ma carte de joueur'] },
            { id: 'amitie', emoji: '💞', title: 'Une amitié', text: 'Vois en chiffres ton amitié avec quelqu\'un.', example: 'analyse mon amitié avec Awa', does: 'bond_show', covers: ['Mon amitié avec quelqu’un'] },
            { id: 'flammes', emoji: '🔥', title: 'Mes flammes', text: 'Les jours de suite où vous vous êtes écrit.', example: 'mes flammes', does: 'flames_show', covers: ['Mes flammes'] },
            { id: 'proches', emoji: '🫂', title: 'Mes proches', text: 'Découvre qui t\'oublie et qui te fait rire.', example: 'qui ne m\'écrit plus ?', does: 'close_show', covers: ['Mes proches'] },
            { id: 'fans', emoji: '🤩', title: 'Mes fans', text: 'Découvre qui regarde le plus tes statuts.', example: 'qui regarde le plus mes statuts ?', does: 'fans_show', covers: ['Mes fans'] }
        ]
    },
    {
        id: 'stickers', emoji: '🧩', title: 'Stickers', names: ['stickers'], also: ['sticker'],
        fiches: [
            { id: 'creer', emoji: '✨', title: 'Créer', text: 'Réponds à une photo ou une vidéo avec cette phrase.', example: 'fais un sticker', short: '.sticker', does: '.sticker', needs: 'image', covers: ['sticker'] },
            { id: 'carre', emoji: '🟦', title: 'Carré', text: 'Réponds à une photo, elle remplit tout le sticker.', example: 'fais un sticker carré', short: '.crop', does: '.crop', needs: 'image', covers: ['crop'] },
            { id: 'texte', emoji: '🔤', title: 'Avec un texte', text: 'Ton texte devient un sticker animé.', example: 'fais un sticker avec le texte Bonjour', short: '.attp', does: '.attp', covers: ['attp'] },
            { id: 'instagram', emoji: '📸', title: 'Depuis Instagram', text: 'Colle le lien d\'une publication, elle devient un sticker.', example: 'fais un sticker avec https://www.instagram.com/p/…', short: '.igs', does: '.igs', covers: ['igs', 'igsc'] },
            { id: 'image', emoji: '🖼️', title: 'Sticker en image', text: 'Réponds à un sticker, il redevient une image.', example: 'transforme ce sticker en image', short: '.simage', does: '.simage', needs: 'sticker', covers: ['simage'] },
            { id: 'nom', emoji: '✍️', title: 'À mon nom', text: 'Réponds à un sticker, il passe à ton nom.', example: 'mets ce sticker à mon nom', short: '.take', does: '.take', needs: 'sticker', covers: ['take'] }
        ]
    },
    {
        id: 'reglages', emoji: '⚙️', title: 'Réglages', names: ['réglages', 'réglage'], covers: ['settings'],
        fiches: [
            { id: 'sup', emoji: '🗑️', title: 'Messages supprimés', text: 'Reçois chaque message que quelqu\'un supprime.', example: 'active les messages supprimés', short: '.sup', does: 'message_deleted', toggle: 'sup', covers: ['sup'] },
            { id: 'modifies', emoji: '✏️', title: 'Messages modifiés', text: 'Reçois l\'avant et l\'après de chaque message modifié.', example: 'active les messages modifiés', does: 'message_edited', toggle: 'modifies', covers: ['Messages modifiés'] },
            { id: 'vv', emoji: '👁️', title: 'Vues uniques', text: 'Reçois une copie de chaque vue unique.', example: 'active les vues uniques', short: '.vv', does: 'view_once', toggle: 'vv', covers: ['vv'] },
            { id: 'rapport', emoji: '☀️', title: 'Rapport du matin', text: 'Reçois chaque matin ce que tu as raté la nuit.', example: 'envoie-moi un rapport tous les matins à 7h', does: 'report_set', toggle: 'rapport', covers: ['Rapport du matin'] },
            { id: 'appels', emoji: '📵', title: 'Refuser les appels', text: 'Je refuse les appels et je te préviens.', example: 'refuse les appels sauf ceux de Awa', short: '.anticall', does: 'calls', toggle: 'appels', covers: ['anticall'] },
            { id: 'mention', emoji: '💬', title: 'Réponse aux mentions', text: 'Je réponds à ta place quand on te mentionne dans un groupe.', example: 'réponds quand on me mentionne', short: '.mention', does: '.mention', toggle: 'mention', covers: ['mention'] }
        ]
    }
];

// Elles marchent, mais n'ont pas de place dans les 6 rubriques : « .menu texte » les montre
const SANS_PLACE = {
    'Groupes': ['antibadword', 'antilink', 'antitag', 'ban', 'delete', 'demote', 'goodbye', 'groupinfo', 'hidetag', 'jid', 'kick', 'mute', 'promote', 'resetlink', 'setgdesc', 'setgname',
        'setgpp', 'staff', 'tag', 'tagall', 'tagnotadmin', 'topmembers', 'unban', 'unmute', 'warn', 'warnings', 'welcome', 'Sorties discrètes'],
    'Statuts': ['Statut verrouillé', 'Question en statut', 'Mon coffre', 'signature', 'credit'],
    'Mémoire': ['Détecteur de mytho', 'Mes données', 'Phrases ratées'],
    'Outils': ['imagine', 'blur', 'translate', 'weather', 'setpp', 'setmention', 'ping', 'owner', 'Nouveautés'],
    'Le menu lui-même': ['menu', 'Me parler'],
    'Propriétaire du bot': ['pair', 'unpair', 'restart', 'cleartmp', 'testenvoi', 'testmenu', 'Annoncer les nouveautés']
};

const HOME = 'accueil';
const BACK = { emoji: '↩️', label: 'Retour' };
const mark = (on) => (on ? '✅' : '❌');
const rubriqueOf = (id) => RUBRIQUES.find((one) => one.id === id);

/**
 * Un écran : { id, heading, state, text, example, short, news, choices: [{ n, emoji, label, to, turn }] }
 * id : 'accueil', 'statuts' ou 'statuts/reposter' ; isOn(réglage) : allumé ou non ; news : le titre de la dernière annonce, ou null.
 * n : le numéro à répondre, 0 pour le retour ; turn : { toggle, on }, le choix change ce réglage.
 */
function screen(id, { isOn = () => false, news = null } = {}) {
    if (id === HOME) {
        return { id, heading: `🤖 *${settings.botName}*`, news, choices: RUBRIQUES.map(({ id: to, emoji, title }, i) => ({ n: i + 1, emoji, label: title, to })) };
    }
    const [name, part] = id.split('/');
    const rubrique = rubriqueOf(name);
    const fiche = part && rubrique?.fiches.find((one) => one.id === part);
    if (!rubrique || (part && !fiche)) return null;
    if (!fiche) {
        const choices = rubrique.fiches.map((one, i) => ({
            n: i + 1, emoji: name === 'reglages' ? mark(isOn(one.toggle)) : one.emoji, label: one.title, to: `${name}/${one.id}`
        }));
        return { id, heading: `${rubrique.emoji} *${rubrique.title}*`, choices: [...choices, { n: 0, ...BACK, to: HOME }] };
    }
    const { emoji, title, text, example, short, toggle } = fiche;
    const on = toggle ? isOn(toggle) : null;
    const turn = toggle ? [{ n: 1, emoji: mark(!on), label: on ? 'Couper' : 'Activer', to: id, turn: { toggle, on: !on } }] : [];
    return { id, heading: `${emoji} *${title}*`, state: toggle ? `${mark(on)} ${on ? 'Activé' : 'Coupé'}` : null, text, example: `bot ${example}`, short, choices: [...turn, { n: 0, ...BACK, to: name }] };
}

const ids = () => [HOME, ...RUBRIQUES.flatMap(({ id, fiches }) => [id, ...fiches.map((one) => `${id}/${one.id}`)])];

// « Rien ne t'échappe » -> « riennetechappe »
const normalize = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// « .menu statut » ou « .menu bilan »
const find = (text) => RUBRIQUES.find(({ names, also = [] }) => [...names, ...also].some((name) => normalize(name) === normalize(text)))?.id || null;
// « bot statuts », « bot menu statuts » : seulement le nom exact d'une rubrique. « stickers », en réponse à une photo, en fait un sticker.
function rubriqueIn(rest, { isReply, hasMedia } = {}) {
    const words = normalize(String(rest || '').slice(0, 60).replace(/&/g, ' et ').replace(/^\s*menu\s+/i, ''));
    const found = String(rest || '').length <= 60 && RUBRIQUES.find(({ names }) => names.some((name) => normalize(name) === words));
    return found && !(found.id === 'stickers' && (isReply || hasMedia)) ? found.id : null;
}

module.exports = { RUBRIQUES, SANS_PLACE, HOME, screen, ids, find, rubriqueIn };
