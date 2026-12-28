// Messages supprimés (.sup), statuts supprimés (.statutsup) et sauvegarde des statuts (.statutsave).
// Tout arrive dans la discussion du bot avec lui-même.
// Aucun statut n'est marqué comme vu ici (jamais de readMessages).
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const fs = require('fs');
const { extractMessageContent, downloadContentFromMessage, proto } = require('@whiskeysockets/baileys');
const store = require('../lib/messageStore');
const lightweightStore = require('../lib/lightweight_store');
const nameSearch = require('../lib/nameSearch');
const { unwrap, shapeOf } = require('../lib/messageContent');
const {
    getOwnerJid, getGroupName, resolvePhone, formatGmt, toNumber,
    identitiesOf, findRule, resolveTarget, isPhoneJid, digitsOf
} = require('./viewonce');

const configPath = () => account.dataPath('sup.json');
// Mémoire de chaque compte. pending : files d'attente ; caught : statuts reçus hors ligne depuis
// la connexion ; unreadable : ceux que WhatsApp doit renvoyer
const memory = account.local(() => ({ pending: new Map(), caught: 0, unreadable: new Set() }));
const STATUS_JID = 'status@broadcast';
const MINE = 'mes-statuts'; // file d'attente
const GROUP_STATUS = ['groupStatusMessage', 'groupStatusMessageV2'];

const { KINDS, nameOf, fileOf, indexOf, prune, readEntry, writeEntry, forget } = store;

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
        data = jsonFile.read(configPath(), {});
    } catch (error) {
        console.error('Réglages .sup illisibles :', error.message);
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
    jsonFile.write(configPath(), config);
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
        return { type: 'text', text: value.text || '', extra: { backgroundArgb: value.backgroundArgb, textArgb: value.textArgb, font: value.font } };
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
                seconds: value.seconds, width: value.width, height: value.height,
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

// Médias attendus d'une fiche : [{ ext, media, type }]
function mediaParts(type, media, sound) {
    return [{ ext: 'bin', media, type }, { ext: 'audio', media: sound, type: 'audio' }].filter((part) => part.media);
}

// Attend le média en cours de téléchargement, ou le retélécharge depuis le message brut s'il manque.
// WhatsApp garde souvent le fichier un moment, même après la suppression.
async function ensureMedia(kind, name, entry) {
    let parts = null;
    for (const ext of ['bin', 'audio']) {
        await store.settled(kind, name, ext);
        if (store.hasFile(kind, name, ext) || !(ext === 'bin' ? entry.source : entry.soundSource)) continue;
        if (!parts) {
            const raw = store.readRaw(kind, name);
            const described = raw && describeContent(raw);
            parts = mediaParts(entry.type, described?.media || entry.source, described?.sound || entry.soundSource);
        }
        const part = parts.find((p) => p.ext === ext);
        if (!part) continue;
        try {
            await store.download(kind, name, ext, part.media, part.type);
        } catch (error) {
            console.error('Nouveau téléchargement du média échoué :', error.message);
        }
    }
}

// Le son d'un sticker, d'après l'identifiant de son message : WhatsApp cite un sticker sans son son.
// { known : message retrouvé, sound : Buffer, lost : il avait un son, mais le fichier a disparu }
async function stickerSound(id) {
    if (!id) return { known: false };
    const name = nameOf(id);
    for (const kind of ['messages', 'deleted', 'statuses']) {
        const entry = readEntry(kind, name);
        if (!entry) continue;
        if (!entry.extra?.sound) return { known: true };
        await ensureMedia(kind, name, entry);
        return store.hasFile(kind, name, 'audio') ? { known: true, sound: fs.readFileSync(fileOf(kind, name, 'audio')) } : { known: true, lost: true };
    }
    // envoyé par moi ou par le bot : les derniers messages de chaque discussion
    const mine = Object.values(lightweightStore.current().messages).flat().find((message) => message.key?.id === id);
    if (!mine) return { known: false };
    const audio = unwrap(mine.message).content?.stickerMessage?.audioMessage;
    if (!audio) return { known: true };
    try {
        const { mediaKey } = audio; // relu du disque, ce n'est plus un Buffer
        const key = typeof mediaKey === 'string' ? Buffer.from(mediaKey, 'base64') : Buffer.from(mediaKey?.data || Object.values(mediaKey));
        const chunks = [];
        for await (const chunk of await downloadContentFromMessage({ ...audio, mediaKey: key }, 'audio')) chunks.push(chunk);
        return { known: true, sound: Buffer.concat(chunks) };
    } catch (error) {
        console.error('Son du sticker non récupéré :', error.message);
        return { known: true, lost: true };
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
    const media = { url: file };
    const extra = entry.extra || {};

    if (Object.values(MEDIA).includes(entry.type) || entry.type === 'voice') {
        await ensureMedia(kind, name, entry);
        const found = fs.existsSync(file);
        // sticker avec son : le sticker, puis le son dans un second message
        if (entry.type === 'sticker' && extra.sound) {
            if (found) {
                await send({ text: full });
                await send({ sticker: media });
            } else await lost();
            const audio = fileOf(kind, name, 'audio');
            if (fs.existsSync(audio)) {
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

// Écrit la fiche et le message brut dès la réception ; le média suit, sans bloquer les messages suivants.
// Renvoie ce qui continue ensuite : { media, sent }
async function storeIncoming(sock, message, { described, association, groupStatus, raw, offline }) {
    const key = message.key;
    const mine = !!key.fromMe; // mon statut, publié depuis mon téléphone ou par le bot : seulement gardé
    // un statut de groupe arrive dans le groupe, mais suit les réglages des statuts
    const isStatus = key.remoteJid === STATUS_JID || groupStatus;
    const isGroup = key.remoteJid.endsWith('@g.us');
    const kind = mine ? 'mine' : isStatus ? 'statuses' : 'messages';

    const sender = mine ? [getOwnerJid(sock)] : isStatus || isGroup ? [key.participant, key.participantAlt] : [key.remoteJid, key.remoteJidAlt];
    const senderIds = sender.filter(Boolean);
    if (!senderIds.length) return {};
    const chatIds = isGroup ? [key.remoteJid] : isStatus ? [] : senderIds;

    const time = (toNumber(message.messageTimestamp) * 1000) || Date.now();
    if (Date.now() - time > KINDS[kind].ttl) return {};

    // Tout est enregistré (messages 72 h, statuts 24 h), quels que soient les réglages : .sup, .statutsup
    // et .statutsave ne décident que de ce qui est envoyé dans le self-chat, au moment de l'envoyer.
    const save = isStatus && !mine && await isEnabled(sock, 'statutsave', senderIds);

    let name = nameOf(key.id);
    let rank = 1;
    // Version HD d'une photo ou d'une vidéo : même fiche que la version normale
    if (association && [...BETTER_VERSIONS, ...OTHER_VERSIONS].includes(association.type)) {
        rank = BETTER_VERSIONS.includes(association.type) ? 2 : 0;
        name = nameOf(association.parentId);
        writeEntry(kind, nameOf(key.id), { time, alias: name });
    }
    if (store.isGone(kind, name)) return {}; // déjà supprimé et transmis : reçu une seconde fois

    const known = readEntry(kind, name);
    const better = !known || rank > known.rank;
    const albumName = association?.type === LINK.MEDIA_ALBUM ? nameOf(association.parentId) : null;
    const joinsAlbum = albumName && !known?.album;
    if (!better && !joinsAlbum && (!save || known.saved)) { // déjà traité
        if (!known.text && described.text) writeEntry(kind, name, { ...known, text: described.text });
        return {};
    }

    const origin = {
        time, received: Date.now(), isStatus, groupStatus: groupStatus || undefined, senderIds, chatIds,
        group: isGroup ? key.remoteJid : null,
        pushName: (message.pushName || '').trim()
    };
    const entry = known || { ...origin };
    const { media, sound, type, extra, technical } = described;
    if (better) {
        Object.assign(entry, {
            rank, type, extra, technical, text: described.text || entry.text || '', source: media && sourceOf(media),
            soundSource: sound ? sourceOf(sound) : undefined
        });
        store.writeRaw(kind, name, raw);
    }
    // à envoyer : noté sur disque, pour le faire au prochain démarrage si le bot s'arrête avant
    const toSend = save && !entry.saved && entry.type !== 'album';
    if (toSend) entry.toSave = true;

    // Élément d'un album : l'album retient la liste de ses éléments
    if (albumName) {
        entry.album = albumName;
        const album = readEntry(kind, entry.album) || { ...origin, type: 'album', text: '', rank: 0 };
        album.children = [...new Set([...(album.children || []), name])];
        writeEntry(kind, entry.album, album);
    }
    writeEntry(kind, name, entry);
    if (offline && !known && isStatus && !mine && type !== 'album') memory().caught++;

    const downloads = better ? mediaParts(type, media, sound).map((part) =>
        store.download(kind, name, part.ext, part.media, part.type)
            .catch((error) => console.error('Téléchargement du média échoué :', error.message))) : [];
    const sent = toSend ? queueSave(sock, name, entry) : null;

    // Numéro ET @lid gardés dans la fiche : l'auteur est retrouvé même si la correspondance manque plus tard
    const ids = [...new Set([...entry.senderIds, ...await identitiesOf(sock, entry.senderIds)])];
    if (ids.length > entry.senderIds.length) store.update(kind, name, { senderIds: ids });

    return { media: Promise.all(downloads), sent };
}

// Les envois ont leur propre file, par discussion ou par auteur : ils attendent les médias
// sans retarder l'enregistrement des messages suivants
const sendQueue = (entry) => `envoi:${entry.group || entry.senderIds[0]}`;

function queueSave(sock, name, { group, senderIds }) {
    return inOrder(sendQueue({ group, senderIds }), async () => {
        const entry = readEntry('statuses', name);
        if (entry && !entry.saved) await sendStatus(sock, name, entry); // sinon : supprimé ou déjà envoyé
    });
}

// Envoie un statut enregistré dans le self-chat
async function sendStatus(sock, name, entry) {
    const label = LABELS[entry.type] ? ` (${LABELS[entry.type]})` : '';
    const head = await header(sock, `💾 *${statusName(entry)} sauvegardé*${label}`, entry);
    await sendEntry(sock, 'statuses', name, entry, head);
    entry.saved = true;
    store.update('statuses', name, { saved: true, copies: entry.copies });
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

// La suppression est notée sur disque avant l'envoi : si le bot s'arrête, elle part au prochain démarrage
function queueDeleted(sock, kind, names) {
    const first = names.map((name) => readEntry(kind, name)).find(Boolean);
    if (!first) return null;
    return inOrder(sendQueue(first), async () => {
        for (const name of names) {
            const entry = readEntry(kind, name);
            if (entry?.deletion) await forwardDeleted(sock, kind, name, entry);
        }
    });
}

// Envoie dans le self-chat un contenu qui vient d'être supprimé
async function forwardDeleted(sock, kind, name, entry) {
    const { isStatus, deletion } = entry;
    if (await isEnabled(sock, isStatus ? 'statutsup' : 'sup', entry.senderIds, entry.chatIds)) {
        const labels = [LABELS[entry.type], entry.album ? 'album' : null].filter(Boolean).join(', ');
        const title = `🗑️ *${isStatus ? statusName(entry) : 'Message'} supprimé*${labels ? ` (${labels})` : ''}`;
        const head = await header(sock, title, entry, deletion.at, deletion.by);
        await sendEntry(sock, kind, name, entry, head);
    }
    if (!isStatus && entry.type !== 'text') {
        try { // le texte, lui, est dans l'archive
            store.copyTo(kind, name, 'deleted', { ...entry, deletion: undefined, toSave: undefined });
        } catch (error) {
            console.error('Média supprimé non gardé pour le dossier :', error.message);
        }
    }
    forget(kind, name);
}

// Média d'un message, supprimé ou non, tant qu'il est gardé (3 jours) : { kind, name, entry } ou null
function keptMessage(id) {
    const name = nameOf(id);
    for (const kind of ['deleted', 'messages']) {
        const entry = readEntry(kind, name);
        if (entry && !entry.alias && entry.type !== 'text') return { kind, name, entry };
    }
    return null;
}

async function handleRevocation(sock, message, target) {
    const key = message.key;
    if (key.fromMe) return void forgetMine(target.id);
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

    const mark = (id) => store.update(kind, id, { deletion, ...(entry.isStatus ? { revoked: true } : {}) });
    // Tout l'album : chaque élément qui n'a pas encore été envoyé
    const children = (entry.type === 'album' && entry.children) || [];
    if (!children.length) { // message seul, ou album dont aucun élément n'est arrivé : on le dit quand même
        mark(name);
        return { sent: queueDeleted(sock, kind, [name]) };
    }
    const received = children.filter(mark);
    forget(kind, name);
    return { sent: queueDeleted(sock, kind, received) };
}

// Mon statut supprimé, sur mon téléphone ou par le bot : je ne peux plus l'envoyer à personne
function forgetMine(id) {
    const found = findEntry('mine', id);
    if (!found) return;
    for (const child of found.entry.children || []) forget('mine', child);
    forget('mine', found.name);
}
// L'autre signal de WhatsApp pour la même suppression (lib/connection.js)
const handleDelete = ({ keys }) => Promise.all((keys || []).filter((key) => key.fromMe && key.remoteJid === STATUS_JID)
    .map((key) => inOrder(MINE, () => forgetMine(key.id))));

// Les tâches d'une même file passent l'une après l'autre : une suppression attend que son message
// soit enregistré, et un envoi attend le précédent.
function inOrder(id, task) {
    const { pending } = memory();
    const next = (pending.get(id) || Promise.resolve())
        .then(task)
        .catch((error) => console.error('Erreur .sup / statuts :', error.message))
        .finally(() => { if (pending.get(id) === next) pending.delete(id); });
    pending.set(id, next);
    return next;
}

// Appelé par lib/connection.js pour TOUS les messages et statuts, quel que soit le mode du bot,
// y compris ceux reçus hors ligne (type 'append'). N'écrit jamais dans une discussion : seulement
// dans le self-chat. La promesse aboutit quand médias et envois sont terminés.
function handleUpsert(sock, { messages, type }) {
    const jobs = [];
    const offline = type === 'append';
    const add = (queue, task) => jobs.push(inOrder(queue, task).then((next) => next && Promise.all([next.media, next.sent])));
    for (const message of messages || []) {
        const key = message?.key;
        // de moi : seulement mes statuts
        if (!key?.id || !key.remoteJid || (key.fromMe && key.remoteJid !== STATUS_JID)) continue;
        const { unreadable } = memory();
        if (!message.message) { // pas encore déchiffrable : Baileys demande qu'il soit renvoyé
            if (key.remoteJid === STATUS_JID && offline && !key.fromMe) unreadable.add(key.id);
            continue;
        }
        const late = unreadable.delete(key.id);
        if (key.remoteJid.endsWith('@newsletter')) continue;
        if (key.remoteJid.endsWith('@broadcast') && key.remoteJid !== STATUS_JID) continue;

        const queue = key.fromMe ? MINE : key.remoteJid === STATUS_JID ? `${STATUS_JID}:${key.participant}` : key.remoteJid;
        const { content, wrappers, association } = unwrap(message.message);
        const protocol = content?.protocolMessage;
        if (protocol) {
            if (protocol.type === 0 && protocol.key?.id) {
                add(queue, () => handleRevocation(sock, message, protocol.key));
            }
            continue;
        }
        // lus tout de suite : le message est modifié ensuite par Baileys et par les commandes
        const described = describeContent(message.message);
        if (!described) continue;
        const raw = store.encode(message.message);
        const groupStatus = wrappers.some((wrapper) => GROUP_STATUS.includes(wrapper));
        if (described.type === 'unknown') console.log(`[sup] type inconnu, structure reçue : ${shapeOf(message.message)}`);
        if (described.type === 'sticker') {
            const shape = shapeOf(message.message);
            if (described.sound || shape.includes('audioStickerMessage')) console.log(`[sticker avec son] structure reçue : ${shape}`);
        }
        add(queue, () => storeIncoming(sock, message, { described, association, groupStatus, raw, offline: offline || late }));
    }
    return Promise.all(jobs);
}

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------

// Relit le disque ; renvoie le nombre de statuts encore actifs (publiés depuis moins de 24 h)
function reload() {
    for (const kind of Object.keys(KINDS)) prune(kind);
    return [...indexOf('statuses').values()].filter((info) => info.active).length;
}

// À chaque connexion : envoie ce qui attendait, retélécharge les médias manquants
function resume(sock) {
    for (const kind of ['messages', 'statuses', 'mine']) {
        const { todo, missing } = store.unfinished(kind);
        for (const name of todo) {
            const entry = readEntry(kind, name);
            if (!entry) continue;
            if (entry.deletion) queueDeleted(sock, kind, [name]);
            else queueSave(sock, name, entry);
        }
        for (const name of missing) {
            const entry = readEntry(kind, name);
            if (entry) ensureMedia(kind, name, entry);
        }
    }
}

// Attend que les messages reçus soient enregistrés (pas leurs médias), puis dit combien de statuts
// sont arrivés hors ligne depuis le dernier appel, et combien WhatsApp doit encore renvoyer
async function caughtUp(limitMs = 10000) {
    const state = memory();
    const deadline = Date.now() + limitMs;
    while ([...state.pending.keys()].some((id) => !id.startsWith('envoi:')) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const { caught } = state;
    state.caught = 0;
    return { caught, unreadable: state.unreadable.size };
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
        (name === 'sup' && !on ? '\nRien ne t\'est envoyé. Les messages reçus restent gardés 3 jours par le bot, au cas où tu rallumes.' : '') +
        (config[name].rules.length ? `\nLes exceptions restent valables (.${name} liste).` : '');
}

async function setTarget(sock, message, name, action, target) {
    const peopleOnly = name !== 'sup';
    const found = await resolveTarget(sock, message, target, action, { command: `.${name}`, peopleOnly });
    return found.error || applyRule(name, found, action);
}

// Exception pour une cible déjà trouvée
function applyRule(name, { scope, ids, label }, action) {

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

function parseCommand(text) {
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
    ensureMedia: (name, entry) => ensureMedia('statuses', name, entry),
    all: () => [...indexOf('statuses').keys()]
        .map((name) => ({ name, entry: readEntry('statuses', name) }))
        .filter((status) => status.entry && !status.entry.alias)
};

// Mes statuts encore visibles (24 h), pour commands/monstatut.js : du plus ancien au plus récent
const myStatuses = {
    all: () => [...indexOf('mine').keys()].map((name) => ({ name, entry: readEntry('mine', name) }))
        .filter(({ entry }) => entry && !entry.alias && entry.type !== 'album')
        .sort((a, b) => a.entry.time - b.entry.time || a.entry.received - b.entry.received),
    // d'après l'identifiant du statut, ou d'une copie envoyée dans ma discussion
    find: (id) => {
        const found = id && findEntry('mine', id);
        return found && found.entry.type !== 'album' ? found : myStatuses.all().find(({ entry }) => entry.copies?.includes(id)) || null;
    },
    // le fichier, retéléchargé s'il manque ; null s'il est introuvable
    file: async ({ name, entry }) => {
        await ensureMedia('mine', name, entry);
        return store.hasFile('mine', name, 'bin') ? fileOf('mine', name, 'bin') : null;
    },
    // une copie dans ma discussion : y répondre « envoie ça à Josias » vise ce statut
    copied: (name, id) => store.update('mine', name, { copies: [...(readEntry('mine', name)?.copies || []), id].slice(-20) })
};

module.exports = {
    statusStore,
    myStatuses,
    // pour lib/archive.js et commands/modifies.js
    describeContent, header, LABELS, GROUP_STATUS, keptMessage, sendEntry,
    isOtherVersion: (link) => [...BETTER_VERSIONS, ...OTHER_VERSIONS].includes(link?.type),
    albumOf: (link) => (link?.type === LINK.MEDIA_ALBUM ? link.parentId : null),
    stickerSound, // pour .take et .crop
    // pour commands/langage.js
    sendStatus,
    setGeneral,
    applyRule,
    ruleCount: (name) => loadConfig()[name].rules.length,
    isOn: (name) => loadConfig()[name].enabled,
    handleUpsert,
    handleDelete,
    // pour lib/connection.js
    reload, resume, caughtUp,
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
        "phrases": ["active les messages supprimés", "récupère les messages supprimés de Awa", "désactive les messages supprimés ici"],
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
        "phrases": ["active les statuts supprimés", "récupère les statuts supprimés de Godwin", "désactive les statuts supprimés de Godwin"],
        "text": "Quand un statut (ou un statut de groupe) est supprimé, tu le reçois.",
        "example": ".statutsup off Godwin",
        "options": [
            "on / off : réglage général",
            "off <contact> ou off ici : exception",
            "reset <contact>, liste"
        ],
        "tip": "Coupé, tu ne reçois plus les statuts supprimés, mais .repost marche toujours : les statuts restent enregistrés 24 heures.",
        "who": "owner"
    },
    {
        "section": "statuts",
        "names": [
            "statutsave"
        ],
        "phrases": ["enregistre les statuts de Godwin", "enregistre les statuts de tout le monde sauf Paul", "envoie-moi le dernier statut de Godwin", "n'enregistre plus les statuts de Godwin"],
        "text": "Enregistre chaque statut dès sa publication dans ta discussion avec toi-même. Coupé au départ.",
        "example": ".statutsave on Godwin",
        "options": [
            "on / off : réglage général",
            "on <contact> : seulement cette personne",
            "reset <contact>, liste"
        ],
        "tip": "Les statuts ne sont jamais marqués comme vus.",
        "who": "owner"
    }
];
