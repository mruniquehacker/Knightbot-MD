// Messages supprimés (.sup), statuts supprimés (.statutsup) et sauvegarde des statuts (.statutsave).
// Tout arrive dans la discussion du bot avec lui-même.
// Aucun statut n'est marqué comme vu ici (jamais de readMessages).
const account = require('../lib/account');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const nameSearch = require('../lib/nameSearch');
const {
    getOwnerJid, getGroupName, resolvePhone, formatGmt, toNumber,
    identitiesOf, findRule, resolveTarget, isPhoneJid, digitsOf
} = require('./viewonce');

const configPath = () => account.dataPath('sup.json');
const storeDir = () => account.dataPath('sup-store');
// Mémoire de chaque compte
const memory = account.local(() => ({ indexes: {}, pending: new Map() }));
const STATUS_JID = 'status@broadcast';

const HOUR = 3600 * 1000;
const MB = 1024 * 1024;
const KINDS = {
    messages: { ttl: 72 * HOUR, maxBytes: 500 * MB },
    statuses: { ttl: 24 * HOUR, maxBytes: 500 * MB }
};
const MAX_MEDIA_BYTES = 100 * MB; // au-delà, seul le texte est gardé

// ---------------------------------------------------------------------------
// Réglages : sup.json du compte
// ---------------------------------------------------------------------------

const FEATURES = {
    sup: { on: true, title: 'Messages supprimés' },
    statutsup: { on: true, title: 'Statuts supprimés' },
    statutsave: { on: false, title: 'Sauvegarde des statuts' }
};

function loadConfig() {
    let data = {};
    try {
        data = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('Réglages .sup illisibles :', error.message);
    }
    const config = {};
    for (const [name, feature] of Object.entries(FEATURES)) {
        config[name] = {
            enabled: typeof data[name]?.enabled === 'boolean' ? data[name].enabled : feature.on,
            rules: Array.isArray(data[name]?.rules) ? data[name].rules : []
        };
    }
    return config;
}

function saveConfig(config) {
    fs.mkdirSync(account.current().dataDir, { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
}

// Priorité : règle du contact, puis règle de la discussion, puis réglage général.
async function isEnabled(sock, name, senderJids, chatJids = []) {
    const { enabled, rules } = loadConfig()[name];
    if (!rules.length) return enabled;
    const contactRule = findRule({ rules }, 'contact', await identitiesOf(sock, senderJids));
    if (contactRule) return contactRule.on;
    const chatRule = findRule({ rules }, 'chat', await identitiesOf(sock, chatJids));
    return chatRule ? chatRule.on : enabled;
}

// ---------------------------------------------------------------------------
// Stockage sur disque : un fichier .json par message, plus .bin pour le média
// ---------------------------------------------------------------------------

const nameOf = (id) => crypto.createHash('sha1').update(String(id)).digest('hex');
const fileOf = (kind, name, ext) => path.join(storeDir(), kind, `${name}.${ext}`);
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch (_) { return 0; } };

function indexOf(kind) {
    const { indexes } = memory(); // kind -> Map(nom -> { time, size })
    if (indexes[kind]) return indexes[kind];
    const dir = path.join(storeDir(), kind);
    fs.mkdirSync(dir, { recursive: true });
    const index = new Map();
    for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.json')) continue;
        const name = file.slice(0, -5);
        try {
            const entry = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
            index.set(name, { time: entry.time, size: sizeOf(fileOf(kind, name, 'json')) + sizeOf(fileOf(kind, name, 'bin')) });
        } catch (_) {
            fs.rmSync(path.join(dir, file), { force: true });
        }
    }
    // médias ou fichiers partiels sans fiche (arrêt brutal)
    for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.json') && !index.has(file.split('.')[0])) fs.rmSync(path.join(dir, file), { force: true });
    }
    indexes[kind] = index;
    return index;
}

function removeEntry(kind, name) {
    fs.rmSync(fileOf(kind, name, 'json'), { force: true });
    fs.rmSync(fileOf(kind, name, 'bin'), { force: true });
    indexOf(kind).delete(name);
}

// Efface ce qui a expiré, puis les plus anciens tant que la limite de taille est dépassée
function prune(kind, now = Date.now(), limits = KINDS[kind]) {
    const index = indexOf(kind);
    let total = 0;
    for (const [name, info] of [...index]) {
        if (now - info.time > limits.ttl) removeEntry(kind, name);
        else total += info.size;
    }
    if (total <= limits.maxBytes) return;
    for (const [name, info] of [...index].sort((a, b) => a[1].time - b[1].time)) {
        removeEntry(kind, name);
        total -= info.size;
        if (total <= limits.maxBytes) break;
    }
}

function writeEntry(kind, name, entry) {
    const index = indexOf(kind);
    const file = fileOf(kind, name, 'json');
    fs.writeFileSync(file, JSON.stringify(entry));
    index.set(name, { time: entry.time, size: sizeOf(file) + sizeOf(fileOf(kind, name, 'bin')) });
    prune(kind);
}

function readEntry(kind, name) {
    const info = indexOf(kind).get(name);
    if (!info) return null;
    if (Date.now() - info.time > KINDS[kind].ttl) {
        removeEntry(kind, name);
        return null;
    }
    try {
        return JSON.parse(fs.readFileSync(fileOf(kind, name, 'json'), 'utf8'));
    } catch (_) {
        return null;
    }
}

setInterval(() => account.forEach(() => {
    for (const kind of Object.keys(KINDS)) {
        try { prune(kind); } catch (error) { console.error('Nettoyage .sup échoué :', error.message); }
    }
}), 10 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// Lecture du contenu d'un message
// ---------------------------------------------------------------------------

const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension',
    'documentWithCaptionMessage', 'editedMessage', 'lottieStickerMessage'];
const IGNORED = ['messageContextInfo', 'senderKeyDistributionMessage', 'protocolMessage', 'reactionMessage',
    'encReactionMessage', 'pollUpdateMessage', 'keepInChatMessage', 'pinInChatMessage'];

function unwrap(message) {
    let content = message;
    for (let depth = 0; depth < 6 && content; depth++) {
        const wrapper = WRAPPERS.find((key) => content[key]?.message);
        if (!wrapper) break;
        content = content[wrapper].message;
    }
    return content;
}

const MEDIA = {
    imageMessage: 'image', videoMessage: 'video', ptvMessage: 'ptv', audioMessage: 'audio',
    documentMessage: 'document', stickerMessage: 'sticker'
};
const LABELS = {
    text: 'texte', image: 'photo', video: 'vidéo', ptv: 'message vidéo', audio: 'audio', voice: 'vocal',
    document: 'document', sticker: 'sticker', contact: 'contact', location: 'position', poll: 'sondage', other: 'autre'
};

// -> { type, text, extra, media? } ou null si ce n'est pas un vrai message
function describeContent(message) {
    const content = unwrap(message);
    if (!content) return null;
    const key = Object.keys(content).find((k) => content[k] && !IGNORED.includes(k));
    if (!key) return null;
    const value = content[key];

    if (key === 'conversation') return { type: 'text', text: value };
    if (key === 'extendedTextMessage') {
        return { type: 'text', text: value.text || '', extra: { backgroundArgb: value.backgroundArgb, font: value.font } };
    }
    if (MEDIA[key]) {
        return {
            type: MEDIA[key] === 'audio' && value.ptt ? 'voice' : MEDIA[key],
            text: value.caption || '',
            media: value,
            extra: { mimetype: value.mimetype, fileName: value.fileName || value.title, ptt: !!value.ptt, gif: !!value.gifPlayback }
        };
    }
    if (key === 'contactMessage' || key === 'contactsArrayMessage') {
        const list = key === 'contactMessage' ? [value] : value.contacts || [];
        return {
            type: 'contact',
            text: list.map((c) => c.displayName).filter(Boolean).join(', '),
            extra: { contacts: list.map((c) => ({ displayName: c.displayName, vcard: c.vcard })) }
        };
    }
    if (key === 'locationMessage' || key === 'liveLocationMessage') {
        return {
            type: 'location',
            text: [value.name, value.address, value.caption].filter(Boolean).join('\n'),
            extra: { degreesLatitude: value.degreesLatitude, degreesLongitude: value.degreesLongitude, name: value.name, address: value.address }
        };
    }
    if (key.startsWith('pollCreationMessage')) {
        const options = (value.options || []).map((o) => o.optionName);
        return { type: 'poll', text: `${value.name}\n${options.map((o) => `• ${o}`).join('\n')}` };
    }
    const text = value.text || value.caption || value.selectedDisplayText || value.contentText || value.name || value.groupName || '';
    return { type: 'other', text: `${text}\n(type : ${key})`.trim() };
}

async function downloadTo(media, type, file) {
    let size = 0;
    const limit = new Transform({
        transform(chunk, _encoding, done) {
            size += chunk.length;
            done(size > MAX_MEDIA_BYTES ? new Error('fichier trop volumineux') : null, chunk);
        }
    });
    const part = `${file}.part`;
    try {
        const stream = await downloadContentFromMessage(media, type === 'voice' ? 'audio' : type);
        await pipeline(stream, limit, fs.createWriteStream(part));
        fs.renameSync(part, file);
    } finally {
        fs.rmSync(part, { force: true });
    }
}

// ---------------------------------------------------------------------------
// Envoi dans le self-chat
// ---------------------------------------------------------------------------

async function contactLine(sock, entry) {
    const ids = await identitiesOf(sock, entry.senderIds);
    const saved = nameSearch.getContacts().find((c) => c.ids.some((id) => ids.includes(id)));
    const pn = ids.find(isPhoneJid);
    const phone = pn ? `+${digitsOf(pn)}` : entry.phone || 'numéro masqué par WhatsApp';
    const name = saved?.name || entry.pushName;
    return `👤 *Contact :* ${name ? `${name} (${phone})` : phone}`;
}

async function header(sock, title, entry, deletedAt, deletedBy) {
    const lines = [title, await contactLine(sock, entry)];
    if (entry.group) lines.push(`👥 *Groupe :* ${await getGroupName(sock, entry.group)}`);
    else if (!entry.isStatus) lines.push('💬 *Discussion privée*');
    lines.push(`🕒 *${entry.isStatus ? 'Publié' : 'Envoyé'} le :* ${formatGmt(entry.time / 1000)}`);
    if (deletedAt) lines.push(`🗑️ *Supprimé le :* ${formatGmt(deletedAt)}`);
    if (deletedBy) lines.push(`✂️ *Supprimé par :* ${deletedBy}`);
    return lines.join('\n');
}

async function sendEntry(sock, kind, name, entry, head) {
    const owner = getOwnerJid(sock);
    if (!owner) throw new Error('JID du compte du bot indisponible.');
    const send = async (content) => {
        const sent = await sock.sendMessage(owner, content);
        if (sent?.key?.id) (entry.copies ||= []).push(sent.key.id);
    };
    const full = entry.text ? `${head}\n📝 ${entry.text}` : head;
    const file = fileOf(kind, name, 'bin');
    const media = { url: file };
    const extra = entry.extra || {};

    if (Object.values(MEDIA).includes(entry.type) || entry.type === 'voice') {
        if (!fs.existsSync(file)) return send({ text: `${full}\n⚠️ Le média n'a pas pu être téléchargé.` });
        if (entry.type === 'image') return send({ image: media, caption: full });
        if (entry.type === 'video') {
            return send({ video: media, caption: full, mimetype: extra.mimetype || 'video/mp4', gifPlayback: extra.gif });
        }
        if (entry.type === 'document') {
            return send({ document: media, caption: full, mimetype: extra.mimetype || 'application/octet-stream', fileName: extra.fileName || 'document' });
        }
        // pas de légende possible : d'abord les informations, puis le fichier
        await send({ text: full });
        if (entry.type === 'sticker') return send({ sticker: media });
        if (entry.type === 'ptv') return send({ video: media, ptv: true });
        return send({ audio: media, mimetype: extra.mimetype || 'audio/ogg; codecs=opus', ptt: extra.ptt });
    }

    await send({ text: full });
    if (entry.type === 'contact') {
        return send({ contacts: { displayName: entry.text || 'Contact', contacts: extra.contacts } });
    }
    if (entry.type === 'location') return send({ location: extra });
}

// ---------------------------------------------------------------------------
// Réception
// ---------------------------------------------------------------------------

async function storeIncoming(sock, message, described) {
    const key = message.key;
    const isStatus = key.remoteJid === STATUS_JID;
    const isGroup = key.remoteJid.endsWith('@g.us');
    const kind = isStatus ? 'statuses' : 'messages';

    const sender = isStatus || isGroup ? [key.participant, key.participantAlt] : [key.remoteJid, key.remoteJidAlt];
    const senderIds = sender.filter(Boolean);
    if (!senderIds.length) return;
    const chatIds = isStatus ? [] : isGroup ? [key.remoteJid] : senderIds;

    const time = (toNumber(message.messageTimestamp) * 1000) || Date.now();
    if (Date.now() - time > KINDS[kind].ttl) return;

    const watch = await isEnabled(sock, isStatus ? 'statutsup' : 'sup', senderIds, chatIds);
    const save = isStatus && await isEnabled(sock, 'statutsave', senderIds);
    if (!watch && !save) return;

    const name = nameOf(key.id);
    const known = readEntry(kind, name);
    if (known && (!save || known.saved)) return; // déjà traité

    const entry = known || {
        time, received: Date.now(), isStatus, senderIds, chatIds,
        group: isGroup ? key.remoteJid : null,
        pushName: (message.pushName || '').trim(),
        phone: await resolvePhone(sock, key, isStatus || isGroup),
        type: described.type, text: described.text, extra: described.extra
    };

    indexOf(kind); // crée le dossier
    if (described.media && !fs.existsSync(fileOf(kind, name, 'bin'))) {
        try {
            await downloadTo(described.media, described.type, fileOf(kind, name, 'bin'));
        } catch (error) {
            console.error('Téléchargement du média échoué :', error.message);
        }
    }
    writeEntry(kind, name, entry);

    if (save && indexOf(kind).has(name)) {
        const head = await header(sock, `💾 *Statut sauvegardé* (${LABELS[entry.type]})`, entry);
        await sendEntry(sock, kind, name, entry, head);
        entry.saved = true;
        writeEntry(kind, name, entry);
    }
}

async function handleRevocation(sock, message, target) {
    const key = message.key;
    const isStatus = key.remoteJid === STATUS_JID;
    const isGroup = key.remoteJid.endsWith('@g.us');
    const kind = isStatus ? 'statuses' : 'messages';
    const name = nameOf(target.id);
    const entry = readEntry(kind, name);
    if (!entry) return;

    // la suppression doit venir de la même discussion (ou du même auteur pour un statut)
    const origin = await identitiesOf(sock, isStatus ? [key.participant, key.participantAlt]
        : isGroup ? [key.remoteJid] : [key.remoteJid, key.remoteJidAlt]);
    const expected = await identitiesOf(sock, isStatus ? entry.senderIds : entry.chatIds);
    if (!origin.some((id) => expected.includes(id))) return;

    if (isStatus) {
        entry.revoked = true;
        writeEntry(kind, name, entry);
    }
    if (!(await isEnabled(sock, isStatus ? 'statutsup' : 'sup', entry.senderIds, entry.chatIds))) {
        if (isStatus) removeEntry(kind, name);
        return;
    }

    let deletedBy = null;
    if (isGroup) {
        const author = await identitiesOf(sock, entry.senderIds);
        const deleter = await identitiesOf(sock, [key.participant, key.participantAlt]);
        if (deleter.length && !deleter.some((id) => author.includes(id))) {
            const phone = await resolvePhone(sock, key, true);
            deletedBy = message.pushName ? `${message.pushName} (${phone || 'numéro masqué'})` : phone || 'un administrateur';
        }
    }

    const title = `${isStatus ? '🗑️ *Statut supprimé*' : '🗑️ *Message supprimé*'} (${LABELS[entry.type]})`;
    const head = await header(sock, title, entry, toNumber(message.messageTimestamp) || Date.now() / 1000, deletedBy);
    await sendEntry(sock, kind, name, entry, head);
    removeEntry(kind, name);
}

// Les opérations sur un même message passent l'une après l'autre : une suppression
// qui arrive pendant le téléchargement attend qu'il soit terminé.
function inOrder(id, task) {
    const { pending } = memory();
    const next = (pending.get(id) || Promise.resolve())
        .then(task)
        .catch((error) => console.error('Erreur .sup / statuts :', error.message))
        .finally(() => { if (pending.get(id) === next) pending.delete(id); });
    pending.set(id, next);
    return next;
}

// Appelé par index.js pour TOUS les messages et statuts, quel que soit le mode du bot
function handleUpsert(sock, { messages }) {
    const jobs = [];
    for (const message of messages || []) {
        const key = message?.key;
        if (!key?.id || !key.remoteJid || key.fromMe || !message.message) continue;
        if (key.remoteJid.endsWith('@newsletter')) continue;
        if (key.remoteJid.endsWith('@broadcast') && key.remoteJid !== STATUS_JID) continue;

        const protocol = unwrap(message.message)?.protocolMessage;
        if (protocol) {
            if (protocol.type === 0 && protocol.key?.id) {
                jobs.push(inOrder(protocol.key.id, () => handleRevocation(sock, message, protocol.key)));
            }
            continue;
        }
        const described = describeContent(message.message);
        if (described) jobs.push(inOrder(key.id, () => storeIncoming(sock, message, described)));
    }
    return Promise.all(jobs);
}

// ---------------------------------------------------------------------------
// Commandes (réservées au compte lié au bot, réponse dans le self-chat)
// ---------------------------------------------------------------------------

const state = (on) => (on ? '✅ activé' : '❌ coupé');

function helpText(name) {
    const lines = [
        `⚙️ *${FEATURES[name].title}*`,
        `.${name} on  /  .${name} off : réglage général`,
        `.${name} off godwin : par nom (même approximatif) ou par numéro`,
        `.${name} off ici : ${name === 'sup' ? 'la discussion ou le groupe actuel' : 'le contact de cette discussion'}`
    ];
    if (name === 'sup') lines.push('.sup off <nom ou lien de groupe> : un groupe');
    lines.push(`.${name} reset <cible> : retirer l'exception`,
        `.${name} reset : revenir au réglage de départ, sans exception`,
        `.${name} liste : voir les réglages`);
    return lines.join('\n');
}

function describeSettings(name) {
    const { enabled, rules } = loadConfig()[name];
    const lines = [`⚙️ *${FEATURES[name].title}*`, `Réglage général : ${state(enabled)}`];
    if (!rules.length) lines.push('Aucune exception.');
    else lines.push('', '*Exceptions :*', ...rules.map((rule) => `• ${rule.label} : ${state(rule.on)}`));
    return lines.join('\n');
}

function setGeneral(name, on) {
    const config = loadConfig();
    config[name].enabled = on;
    saveConfig(config);
    return `${FEATURES[name].title} : ${state(on)} (réglage général).` +
        (config[name].rules.length ? `\nLes exceptions restent valables (.${name} liste).` : '');
}

async function setTarget(sock, message, name, action, target) {
    const peopleOnly = name !== 'sup';
    const found = await resolveTarget(sock, message, target, action, { command: `.${name}`, peopleOnly });
    if (found.error) return found.error;
    const { scope, ids, label } = found;

    const config = loadConfig();
    config[name].rules = config[name].rules.filter((rule) => !rule.ids.some((id) => ids.includes(id)));
    if (action !== 'reset') config[name].rules.push({ scope, ids, on: action === 'on', label });
    saveConfig(config);

    if (action === 'reset') return `↩️ Exception retirée pour ${label}. Réglage général : ${state(config[name].enabled)}.`;
    return `${FEATURES[name].title} : ${state(action === 'on')} pour ${label}.`;
}

async function runCommand(sock, message, name, args) {
    const tokens = args.split(/\s+/).filter(Boolean);
    if (!tokens.length) return `${describeSettings(name)}\n\n${helpText(name)}`;
    const first = tokens[0].toLowerCase();
    const last = tokens[tokens.length - 1].toLowerCase();
    if (tokens.length === 1 && ['liste', 'list'].includes(first)) return describeSettings(name);

    const actions = ['on', 'off', 'reset'];
    let action, rest;
    if (actions.includes(first)) [action, rest] = [first, tokens.slice(1)];
    else if (actions.includes(last)) [action, rest] = [last, tokens.slice(0, -1)];
    else return helpText(name);
    const target = rest.join(' ');

    if (target) return setTarget(sock, message, name, action, target);
    if (action !== 'reset') return setGeneral(name, action === 'on');
    const config = loadConfig();
    config[name] = { enabled: FEATURES[name].on, rules: [] };
    saveConfig(config);
    return `↩️ ${FEATURES[name].title} : retour au réglage de départ (${state(FEATURES[name].on)}), exceptions effacées.`;
}

// ".bot (n')enregistre (plus) les statuts de <contact | tout le monde>"
const PHRASE = /^\.\s*bot\s+(n\s*['’]\s*)?enregistre(\s+plus)?\s+les\s+statuts?\s+(?:de\s+|d\s*['’]\s*)(.+?)[\s.!]*$/i;

function parseCommand(text) {
    const phrase = text.match(PHRASE);
    if (phrase && !phrase[1] === !phrase[2]) {
        const action = phrase[1] ? 'off' : 'on';
        const everyone = /^tout\s+le\s+monde$/i.test(phrase[3]);
        return { name: 'statutsave', args: everyone ? action : `${action} ${phrase[3]}` };
    }
    const command = text.match(/^\.\s*(sup|statutsup|statutsave|antidelete)(?:\s+([\s\S]*))?$/i);
    if (!command) return null;
    const name = command[1].toLowerCase();
    return { name: name === 'antidelete' ? 'sup' : name, args: (command[2] || '').trim() };
}

// Renvoie true si le message était une de ces commandes, envoyée par moi
async function handleSupCommand(sock, message) {
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    const command = parseCommand(text);
    if (!command || !message.key.fromMe) return false;

    const owner = getOwnerJid(sock);
    if (!owner) return true;
    let reply;
    try {
        reply = await runCommand(sock, message, command.name, command.args);
    } catch (error) {
        console.error('Commande .sup / statuts échouée :', error);
        reply = '⚠️ Réglage non enregistré. Regarde le terminal du bot.';
    }
    await sock.sendMessage(owner, { text: reply });
    return true;
}

// Statuts encore enregistrés (24 h), pour commands/repost.js
const statusStore = {
    nameOf,
    get: (name) => readEntry('statuses', name),
    file: (name) => fileOf('statuses', name, 'bin'),
    all: () => [...indexOf('statuses').keys()]
        .map((name) => ({ name, entry: readEntry('statuses', name) }))
        .filter((status) => status.entry)
};

module.exports = {
    statusStore,
    handleUpsert,
    handleSupCommand,
    // pour les tests
    _internal: { parseCommand, describeContent, prune, writeEntry, indexOf, loadConfig }
};

module.exports.intercept = handleSupCommand;
