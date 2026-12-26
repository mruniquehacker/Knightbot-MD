// Contenu de .menu, généré à partir des commandes chargées (lib/commandLoader.js) :
// leurs descriptions (module.exports.help), leurs alias et leurs restrictions.
const settings = require('../settings');

const SECTIONS = [
    { id: 'musique', title: 'Musique', emoji: '🎵', about: 'Chansons' },
    { id: 'videos', title: 'Vidéos', emoji: '🎬', about: 'YouTube, TikTok, Facebook, Instagram', words: ['video'] },
    { id: 'vuesuniques', title: 'Vues uniques', emoji: '👁️', about: 'Photos, vidéos et vocaux à vue unique', words: ['vueunique', 'vv'] },
    { id: 'messages', title: 'Messages supprimés', emoji: '🗑️', about: 'Récupérer ce qui est supprimé', words: ['messagessupprimes', 'supprimes', 'sup'] },
    { id: 'statuts', title: 'Statuts', emoji: '🟢', about: 'Supprimés, sauvegarde, republication', words: ['statut'] },
    { id: 'stickers', title: 'Stickers', emoji: '🧩', about: 'Créer et transformer', words: ['sticker'] },
    { id: 'groupes', title: 'Groupes', emoji: '👥', about: 'Gestion et protection', words: ['groupe'] },
    { id: 'jeux', title: 'Jeux', emoji: '🎮', about: 'Jeux, défis et textes pour rire', words: ['jeu'] },
    { id: 'outils', title: 'Outils', emoji: '🛠️', about: 'Images, infos et plus', words: ['outil'] },
    { id: 'reglages', title: 'Réglages', emoji: '⚙️', about: 'Comportement de ton compte', words: ['reglage'] },
    { id: 'owner', title: 'Owner', emoji: '👑', about: 'Administration du serveur', ownerOnly: true }
];

const WHO = { owner: '🔒 propriétaire', server: '🔒 administrateur du bot', admin: '👮 admins', botAdmin: '🤖 le bot doit être admin', group: '👥 en groupe' };

// Ordre des sous-titres d'une rubrique
const PARTS = ['Membres', 'Discussion', 'Mentions', 'Protection', 'Accueil et animation', 'Réglages du groupe', 'Informations',
    'Jeux', 'Entre membres', 'Textes',
    'IA', 'Utile', 'Photos', 'Effets de texte', 'Montages sur une photo', 'Anime', 'Le bot', 'Autres commandes'];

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
        const access = command?.access || (item.who === 'owner' ? 'owner' : null);
        if (access) who.push(WHO[access]);
        if (command?.senderAdmin || item.who === 'admin') who.push(WHO.admin);
        if (command?.botAdmin) who.push(WHO.botAdmin);
        if (command?.groupOnly) who.push(WHO.group);
        entries.get(item.section).push({ ...item, aliases, who });
    }
    const others = [...byName.keys()].filter((name) => !described.has(name) && !byName.get(name).soon);
    if (others.length) entries.get('outils').push({ names: others, part: 'Autres commandes', who: [], aliases: [] });
    return entries;
}

function renderEntry(entry) {
    const names = entry.names.map((name) => `.${name}`).join(' ');
    const also = entry.aliases.length ? `  _(aussi : ${entry.aliases.map((name) => `.${name}`).join(' ')})_` : '';
    const lines = [`*${names}*${also}`];
    if (entry.text) lines.push(entry.text);
    if (entry.who.length) lines.push(entry.who.join(' · '));
    if (entry.example) lines.push(`▸ Exemple : \`${entry.example}\``);
    for (const option of entry.options || []) lines.push(`• ${option}`);
    if (entry.tip) lines.push(`💡 ${entry.tip}`);
    return lines.join('\n');
}

function renderSection(section, entries) {
    const list = entries.get(section.id);
    const parts = [...new Set(list.map((entry) => entry.part || ''))].sort((a, b) => PARTS.indexOf(a) - PARTS.indexOf(b));
    const blocks = [`${section.emoji} *${section.title.toUpperCase()}*`];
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
