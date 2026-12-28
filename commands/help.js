// .menu : un écran à la fois, dans ma discussion avec moi-même. Les écrans : lib/menu.js ; leurs 4 affichages : lib/menuAffichage.js.
// Un choix ouvre l'écran suivant et efface le précédent, avec ma réponse. Moi seul peux m'en servir.
//   .menu statuts, « bot statuts »   une rubrique directement
//   .menu texte, .menu groupes       toutes les fonctions en texte (lib/menuListe.js), même celles sans place dans les rubriques
//   .testmenu                        les 4 affichages, avec leur lettre ; settings.menuVersion en choisit un
// menu.json du compte : jeton -> { key, sentAt, at, version, letter, screen, wants, raw }
const crypto = require('crypto');
const { proto } = require('@whiskeysockets/baileys');
const account = require('../lib/account');
const alerts = require('../lib/alerts');
const encours = require('../lib/encours');
const live = require('../lib/live');
const savedState = require('../lib/savedState');
const settings = require('../settings');
const menu = require('../lib/menu');
const view = require('../lib/menuAffichage');
const liste = require('../lib/menuListe');
const { newId } = require('../lib/marque');
const { encode } = require('../lib/messageStore');
const { sendConfirmed } = require('../lib/statusPost');
const { pending, inSelfChat } = require('../lib/questions');
const nouveautes = require('./nouveautes');

const MINUTE = 60 * 1000;
const NUMBER_MS = 5 * MINUTE;   // un numéro ne compte plus après
const EDIT_MS = 14 * MINUTE;    // WhatsApp refuse de modifier un message de plus de 15 minutes
const CONFIRM_MS = 5 * 1000;
const menus = savedState('menu.json', { maxAge: 7 * 24 * 60 * MINUTE });

let content = null; // le même pour tous les comptes
const entries = () => (content ||= liste.build(require('../lib/commandLoader').loadCommands()));

const mine = () => `${account.current().number}@s.whatsapp.net`;
const version = () => (view.VERSIONS.includes(settings.menuVersion) ? settings.menuVersion : 'D');

// Un menu à la fois : deux choix rapides se suivent, ils ne se croisent pas
const line = account.local(() => ({ last: Promise.resolve() }));
function inTurn(task) {
    const queue = line(), done = queue.last.then(() => encours.during(task()));
    queue.last = done.catch(() => { });
    return done;
}

// --- Les réglages du menu ----------------------------------------------------------

const deleted = (name) => ({ isOn: () => require('./antidelete').isOn(name), set: (on) => require('./antidelete').setGeneral(name, on) });
const simple = (file) => ({ isOn: () => require(file).isOn(), set: (on) => require(file).setGeneral(on) });
const SWITCHES = {
    sup: deleted('sup'), statutsup: deleted('statutsup'),
    modifies: simple('./modifies'), vv: simple('./viewonce'), appels: simple('./anticall'), rapport: simple('./rapport'), mention: simple('./mention')
};
const isOn = (toggle) => SWITCHES[toggle].isOn();

function turn({ toggle, on }) {
    SWITCHES[toggle].set(on);
    if (isOn(toggle) !== on) throw new Error('le réglage n\'est pas sur le disque');
}

// --- Envoyer et effacer --------------------------------------------------------------

const screenOf = (id) => menu.screen(id, { isOn, news: nouveautes.banner() });
const erase = (sock, key) => sock.sendMessage(key.remoteJid, { delete: key });

async function remove(sock, token) {
    const { key } = menus.get(token);
    try {
        await erase(sock, key);
    } catch (error) {
        if (live.isCut(error)) throw error; // il reste noté : effacé la prochaine fois
        console.error('Ancien menu non effacé :', error.message);
    }
    menus.delete(token);
}

// Attend que WhatsApp accepte : un format refusé ne donne aucune autre erreur. Pas de réponse : sans doute arrivé, on continue.
async function confirmed(sock, content, options) {
    try {
        return await sendConfirmed(sock, mine(), content, { limit: CONFIRM_MS, ...options });
    } catch (error) {
        if (!error.unsure) throw error;
        console.error('Menu :', error.message);
        return null;
    }
}

async function post(sock, screen, kind, letter) {
    const token = crypto.randomBytes(8).toString('hex'), shown = screenOf(screen);
    const key = { remoteJid: mine(), fromMe: true, id: newId() };
    try {
        const sent = await confirmed(sock, view.message(kind, shown, token, letter), { messageId: key.id, what: 'le menu' });
        note(token, { key, sentAt: Date.now(), version: kind, letter, screen, ...(kind === 'C' && sent?.message && { raw: encode(sent.message)?.toString('base64') }) }, shown);
    } catch (error) {
        if (!live.isCut(error)) await erase(sock, key).catch((failure) => console.error('Menu refusé non effacé :', failure.message));
        throw error;
    }
}
// wants : ce que chaque choix de réglage doit donner, tel qu'il est écrit à l'écran
const note = (token, record, { choices }) => menus.set(token, { ...record, at: Date.now(), wants: choices.find((choice) => choice.turn)?.turn || null });

// Le texte (D) en secours : un menu arrive toujours
async function postSafely(sock, screen, kind, letter) {
    try {
        await post(sock, screen, kind, letter);
    } catch (error) {
        if (kind === 'D' || live.isCut(error)) throw error;
        console.error(`Menu ${kind} non envoyé, remplacé par le texte :`, error.message);
        await post(sock, screen, 'D', letter);
    }
}

// L'écran suivant : le même message modifié (D), sinon l'ancien effacé puis le nouveau envoyé
async function next(sock, token, screen) {
    const record = menus.get(token);
    if (record.version === 'D' && Date.now() - record.sentAt < EDIT_MS) {
        try {
            const shown = screenOf(screen);
            await confirmed(sock, { ...view.message('D', shown, token, record.letter), edit: record.key }, { what: 'la modification du menu' });
            return note(token, { ...record, screen }, shown);
        } catch (error) {
            if (live.isCut(error)) throw error;
            console.error('Menu non modifié, renvoyé :', error.message);
        }
    }
    await remove(sock, token);
    await postSafely(sock, screen, record.version, record.letter);
}

async function clear(sock) {
    for (const [token] of menus.entries()) await remove(sock, token);
    pending.delete('moi'); // le prochain numéro répond au menu, pas à une ancienne question
    require('./repost').clearChoice();
}

// Une panne est dite chez moi, jamais dans la discussion où j'ai écrit
async function guarded(task) {
    try {
        await inTurn(task);
    } catch (error) {
        console.error('Menu :', error);
        alerts.tell(`❌ Le menu n'a pas marché : ${live.isCut(error) ? 'la connexion à WhatsApp est coupée' : error.message}. Écris « .menu » pour le rouvrir.`);
    }
}

const open = (sock, screen = menu.HOME) => guarded(async () => {
    await clear(sock);
    await postSafely(sock, screen, version());
});

// Une longue liste en texte. Elle remplace le menu ouvert, et le prochain menu la remplace.
const openText = (sock, text) => guarded(async () => {
    await clear(sock);
    const { key } = await sock.sendMessage(mine(), { text });
    menus.set(crypto.randomBytes(8).toString('hex'), { key: { remoteJid: mine(), fromMe: true, id: key.id }, sentAt: Date.now(), at: Date.now(), version: 'texte' });
});

// --- Les commandes -------------------------------------------------------------------

async function helpCommand({ sock, args, isOwner }) {
    const wanted = liste.normalize(args);
    const main = isOwner && account.current().main; // la liste du propriétaire du serveur
    if (!wanted) return open(sock);
    if (/^nouveautes?$/.test(wanted)) return sock.sendMessage(mine(), { text: nouveautes.show() });
    const rubrique = menu.find(args);
    if (rubrique) return open(sock, rubrique);
    if (wanted === 'texte') return openText(sock, liste.renderAll(entries(), main));
    const section = liste.findSection(args, main);
    if (section) return openText(sock, liste.renderSection(section, entries()));
    return sock.sendMessage(mine(), { text: `Je n'ai pas de rubrique « ${String(args).trim().slice(0, 40)} ». Essaie : ${menu.RUBRIQUES.map(({ names }) => `bot ${names[0]}`).join(', ')}.` });
}

// Les 4 affichages, pour choisir sur mon téléphone. Ici, un refus est dit, pas remplacé.
const testCommand = ({ sock }) => guarded(async () => {
    await clear(sock);
    const failed = [];
    for (const letter of view.VERSIONS) {
        try {
            await post(sock, menu.HOME, letter, letter);
        } catch (error) {
            if (live.isCut(error)) throw error;
            console.error(`Menu ${letter} :`, error);
            failed.push(`❌ ${letter} : ${error.message}`);
        }
    }
    if (failed.length) await sock.sendMessage(mine(), { text: failed.join('\n') });
});

// --- Mes réponses ----------------------------------------------------------------------

// choice : un choix de l'écran affiché. answer : mon message, à effacer.
const choose = (sock, token, find, answer) => guarded(async () => {
    const record = menus.get(token);
    const choice = record && find(screenOf(record.screen));
    if (choice?.turn && record.wants) turn({ ...choice.turn, on: record.wants.on });
    if (choice) await next(sock, token, choice.to);
    if (answer) await erase(sock, answer).catch((error) => console.error('Réponse au menu non effacée :', error.message));
});
const byNumber = (n) => ({ choices }) => choices.find((choice) => choice.n === n);

async function handleAnswer(sock, message) {
    if (!message.key.fromMe) return false;
    const click = view.clicked(message);
    if (click) { // un menu déjà remplacé, ou d'un autre compte : rien
        await line().last; // une réponse très rapide : le menu n'est peut-être pas encore noté
        if (menus.get(click.token)) await choose(sock, click.token, byNumber(click.n), message.key);
        return true;
    }
    const text = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
    if (!/^\s*\d\s*$/.test(text) || !inSelfChat(sock, message) || require('./repost').hasChoice()) return false;
    await line().last;
    const [token, record] = menus.entries().filter(([, one]) => one.version === 'D').sort(([, a], [, b]) => b.at - a.at)[0] || [];
    const quoted = message.message.extendedTextMessage?.contextInfo?.stanzaId;
    if (!record || Date.now() - record.at >= NUMBER_MS || (quoted && quoted !== record.key.id)) return false;
    const find = byNumber(Number(text));
    if (!find(screenOf(record.screen))) return false; // pas un choix de cet écran : un chiffre écrit pour moi
    await choose(sock, token, find, message.key);
    return true;
}

// Un vote au sondage (C), annoncé par messages.update
async function handleVotes(sock, updates) {
    if (!updates?.some(({ update }) => update?.pollUpdates)) return;
    await line().last;
    for (const { key, update } of updates || []) {
        const vote = update?.pollUpdates?.at(-1);
        const [token, record] = (vote && menus.entries().find(([, one]) => one.version === 'C' && one.key.id === key?.id)) || [];
        if (!record || !vote.pollUpdateMessageKey?.fromMe || Date.now() - Number(vote.senderTimestampMs || Date.now()) >= NUMBER_MS) continue;
        if (view.voted(screenOf(record.screen), vote.vote)) await choose(sock, token, (shown) => view.voted(shown, vote.vote));
    }
}

// Le sondage tel qu'il est parti : sans lui, WhatsApp ne laisse pas lire mon vote
function pollOf(id) {
    const raw = menus.values().find(({ key }) => key.id === id)?.raw;
    return raw ? proto.Message.decode(Buffer.from(raw, 'base64')) : undefined;
}

module.exports = helpCommand;
module.exports.open = open;
module.exports.handleVotes = handleVotes;
module.exports.pollOf = pollOf;
module.exports.intercept = handleAnswer;
// pour .testenvoi, vers un autre téléphone : ses réponses ne sont pas lues
module.exports.sendMenu = (sock, to) => sock.sendMessage(to, view.message(version(), menu.screen(menu.HOME), crypto.randomBytes(8).toString('hex')));
module.exports.commands = [
    { name: 'menu', aliases: ['help'], late: true, run: helpCommand },
    { name: 'bot', aliases: ['list'], noArgs: true, late: true, run: helpCommand },
    { name: 'testmenu', access: 'server', noArgs: true, run: testCommand }
];
module.exports.help = [
    { section: 'outils', part: 'Le bot', names: ['menu'], phrases: ['qu\'est-ce que tu sais faire ?', 'montre le menu des stickers'], text: 'Ouvre le menu dans ta discussion avec toi-même.', example: '.menu', options: ['bot statuts : ouvrir une rubrique directement', '.menu texte : toutes les fonctions en texte', '.menu groupes : celles des groupes'], tip: 'Toi seul peux t\'en servir.' },
    { section: 'outils', part: 'Le bot', names: ['bot'], title: 'Me parler', phrases: ['qu\'est-ce que tu sais faire ?'], text: 'Écris .bot, puis ce que tu veux. Seul, .bot ouvre le menu.', tip: 'Les phrases sont réservées au numéro relié au bot.' },
    { section: 'owner', names: ['testmenu'], phrases: ['teste le menu'], text: 'Envoie les 4 affichages du menu, avec leur lettre, pour choisir celui qui marche sur ton téléphone.', tip: 'Le choix se fait dans settings.js : menuVersion.' }
];
