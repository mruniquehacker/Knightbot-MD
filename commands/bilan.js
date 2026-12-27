// « .bot fais mon bilan 2026 » : une image, dans ma discussion avec moi-même. Trois styles : montrés tous les trois tant que je n'en
// ai pas choisi un (« garde le style 2 »). Phrases : lib/langageBilan.js ; chiffres : lib/compteurs.js ; dessin : lib/cartes.js.
// Les noms sont cachés, sauf « avec les noms ». Rien n'est publié.
//   bilan.json : { style }
const account = require('../lib/account');
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const jsonFile = require('../lib/jsonFile');
const miroir = require('../lib/miroir');
const { REFUSALS } = require('../lib/langageBilan');
const { getGroupName } = require('./viewonce');

const { WIDTH, text, box, emoji, gradient } = cartes;
const { number, plural } = miroir;
const file = () => account.dataPath('bilan.json');
const styleKept = () => { const { style } = jsonFile.read(file(), {}); return [1, 2, 3].includes(style) ? style : null; };

// ---------------------------------------------------------------------------
// Les chiffres
// ---------------------------------------------------------------------------

async function gather(sock, { period, names }) {
    const q = await archive.numbers(sock);
    const { from, to } = period;
    const all = compteurs.totals(q, from, to);
    const cover = miroir.coverage(q, from);
    if (!all.mine && !all.theirs) return { cover, empty: true };
    const label = (name, i, other) => (names ? cartes.name(name) || other : `N° ${i + 1}`);
    const top = compteurs.top(q, from, to).map(({ chat, n }, i) => ({ n, label: label(names && miroir.person(chat).name, i, 'Contact') }));
    const [group] = compteurs.top(q, from, to, { groups: true, limit: 1 });
    const hours = compteurs.hours(q, from, to);
    const streaks = [...compteurs.sharedDays(q, from, to).values()].map((days) => compteurs.longest(days).days);
    const today = miroir.today();
    const running = !cover.partial && to > today;
    return {
        cover, top, title: period.label, year: /^\d{4}$/.test(period.label), week: !!period.week,
        since: cover.partial ? cover.line : running ? `Du ${miroir.longDate(from)} au ${miroir.longDate(today)}` : '',
        total: all.mine + all.theirs, mine: all.mine, theirs: all.theirs, days: all.days, people: all.people,
        voice: all.voiceSeconds, voices: all.voices, hour: all.mine ? hours.indexOf(Math.max(...hours)) : null,
        emoji: compteurs.bestEmoji(q, from, to), group: group && { n: group.n, label: names ? cartes.name(await getGroupName(sock, group.chat)) || 'Groupe' : '' },
        streak: streaks.length ? Math.max(...streaks) : 0
    };
}

const voiceOf = ({ voice }) => (voice >= 60 || !voice ? `${number(voice / 60)} min` : `${voice} s`);
const hourOf = ({ hour }) => (hour === null ? 'Aucune' : `${hour} h – ${(hour + 1) % 24} h`);
const people = (n) => plural(n, 'personne');

// L'emoji dessiné ; sinon (pas de dessin chez nous) son nombre seul, et la légende l'écrit
const emojiAt = (d, x, y, size) => (d.emoji ? emoji(d.emoji.emoji, x, y, size) : '');

// ---------------------------------------------------------------------------
// Style 1 : nuit violette, barres
// ---------------------------------------------------------------------------

async function night(d) {
    const max = d.top[0]?.n || 1;
    const tile = async (x, y, label, value, note, extra = '') => [
        box(x, y, 450, 232, { color: '#fff', opacity: 0.1, radius: 40 }), text(x + 36, y + 58, label, { size: 29, font: 'medium', opacity: 0.75, max: 380 }),
        text(x + 36, y + 142, value, { size: 66, max: extra ? 270 : 380 }), text(x + 36, y + 194, note, { size: 28, font: 'medium', opacity: 0.75, max: extra ? 270 : 380 }), extra
    ];
    return cartes.render([
        `<rect width="${WIDTH}" height="${cartes.HEIGHT}" fill="url(#night)"/>`,
        '<circle cx="980" cy="180" r="330" fill="#ff7ac6" fill-opacity="0.18"/><circle cx="60" cy="930" r="300" fill="#6ee7ff" fill-opacity="0.12"/>',
        text(80, 150, 'Mon bilan', { size: 52, font: 'medium', opacity: 0.85 }), text(76, 312, d.title, { size: d.year ? 210 : 150, font: 'title', max: 920 }),
        d.since && text(80, 368, d.since, { size: 29, font: 'medium', opacity: 0.8, max: 920 }),
        text(80, 566, number(d.total), { size: 190, font: 'title', color: 'url(#gold)', max: 920 }), text(80, 622, `messages échangés${d.people ? ` avec ${people(d.people)}` : ''}${d.group ? `${d.people ? ' et' : ' dans'} mes groupes` : ''}`, { size: 32, font: 'medium', max: 920 }),
        box(80, 656, 920, 20, { radius: 10, color: '#6ee7ff' }), box(80, 656, 920 * d.mine / d.total, 20, { radius: 10, color: '#ffd76e' }),
        text(80, 724, `Moi : ${number(d.mine)}`, { size: 30, color: '#ffd76e' }), text(1000, 724, `Les autres : ${number(d.theirs)}`, { size: 30, color: '#6ee7ff', anchor: 'end' }),
        d.top.length && text(80, 822, 'Mes plus grandes discussions', { size: 40 }),
        d.top.map(({ label, n }, i) => [
            box(80, 850 + i * 78, 920, 62, { radius: 31, opacity: 0.08 }), box(80, 850 + i * 78, Math.max(62, 920 * n / max), 62, { radius: 31, color: 'url(#bar)' }),
            text(108, 892 + i * 78, label, { size: 32, max: 600 }), text(972, 892 + i * 78, number(n), { size: 32, anchor: 'end' })
        ]),
        await tile(80, 1262, 'Mes vocaux', voiceOf(d), plural(d.voices, 'vocal envoyé', 'vocaux envoyés')),
        await tile(550, 1262, 'Mon heure', hourOf(d), 'là où j\'écris le plus'),
        await tile(80, 1516, 'Mon emoji', d.emoji ? `${number(d.emoji.n)} ×` : 'Aucun', d.emoji ? 'dans mes messages' : 'pas encore utilisé', await emojiAt(d, 372, 1556, 130)),
        await tile(550, 1516, 'Groupe le plus vivant', d.group ? number(d.group.n) : 'Aucun', d.group ? d.group.label || 'messages' : 'message de groupe'),
        text(WIDTH / 2, 1816, `${plural(d.days, 'jour')} où j'ai écrit${d.streak > 1 ? ` · ${d.streak} jours de suite avec la même personne` : ''}`, { size: 30, font: 'medium', anchor: 'middle', max: 920 })
    ], { defs: gradient('night', ['#14093a', '#3b1a78', '#7a2f8f']) + gradient('gold', ['#ffe9a8', '#ffb347']) + gradient('bar', ['#ff7ac6', '#8f6bff'], { x2: 1, y2: 0 }) });
}

// ---------------------------------------------------------------------------
// Style 2 : affiche, grands blocs de couleur
// ---------------------------------------------------------------------------

async function poster(d) {
    const ink = '#17130f', cream = '#fff4dc';
    return cartes.render([
        `<rect width="${WIDTH}" height="${cartes.HEIGHT}" fill="#ffc93c"/>`,
        text(64, d.year ? 420 : 350, d.title, { size: d.year ? 480 : 260, font: 'title', color: ink, max: 952 }),
        text(68, 480, 'MON ANNÉE EN MESSAGES'.replace('ANNÉE', d.year ? 'ANNÉE' : d.week ? 'SEMAINE' : 'MOIS'), { size: 62, font: 'title', color: ink, max: 944 }),
        d.since && text(68, 526, d.since, { size: 28, font: 'medium', color: ink, max: 944 }),
        box(0, 560, WIDTH, 330, { radius: 0, color: '#ef4b3f' }),
        text(64, 776, number(d.total), { size: 250, font: 'title', color: cream, max: 952 }), text(68, 846, `MESSAGES : ${number(d.mine)} DE MOI, ${number(d.theirs)} DES AUTRES`, { size: 48, font: 'title', color: cream, max: 944 }),
        box(0, 890, WIDTH, 440, { radius: 0, color: cream }),
        text(64, 960, 'MON TOP 5', { size: 62, font: 'title', color: ink }),
        d.top.map(({ label, n }, i) => [
            text(68, 1030 + i * 66, String(i + 1), { size: 58, font: 'title', color: '#ef4b3f' }), text(124, 1028 + i * 66, /^N° /.test(label) ? 'Contact masqué' : label, { size: 38, color: ink, max: 580 }),
            text(1012, 1030 + i * 66, number(n), { size: 58, font: 'title', color: ink, anchor: 'end' })
        ]),
        box(0, 1330, 540, 260, { radius: 0, color: '#1f6f78' }), box(540, 1330, 540, 260, { radius: 0, color: ink }),
        box(0, 1590, 540, 250, { radius: 0, color: ink }), box(540, 1590, 540, 250, { radius: 0, color: '#1f6f78' }),
        text(64, 1484, voiceOf(d), { size: 130, font: 'title', color: cream, max: 430 }), text(68, 1544, 'DE VOCAUX ENVOYÉS', { size: 42, font: 'title', color: cream, max: 430 }),
        text(600, 1484, hourOf(d), { size: 130, font: 'title', color: '#ffc93c', max: 430 }), text(604, 1544, 'MON HEURE LA PLUS ACTIVE', { size: 42, font: 'title', color: '#ffc93c', max: 430 }),
        text(64, 1730, d.emoji ? `${number(d.emoji.n)} ×` : 'AUCUN', { size: 120, font: 'title', color: '#ffc93c', max: 250 }), text(68, 1790, 'MON EMOJI PRÉFÉRÉ', { size: 42, font: 'title', color: '#ffc93c', max: 430 }), await emojiAt(d, 350, 1626, 130),
        text(600, 1730, d.group ? number(d.group.n) : '0', { size: 120, font: 'title', color: cream, max: 430 }), text(604, 1790, d.group?.label ? `DANS ${d.group.label.toUpperCase()}` : 'DANS MON GROUPE LE PLUS VIVANT', { size: 42, font: 'title', color: cream, max: 430 })
    ], { footerColor: ink });
}

// ---------------------------------------------------------------------------
// Style 3 : ticket de caisse
// ---------------------------------------------------------------------------

async function receipt(d) {
    const ink = '#23262b', left = 150, right = 930;
    const parts = [];
    let y = 250;
    const rule = () => { parts.push(`<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="${ink}" stroke-width="4" stroke-dasharray="14 12"/>`); y += 62; };
    const line = (label, value, { size = 36, font = 'medium', step = 60 } = {}) => {
        const wide = cartes.widthOf(value, size), room = right - left - wide - 40;
        const used = Math.min(room, cartes.widthOf(label, size, font));
        const dots = `<line x1="${left + used + 16}" y1="${y - 6}" x2="${right - wide - 16}" y2="${y - 6}" stroke="${ink}" stroke-opacity="0.35" stroke-width="4" stroke-dasharray="4 12"/>`;
        parts.push(text(left, y, label, { size, font, color: ink, max: room }), right - wide - left - used > 60 ? dots : '', text(right, y, value, { size, color: ink, anchor: 'end' }));
        y += step;
    };
    parts.push(text(WIDTH / 2, y, 'MON BILAN', { size: 130, font: 'title', color: ink, anchor: 'middle' })); y += 78;
    parts.push(text(WIDTH / 2, y, d.title, { size: 60, color: ink, anchor: 'middle', max: 760 })); y += 52;
    if (d.since) { parts.push(text(WIDTH / 2, y, d.since, { size: 28, font: 'medium', color: ink, anchor: 'middle', max: 780 })); y += 20; }
    y += 24; rule();
    line('Messages envoyés', number(d.mine)); line('Messages reçus', number(d.theirs));
    line('Vocaux envoyés', voiceOf(d)); line('Jours où j\'ai écrit', number(d.days));
    if (d.streak > 1) line('Plus longue suite', `${d.streak} jours`);
    line('Heure la plus active', hourOf(d));
    if (d.group) line(d.group.label || 'Groupe le plus vivant', number(d.group.n));
    if (d.emoji) { parts.push(await emojiAt(d, right - 60, y - 48, 60)); parts.push(text(left, y, 'Emoji préféré', { size: 36, font: 'medium', color: ink }), text(right - 80, y, `${number(d.emoji.n)} ×`, { size: 36, color: ink, anchor: 'end' })); y += 60; }
    y -= 10; rule();
    if (d.top.length) {
        parts.push(text(left, y, 'MES 5 PLUS GRANDES DISCUSSIONS'.replace('5 ', d.top.length < 5 ? '' : '5 '), { size: 52, font: 'title', color: ink })); y += 62;
        d.top.forEach(({ label, n }, i) => line(/^N° /.test(label) ? `Discussion ${label.toLowerCase()}` : `${i + 1}. ${label}`, number(n)));
        y -= 10; rule();
    }
    y += 40;
    parts.push(text(left, y, 'TOTAL', { size: 110, font: 'title', color: ink }), text(right, y, number(d.total), { size: 110, font: 'title', color: ink, anchor: 'end', max: 540 })); y += 60;
    parts.push(text(WIDTH / 2, y, 'Merci de votre bavardage !', { size: 34, font: 'medium', color: ink, anchor: 'middle' })); y += 34;
    // un faux code-barres, toujours le même pour les mêmes chiffres
    let x = left + 90, seed = d.total * 7 + 13;
    while (x < right - 96) { seed = (seed * 1103515245 + 12345) % 2147483648; const w = 3 + (seed >> 8) % 9; parts.push(`<rect x="${x}" y="${y}" width="${w}" height="80" fill="${ink}"/>`); x += w + 4 + (seed >> 14) % 7; }
    y += 120;
    const teeth = Array.from({ length: 30 }, (_, i) => `L${1000 - (i + 0.5) * 30.6667},${y + 30} L${1000 - (i + 1) * 30.6667},${y}`).join(' ');
    // le ticket, centré : sa hauteur dépend de ce qu'il y a dessus
    const shift = Math.max(0, (1840 - (y + 30) - 110) / 2);
    return cartes.render([
        `<rect width="${WIDTH}" height="${cartes.HEIGHT}" fill="url(#wall)"/>`, '<circle cx="1000" cy="150" r="260" fill="#fff" fill-opacity="0.08"/><circle cx="70" cy="1700" r="330" fill="#fff" fill-opacity="0.07"/>',
        `<g transform="translate(0 ${shift.toFixed(0)})"><path d="M80,110 H1000 V${y} ${teeth} Z" fill="#000" fill-opacity="0.18" transform="translate(12 16)"/><path d="M80,110 H1000 V${y} ${teeth} Z" fill="#fffdf6"/>`, parts, '</g>'
    ], { defs: gradient('wall', ['#0f9b8e', '#0b5563']) });
}

const STYLES = { 1: night, 2: poster, 3: receipt };

// ---------------------------------------------------------------------------

function caption({ emoji: best, cover, title }, names) {
    return [
        `Ton bilan : ${title}.${best && !cartes.canDraw(best.emoji) ? ` Emoji préféré : ${best.emoji}.` : ''}`, cover.note,
        `Pour toi seul, rien n'est publié.${names ? '' : ' Avec les noms : « .bot fais mon bilan avec les noms ».'}`
    ].filter(Boolean).join('\n');
}

// Renvoie la réponse à écrire, ou null : l'image suffit
async function run(sock, intent) {
    if (intent.refused) return REFUSALS[intent.refused];
    if (intent.action === 'recap_style') {
        jsonFile.write(file(), { style: intent.style });
        return `✅ Tes prochains bilans seront au style ${intent.style}. Pour revoir les autres : « .bot montre-moi les 3 styles de bilan ».`;
    }
    const data = await gather(sock, intent);
    if (data.empty) return `Je n'ai compté aucun message pour cette période (${intent.period.label}). Je compte depuis le ${miroir.longDate(data.cover.day)}.`;
    const wanted = intent.style === 'all' ? null : intent.style || styleKept();
    if (wanted) return miroir.sendImage(sock, await STYLES[wanted](data), caption(data, intent.names)).then(() => null);
    const images = await Promise.all([1, 2, 3].map((style) => STYLES[style](data))); // toutes prêtes avant le premier envoi
    for (const [i, image] of images.entries()) {
        await miroir.sendImage(sock, image, i < 2 ? `Style ${i + 1}` : `Style 3\n${caption(data, intent.names)}\nPour garder ton préféré : « .bot garde le style 2 ».`);
    }
    return null;
}

module.exports = { run, _internal: { STYLES } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Mon bilan',
    phrases: ['fais mon bilan 2026', 'fais mon bilan du mois', 'fais mon bilan de l’année avec les noms', 'montre-moi les 3 styles de bilan', 'garde le style 2'],
    text: 'Une image avec tes messages, ton top 5, tes vocaux, ton heure, ton emoji et ton groupe le plus vivant. Elle arrive chez toi seulement.',
    options: ['Les noms sont cachés, sauf si tu écris « avec les noms »', 'Si je n’ai pas toute la période, l’image dit depuis quand je compte']
}];
