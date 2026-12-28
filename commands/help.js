// .menu : accueil avec la liste des rubriques, puis le détail d'une rubrique avec des boutons.
// Moi seul peux ouvrir un menu et le faire réagir.
// Secours : ".menu texte" (tout en texte) et ".menu musique" (une rubrique directement).
const crypto = require('crypto');
const { getInteractiveResponse } = require('@whiskeysockets/baileys');
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const settings = require('../settings');
const menu = require('../lib/menu');
const nouveautes = require('./nouveautes');

const MENU_MS = 7 * 24 * 3600 * 1000;
const MAX_MENUS = 100;

let content = null; // le même pour tous les comptes
function entries() {
    content ||= menu.build(require('../lib/commandLoader').loadCommands());
    return content;
}

// ---------------------------------------------------------------------------
// Menus ouverts : menus.json du compte (jeton -> quand, et avec la rubrique Owner ou non)
// ---------------------------------------------------------------------------

const menusPath = () => account.dataPath('menus.json');

function loadMenus() {
    try {
        const data = jsonFile.read(menusPath(), {}, { backup: false });
        return Object.fromEntries(Object.entries(data).filter(([, record]) => Date.now() - record.at < MENU_MS));
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('Menus ouverts illisibles :', error.message);
        return {};
    }
}

function saveMenu(token, record) {
    const kept = Object.entries(loadMenus()).slice(-(MAX_MENUS - 1));
    jsonFile.write(menusPath(), Object.fromEntries([...kept, [token, record]]), { backup: false });
}

function newMenu(owner) {
    const token = crypto.randomBytes(8).toString('hex');
    saveMenu(token, { at: Date.now(), owner });
    return token;
}

// ---------------------------------------------------------------------------
// Envois (formats de Baileys 7.3.0 : list et replyButtons)
// ---------------------------------------------------------------------------

const allText = (owner, news) => `${news ? `🆕 *Nouveautés* : ${news}\n🗣️ .bot nouveautés\n\n\n` : ''}${menu.renderAll(entries(), owner)}`;
// toujours dans ma discussion avec moi-même
const sendNews = (sock) => sock.sendMessage(`${account.current().number}@s.whatsapp.net`, { text: nouveautes.show() });

async function sendHome(sock, chatId, token, owner, name, news = nouveautes.banner()) {
    const rows = (sections) => sections.map((section) => (
        { id: `menu:${token}:${section.id}`, title: `${section.emoji} ${section.title}`, description: section.about }
    ));
    const visible = menu.visibleSections(owner);
    const sections = [{ title: 'Rubriques', rows: rows(visible.filter((s) => !s.ownerOnly)) }];
    if (owner) sections.push({ title: 'Administration', rows: rows(visible.filter((s) => s.ownerOnly)) });
    if (news) sections.unshift({ title: '🆕 Nouveautés', rows: [{ id: `menu:${token}:nouveautes`, title: '🆕 Nouveautés', description: news }] });
    const body = `${news ? '🆕 *Nouveautés* : écris .bot nouveautés\n\n' : ''}👋 Salut${name ? ` *${name}*` : ''} !\nJe suis *${settings.botName}*, par ${settings.botOwner}. Écris-moi comme à une personne :\n🗣️ .bot joue Cœur de pirate\n🗣️ .bot republie le dernier statut de Godwin\n🗣️ .bot récupère cette vue unique\n\nChoisis une rubrique pour voir toutes les phrases.\nRien ne s'affiche ? Tape .menu texte`;
    try {
        return await sock.sendMessage(chatId, { list: { body, buttonText: 'Choisir une rubrique', sections } });
    } catch (error) {
        console.error('Liste du menu non envoyée :', error.message);
        return sock.sendMessage(chatId, { text: allText(owner, news) });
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

    if (wanted === 'texte') return sock.sendMessage(chatId, { text: allText(owner, nouveautes.banner()) }, { quoted: message });
    if (/^nouveautes?$/.test(wanted)) return sendNews(sock);
    const section = wanted && menu.findSection(wanted, owner);
    if (wanted && !section) {
        const names = menu.visibleSections(owner).map((s) => `.menu ${s.id}`).join('\n');
        return sock.sendMessage(chatId, { text: `Rubrique inconnue. Essaie :\n${names}\n.menu texte` }, { quoted: message });
    }
    const token = newMenu(owner);
    if (section) return sendSection(sock, chatId, token, section);
    return sendHome(sock, chatId, token, owner, (message.pushName || '').trim());
}

// Clic sur une rubrique ou un bouton
async function handleClick(sock, message) {
    const response = getInteractiveResponse(message);
    const match = response?.id?.match(/^menu:([0-9a-f]+):(\w+)$/);
    if (!match) return false;
    const [, token, target] = match;
    const record = loadMenus()[token];
    // menu d'un autre compte, trop ancien, ou clic d'une autre personne : silence
    if (!record || !message.key.fromMe) return true;

    const chatId = message.key.remoteJid;
    if (target === 'home') await sendHome(sock, chatId, token, record.owner, (message.pushName || '').trim());
    else if (target === 'nouveautes') await sendNews(sock);
    else if (target === 'group') await sock.sendMessage(chatId, { text: `👥 *Notre groupe*\n${settings.groupLink}` }, { quoted: message });
    else {
        const section = menu.findSection(target, record.owner);
        if (section) await sendSection(sock, chatId, token, section);
    }
    return true;
}

module.exports = helpCommand;
module.exports.intercept = handleClick;
module.exports.sendMenu = (sock, chatId) => sendHome(sock, chatId, newMenu(false), false, '', null); // pour .testenvoi, sans la rubrique Owner
module.exports.commands = [
    { name: 'menu', aliases: ['help'], late: true, run: helpCommand },
    { name: 'bot', aliases: ['list'], noArgs: true, late: true, run: helpCommand }
];
module.exports.help = [
    { section: 'outils', part: 'Le bot', names: ['menu'], phrases: ['qu\'est-ce que tu sais faire ?', 'montre le menu des stickers'], text: 'Ouvre ce menu.', example: '.menu musique', options: ['.menu : la liste des rubriques', '.menu texte : tout en texte', '.menu <rubrique> : l\'ouvrir directement'], tip: 'Toi seul peux utiliser ses boutons.' },
    { section: 'outils', part: 'Le bot', names: ['bot'], title: 'Me parler', phrases: ['qu\'est-ce que tu sais faire ?'], text: 'Écris .bot, puis ce que tu veux. Seul, .bot ouvre le menu.', tip: 'Les phrases sont réservées au numéro relié au bot.' }
];
