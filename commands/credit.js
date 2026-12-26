// .credit : mention « 🔁 repris chez <nom> » sous MES statuts quand un autre utilisateur du bot les republie.
// C'est le réglage de l'auteur du statut qui compte, jamais celui de la personne qui republie.
// Fichier data/credit.json de chaque compte ; relu à chaque publication, car l'auteur et la personne
// qui republie peuvent être dans deux processus différents.
const account = require('../lib/account');
const fs = require('fs');
const path = require('path');
const { getOwnerJid } = require('./viewonce');

const NAME_MAX = 40;
const fileOf = (number) => path.join(account.dirOf(number), 'data', 'credit.json');

function read(number) {
    try {
        const { enabled, name } = JSON.parse(fs.readFileSync(fileOf(number), 'utf8'));
        return { enabled: enabled === true, name: typeof name === 'string' && name ? name : null };
    } catch (error) {
        if (error.code !== 'ENOENT') console.error(`[${number}] Réglage .credit illisible :`, error.message);
        return { enabled: false, name: null };
    }
}

function save(changes) {
    const { number } = account.current();
    const next = { ...read(number), ...changes };
    fs.mkdirSync(path.dirname(fileOf(number)), { recursive: true });
    fs.writeFileSync(fileOf(number), JSON.stringify(next, null, 2));
    return next;
}

// Une seule ligne, sans caractère invisible
const clean = (text) => String(text || '').replace(/[\p{Cc}\p{Zl}\p{Zp}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/\s+/g, ' ').trim();

// Le compte du bot qui correspond à l'auteur, par son numéro ou son @lid
function accountOf(ids) {
    return account.list().find((number) => ids.includes(`${number}@s.whatsapp.net`)) ||
        account.list().find((number) => ids.includes(account.info(number)?.lid)) || null;
}

/**
 * ids : tous les identifiants connus de l'auteur ; publicName : son nom WhatsApp public.
 * Renvoie le nom à afficher, ou null : auteur non relié, coupé (.unpair), ou option non activée.
 */
function creditFor(ids, publicName) {
    const number = accountOf(ids);
    if (!number || account.info(number)?.disabled) return null;
    const { enabled, name } = read(number);
    return enabled ? name || clean(publicName).slice(0, NAME_MAX) || null : null;
}

const lineFor = (name) => `🔁 repris chez ${name}`;

function setEnabled(sock, on) {
    const { name } = save({ enabled: on });
    if (!on) return '❌ Mention coupée : tes statuts sont republiés à l\'identique.';
    return '✅ Mention activée. Quand un utilisateur du bot republie un de tes statuts (texte, photo ou vidéo), il se termine par :\n' +
        `« ${lineFor(name || clean(sock.user?.name) || '<ton nom WhatsApp>')} »` +
        (name ? '' : '\nPour choisir un autre nom : .credit nom <pseudo>');
}

function setName(text) {
    const name = clean(text);
    if (!name) return 'Écris le nom à afficher : .credit nom <pseudo>';
    if ([...name].length > NAME_MAX) return `❌ Nom trop long : ${NAME_MAX} caractères au plus.`;
    if (/https?:|www\.|\.(com|net|org|me)\b/i.test(name)) return '❌ Un nom seulement, pas de lien.';
    const { enabled } = save({ name });
    return `✅ Nom affiché : ${name}` + (enabled ? '' : '\nLa mention est coupée pour l\'instant : .credit on pour l\'activer.');
}

function showState() {
    const { enabled, name } = read(account.current().number);
    return [
        '🔁 *Mention quand on republie tes statuts*',
        `Réglage : ${enabled ? '✅ activé' : '❌ coupé'}`,
        `Nom affiché : ${name || 'ton nom WhatsApp'}`,
        '',
        '.credit on  /  .credit off',
        '.credit nom <pseudo> : choisir le nom affiché'
    ].join('\n');
}

// Renvoie true si le message était .credit, envoyé par moi. Réponse dans le self-chat, comme les autres réglages.
async function handleCreditCommand(sock, message) {
    if (!message.key.fromMe) return false;
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    const command = text.match(/^\.\s*cr[eé]dit(?:\s+([\s\S]*))?$/i);
    if (!command) return false;
    const args = (command[1] || '').trim();
    const named = args.match(/^nom(?:\s+([\s\S]*))?$/i);

    let reply;
    try {
        if (/^on$/i.test(args)) reply = setEnabled(sock, true);
        else if (/^off$/i.test(args)) reply = setEnabled(sock, false);
        else if (named) reply = setName(named[1]);
        else reply = showState();
    } catch (error) {
        console.error('Commande .credit échouée :', error);
        reply = '⚠️ Réglage non enregistré. Regarde le terminal du bot.';
    }
    await sock.sendMessage(getOwnerJid(sock), { text: reply });
    return true;
}

module.exports = { creditFor, lineFor, setEnabled };
module.exports.intercept = handleCreditCommand;

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts',
    names: ['credit'],
    text: 'Ajoute « 🔁 repris chez <ton nom> » quand un autre utilisateur du bot republie un de tes statuts. Coupé au départ.',
    example: '.credit on',
    options: ['.credit on / .credit off', '.credit nom <pseudo> : le nom affiché', '.credit : voir le réglage'],
    tip: 'En phrase : « .bot active la mention quand on reposte mes statuts ».',
    who: 'owner'
}];
