// Les images du « miroir » (bilan, carte, amitié) : 1080 × 1920, fabriquées ici, sans Internet. Polices et emojis : assets/polices.
// Un nom illisible avec nos polices n'est pas dessiné en carrés : name() renvoie '', et l'appelant écrit autre chose.
require('./polices'); // avant sharp
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const settings = require('../settings');

const WIDTH = 1080, HEIGHT = 1920;
const DIR = path.join(__dirname, '..', 'assets', 'polices');
const FONTS = {
    bold: { file: 'Poppins-Bold.ttf', css: 'font-family="Poppins" font-weight="bold"' },
    medium: { file: 'Poppins-Medium.ttf', css: 'font-family="Poppins" font-weight="500"' },
    title: { file: 'BebasNeue-Regular.ttf', css: 'font-family="Bebas Neue"' }
};

// Largeur de chaque lettre, lue dans la police : un texte trop long est rétréci, jamais coupé par le bord
function widthsOf(font) {
    if (font.widths) return font.widths;
    const b = fs.readFileSync(path.join(DIR, font.file));
    const tables = {};
    for (let i = 0; i < b.readUInt16BE(4); i++) tables[b.toString('latin1', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16);
    const units = b.readUInt16BE(tables.head + 18), count = b.readUInt16BE(tables.hhea + 34);
    const advance = (glyph) => b.readUInt16BE(tables.hmtx + 4 * Math.min(glyph, count - 1)) / units;
    const map = new Map();
    for (let i = 0; i < b.readUInt16BE(tables.cmap + 2); i++) {
        const at = tables.cmap + b.readUInt32BE(tables.cmap + 8 + i * 8);
        if (b.readUInt16BE(at) !== 4) continue;
        const half = b.readUInt16BE(at + 6);
        for (let s = 0; s < half; s += 2) {
            const end = b.readUInt16BE(at + 14 + s), start = b.readUInt16BE(at + 16 + half + s);
            const delta = b.readUInt16BE(at + 16 + 2 * half + s), offsetAt = at + 16 + 3 * half + s, offset = b.readUInt16BE(offsetAt);
            for (let c = start; c <= end && c < 0xffff; c++) {
                const glyph = offset ? b.readUInt16BE(offsetAt + offset + 2 * (c - start)) : c;
                if (glyph) map.set(c, advance((glyph + delta) & 0xffff));
            }
        }
        break;
    }
    return (font.widths = map);
}
const widthOf = (text, size, font = 'bold') => [...String(text)].reduce((sum, c) => sum + (widthsOf(FONTS[font]).get(c.codePointAt(0)) ?? 0.7), 0) * size;

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// « 𝔾𝕠𝕕𝕨𝕚𝕟 🔥 » -> « Godwin ». '' si rien n'est lisible (autre alphabet, emojis seulement)
function name(text) {
    const known = widthsOf(FONTS.bold);
    const plain = [...String(text || '').normalize('NFKC').normalize('NFC')].filter((c) => known.has(c.codePointAt(0)) && !/[\p{Extended_Pictographic}\p{Cc}\p{Cf}]/u.test(c) || /\d/.test(c)).join('').replace(/\s+/g, ' ').trim();
    const letters = (plain.match(/\p{L}/gu) || []).length;
    return letters && letters >= (String(text).match(/\p{L}/gu) || []).length / 2 ? plain : '';
}

// max : largeur à ne pas dépasser
function text(x, y, content, { size = 40, font = 'bold', color = '#fff', anchor = 'start', max = WIDTH - 160, opacity = 1, extra = '' } = {}) {
    let words = String(content);
    let width = widthOf(words, size, font);
    // rétréci jusqu'à 60 %, puis raccourci
    if (width > max) size *= Math.max(0.6, max / width);
    while (words.length > 2 && widthOf(words, size, font) > max * 1.005) words = `${words.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
    return `<text x="${x}" y="${y}" ${FONTS[font].css} font-size="${size.toFixed(1)}" fill="${color}" text-anchor="${anchor}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''} ${extra}>${escape(words)}</text>`;
}
const box = (x, y, width, height, { radius = 36, color = '#fff', opacity = 1, extra = '' } = {}) => `<rect x="${x}" y="${y}" width="${Math.max(0, width)}" height="${height}" rx="${radius}" fill="${color}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''} ${extra}/>`;

let drawings = null;
const codeOf = (emoji) => [...emoji.replace(/\uFE0F/g, '')].map((c) => c.codePointAt(0).toString(16).padStart(4, '0')).join('_');
const canDraw = (emoji) => codeOf(emoji) in (drawings ||= JSON.parse(fs.readFileSync(path.join(DIR, 'emojis.json'), 'utf8')));
// L'emoji, prêt à poser. Vide si nous n'avons pas son dessin (canDraw) : à écrire autrement.
async function emoji(symbol, x, y, size) {
    if (!canDraw(symbol)) return '';
    const png = await sharp(Buffer.from(drawings[codeOf(symbol)]), { density: 72 * Math.max(1, size / 128) }).resize(Math.round(size), Math.round(size), { fit: 'contain', background: '#0000' }).png().toBuffer();
    return `<image x="${x}" y="${y}" width="${size}" height="${size}" href="data:image/png;base64,${png.toString('base64')}"/>`;
}

const footer = (color = '#fff') => text(WIDTH / 2, HEIGHT - 44, settings.botName, { size: 26, font: 'medium', color, anchor: 'middle', opacity: 0.75 });

async function render(parts, { defs = '', footerColor } = {}) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><defs>${defs}</defs>${parts.flat(Infinity).join('')}${footer(footerColor)}</svg>`;
    return sharp(Buffer.from(svg), { unlimited: true }).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer();
}
const gradient = (id, colors, { x1 = 0, y1 = 0, x2 = 0, y2 = 1 } = {}) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${colors.map((color, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`).join('')}</linearGradient>`;

module.exports = { WIDTH, HEIGHT, widthOf, name, text, box, emoji, canDraw, render, gradient };
