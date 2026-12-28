// « .menu texte » et « .menu groupes » : toutes les fonctions en texte. Le menu lui-même est dans lib/menu.js.
// Contenu généré à partir des commandes chargées (lib/commandLoader.js) :
// leurs descriptions (module.exports.help), leurs alias et leurs restrictions.
const settings = require('../settings');

const SECTIONS = [
    { id: 'musique', title: 'Musique', emoji: '🎵', about: 'Chansons' },
    { id: 'videos', title: 'Vidéos', emoji: '🎬', about: 'YouTube, TikTok, Facebook, Instagram', words: ['video'] },
    { id: 'vuesuniques', title: 'Vues uniques', emoji: '👁️', about: 'Photos, vidéos et vocaux à vue unique', words: ['vueunique', 'vv'] },
    { id: 'messages', title: 'Messages supprimés', emoji: '🗑️', about: 'Récupérer ce qui est supprimé', words: ['messagessupprimes', 'supprimes', 'sup'] },
    { id: 'memoire', title: 'Mémoire', emoji: '🗄️', about: 'Retrouver ce qui a été dit, modifié ou supprimé', words: ['archive', 'recherche', 'mytho', 'modifies', 'donnees'] },
    { id: 'echappe', title: 'Rien ne t\'échappe', emoji: '🔔', about: 'Rapport, alertes, lectures, promesses', words: ['riennetechappe', 'promesses', 'dettes', 'rapport', 'radar', 'alertes', 'vu', 'lu', 'sorties', 'departs', 'reponse'] },
    { id: 'statuts', title: 'Statuts', emoji: '🟢', about: 'Publier, pour qui, supprimés, republication', words: ['statut', 'liste', 'listes'] },
    { id: 'miroir', title: 'Le miroir', emoji: '🪞', about: 'Bilan, carte, amitié, flammes, en chiffres', words: ['bilan', 'carte', 'amitie', 'flammes'] },
    { id: 'stickers', title: 'Stickers', emoji: '🧩', about: 'Créer et transformer', words: ['sticker'] },
    { id: 'groupes', title: 'Groupes', emoji: '👥', about: 'Gestion et protection', words: ['groupe'] },
    { id: 'outils', title: 'Outils', emoji: '🛠️', about: 'Images, infos et plus', words: ['outil'] },
    { id: 'reglages', title: 'Réglages', emoji: '⚙️', about: 'Comportement de ton compte', words: ['reglage'] },
    { id: 'owner', title: 'Owner', emoji: '👑', about: 'Administration du serveur', ownerOnly: true }
];

// Moi seul lance des commandes : « réservé au propriétaire » n'a pas besoin d'être écrit
const WHO = { server: '🔒 administrateur du bot', admin: '👮 tu dois être admin du groupe', botAdmin: '🤖 le bot doit être admin', group: '👥 en groupe' };

// Ordre des sous-titres d'une rubrique
const PARTS = ['Membres', 'Discussion', 'Mentions', 'Protection', 'Accueil et animation', 'Réglages du groupe', 'Informations',
    'IA', 'Utile', 'Photos', 'Le bot', 'Autres commandes'];

// "Vues uniques", "vidéos" -> "vuesuniques", "videos"
const normalize = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const visibleSections = (owner) => SECTIONS.filter((section) => owner || !section.ownerOnly);

function findSection(text, owner) {
    const word = normalize(text);
    return visibleSections(owner).find((section) => section.id === word || section.words?.includes(word));
}

// Entrées de chaque rubrique. Une commande sans description reste visible, dans les Outils.
function build({ byName, help }) {
    const entries = new Map(SECTIONS.map((section) => [section.id, []]));
    const described = new Set();
    for (const item of help) {
        item.names.forEach((name) => described.add(name));
        const command = byName.get(item.names[0]);
        if (command?.soon) continue; // cachée
        const aliases = item.names.length === 1 ? command?.aliases || [] : [];
        aliases.forEach((name) => described.add(name));

        const who = [];
        if (command?.access === 'server') who.push(WHO.server);
        if (command?.senderAdmin || item.who === 'admin') who.push(WHO.admin);
        if (command?.botAdmin) who.push(WHO.botAdmin);
        if (command?.groupOnly) who.push(WHO.group);
        entries.get(item.section).push({ ...item, phrases: item.phrases || [], aliases, who });
    }
    const others = [...byName.keys()].filter((name) => !described.has(name) && !byName.get(name).soon);
    for (const name of others) entries.get('outils').push({ names: [name], phrases: [], text: `Commande .${name}`, part: 'Autres commandes', who: [], aliases: [] });
    return entries;
}

// Les phrases d'abord, la commande courte ensuite
function renderEntry(entry) {
    const [heading, ...rest] = entry.title ? [entry.title, entry.text] : entry.text.split(/(?<=[.!?]) (?=\p{Lu})/u);
    const lines = [`*${heading.replace(/\.$/, '')}*`, ...entry.phrases.map((phrase) => `🗣️ .bot ${phrase}`)];
    if (rest.join(' ')) lines.push(rest.join(' '));
    if (entry.who.length) lines.push(entry.who.join(' · '));
    const names = [...entry.names, ...entry.aliases].map((name) => `.${name}`);
    if (names[0] !== '.bot') { // .bot : la phrase est la commande
        const short = entry.example || names[0];
        const also = names.filter((name) => name !== short.split(' ')[0]);
        lines.push(`⌨️ Commande courte : \`${short}\`${also.length ? `  _(aussi : ${also.join(' ')})_` : ''}`);
    }
    for (const option of entry.options || []) lines.push(`• ${option}`);
    if (entry.tip) lines.push(`💡 ${entry.tip}`);
    return lines.join('\n');
}

function renderSection(section, entries) {
    const list = entries.get(section.id);
    const parts = [...new Set(list.map((entry) => entry.part || ''))].sort((a, b) => PARTS.indexOf(a) - PARTS.indexOf(b));
    const blocks = [`${section.emoji} *${section.title.toUpperCase()}*\n_Écris .bot puis ta phrase, dans la discussion voulue. « bot » marche aussi, sans le point._`];
    for (const part of parts) {
        if (part) blocks.push(`━━ *${part}* ━━`);
        blocks.push(...list.filter((entry) => (entry.part || '') === part).map(renderEntry));
    }
    return blocks.join('\n\n');
}

const renderAll = (entries, owner) => [
    `🤖 *${settings.botName}*, par ${settings.botOwner} : toutes les commandes`,
    ...visibleSections(owner).map((section) => renderSection(section, entries)),
    `👥 Groupe : ${settings.groupLink}`
].join('\n\n\n');

module.exports = { SECTIONS, normalize, visibleSections, findSection, build, renderSection, renderAll };
