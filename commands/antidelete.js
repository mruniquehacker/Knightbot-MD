// Messages supprimés (.sup), statuts supprimés (.statutsup) et sauvegarde des statuts (.statutsave).
// Tout arrive dans la discussion du bot avec lui-même.
// Aucun statut n'est marqué comme vu ici (jamais de readMessages).
const account = require('../lib/account');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { downloadContentFromMessage, extractMessageContent, proto } = require('@whiskeysockets/baileys');
const nameSearch = require('../lib/nameSearch');
const { unwrap, shapeOf } = require('../lib/messageContent');
const {
    getOwnerJid, getGroupName, resolvePhone, formatGmt, toNumber,
    identitiesOf, findRule, resolveTarget, isPhoneJid, digitsOf
} = require('./viewonce');

const configPath = () => account.dataPath('sup.json');
const storeDir = () => account.dataPath('sup-store');
// Mémoire de chaque compte
const memory = account.local(() => ({ indexes: {}, pending: new Map() }));
const STATUS_JID = 'status@broadcast';
const GROUP_STATUS = ['groupStatusMessage', 'groupStatusMessageV2'];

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
// fiche, média et son d'un sticker
const EXTENSIONS = ['json', 'bin', 'audio'];
const entrySize = (kind, name) => EXTENSIONS.reduce((total, ext) => total + sizeOf(fileOf(kind, name, ext)), 0);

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
            index.set(name, { time: entry.time, size: entrySize(kind, name) });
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
    for (const ext of EXTENSIONS) fs.rmSync(fileOf(kind, name, ext), { force: true });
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
    index.set(name, { time: entry.time, size: entrySize(kind, name) });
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

const IGNORED = ['messageContextInfo', 'senderKeyDistributionMessage', 'protocolMessage', 'reactionMessage',
    'encReactionMessage', 'pollUpdateMessage', 'keepInChatMessage', 'pinInChatMessage',
    'secretEncryptedMessage', 'encEventResponseMessage', 'encCommentMessage',
    'fastRatchetKeySenderKeyDistributionMessage', 'statusLinkPreviewMetadata', 'statusStickerInteractionMessage'];

const LINK = proto.MessageAssociation.AssociationType;
// Versions meilleures : elles remplacent le média de la fiche
const BETTER_VERSIONS = [LINK.HD_IMAGE_DUAL_UPLOAD, LINK.HD_VIDEO_DUAL_UPLOAD, LINK.STREAMED_HD_VIDEO_DUAL_UPLOAD,
    LINK.ORIGINAL_IMAGE_DUAL_UPLOAD, LINK.ORIGINAL_VIDEO_DUAL_UPLOAD];
// Autres variantes (autre codec, partie animée d'une photo) : ce n'est pas un nouveau message
const OTHER_VERSIONS = [LINK.HEVC_VIDEO_DUAL_UPLOAD, LINK.AV1_VIDEO_DUAL_UPLOAD,
    LINK.STREAMED_HEVC_VIDEO_DUAL_UPLOAD, LINK.MOTION_PHOTO];

const MEDIA = {
    imageMessage: 'image', videoMessage: 'video', ptvMessage: 'ptv', audioMessage: 'audio',
    documentMessage: 'document', stickerMessage: 'sticker',
    instantImageMessage: 'image', instantVideoMessage: 'video'
};
// Seuls noms affichés : jamais un nom technique
const LABELS = {
    text: 'Texte', image: 'Photo', video: 'Vidéo', ptv: 'Vidéo', audio: 'Audio', voice: 'Vocal',
    document: 'Document', sticker: 'Sticker', contact: 'Contact', location: 'Position', poll: 'Sondage', album: 'Album'
};
const NOT_RECOVERED = '⚠️ Contenu non récupéré';

// -> { type, text, extra, media?, technical? } ou null si ce n'est pas un vrai message
function describeContent(message) {
    // les modèles et boutons sont ramenés à leur photo, vidéo ou texte
    const content = extractMessageContent(unwrap(message).content);
    if (!content) return null;
    const key = Object.keys(content).find((k) => content[k] !== undefined && content[k] !== null && !IGNORED.includes(k));
    if (!key) return null;
    const value = content[key];

    if (key === 'conversation') return { type: 'text', text: value };
    if (key === 'extendedTextMessage') {
        return { type: 'text', text: value.text || '', extra: { backgroundArgb: value.backgroundArgb, font: value.font } };
    }
    if (MEDIA[key]) {
        const sound = key === 'stickerMessage' ? value.audioMessage : null;
        return {
            type: MEDIA[key] === 'audio' && value.ptt ? 'voice' : MEDIA[key],
            text: value.caption || '',
            media: value,
            sound,
            extra: {
                mimetype: value.mimetype, fileName: value.fileName || value.title, ptt: !!value.ptt, gif: !!value.gifPlayback,
                sound: sound ? { mimetype: sound.mimetype, ptt: !!sound.ptt } : undefined
            }
        };
    }
    // pack de stickers : seul son nom est récupéré
    if (key === 'stickerPackMessage') return { type: 'sticker', text: value.name || '', technical: key };
    if (key === 'productMessage' && value.product?.productImage) {
        const text = [value.product.title, value.product.description, value.body].filter(Boolean).join('\n');
        return { ...describeContent({ imageMessage: value.product.productImage }), text };
    }
    // paiement : seule la note écrite compte
    if (value.noteMessage) return describeContent(value.noteMessage);
    if (key === 'albumMessage') return { type: 'album', text: '' };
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

    // message interactif avec un média en tête
    const header = value.header && Object.keys(MEDIA).find((k) => value.header[k]);
    if (header) return { ...describeContent({ [header]: value.header[header] }), text: value.body?.text || '' };
    const text = [value.name, value.groupName, value.title, value.orderTitle, value.description, value.body?.text, value.text,
        value.message, value.caption, value.selectedDisplayText, value.contentText,
        value.embeddedMusic?.title, value.embeddedMusic?.author,
        ...(value.submessages || []).map((part) => part.messageText)
    ].filter((t) => typeof t === 'string' && t).join('\n');
    return text ? { type: 'text', text } : { type: 'unknown', text: '', technical: key };
}

// De quoi retélécharger le média plus tard si le premier essai a échoué
function sourceOf(media) {
    if (!media.mediaKey) return undefined;
    return { url: media.url, directPath: media.directPath, mediaKey: Buffer.from(media.mediaKey).toString('base64') };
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

async function sendEntry(sock, kind, name, stored, head) {
    let entry = stored;
    const owner = getOwnerJid(sock);
    if (!owner) throw new Error('JID du compte du bot indisponible.');
    const send = async (content) => {
        const sent = await sock.sendMessage(owner, content);
        if (sent?.key?.id) (stored.copies ||= []).push(sent.key.id);
    };
    // fiche d'avant le déballage : son texte ne contient qu'un nom technique
    if (entry.type === 'other') entry = { ...entry, type: 'unknown', text: '', technical: entry.text };
    const full = entry.text ? `${head}\n📝 ${entry.text}` : head;
    const file = fileOf(kind, name, 'bin');
    const lost = () => {
        console.log(`[sup] contenu non récupéré (type technique : ${entry.technical || entry.type})`);
        return send({ text: `${full}\n${NOT_RECOVERED}` });
    };
    // dernier essai : WhatsApp garde souvent le fichier un moment après la suppression
    const available = async (target, source, type) => {
        if (!fs.existsSync(target) && source) {
            try {
                await downloadTo(source, type, target);
            } catch (error) {
                console.error('Nouveau téléchargement du média échoué :', error.message);
            }
        }
        return fs.existsSync(target);
    };
    const media = { url: file };
    const extra = entry.extra || {};

    if (Object.values(MEDIA).includes(entry.type) || entry.type === 'voice') {
        const found = await available(file, entry.source, entry.type);
        // sticker avec son : le sticker, puis le son dans un second message
        if (entry.type === 'sticker' && extra.sound) {
            if (found) {
                await send({ text: full });
                await send({ sticker: media });
            } else await lost();
            const audio = fileOf(kind, name, 'audio');
            if (await available(audio, entry.soundSource, 'audio')) {
                return send({ audio: { url: audio }, mimetype: extra.sound.mimetype || 'audio/ogg; codecs=opus', ptt: extra.sound.ptt });
            }
            console.log('[sup] son du sticker non récupéré');
            return send({ text: '⚠️ Son du sticker non récupéré' });
        }
        if (!found) return lost();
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

    if (entry.type === 'unknown' || entry.type === 'album' || (entry.type === 'text' && !entry.text)) return lost();
    await send({ text: full });
    if (entry.type === 'contact') {
        return send({ contacts: { displayName: entry.text || 'Contact', contacts: extra.contacts } });
    }
    if (entry.type === 'location') return send({ location: extra });
}

// ---------------------------------------------------------------------------
// Réception
// ---------------------------------------------------------------------------

async function storeIncoming(sock, message, described, association, groupStatus) {
    const key = message.key;
    // un statut de groupe arrive dans le groupe, mais suit les réglages des statuts
    const isStatus = key.remoteJid === STATUS_JID || groupStatus;
    const isGroup = key.remoteJid.endsWith('@g.us');
    const kind = isStatus ? 'statuses' : 'messages';

    const sender = isStatus || isGroup ? [key.participant, key.participantAlt] : [key.remoteJid, key.remoteJidAlt];
    const senderIds = sender.filter(Boolean);
    if (!senderIds.length) return;
    const chatIds = isGroup ? [key.remoteJid] : isStatus ? [] : senderIds;

    const time = (toNumber(message.messageTimestamp) * 1000) || Date.now();
    if (Date.now() - time > KINDS[kind].ttl) return;

    const watch = await isEnabled(sock, isStatus ? 'statutsup' : 'sup', senderIds, chatIds);
    const save = isStatus && await isEnabled(sock, 'statutsave', senderIds);
    if (!watch && !save) return;

    indexOf(kind); // crée le dossier
    let name = nameOf(key.id);
    let rank = 1;
    // Version HD d'une photo ou d'une vidéo : même fiche que la version normale
    if (association && [...BETTER_VERSIONS, ...OTHER_VERSIONS].includes(association.type)) {
        rank = BETTER_VERSIONS.includes(association.type) ? 2 : 0;
        name = nameOf(association.parentId);
        writeEntry(kind, nameOf(key.id), { time, alias: name });
    }

    const known = readEntry(kind, name);
    const better = !known || rank > known.rank;
    const albumName = association?.type === LINK.MEDIA_ALBUM ? nameOf(association.parentId) : null;
    const joinsAlbum = albumName && !known?.album;
    if (!better && !joinsAlbum && (!save || known.saved)) { // déjà traité
        if (!known.text && described.text) writeEntry(kind, name, { ...known, text: described.text });
        return;
    }

    const origin = {
        time, received: Date.now(), isStatus, groupStatus: groupStatus || undefined, senderIds, chatIds,
        group: isGroup ? key.remoteJid : null,
        pushName: (message.pushName || '').trim(),
        phone: await resolvePhone(sock, key, isStatus || isGroup)
    };
    const entry = known || { ...origin };
    if (better) {
        const { media, sound, type, extra, technical } = described;
        Object.assign(entry, {
            rank, type, extra, technical, text: described.text || entry.text || '', source: media && sourceOf(media),
            soundSource: sound ? sourceOf(sound) : undefined
        });
        for (const [part, partType, ext] of [[media, type, 'bin'], [sound, 'audio', 'audio']]) {
            if (!part) continue;
            try {
                await downloadTo(part, partType, fileOf(kind, name, ext));
            } catch (error) {
                console.error('Téléchargement du média échoué :', error.message);
            }
        }
    }

    // Élément d'un album : l'album retient la liste de ses éléments
    if (albumName) {
        entry.album = albumName;
        const album = readEntry(kind, entry.album) || { ...origin, type: 'album', text: '', rank: 0 };
        album.children = [...new Set([...(album.children || []), name])];
        writeEntry(kind, entry.album, album);
    }
    writeEntry(kind, name, entry);

    if (save && !entry.saved && entry.type !== 'album' && indexOf(kind).has(name)) {
        const label = LABELS[entry.type] ? ` (${LABELS[entry.type]})` : '';
        const head = await header(sock, `💾 *${statusName(entry)} sauvegardé*${label}`, entry);
        await sendEntry(sock, kind, name, entry, head);
        entry.saved = true;
        writeEntry(kind, name, entry);
    }
}

const statusName = (entry) => (entry.groupStatus ? 'Statut de groupe' : 'Statut');

// Fiche d'un message ou d'un statut ; suit le renvoi d'une version HD vers la version normale
function findEntry(kind, id) {
    const name = nameOf(id);
    const entry = readEntry(kind, name);
    if (!entry) return null;
    if (!entry.alias) return { kind, name, entry };
    const target = readEntry(kind, entry.alias);
    return target ? { kind, name: entry.alias, entry: target } : null;
}

// Envoie dans le self-chat un contenu qui vient d'être supprimé
async function forwardDeleted(sock, kind, name, entry, deletion) {
    const { isStatus } = entry;
    if (isStatus) {
        entry.revoked = true;
        writeEntry(kind, name, entry);
    }
    if (!(await isEnabled(sock, isStatus ? 'statutsup' : 'sup', entry.senderIds, entry.chatIds))) {
        if (isStatus) removeEntry(kind, name);
        return;
    }
    const labels = [LABELS[entry.type], entry.album ? 'album' : null].filter(Boolean).join(', ');
    const title = `🗑️ *${isStatus ? statusName(entry) : 'Message'} supprimé*${labels ? ` (${labels})` : ''}`;
    const head = await header(sock, title, entry, deletion.at, deletion.by);
    await sendEntry(sock, kind, name, entry, head);
    removeEntry(kind, name);
}

async function handleRevocation(sock, message, target) {
    const key = message.key;
    const isGroup = key.remoteJid.endsWith('@g.us');
    // dans un groupe, la suppression peut viser un message ou un statut de groupe
    const found = key.remoteJid === STATUS_JID ? findEntry('statuses', target.id)
        : findEntry('messages', target.id) || (isGroup ? findEntry('statuses', target.id) : null);
    if (!found) return; // jamais reçu, ou déjà envoyé avec son autre version ou son album
    const { kind, name, entry } = found;

    // la suppression doit venir de la même discussion (ou du même auteur pour un statut)
    const byAuthor = key.remoteJid === STATUS_JID;
    const origin = await identitiesOf(sock, byAuthor ? [key.participant, key.participantAlt]
        : isGroup ? [key.remoteJid] : [key.remoteJid, key.remoteJidAlt]);
    const expected = await identitiesOf(sock, byAuthor ? entry.senderIds : entry.chatIds);
    if (!origin.some((id) => expected.includes(id))) return;

    const deletion = { at: toNumber(message.messageTimestamp) || Date.now() / 1000, by: null };
    if (isGroup) {
        const author = await identitiesOf(sock, entry.senderIds);
        const deleter = await identitiesOf(sock, [key.participant, key.participantAlt]);
        if (deleter.length && !deleter.some((id) => author.includes(id))) {
            const phone = await resolvePhone(sock, key, true);
            deletion.by = message.pushName ? `${message.pushName} (${phone || 'numéro masqué'})` : phone || 'un administrateur';
        }
    }

    if (entry.type !== 'album') return forwardDeleted(sock, kind, name, entry, deletion);

    // Tout l'album : chaque élément qui n'a pas encore été envoyé
    for (const child of entry.children || []) {
        const element = readEntry(kind, child);
        if (element) await forwardDeleted(sock, kind, child, element, deletion);
    }
    // aucun élément reçu : on le dit quand même
    if (!entry.children?.length) return forwardDeleted(sock, kind, name, entry, deletion);
    removeEntry(kind, name);
}

// Les messages d'une même discussion passent l'un après l'autre : une suppression ou une
// version HD qui arrive pendant le téléchargement attend qu'il soit terminé.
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

        const queue = key.remoteJid === STATUS_JID ? `${STATUS_JID}:${key.participant}` : key.remoteJid;
        const { content, wrappers, association } = unwrap(message.message);
        const protocol = content?.protocolMessage;
        if (protocol) {
            if (protocol.type === 0 && protocol.key?.id) {
                jobs.push(inOrder(queue, () => handleRevocation(sock, message, protocol.key)));
            }
            continue;
        }
        // lus tout de suite : le message est modifié ensuite par le traitement des commandes
        const described = describeContent(message.message);
        if (!described) continue;
        const groupStatus = wrappers.some((wrapper) => GROUP_STATUS.includes(wrapper));
        if (described.type === 'unknown') console.log(`[sup] type inconnu, structure reçue : ${shapeOf(message.message)}`);
        if (described.type === 'sticker') {
            const shape = shapeOf(message.message);
            if (described.sound || shape.includes('audioStickerMessage')) console.log(`[sticker avec son] structure reçue : ${shape}`);
        }
        jobs.push(inOrder(queue, () => storeIncoming(sock, message, described, association, groupStatus)));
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
        .filter((status) => status.entry && !status.entry.alias)
};

module.exports = {
    statusStore,
    handleUpsert,
    handleSupCommand,
    // pour les tests
    _internal: { parseCommand, describeContent, prune, writeEntry, indexOf, loadConfig }
};

module.exports.intercept = handleSupCommand;

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "messages",
        "names": [
            "sup",
            "antidelete"
        ],
        "text": "Quand quelqu’un supprime un message, tu le reçois dans ta discussion avec toi-même.",
        "example": ".sup off ici",
        "options": [
            ".sup on / .sup off : réglage général",
            ".sup off <nom ou numéro> : pour une personne",
            ".sup off <nom ou lien de groupe> : pour un groupe",
            ".sup off ici : la discussion actuelle",
            ".sup reset <cible> : retirer l’exception",
            ".sup reset : revenir au départ",
            ".sup liste : voir les réglages"
        ],
        "tip": "Les messages sont gardés 72 heures.",
        "who": "owner"
    },
    {
        "section": "statuts",
        "names": [
            "statutsup"
        ],
        "text": "Quand un statut (ou un statut de groupe) est supprimé, tu le reçois.",
        "example": ".statutsup off Godwin",
        "options": [
            "on / off : réglage général",
            "off <contact> ou off ici : exception",
            "reset <contact>, liste"
        ],
        "tip": "Les statuts sont gardés 24 heures.",
        "who": "owner"
    },
    {
        "section": "statuts",
        "names": [
            "statutsave"
        ],
        "text": "Enregistre chaque statut dès sa publication dans ta discussion avec toi-même. Coupé au départ.",
        "example": ".statutsave on Godwin",
        "options": [
            "on / off : réglage général",
            "on <contact> : seulement cette personne",
            "reset <contact>, liste"
        ],
        "tip": "En phrase : « .bot enregistre les statuts de Godwin ». Les statuts ne sont jamais marqués comme vus.",
        "who": "owner"
    }
];
