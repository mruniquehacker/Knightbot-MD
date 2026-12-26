const axios = require('axios');
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const webp = require('node-webpmux');
const crypto = require('crypto');

const ANIMU_BASE = 'https://api.some-random-api.com/animu';

async function sendAnimu(sock, chatId, message, type) {
    const endpoint = `${ANIMU_BASE}/${type}`;
    const res = await axios.get(endpoint);
    const data = res.data || {};

    // Prefer link (gif/image). Send as sticker if applicable; fallback to image
    // helper to convert media buffer to sticker webp
    async function convertMediaToSticker(mediaBuffer, isAnimated) {
        const tmpDir = path.join(process.cwd(), 'tmp');
        if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

        const inputExt = isAnimated ? 'gif' : 'jpg';
        const input = path.join(tmpDir, `animu_${crypto.randomUUID()}.${inputExt}`);
        const output = path.join(tmpDir, `animu_${crypto.randomUUID()}.webp`);
        fs.writeFileSync(input, mediaBuffer);

        const ffmpegCmd = isAnimated 
            ? `ffmpeg -y -i "${input}" -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,fps=15" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 60 -compression_level 6 "${output}"`
            : `ffmpeg -y -i "${input}" -vf "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000" -c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p -quality 75 -compression_level 6 "${output}"`;

        await new Promise((resolve, reject) => {
            exec(ffmpegCmd, (err) => (err ? reject(err) : resolve()));
        });

        let webpBuffer = fs.readFileSync(output);

        // Add sticker metadata
        const img = new webp.Image();
        await img.load(webpBuffer);

        const json = {
            'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
            'sticker-pack-name': 'Anime Stickers',
            'emojis': ['🎌']
        };
        const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
        const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
        const exif = Buffer.concat([exifAttr, jsonBuffer]);
        exif.writeUIntLE(jsonBuffer.length, 14, 4);
        img.exif = exif;

        const finalBuffer = await img.save(null);

        try { fs.unlinkSync(input); } catch {}
        try { fs.unlinkSync(output); } catch {}
        return finalBuffer;
    }

    if (data.link) {
        const link = data.link;
        const lower = link.toLowerCase();
        const isGifLink = lower.endsWith('.gif');
        const isImageLink = lower.match(/\.(jpg|jpeg|png|webp)$/);

        // Convert all media (GIFs and images) to stickers
        if (isGifLink || isImageLink) {
            try {
                const resp = await axios.get(link, {
                    responseType: 'arraybuffer',
                    timeout: 15000,
                    headers: { 'User-Agent': 'Mozilla/5.0' }
                });
                const mediaBuf = Buffer.from(resp.data);
                const stickerBuf = await convertMediaToSticker(mediaBuf, isGifLink);
                await sock.sendMessage(
                    chatId,
                    { sticker: stickerBuf },
                    { quoted: message }
                );
                return;
            } catch (error) {
                console.error('Error converting media to sticker:', error);
            }
        }

        // Fallback to image if conversion fails
        try {
            await sock.sendMessage(
                chatId,
                { image: { url: link }, caption: `anime: ${type}` },
                { quoted: message }
            );
            return;
        } catch {}
    }
    if (data.quote) {
        await sock.sendMessage(
            chatId,
            { text: data.quote },
            { quoted: message }
        );
        return;
    }

    await sock.sendMessage(
        chatId,
        { text: '❌ Failed to fetch animu.' },
        { quoted: message }
    );
}

// Nom de la commande -> thème du service
const THEMES = {
    nom: 'nom', poke: 'poke', cry: 'cry', kiss: 'kiss', pat: 'pat', hug: 'hug', wink: 'wink', facepalm: 'face-palm', animuquote: 'quote'
};

async function animeCommand(sock, chatId, message, name) {
    try {
        await sendAnimu(sock, chatId, message, THEMES[name]);
    } catch (err) {
        console.error(`Erreur .${name} :`, err);
        await sock.sendMessage(chatId, { text: '❌ Le service d’images anime ne répond pas pour le moment. Réessaie plus tard.' }, { quoted: message });
    }
}

module.exports = { animeCommand };

module.exports.commands = Object.keys(THEMES).map((name) => ({ name, run: (c) => animeCommand(c.sock, c.chatId, c.message, name) }));

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'outils', part: 'Anime', names: Object.keys(THEMES), text: 'Sticker ou citation d’anime sur le thème choisi.', example: '.hug' }
];
