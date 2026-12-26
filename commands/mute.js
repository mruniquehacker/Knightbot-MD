const account = require('../lib/account');
const isAdmin = require('../lib/isAdmin');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const alerts = require('../lib/alerts');
const { reasonOf } = require('../lib/groupMembers');

async function muteCommand(sock, chatId, senderId, message, durationInMinutes) {
    

    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
    if (!isBotAdmin) {
        await sock.sendMessage(chatId, { text: 'Please make the bot an admin first.' }, { quoted: message });
        return;
    }

    if (!isSenderAdmin) {
        await sock.sendMessage(chatId, { text: 'Only group admins can use the mute command.' }, { quoted: message });
        return;
    }

    const reply = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    if (durationInMinutes > MAX_MINUTES) {
        return reply(`❌ ${durationInMinutes} minutes, c'est trop long : ${MAX_MINUTES} au plus (30 jours). Le groupe n'est pas fermé.`);
    }
    try {
        // L'heure de réouverture est notée AVANT de fermer : un arrêt du bot ne laisse pas le groupe fermé
        plan(chatId, durationInMinutes > 0 ? { until: Date.now() + durationInMinutes * 60000 } : null);
        try {
            await sock.groupSettingUpdate(chatId, 'announcement');
        } catch (error) {
            plan(chatId, null);
            throw error;
        }
        await reply(durationInMinutes > 0 ? `The group has been muted for ${durationInMinutes} minutes.` : 'The group has been muted.');
    } catch (error) {
        console.error('Error muting/unmuting the group:', error);
        await reply(`❌ Je n'ai pas pu fermer le groupe : ${reasonOf(error)}.`);
    }
}

// ---------------------------------------------------------------------------
// Réouvertures prévues : mutes.json du compte { groupe: { until, tries } }
// ---------------------------------------------------------------------------

const MAX_MINUTES = 30 * 24 * 60;
const RETRY_MS = 5 * 60 * 1000;
const MAX_WAIT_MS = 6 * 3600 * 1000;
const MAX_TRIES = 3;
const file = () => account.dataPath('mutes.json');
const timers = account.local(() => new Map());

// Note (ou annule, avec null) la réouverture d'un groupe
function plan(chatId, entry) {
    jsonFile.update(file(), {}, (data) => {
        if (entry) data[chatId] = entry;
        else delete data[chatId];
    });
    clearTimeout(timers().get(chatId));
    timers().delete(chatId);
    if (entry) arm(chatId, entry.until - Date.now());
}

function arm(chatId, delayMs) {
    clearTimeout(timers().get(chatId));
    const timer = setTimeout(() => reopen(chatId).catch((error) => console.error('Réouverture du groupe :', error)),
        Math.min(Math.max(0, delayMs), MAX_WAIT_MS));
    timer.unref?.();
    timers().set(chatId, timer);
}

async function reopen(chatId) {
    const entry = jsonFile.read(file(), {})[chatId];
    if (!entry) return;
    if (Date.now() < entry.until) return arm(chatId, entry.until - Date.now());
    const sock = live.socket();
    if (!sock) return; // hors ligne : repris à la prochaine connexion
    try {
        await sock.groupSettingUpdate(chatId, 'not_announcement');
    } catch (error) {
        if (live.isCut(error)) return;
        const tries = (entry.tries || 0) + 1;
        const again = tries < MAX_TRIES;
        plan(chatId, again ? { until: Date.now() + RETRY_MS, tries } : null);
        if (tries > 1 && again) return; // déjà dit
        const { subject } = await sock.groupMetadata(chatId).catch(() => ({}));
        return alerts.tell(`⚠️ Je n'ai pas pu rouvrir le groupe ${subject ? `« ${subject} »` : 'fermé par .mute'} : ${reasonOf(error)}. ` +
            (again ? 'Je réessaie dans 5 minutes.' : 'J\'arrête d\'essayer : rouvre-le toi-même.'));
    }
    plan(chatId, null);
    await sock.sendMessage(chatId, { text: 'The group has been unmuted.' });
}

// À chaque connexion : les groupes dont l'heure est passée, et ceux à venir
function resume() {
    for (const [chatId, entry] of Object.entries(jsonFile.read(file(), {}))) arm(chatId, entry.until - Date.now());
}

module.exports = muteCommand;
module.exports.resume = resume;
module.exports.cancel = (chatId) => plan(chatId, null);

module.exports.commands = [{
    name: 'mute', botAdmin: true, senderAdmin: true,
    run: async (c) => {
        const argument = c.userMessage.split(/\s+/)[1];
        const minutes = argument === undefined ? undefined : parseInt(argument, 10);
        if (argument !== undefined && (isNaN(minutes) || minutes <= 0)) {
            return c.sock.sendMessage(c.chatId, { text: 'Please provide a valid number of minutes or use .mute with no number to mute immediately.' }, { quoted: c.message });
        }
        await muteCommand(c.sock, c.chatId, c.senderId, c.message, minutes);
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "mute"
        ],
        "phrases": ["ferme le groupe", "ferme le groupe pendant 30 minutes"],
        "text": "Ferme le groupe : seuls les admins peuvent écrire.",
        "example": ".mute 30",
        "options": [
            ".mute : sans limite",
            ".mute <minutes> : rouvre ensuite"
        ],
        "part": "Discussion"
    }
];
