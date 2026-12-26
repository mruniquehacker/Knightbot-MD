// .sticker / .s : transforme une photo ou une vidéo en sticker. Une vidéo garde son son (30 s au plus) ; « sans son » l'enlève.
// Une photo et un audio : la photo en réponse à l'audio, ou l'un puis l'autre (le bot attend le second 5 minutes).
// Sert aussi à .crop (recadré en carré).
const pino = require('pino');
const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { toSticker, soundFor, StickerError } = require('../lib/stickerMedia');
const { unwrap } = require('../lib/messageContent');
const { pending, pack, unpack, chatOf } = require('../lib/questions');
const antidelete = require('./antidelete');
const repost = require('./repost');

const MUTE = /(?:^|\s)sans (?:le |du |aucun )?son$/i;
const LOUD = /(?:^|\s)avec (?:le |du |son )?son$/i;
const silent = pino({ level: 'silent' });

// Le contenu utile d'un message : { type, media }, ou null
function mediaIn(message, types) {
    const { content } = unwrap(message);
    for (const type of types) {
        const media = content?.[`${type}Message`];
        if (media && (type !== 'document' || /^(image|video)\//.test(media.mimetype || ''))) return { type, media };
    }
    return null;
}
const PICTURES = ['image', 'video', 'document'];

function download(sock, chatId, { type, media }, { id, participant } = {}) {
    return downloadMediaMessage({ key: { remoteJid: chatId, id, participant }, message: { [`${type}Message`]: media } }, 'buffer', {},
        { logger: silent, reuploadRequest: sock.updateMediaMessage });
}

// Envoie le sticker avec son son. Là où WhatsApp n'accepte pas le son (chaîne, statut...), il part sans, et c'est dit.
async function sendSticker(sock, chatId, quoted, sticker, sound) {
    if (!sound) return sock.sendMessage(chatId, { sticker }, { quoted });
    try {
        return await sock.sendMessage(chatId, { sticker, sound }, { quoted });
    } catch (error) {
        if (error?.output?.statusCode !== 400) throw error; // 400 : le son est refusé, pas le sticker
        console.error('Son du sticker refusé :', error.message);
        const sent = await sock.sendMessage(chatId, { sticker }, { quoted });
        await sock.sendMessage(chatId, { text: 'ℹ️ Sticker envoyé sans son : WhatsApp n\'accepte pas le son ici.' }, { quoted });
        return sent;
    }
}

// Le message cité et ce qu'il faut pour le télécharger
function quotedIn(message) {
    const { content } = unwrap(message.message);
    const contextInfo = Object.values(content || {}).find((part) => part?.contextInfo?.quotedMessage)?.contextInfo;
    return contextInfo && { message: contextInfo.quotedMessage, id: contextInfo.stanzaId, participant: contextInfo.participant };
}

/**
 * options : ce qui suit la commande (« sans son », « avec son »). answer : le média envoyé après une question du bot.
 */
async function stickerCommand(sock, chatId, message, { crop = false, options = '', answer = null } = {}) {
    const say = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    const command = crop ? '.crop' : '.sticker';
    const quoted = quotedIn(message);
    const pictures = crop ? [...PICTURES, 'sticker'] : PICTURES;

    // l'image : dans ce message, dans le message cité, ou dans la réponse à ma question. Pareil pour l'audio.
    const places = [
        { message: message.message, id: message.key.id, participant: message.key.participant }, quoted,
        answer && { message: answer.message, id: answer.key.id, participant: answer.key.participant }
    ].filter(Boolean);
    const find = (types) => places.map((place) => ({ ...place, found: mediaIn(place.message, types) })).find((place) => place.found);
    const picture = find(pictures);
    const audio = find(['audio']);
    const mute = MUTE.test(options);
    const wantsSound = LOUD.test(options);

    if (!picture && !audio) return say(`Réponds à une photo ou à une vidéo avec ${command}, ou écris ${command} en légende.`);
    const moving = picture && (picture.found.type === 'video' || /video|gif/.test(picture.found.media.mimetype || ''));
    if (!picture || (wantsSound && !audio && !moving && picture.found.type !== 'sticker')) {
        repost.clearChoice();
        pending.set(chatOf(sock, message), { kind: 'sticker', message: pack(message), wants: picture ? ['audio'] : pictures, crop, options });
        return say(picture ? '🎵 Envoie maintenant l\'audio ou le vocal à mettre sur ce sticker (5 minutes).' : '🖼️ Envoie maintenant la photo ou la vidéo du sticker (5 minutes).');
    }

    try {
        const media = await download(sock, chatId, picture.found, picture);
        let sound = null;
        if (!mute) {
            if (audio) sound = await soundFor(await download(sock, chatId, audio.found, audio));
            else if (moving) sound = await soundFor(media);
            else if (picture.found.type === 'sticker') sound = (await antidelete.stickerSound(picture.id)).sound;
            if (audio && !sound) return say('❌ Cet audio ne contient aucun son.');
            if (wantsSound && !sound) return say(`❌ ${moving ? 'Cette vidéo' : 'Ce sticker'} n'a pas de son.`);
        }
        const sticker = await toSticker(media, { animated: !!moving, crop, emoji: crop ? '✂️' : '🤖' });
        await sendSticker(sock, chatId, message, sticker, sound);
        return true;
    } catch (error) {
        console.error(`Erreur ${command} :`, error);
        return say(`❌ ${error instanceof StickerError ? error.message : 'Je n\'ai pas pu faire ce sticker : le fichier n\'est plus disponible, ou il est abîmé.'}`);
    }
}

// La photo ou l'audio attendu après ma question. Renvoie true si ce message en est un (commands/langage.js, takeAnswer).
async function takeMedia(sock, message, waiting) {
    if (!mediaIn(message.message, waiting.wants)) return false;
    pending.delete(chatOf(sock, message));
    await stickerCommand(sock, message.key.remoteJid, unpack(waiting.message), { crop: waiting.crop, options: waiting.options, answer: message });
    return true;
}

// « .sticker » seul, ou suivi de « avec son » / « sans son » ; autre chose n'est pas une commande
const run = (crop) => (c) => {
    if (c.args && !MUTE.test(` ${c.args}`) && !LOUD.test(` ${c.args}`)) return;
    return stickerCommand(c.sock, c.chatId, c.message, { crop, options: c.args });
};

module.exports = stickerCommand;
Object.assign(module.exports, { run, takeMedia, sendSticker, download, quotedIn, mediaIn, MUTE });

module.exports.commands = [{ name: 'sticker', aliases: ['s'], run: run(false) }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        section: 'stickers', names: ['sticker'],
        phrases: ['fais un sticker', 'transforme cette vidéo en sticker', 'fais un sticker avec ce son', 'fais un sticker sans son'],
        text: 'Transforme une photo ou une vidéo en sticker. Une vidéo garde son son.',
        example: '.sticker',
        options: ['.sticker sans son : enlève le son', '.sticker avec son : ajoute un audio à une photo'],
        tip: 'Réponds à la photo ou à la vidéo, ou écris la phrase en légende. Pour une photo avec un audio : réponds à l’audio, puis envoie la photo. Le son est coupé à 30 secondes ; l’image animée, elle, dure 6 secondes au plus et recommence.'
    }
];
