// .menu : accueil avec la liste des rubriques, puis le détail d'une rubrique avec des boutons.
// Seule la personne qui a ouvert un menu peut le faire réagir.
// Secours : ".menu texte" (tout en texte) et ".menu musique" (une rubrique directement).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getInteractiveResponse } = require('@whiskeysockets/baileys');
const account = require('../lib/account');
const settings = require('../settings');
const menu = require('../lib/menu');
const { identitiesOf } = require('./viewonce');

const MENU_MS = 7 * 24 * 3600 * 1000;
const MAX_MENUS = 100;

let content = null; // le même pour tous les comptes
function entries() {
    content ||= menu.build(require('../lib/commandLoader').loadCommands());
    return content;
}

// ---------------------------------------------------------------------------
// Menus ouverts : menus.json du compte (jeton -> qui l'a ouvert)
// ---------------------------------------------------------------------------

const menusPath = () => account.dataPath('menus.json');

function loadMenus() {
    try {
        const data = JSON.parse(fs.readFileSync(menusPath(), 'utf8'));
        return Object.fromEntries(Object.entries(data).filter(([, record]) => Date.now() - record.at < MENU_MS));
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('Menus ouverts illisibles :', error.message);
        return {};
    }
}

function saveMenu(token, record) {
    const kept = Object.entries(loadMenus()).slice(-(MAX_MENUS - 1));
    fs.mkdirSync(path.dirname(menusPath()), { recursive: true });
    fs.writeFileSync(menusPath(), JSON.stringify(Object.fromEntries([...kept, [token, record]])));
}

// La personne qui écrit : dans un groupe le participant, sinon la discussion
function authorOf(sock, key) {
    const isGroup = key.remoteJid.endsWith('@g.us');
    return identitiesOf(sock, isGroup ? [key.participant, key.participantAlt] : [key.remoteJid, key.remoteJidAlt]);
}

async function newMenu(sock, message, owner) {
    const token = crypto.randomBytes(8).toString('hex');
    const me = !!message.key.fromMe;
    saveMenu(token, { at: Date.now(), me, ids: me ? [] : await authorOf(sock, message.key), owner });
    return token;
}

async function openedBy(sock, message, record) {
    if (message.key.fromMe || record.me) return !!message.key.fromMe && record.me;
    return (await authorOf(sock, message.key)).some((id) => record.ids.includes(id));
}

// ---------------------------------------------------------------------------
// Envois (formats de Baileys 7.3.0 : list et replyButtons)
// ---------------------------------------------------------------------------

async function sendHome(sock, chatId, token, owner, name) {
    const rows = (sections) => sections.map((section) => (
        { id: `menu:${token}:${section.id}`, title: `${section.emoji} ${section.title}`, description: section.about }
    ));
    const visible = menu.visibleSections(owner);
    const sections = [{ title: 'Rubriques', rows: rows(visible.filter((s) => !s.ownerOnly)) }];
    if (owner) sections.push({ title: 'Administration', rows: rows(visible.filter((s) => s.ownerOnly)) });
    const body = `👋 Salut${name ? ` *${name}*` : ''} !\nJe suis *${settings.botName}*, par ${settings.botOwner}. Choisis une rubrique pour voir ses commandes.\n\nRien ne s'affiche ? Tape .menu texte`;
    try {
        await sock.sendMessage(chatId, { list: { body, buttonText: 'Choisir une rubrique', sections } });
    } catch (error) {
        console.error('Liste du menu non envoyée :', error.message);
        await sock.sendMessage(chatId, { text: menu.renderAll(entries(), owner) });
    }
}

// Le détail part en texte ordinaire (copiable, sans limite de longueur), les boutons ensuite
async function sendSection(sock, chatId, token, section) {
    await sock.sendMessage(chatId, { text: menu.renderSection(section, entries()) });
    try {
        await sock.sendMessage(chatId, {
            replyButtons: {
                body: `${section.emoji} ${section.title}`,
                buttons: [{ id: `menu:${token}:home`, text: '⬅️ Menu' }, { id: `menu:${token}:group`, text: '👥 Groupe' }]
            }
        });
    } catch (error) {
        console.error('Boutons du menu non envoyés :', error.message);
    }
}

async function helpCommand(c) {
    const { sock, chatId, message } = c;
    // la rubrique Owner : seulement pour le propriétaire du serveur
    const owner = c.isOwner && account.current().main;
    const wanted = menu.normalize(c.args);

    if (wanted === 'texte') return sock.sendMessage(chatId, { text: menu.renderAll(entries(), owner) }, { quoted: message });
    const section = wanted && menu.findSection(wanted, owner);
    if (wanted && !section) {
        const names = menu.visibleSections(owner).map((s) => `.menu ${s.id}`).join('\n');
        return sock.sendMessage(chatId, { text: `Rubrique inconnue. Essaie :\n${names}\n.menu texte` }, { quoted: message });
    }
    const token = await newMenu(sock, message, owner);
    if (section) return sendSection(sock, chatId, token, section);
    return sendHome(sock, chatId, token, owner, (message.pushName || '').trim());
}

// Clic sur une rubrique ou un bouton, quel que soit le mode du bot
async function handleClick(sock, message) {
    const response = getInteractiveResponse(message);
    const match = response?.id?.match(/^menu:([0-9a-f]+):(\w+)$/);
    if (!match) return false;
    const [, token, target] = match;
    const record = loadMenus()[token];
    // menu d'un autre compte, trop ancien, ou clic d'une autre personne : silence
    if (!record || !(await openedBy(sock, message, record))) return true;

    const chatId = message.key.remoteJid;
    if (target === 'home') await sendHome(sock, chatId, token, record.owner, (message.pushName || '').trim());
    else if (target === 'group') await sock.sendMessage(chatId, { text: `👥 *Notre groupe*\n${settings.groupLink}` }, { quoted: message });
    else {
        const section = menu.findSection(target, record.owner);
        if (section) await sendSection(sock, chatId, token, section);
    }
    return true;
}

module.exports = helpCommand;
module.exports.intercept = handleClick;
module.exports.commands = [
    { name: 'menu', aliases: ['help'], typing: true, run: helpCommand },
    { name: 'bot', aliases: ['list'], noArgs: true, typing: true, run: helpCommand }
];
module.exports.help = [
    { section: 'outils', part: 'Le bot', names: ['menu'], text: 'Ouvre ce menu.', example: '.menu musique', options: ['.menu : la liste des rubriques', '.menu texte : tout en texte', '.menu <rubrique> : l\'ouvrir directement'], tip: 'Seule la personne qui a ouvert le menu peut utiliser ses boutons.' },
    { section: 'outils', part: 'Le bot', names: ['bot'], text: 'Seul : ouvre le menu. Suivi d\'une phrase : fait ce que tu demandes.', example: '.bot republie le dernier statut de Godwin', options: ['.bot enregistre les statuts de tout le monde sauf Paul', '.bot désactive les vues uniques ici', '.bot joue Tiakola'], tip: 'Les phrases sont réservées au numéro relié au bot.' }
];
