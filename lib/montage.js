// Montages fabriqués sur le serveur (sharp). Chaque fonction reçoit une photo et renvoie une image.
// .oogway, .oogway2, .tonikawa et .stupid ont besoin d'un décor que seul le service en ligne possède :
// le bot demande le décor vide et colle la photo lui-même.
const sharp = require('sharp');

const SIDE = 512;
const FONT = 'font-family="DejaVu Sans, Arial, sans-serif"';
const escape = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clean = (text) => String(text).replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').trim(); // émojis : absents de la police
const svg = (inside, width = SIDE, height = SIDE) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${inside}</svg>`);
const square = (photo, side = SIDE) => sharp(photo).rotate().resize(side, side, { fit: 'cover' });
const over = async (photo, inside) => square(await square(photo).png().toBuffer()).composite([{ input: svg(inside) }]).png().toBuffer();

// Découpe la photo selon une forme blanche
async function cut(photo, shape, side = SIDE) {
    return sharp(await square(photo, side).ensureAlpha().png().toBuffer())
        .composite([{ input: svg(shape, side, side), blend: 'dest-in' }]).png().toBuffer();
}
const round = (photo, side) => cut(photo, `<circle cx="${side / 2}" cy="${side / 2}" r="${side / 2}" fill="#fff"/>`, side);
const onWhite = (picture, behind = '') => sharp(svg(`<rect width="100%" height="100%" fill="#fff"/>${behind}`)).composite([{ input: picture }]).png().toBuffer();

// Coupe un texte en lignes d'au plus « width » signes
function wrap(text, width, maxLines) {
    const lines = [''];
    for (let word of clean(text).split(' ')) {
        while (word.length > width) { lines.push(word.slice(0, width)); word = word.slice(width); }
        const last = lines[lines.length - 1];
        if (last && `${last} ${word}`.length > width) lines.push(word);
        else lines[lines.length - 1] = last ? `${last} ${word}` : word;
    }
    const kept = lines.filter(Boolean);
    if (kept.length > maxLines) kept.splice(maxLines, Infinity, `${kept[maxLines - 1].slice(0, width - 1)}…`), kept.splice(maxLines - 1, 1);
    return kept;
}
const textLines = (lines, x, y, size, color, extra = '') => lines.map((line, i) =>
    `<text x="${x}" y="${y + i * size * 1.35}" font-size="${size}" fill="${color}" ${FONT} ${extra}>${escape(line)}</text>`).join('');

const EFFECTS = {
    heart: async (photo) => onWhite(await cut(photo, '<path fill="#fff" d="M256 482C120 372 24 290 24 172 24 92 84 36 152 36c44 0 82 22 104 60 22-38 60-60 104-60 68 0 128 56 128 136 0 118-96 200-232 310z"/>')),
    circle: async (photo) => onWhite(await round(photo, SIDE)),
    lgbt: async (photo) => {
        const colors = ['#e40303', '#ff8c00', '#ffed00', '#008026', '#24408e', '#732982'];
        const ring = colors.map((color, i) => {
            const at = (k) => `${256 + 256 * Math.cos((k * Math.PI) / 3 - Math.PI / 2)} ${256 + 256 * Math.sin((k * Math.PI) / 3 - Math.PI / 2)}`;
            return `<path fill="${color}" d="M256 256L${at(i)}A256 256 0 0 1 ${at(i + 1)}Z"/>`;
        }).join('');
        return sharp(await onWhite(await sharp({ create: { width: 1, height: 1, channels: 4, background: '#0000' } }).png().toBuffer(), ring))
            .composite([{ input: await round(photo, 440), left: 36, top: 36 }]).png().toBuffer();
    },
    jail: async (photo) => {
        const bars = Array.from({ length: 7 }, (_, i) => `<rect x="${20 + i * 76}" width="18" height="512" fill="url(#b)"/>`).join('');
        const rails = [70, 420].map((y) => `<rect y="${y}" width="512" height="22" fill="#3a3a3a"/>`).join('');
        return over(photo, `<defs><linearGradient id="b"><stop offset="0" stop-color="#222"/><stop offset=".5" stop-color="#999"/><stop offset="1" stop-color="#222"/></linearGradient></defs><rect width="512" height="512" opacity=".25"/>${rails}${bars}`);
    },
    glass: (photo) => over(photo, '<defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#cfe8ff" stop-opacity=".15"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/><path d="M60 512L330 0h70L130 512zM200 512L470 0h24L224 512z" fill="#fff" opacity=".35"/><rect x="5" y="5" width="502" height="502" fill="none" stroke="#fff" stroke-width="10" opacity=".7"/>'),
    comrade: (photo) => over(photo, `<rect width="512" height="512" fill="#c00" opacity=".55"/><g fill="#ffd700" text-anchor="middle" ${FONT}><text x="256" y="390" font-size="360">☭</text><text x="256" y="110" font-size="90">★</text></g>`),
    passed: async (photo) => over(await square(photo).modulate({ brightness: 0.75 }).png().toBuffer(), `<g text-anchor="middle" font-weight="bold" font-style="italic" ${FONT} stroke="#000" stroke-width="10" paint-order="stroke" stroke-linejoin="round"><text x="256" y="250" font-size="46" fill="#e3b63c">MISSION PASSED!</text><text x="256" y="320" font-size="46" fill="#fff">RESPECT +</text></g>`),
    triggered: async (photo) => {
        const big = await square(photo, 560).tint({ r: 255, g: 90, b: 70 }).png().toBuffer();
        return sharp(await sharp(big).extract({ left: 34, top: 18, width: 512, height: 512 }).png().toBuffer())
            .composite([{ input: await sharp(big).extract({ left: 14, top: 30, width: 512, height: 512 }).ensureAlpha(0.45).png().toBuffer() },
                { input: svg(`<rect y="412" width="512" height="100" fill="#b3372c"/><text x="260" y="486" font-size="66" font-weight="bold" font-style="italic" fill="#fff" text-anchor="middle" ${FONT} stroke="#111" stroke-width="8" paint-order="stroke">TRIGGERED</text>`) }]).png().toBuffer();
    },
    wasted: async (photo) => over(await square(photo).grayscale().toColourspace('srgb').modulate({ brightness: 0.8 }).png().toBuffer(), `<rect y="196" width="512" height="120" opacity=".6"/><text x="256" y="284" font-size="84" font-weight="bold" fill="#c8352e" text-anchor="middle" ${FONT} stroke="#000" stroke-width="8" paint-order="stroke">wasted</text>`)
};

async function simp(photo) {
    const card = svg(`<rect width="900" height="540" rx="36" fill="#f6d5dc"/><rect x="14" y="14" width="872" height="512" rx="28" fill="none" stroke="#c8446a" stroke-width="8"/>
        <text x="620" y="190" font-size="92" font-weight="bold" fill="#c8446a" text-anchor="middle" ${FONT}>SIMP</text><text x="620" y="280" font-size="70" font-weight="bold" fill="#c8446a" text-anchor="middle" ${FONT}>CARD</text>
        <text x="620" y="345" font-size="26" fill="#7a2a42" text-anchor="middle" ${FONT}>Membre officiel, valable à vie</text>
        ${Array.from({ length: 34 }, (_, i) => `<rect x="${440 + i * 11}" y="390" width="${2 + ((i * 7) % 5)}" height="80" fill="#7a2a42"/>`).join('')}`, 900, 540);
    return sharp(card).composite([{ input: await cut(photo, '<rect width="340" height="340" rx="20" fill="#fff"/>', 340), left: 56, top: 100 }]).png().toBuffer();
}

async function namecard(photo, { name, birthday, about }) {
    const lines = wrap(about || '', 34, 3);
    const card = svg(`<defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#1f2a52"/><stop offset="1" stop-color="#6b3fa0"/></linearGradient></defs><rect width="1000" height="420" rx="30" fill="url(#g)"/>
        <circle cx="200" cy="210" r="140" fill="#ffd166"/>${textLines(wrap(name, 22, 1), 390, 140, 48, '#fff', 'font-weight="bold"')}
        ${textLines([`Anniversaire : ${clean(birthday)}`.slice(0, 40)], 390, 200, 28, '#ffd166')}${textLines(lines, 390, 262, 28, '#e8e6f5')}`, 1000, 420);
    return sharp(card).composite([{ input: await round(photo, 260), left: 70, top: 80 }]).png().toBuffer();
}

async function tweet(photo, { name, user, text, dark }) {
    const [back, ink, grey] = dark ? ['#15202b', '#fff', '#8899a6'] : ['#fff', '#0f1419', '#536471'];
    const lines = wrap(text, 48, 12);
    const height = 270 + lines.length * 46;
    const date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
    const count = () => Math.floor(Math.random() * 900 + 20);
    const card = svg(`<rect width="1000" height="${height}" fill="${back}"/>${textLines(wrap(name, 30, 1), 160, 74, 32, ink, 'font-weight="bold"')}${textLines([`@${clean(user).replace(/^@|\s/g, '')}`.slice(0, 34)], 160, 114, 26, grey)}
        ${textLines(lines, 40, 190, 34, ink)}<line x1="40" x2="960" y1="${height - 92}" y2="${height - 92}" stroke="${grey}" opacity=".4"/>
        ${textLines([`${date}   ·   ${count()} partages   ·   ${count()} J’aime`], 40, height - 40, 26, grey)}`, 1000, height);
    return sharp(card).composite([{ input: await round(photo, 96), left: 40, top: 32 }]).png().toBuffer();
}

async function ytcomment(photo, { name, text }) {
    const lines = wrap(text, 52, 10);
    const height = 170 + lines.length * 41;
    const card = svg(`<rect width="1000" height="${height}" fill="#0f0f0f"/>${textLines([`@${clean(name)}`.slice(0, 40)], 140, 58, 26, '#fff', 'font-weight="bold"')}
        ${textLines(lines, 140, 108, 30, '#f1f1f1')}${textLines([`▲ ${Math.floor(Math.random() * 900 + 20)}      ▼      Répondre`], 140, height - 32, 24, '#aaa')}`, 1000, height);
    return sharp(card).composite([{ input: await round(photo, 84), left: 32, top: 30 }]).png().toBuffer();
}

// --- Décors du service en ligne
const SERVICE = 'https://api.some-random-api.com/canvas/misc';
const FILLER = `${SERVICE}/oogway2?quote=x`; // le service exige une photo : on lui donne une de ses propres images, recouverte ensuite
async function scene(name, params) {
    let response;
    try {
        response = await fetch(`${SERVICE}/${name}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(30000) });
    } catch { /* traité ci-dessous */ }
    if (!response?.ok) throw new Error('Le service qui fournit le décor ne répond pas. Réessaie plus tard.');
    return Buffer.from(await response.arrayBuffer());
}
const oogway = (name, quote) => scene(name, { quote });
async function tonikawa(photo) {
    const picture = await sharp(await sharp(photo).rotate().resize(175, 226, { fit: 'cover' }).ensureAlpha().png().toBuffer())
        .composite([{ input: svg('<path fill="#fff" d="M0 3L106 0 167 0 174 176 171 214 150 219 125 222 100 226 10 226Z"/>', 175, 226), blend: 'dest-in' }]).png().toBuffer();
    return sharp(await scene('tonikawa', { avatar: FILLER })).composite([{ input: picture, left: 150, top: 208 }]).png().toBuffer();
}
async function stupid(photo, text) {
    return sharp(await scene('its-so-stupid', { avatar: FILLER, dog: clean(text) }))
        .composite([{ input: await square(photo, 100).png().toBuffer(), left: 330, top: 125 }]).png().toBuffer();
}

module.exports = { EFFECTS, simp, namecard, tweet, ytcomment, oogway, tonikawa, stupid };
