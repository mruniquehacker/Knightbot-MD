// Fabrique un sticker à partir d'une image ou d'une vidéo, toujours sous 500 Ko :
// au-delà, WhatsApp peut refuser d'afficher un sticker animé.
const { execFile } = require('child_process');
const { promisify } = require('util');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const webp = require('node-webpmux');
const settings = require('../settings');

const run = promisify(execFile);
class StickerError extends Error { } // raison écrite en mots simples, à envoyer telle quelle
const MAX_BYTES = 500 * 1024;

// Du plus beau au plus léger : [côté, images par seconde, qualité, secondes]
const ANIMATED = [[512, 15, 50, 6], [512, 12, 35, 5], [512, 10, 20, 4], [512, 8, 8, 3], [320, 8, 10, 3], [256, 6, 5, 2]];
const STILL = [[512, 0, 80], [512, 0, 50], [512, 0, 20], [320, 0, 20]];

// Nom du pack affiché par WhatsApp. author : facultatif
async function sign(buffer, { emoji, pack, author }) {
    const image = new webp.Image();
    await image.load(buffer);
    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': crypto.randomBytes(16).toString('hex'), 'sticker-pack-name': pack,
        ...(author && { 'sticker-pack-publisher': author }), emojis: [emoji]
    }), 'utf8');
    const head = Buffer.from([0x49, 0x49, 0x2A, 0, 8, 0, 0, 0, 1, 0, 0x41, 0x57, 7, 0, 0, 0, 0, 0, 0x16, 0, 0, 0]);
    head.writeUInt32LE(json.length, 14);
    image.exif = Buffer.concat([head, json]);
    return image.save(null);
}

// Le son d'une vidéo ou d'un audio, prêt pour un sticker : Ogg Opus, 30 s et 1 Mo au plus (au-delà, WhatsApp le refuse).
// null : le fichier n'a pas de son.
async function soundFor(media) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-'));
    try {
        const input = path.join(dir, 'source');
        const output = path.join(dir, 'son.ogg');
        fs.writeFileSync(input, media);
        try {
            await run('ffmpeg', ['-v', 'error', '-y', '-t', '29.5', '-i', input, '-map', '0:a:0', '-c:a', 'libopus', '-b:a', '64k', '-f', 'ogg', output], { timeout: 60000 });
        } catch (error) {
            if (/matches no streams/i.test(error.stderr || '')) return null;
            throw error;
        }
        return fs.readFileSync(output);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// crop : recadré en carré ; sinon l'image entière, avec des bords transparents
async function toSticker(media, { animated = false, crop = false, emoji = '📸' } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-'));
    try {
        const input = path.join(dir, 'source');
        const output = path.join(dir, 'sticker.webp');
        fs.writeFileSync(input, media);
        for (const [side, fps, quality, seconds] of animated ? ANIMATED : STILL) {
            const frame = crop
                ? `crop=min(iw\\,ih):min(iw\\,ih),scale=${side}:${side}`
                : `scale=${side}:${side}:force_original_aspect_ratio=decrease,format=rgba,pad=${side}:${side}:(ow-iw)/2:(oh-ih)/2:color=#00000000`;
            await run('ffmpeg', ['-v', 'error', '-y', ...(animated ? ['-t', String(seconds)] : []), '-i', input,
                '-vf', frame + (animated ? `,fps=${fps}` : ''), ...(animated ? [] : ['-frames:v', '1']), '-an',
                '-c:v', 'libwebp', '-pix_fmt', 'yuva420p', '-loop', '0', '-quality', String(quality), '-compression_level', '4', output],
            { timeout: 90000 });
            const sticker = await sign(fs.readFileSync(output), { emoji, pack: settings.packname, author: settings.author });
            if (sticker.length < MAX_BYTES) return sticker;
        }
        throw new StickerError('Cette vidéo est trop lourde pour faire un sticker, même réduite au maximum.');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

module.exports = { toSticker, soundFor, sign, StickerError, MAX_BYTES };
