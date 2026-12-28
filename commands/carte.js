// « .bot fais ma carte » : une carte de joueur, en image, dans ma discussion avec moi-même. Phrases : lib/langageCarte.js.
// Six notes sur 99, tirées de mes 30 derniers jours, et le vrai chiffre sous chacune. Une note sans données reste vide et ne
// compte pas dans la note générale. Mon nom et ma photo sont dessus, sauf « sans mon nom ». Rien n'est publié.
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const miroir = require('../lib/miroir');
const { REFUSALS } = require('../lib/langageCarte');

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
const RARE = [[92, 'Légende'], [84, 'Or'], [74, 'Argent'], [0, 'Bronze']];
const rareOf = (note) => RARE.find(([from]) => note >= from)[1];

// images : les emojis des six notes, dans l'ordre ; who : { nom, photo }, ou null
function draw({ stats, note, title: [title, joke], periode, who, messages, images }, theme) {
    const p = cartes.page(theme), { c, t } = p, { nombre, pluriel, M, W, L } = cartes;
    const best = stats.reduce((top, one, i) => ((one.note ?? 0) > (stats[top].note ?? 0) ? i : top), 0);
    let y = p.titre('Ma carte', 'de joueur.', periode);
    y = p.vedette(y, { chiffre: String(note), sous: title, coin: images[best], part: note / 99, gauche: rareOf(note), droite: '99' });
    p.carte(M, y, W, 148);
    p.avatar(M + 40 + 42, y + 74, 42, 0, who?.nom ? who : { nom: 'Contact 1', photo: who?.photo, signe: who?.photo ? '' : '★' });
    const count = pluriel(messages, 'message'), room = W - 220 - cartes.largeur(count, 37);
    t(M + 40 + 108, y + 68, 37, 600, c.texte, cartes.tient(who?.nom || 'Moi', 37, room), { ls: -0.8 });
    t(M + 40 + 109, y + 108, 27, 500, c.gris, joke, { ls: -0.4 });
    t(L - M - 40, y + 68, 37, 700, c.texte, count, { a: 'end', ls: -0.8 });
    y += 148 + cartes.G;
    return p.svg(p.tuiles(y, stats.map(({ label, note: value, fact }, i) => (x, yy, w) => {
        p.chiffre(x, yy, value === null ? '–' : nombre(value), label, cartes.tient(fact, 31, w - 80), { fort: true });
        p.image(images[i], x + w - 28 - 104, yy + 28, 104);
    })));
}

async function gather(sock) {
    const q = await archive.numbers(sock);
    const to = miroir.today(), from = compteurs.before(to, DAYS - 1);
    const all = compteurs.totals(q, from, to);
    const cover = miroir.coverage(q, from, all.myFirstDay);
    // les jours vraiment comptés : une moyenne sur 30 jours serait fausse si je ne compte que depuis hier
    const first = cover.partial ? all.firstDay || cover.since : from;
    const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(first)) / miroir.DAY) + 1);
    const streaks = [...compteurs.sharedDays(q, from, to).values()].map((list) => compteurs.longest(list).days);
    const stats = statsOf(all, streaks.length ? Math.max(...streaks) : 0, days);
    const noted = stats.filter(({ note }) => note !== null);
    // de 60 à 99 ; les meilleures notes pèsent davantage : on est bon à quelque chose
    const best = noted.map(({ note }) => note).sort((a, b) => b - a);
    const mean = best.reduce((sum, note, i) => sum + note * (best.length - i), 0) / (best.length * (best.length + 1) / 2);
    return { cover, messages: all.mine, stats, note: Math.round(60 + 39 * (mean - 30) / 69), title: all.mine ? titleOf(stats) : null, periode: `Depuis le ${miroir.shortDate(cover.day)}` };
}

async function run(sock, { refused, names, theme }) {
    if (refused) return REFUSALS[refused];
    const card = await gather(sock);
    if (card.messages < ENOUGH) return `Pas encore de carte : il me faut au moins ${ENOUGH} messages de toi, j'en ai ${card.messages}. Je compte depuis le ${miroir.longDate(card.cover.since)}.`;
    const [photo, ...images] = await Promise.all([names ? miroir.photo(sock, miroir.ownerJid(sock)) : null, ...card.stats.map(({ emoji }) => cartes.emojiImage(emoji))]);
    const who = names ? { nom: cartes.nomLisible(sock.user?.name), photo } : null;
    await miroir.sendImage(sock, await cartes.render(draw({ ...card, who, images }, theme)), [
        `Ta carte de joueur : ${card.note} sur 99. Elle change avec tes 30 derniers jours.`, card.cover.note,
        names && !who.nom ? 'Ton nom n\'est pas dessus : je ne le connais pas, ou je ne sais pas le dessiner.' : '',
        `Pour toi seul, rien n'est publié.${names ? ' Tu peux ajouter « en noir » ou « sans mon nom ».' : ''}`
    ].filter(Boolean).join('\n'));
    return null;
}

module.exports = { run, _internal: { draw, statsOf, titleOf, gather } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Ma carte de joueur',
    phrases: ['fais ma carte', 'fais ma carte en noir', 'fais ma carte sans mon nom'],
    text: 'Une carte comme au foot : ta note sur 99, six statistiques et ton titre. Elle arrive chez toi seulement.',
    options: ['Vitesse de réponse, humour (rires reçus), vocaux, nuit, stickers, fidélité, sur tes 30 derniers jours', 'Bronze, argent, or ou légende, selon ta note']
}];
