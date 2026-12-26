// .igs / .igsc <lien> : fait un sticker avec les photos et vidéos d'une publication Instagram (.igsc : recadré en carré).
const { fetchPost } = require('../lib/ytdlp');
const { toSticker, StickerError } = require('../lib/stickerMedia');

const LINK = /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/\S+/i;
const MAX_ITEMS = 10;

async function download(url) {
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new StickerError('Instagram refuse de donner le fichier.');
    return Buffer.from(await response.arrayBuffer());
}

async function igsCommand(sock, chatId, message, link, crop) {
    const say = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    const url = link.match(LINK)?.[0];
    if (!url) return say('Donne un lien Instagram. Exemple : .igs https://www.instagram.com/p/…');
    await sock.sendMessage(chatId, { react: { text: '🔄', key: message.key } });

    let items;
    try {
        items = await fetchPost(url);
    } catch (error) {
        return say(`❌ ${error.message}`);
    }
    const reasons = [];
    for (const item of items.slice(0, MAX_ITEMS)) {
        try {
            const sticker = await toSticker(await download(item.url), { animated: item.video, crop });
            await sock.sendMessage(chatId, { sticker }, { quoted: message });
        } catch (error) {
            console.error('Sticker Instagram impossible :', error);
            reasons.push(error instanceof StickerError ? error.message : 'le fichier n’a pas pu être récupéré ou transformé en sticker.');
        }
    }
    if (reasons.length) await say(`❌ ${reasons.length} élément(s) sur ${items.length} sans sticker : ${reasons[0]}`);
    if (items.length > MAX_ITEMS) await say(`Cette publication a ${items.length} éléments : seuls les ${MAX_ITEMS} premiers sont faits.`);
}

module.exports = { igsCommand };

module.exports.commands = [
    { name: 'igs', run: (c) => igsCommand(c.sock, c.chatId, c.message, c.rawArgs, false) },
    { name: 'igsc', run: (c) => igsCommand(c.sock, c.chatId, c.message, c.rawArgs, true) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'stickers', names: ['igs'], phrases: ['fais un sticker avec https://www.instagram.com/p/…'], text: 'Fait un sticker à partir d’une publication Instagram.', example: '.igs https://www.instagram.com/p/…', tip: 'D’une vidéo, seules les premières secondes sont gardées.' },
    { section: 'stickers', names: ['igsc'], phrases: ['fais un sticker carré avec https://www.instagram.com/p/…'], text: 'Pareil, recadré en carré.', example: '.igsc https://www.instagram.com/p/…' }
];
