// « .bot fais ma carte » : une carte de joueur, en image, dans ma discussion avec moi-même. Phrases : lib/langageCarte.js.
// Six notes sur 99, tirées de mes 30 derniers jours, et le vrai chiffre sous chacune. Une note sans données reste vide et ne
// compte pas dans la note générale. Mon nom n'est pas écrit, sauf « avec mon nom ». Rien n'est publié.
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const miroir = require('../lib/miroir');
const { REFUSALS } = require('../lib/langageCarte');

const { WIDTH, text, box, emoji, gradient } = cartes;
const { number, plural, duration } = miroir;
const DAYS = 30;
const ENOUGH = 10; // messages de moi, au moins

const clamp = (n, low = 30, high = 99) => Math.round(Math.min(high, Math.max(low, n)));
// Une échelle qui monte vite au début : 50 à « middle », 99 à « top »
const scale = (value, middle, top) => clamp(value <= middle ? 30 + 20 * value / middle : 50 + 49 * Math.log(value / middle) / Math.log(top / middle));

// { key, label, note (null : pas de données), fact }
function statsOf(all, streak, days) {
    const perDay = all.voiceSeconds / 60 / days;
    const share = (n) => 100 * n / all.mine;
    const wait = all.replies ? all.replyMs / all.replies / 60000 : null;
    return [
        { key: 'speed', label: 'Vitesse', emoji: '⚡', note: wait === null ? null : clamp(99 - 11 * Math.log2(Math.max(1, wait))), fact: wait === null ? 'aucune réponse' : `répond en ${duration(all.replyMs / all.replies)}` },
        { key: 'humour', label: 'Humour', emoji: '😂', note: scale(share(all.laughs), 5, 40), fact: plural(all.laughs, 'rire reçu', 'rires reçus') },
        { key: 'voice', label: 'Vocaux', emoji: '🎤', note: scale(perDay, 1, 20), fact: `${all.voiceSeconds >= 60 ? `${number(all.voiceSeconds / 60)} min` : `${all.voiceSeconds} s`} en tout` },
        { key: 'night', label: 'Nuit', emoji: '🌙', note: scale(share(all.night), 10, 50), fact: `${number(share(all.night))} % après 22 h` },
        { key: 'stickers', label: 'Stickers', emoji: '🎁', note: scale(share(all.stickers), 5, 40), fact: plural(all.stickers, 'sticker') },
        { key: 'loyal', label: 'Fidélité', emoji: '🔥', note: scale(streak, 3, 30), fact: `${plural(streak, 'jour')} de suite` }
    ];
}

const TITLES = {
    speed: ['L\'Éclair', 'Répond avant la fin de la phrase'], humour: ['Le Comique', 'Fait rire tout le répertoire'], voice: ['Voix d\'or', 'Un vocal vaut mieux qu\'un long texte'],
    night: ['Hibou de nuit', 'Le jour, c\'est pour les autres'], stickers: ['Roi du sticker', 'Pourquoi écrire ?'], loyal: ['Cœur fidèle', 'Présent tous les jours'],
    ghost: ['Le Fantôme', 'Vu. Réponse un jour, peut-être'], allround: ['Le Complet', 'Bon partout'],
    rookie: ['Le Débutant', 'Tout reste à écrire']
};
function titleOf(stats) {
    const noted = stats.filter(({ note }) => note !== null).sort((a, b) => b.note - a.note);
    const speed = stats.find(({ key }) => key === 'speed').note;
    if (noted[0].note < 45) return TITLES.rookie;
    if (speed !== null && speed <= 35 && noted[0].note < 75) return TITLES.ghost;
    if (noted.length > 4 && noted.at(-1).note >= 60) return TITLES.allround;
    return TITLES[noted[0].key];
}

// Bronze, argent, or, légende : la rareté suit la note
const RARE = [
    { from: 92, name: 'LÉGENDE', colors: ['#12081f', '#5b1fa8', '#ff5fa2'], ink: '#fff', line: '#ffd76e', page: ['#07030d', '#2a0f4d'] },
    { from: 84, name: 'OR', colors: ['#fff1b8', '#f4c542', '#b9811a'], ink: '#3a2603', line: '#7a5410', page: ['#2b1d05', '#6a4a10'] },
    { from: 74, name: 'ARGENT', colors: ['#ffffff', '#cfd8e3', '#8d9bb0'], ink: '#1d2735', line: '#5b6a80', page: ['#111a28', '#3d4c63'] },
    { from: 0, name: 'BRONZE', colors: ['#f6cfa9', '#c98852', '#8a5229'], ink: '#33190a', line: '#6b3c1c', page: ['#1f0f06', '#5d3318'] }
];

async function draw({ stats, note, title: [title, joke], since, who, messages }) {
    const rare = RARE.find(({ from }) => note >= from);
    const cell = async ({ label, note: value, fact, emoji: sign }, i) => {
        const x = 170 + (i % 2) * 380, y = 1150 + Math.floor(i / 2) * 168;
        return [
            await emoji(sign, x, y - 58, 60), text(x + 76, y, value === null ? '–' : value, { size: 96, font: 'title', color: rare.ink }),
            text(x + 176, y - 8, label, { size: 34, color: rare.ink, max: 184 }), text(x, y + 44, fact, { size: 27, font: 'medium', color: rare.ink, max: 350, opacity: 0.85 })
        ];
    };
    const shape = 'M540,130 C660,190 820,205 980,190 V1560 C980,1680 760,1700 540,1790 C320,1700 100,1680 100,1560 V190 C260,205 420,190 540,130 Z';
    const rays = Array.from({ length: 14 }, (_, i) => `<path d="M540,640 L${540 + 1500 * Math.cos(i * Math.PI / 7)},${640 + 1500 * Math.sin(i * Math.PI / 7)} L${540 + 1500 * Math.cos((i + 0.45) * Math.PI / 7)},${640 + 1500 * Math.sin((i + 0.45) * Math.PI / 7)} Z" fill="#fff" fill-opacity="0.09"/>`).join('');
    return cartes.render([
        `<rect width="${WIDTH}" height="${cartes.HEIGHT}" fill="url(#page)"/>`, rays,
        `<path d="${shape}" fill="#000" fill-opacity="0.35" transform="translate(14 20)"/><path d="${shape}" fill="url(#card)"/>`,
        `<g clip-path="url(#inside)">${rays}<path d="M100,190 L560,130 L300,1790 L100,1790 Z" fill="#fff" fill-opacity="0.12"/></g>`,
        `<path d="${shape}" fill="none" stroke="${rare.line}" stroke-width="8"/>`,
        text(180, 480, note, { size: 300, font: 'title', color: rare.ink, max: 330 }), text(186, 550, rare.name, { size: 74, font: 'title', color: rare.ink, max: 320 }),
        `<line x1="186" y1="584" x2="430" y2="584" stroke="${rare.line}" stroke-width="5"/>`, text(186, 640, `${number(messages)} messages`, { size: 32, color: rare.ink, max: 300 }),
        `<circle cx="720" cy="500" r="210" fill="#fff" fill-opacity="0.28" stroke="${rare.line}" stroke-width="6"/>`, await emoji(stats.toSorted((a, b) => (b.note ?? 0) - (a.note ?? 0))[0].emoji, 580, 360, 280),
        text(WIDTH / 2, 870, title.toUpperCase(), { size: 150, font: 'title', color: rare.ink, anchor: 'middle', max: 780 }),
        text(WIDTH / 2, 930, joke, { size: 34, font: 'medium', color: rare.ink, anchor: 'middle', max: 780 }),
        who && text(WIDTH / 2, 1000, who, { size: 46, color: rare.ink, anchor: 'middle', max: 760 }),
        `<line x1="170" y1="1036" x2="910" y2="1036" stroke="${rare.line}" stroke-width="4"/><line x1="540" y1="1070" x2="540" y2="1540" stroke="${rare.line}" stroke-width="3" stroke-opacity="0.6"/>`,
        await Promise.all(stats.map(cell)),
        text(WIDTH / 2, 1630, since, { size: 28, font: 'medium', color: rare.ink, anchor: 'middle', max: 640 })
    ], { defs: gradient('page', rare.page) + gradient('card', rare.colors, { x2: 1, y2: 1 }) + `<clipPath id="inside"><path d="${shape}"/></clipPath>` });
}

async function gather(sock) {
    const q = await archive.numbers(sock);
    const to = miroir.today(), from = compteurs.before(to, DAYS - 1);
    const all = compteurs.totals(q, from, to);
    const cover = miroir.coverage(q, from);
    // les jours vraiment comptés : une moyenne sur 30 jours serait fausse si je ne compte que depuis hier
    const first = cover.partial && !cover.history ? cover.day : cover.partial ? all.firstDay || cover.day : from;
    const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(first)) / miroir.DAY) + 1);
    const streaks = [...compteurs.sharedDays(q, from, to).values()].map((list) => compteurs.longest(list).days);
    const stats = statsOf(all, streaks.length ? Math.max(...streaks) : 0, days);
    const noted = stats.filter(({ note }) => note !== null);
    // de 60 à 99 ; les meilleures notes pèsent davantage : on est bon à quelque chose
    const best = noted.map(({ note }) => note).sort((a, b) => b - a);
    const mean = best.reduce((sum, note, i) => sum + note * (best.length - i), 0) / (best.length * (best.length + 1) / 2);
    return { cover, messages: all.mine, stats, note: Math.round(60 + 39 * (mean - 30) / 69), title: all.mine ? titleOf(stats) : null, since: cover.partial ? cover.line : `Mes ${DAYS} derniers jours` };
}

async function run(sock, { refused, names }) {
    if (refused) return REFUSALS[refused];
    const card = await gather(sock);
    if (card.messages < ENOUGH) return `Pas encore de carte : il me faut au moins ${ENOUGH} messages de toi, j'en ai ${card.messages}. Je compte depuis le ${miroir.longDate(card.cover.day)}.`;
    const who = names ? cartes.name(sock.user?.name) : '';
    await miroir.sendImage(sock, await draw({ ...card, who }), [
        `Ta carte de joueur : ${card.note} sur 99. Elle change avec tes 30 derniers jours.`, card.cover.note,
        names && !who ? 'Ton nom n\'est pas dessus : je ne le connais pas, ou je ne sais pas le dessiner.' : '', 'Pour toi seul, rien n\'est publié.'
    ].filter(Boolean).join('\n'));
    return null;
}

module.exports = { run, _internal: { draw, statsOf, titleOf, gather } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Ma carte de joueur',
    phrases: ['fais ma carte', 'fais ma carte avec mon nom'],
    text: 'Une carte comme au foot : ta note sur 99, six statistiques et ton titre. Elle arrive chez toi seulement.',
    options: ['Vitesse de réponse, humour (rires reçus), vocaux, nuit, stickers, fidélité, sur tes 30 derniers jours', 'Bronze, argent, or ou légende, selon ta note']
}];
