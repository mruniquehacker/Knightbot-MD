// .menu : l'accueil, puis la liste d'une rubrique, puis la fiche d'une commande, avec des boutons. Les écrans : lib/menu.js.
// Chaque clic envoie l'écran suivant. Le menu n'efface et ne modifie jamais un message. Moi seul peux le faire réagir.
//   .menu statuts, « bot statuts »   une rubrique directement
//   .menu texte                      tout en texte, avec les options (lib/menuListe.js)
// Demandé dans une autre discussion, il s'ouvre dans la mienne : les autres ne le voient pas.
const crypto = require('crypto');
const { getInteractiveResponse } = require('@whiskeysockets/baileys');
const account = require('../lib/account');
const alerts = require('../lib/alerts');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const settings = require('../settings');
const menu = require('../lib/menu');
const liste = require('../lib/menuListe');
const { inSelfChat } = require('../lib/questions');
const { sendConfirmed } = require('../lib/statusPost');
const nouveautes = require('./nouveautes');

const MENU_MS = 7 * 24 * 3600 * 1000;
const MAX_MENUS = 100;
const CONFIRM_MS = 5000;

let content = null; // le même pour tous les comptes
const entries = () => (content ||= liste.build(require('../lib/commandLoader').loadCommands()));

// Mon menu dans une autre discussion : chez moi
const placeOf = (sock, message) => (inSelfChat(sock, message) ? message.key.remoteJid : `${account.current().number}@s.whatsapp.net`);

// ---------------------------------------------------------------------------
// Menus ouverts : menus.json du compte (jeton -> quand, et avec la rubrique Administration ou non)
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
// Les réglages du menu
// ---------------------------------------------------------------------------

const ofDeleted = (name) => ({ isOn: () => require('./antidelete').isOn(name), setGeneral: (on) => require('./antidelete').setGeneral(name, on) });
const SWITCHES = {
    sup: () => ofDeleted('sup'), statutsup: () => ofDeleted('statutsup'), statutsave: () => ofDeleted('statutsave'),
    modifies: () => require('./modifies'), vv: () => require('./viewonce'), rapport: () => require('./rapport'), flammes: () => require('./flammes'),
    nouveautes: () => nouveautes, appels: () => require('./anticall'), mention: () => require('./mention'), credit: () => require('./credit'), signature: () => require('./signature')
};
const isOn = (toggle) => SWITCHES[toggle]().isOn();

function change(toggle, on) {
    SWITCHES[toggle]().setGeneral(on);
    if (isOn(toggle) !== on) throw new Error('le réglage n\'est pas sur le disque');
}

// ---------------------------------------------------------------------------
// Envois (formats de Baileys 7.3.0 : list et replyButtons)
// ---------------------------------------------------------------------------

function contentOf(view, token) {
    const body = menu.bodyOf(view);
    if (view.kind === 'fiche') return { replyButtons: { body, buttons: view.buttons.map(({ to, text }) => ({ id: `menu:${token}:${to}`, text })) } };
    const sections = view.sections.map(({ title, rows }) => ({ title, rows: rows.map(({ to, title: name, description }) => ({ id: `menu:${token}:${to}`, title: name, description })) }));
    return { list: { body, buttonText: view.button, sections } };
}

// Les boutons ; s'ils sont refusés, le même écran en texte
async function show(sock, chatId, id, token, owner, news = nouveautes.banner()) {
    const options = { owner, isOn, news };
    const view = menu.screen(id, options);
    if (!view) return false;
    try {
        await sendConfirmed(sock, chatId, contentOf(view, token), { limit: CONFIRM_MS, what: 'le menu' });
    } catch (error) {
        if (live.isCut(error)) throw error;
        if (error.unsure) return true; // pas de réponse de WhatsApp : sans doute arrivé
        console.error('Menu à boutons non envoyé, remplacé par du texte :', error.message);
        await sock.sendMessage(chatId, { text: menu.plainText(id, options) });
    }
    return true;
}

// Une panne est dite chez moi, jamais dans la discussion où j'ai écrit
async function guarded(task) {
    try {
        await task();
    } catch (error) {
        console.error('Menu :', error);
        alerts.tell(`❌ Le menu n'a pas marché : ${live.isCut(error) ? 'la connexion à WhatsApp est coupée' : error.message}. Écris « bot menu » pour le rouvrir.`);
    }
}

const allText = (owner, news) => `${news ? `🆕 *Nouveautés* : ${news}\n🗣️ .bot nouveautés\n\n\n` : ''}${liste.renderAll(entries(), owner)}`;
const sendNews = (sock, chatId) => sock.sendMessage(chatId, { text: nouveautes.show() });

// owner : la rubrique Administration, pour le propriétaire du serveur seulement
const open = (sock, message, id = menu.HOME) => guarded(() => {
    const owner = !!account.current().main;
    return show(sock, placeOf(sock, message), id, newMenu(owner), owner);
});

async function helpCommand({ sock, message, args }) {
    const chatId = placeOf(sock, message), owner = !!account.current().main;
    const wanted = menu.find(args, owner);
    const word = liste.normalize(args);
    if (!word) return open(sock, message);
    if (word === 'texte') return guarded(() => sock.sendMessage(chatId, { text: allText(owner, nouveautes.banner()) }));
    if (/^nouveautes?$/.test(word)) return guarded(() => sendNews(sock, chatId));
    if (wanted) return open(sock, message, wanted);
    const names = menu.RUBRIQUES.filter((one) => one.names.length).map((one) => `bot ${one.names[0]}`).join('\n');
    return guarded(() => sock.sendMessage(chatId, { text: `Je n'ai pas cette rubrique. Essaie :\n${names}` }));
}

// Clic sur une ligne ou un bouton
async function handleClick(sock, message) {
    const response = getInteractiveResponse(message);
    const match = response?.id?.match(/^menu:([0-9a-f]+):([\w-]+)$/);
    if (!match) return false;
    const [, token, target] = match;
    const record = loadMenus()[token];
    // menu d'un autre compte, trop ancien, ou clic d'une autre personne : silence
    if (!record || !message.key.fromMe) return true;

    const chatId = placeOf(sock, message), owner = !!record.owner && !!account.current().main;
    await guarded(async () => {
        if (target === 'nouveautes') return sendNews(sock, chatId);
        // le bouton d'un menu d'avant, encore dans la discussion
        if (target === 'group') return sock.sendMessage(chatId, { text: `👥 *Notre groupe*\n${settings.groupLink}` });
        const [, id, wanted] = /^(.+)-(on|off)$/.exec(target) || [];
        const toggle = id && menu.screen(id, { owner, isOn })?.toggle;
        if (toggle) {
            try {
                change(toggle, wanted === 'on');
            } catch (error) {
                console.error(`Réglage ${toggle} non changé :`, error);
                return sock.sendMessage(chatId, { text: `❌ Pas changé : ${error.message}.` });
            }
        }
        const screen = toggle ? id : target;
        if (!await show(sock, chatId, screen, token, owner)) await show(sock, chatId, menu.find(target, owner) || menu.HOME, token, owner);
    });
    return true;
}

module.exports = helpCommand;
module.exports.open = open;
module.exports.intercept = handleClick;
// pour .testenvoi, vers un autre téléphone : sans la rubrique Administration
module.exports.sendMenu = (sock, chatId) => sock.sendMessage(chatId, contentOf(menu.screen(menu.HOME), newMenu(false)));
module.exports.commands = [
    { name: 'menu', aliases: ['help'], late: true, run: helpCommand },
    { name: 'bot', aliases: ['list'], noArgs: true, late: true, run: helpCommand }
];
module.exports.help = [
    { section: 'outils', part: 'Le bot', names: ['menu'], phrases: ['qu\'est-ce que tu sais faire ?', 'montre le menu des stickers'], text: 'Ouvre le menu, dans ta discussion avec toi-même.', example: '.menu musique', options: ['.menu : la liste des rubriques', '.menu texte : tout en texte', 'bot statuts, bot réglages... : ouvrir une rubrique directement'], tip: 'Toi seul peux utiliser ses boutons.' },
    { section: 'outils', part: 'Le bot', names: ['bot'], title: 'Me parler', phrases: ['qu\'est-ce que tu sais faire ?'], text: 'Écris .bot, puis ce que tu veux. Seul, .bot ouvre le menu.', tip: 'Les phrases sont réservées au numéro relié au bot.' }
];
