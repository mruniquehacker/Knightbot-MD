// « .bot fais ma carte », « ma carte de la semaine », « ma carte 2026 » : une carte de joueur, en image, dans ma discussion avec
// moi-même. Phrases : lib/langageCarte.js. Six notes sur 99, tirées de mes 30 derniers jours ou de la période demandée, et le vrai
// chiffre sous chacune ; l'écart avec la période d'avant, si elle est entièrement comptée ; une ligne sur mes statuts.
// Une note sans données reste vide et ne
// compte pas dans la note générale. Mon nom et ma photo sont dessus, sauf « sans mon nom ». Rien n'est publié.
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const miroir = require('../lib/miroir');
const { REFUSALS } = require('../lib/langageCarte');
const statuts = require('../lib/statuts');

const { titleOf } = require('./bilan');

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
        { key: 'loyal', label: 'Fidélité', emoji: '🔥', note: scale(streak, days < 30 ? Math.max(2, days / 3) : 3, Math.min(30, Math.max(7, days))), fact: `${plural(streak, 'jour')} de suite` }
    ];
}

const TITLES = {
    speed: ['L\'Éclair', 'Répond avant la fin de la phrase'], humour: ['Le Comique', 'Fait rire tout le répertoire'], voice: ['Voix d\'or', 'Un vocal vaut mieux qu\'un long texte'],
    night: ['Hibou de nuit', 'Le jour, c\'est pour les autres'], stickers: ['Roi du sticker', 'Pourquoi écrire ?'], loyal: ['Cœur fidèle', 'Présent tous les jours'],
    ghost: ['Le Fantôme', 'Vu. Réponse un jour, peut-être'], allround: ['Le Complet', 'Bon partout'],
    rookie: ['Le Débutant', 'Tout reste à écrire']
};
function nickname(stats) {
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
// delta : l'écart de la note avec la période d'avant, ou null ; faits : lib/cartes.js, bandeau
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '=');
function draw({ stats, note, title: [title, joke], periode, titre = 'Ma carte', who, messages, images, delta = null, versus = '', faits = [] }, theme) {
    const p = cartes.page(theme), { c, t } = p, { nombre, pluriel, M, W, L } = cartes;
    const best = stats.reduce((top, one, i) => ((one.note ?? 0) > (stats[top].note ?? 0) ? i : top), 0);
    let y = p.titre(titre, 'de joueur.', periode);
    y = p.vedette(y, { chiffre: String(note), sous: title, coin: images[best], part: note / 99, gauche: rareOf(note), droite: delta === null ? '99' : `${signed(delta)} ${versus}` });
    p.carte(M, y, W, 148);
    p.avatar(M + 40 + 42, y + 74, 42, 0, who?.nom ? who : { nom: 'Contact 1', photo: who?.photo, signe: who?.photo ? '' : '★' });
    const count = pluriel(messages, 'message'), room = W - 220 - cartes.largeur(count, 37);
    t(M + 40 + 108, y + 68, 37, 600, c.texte, cartes.tient(who?.nom || 'Moi', 37, room), { ls: -0.8 });
    t(M + 40 + 109, y + 108, 27, 500, c.gris, joke, { ls: -0.4 });
    t(L - M - 40, y + 68, 37, 700, c.texte, count, { a: 'end', ls: -0.8 });
    y += 148 + cartes.G;
    if (faits.length) y = p.bandeau(y, faits);
    return p.svg(p.tuiles(y, stats.map(({ label, note: value, fact, delta: gap }, i) => (x, yy, w) => {
        p.chiffre(x, yy, value === null ? '–' : nombre(value), gap ? `${label} (${signed(gap)})` : label, cartes.tient(fact, 31, w - 80), { fort: true });
        p.image(images[i], x + w - 28 - 104, yy + 28, 104);
    })));
}

const VERSUS = { week: 'sur la semaine d\'avant', days: 'sur les 30 jours d\'avant' };
// La même durée, juste avant : seulement une semaine ou 30 jours, et seulement si tout y était déjà compté
function earlier(q, from, to, period) {
    if (period && !period.week) return null;
    const shift = period ? 7 : DAYS, start = compteurs.before(from, shift);
    if (compteurs.dayOf(compteurs.since(q).at) >= start) return null;
    const { note, messages, stats } = measure(q, start, compteurs.before(to, shift));
    return messages >= ENOUGH ? { note, stats, versus: period ? VERSUS.week : VERSUS.days } : null;
}

// Trois faits de plus : mes statuts, mon numéro 1, mon plus gros jour
async function extras(sock, q, from, to, names) {
    const oldest = compteurs.before(miroir.today(), DAYS - 1);
    const seen = to >= oldest ? await statuts.facts(sock, from > oldest ? from : oldest, to) : { views: 0 };
    const [best] = compteurs.top(q, from, to, { limit: 1 }), name = best && names ? miroir.person(best.chat) : null;
    const record = compteurs.myDays(q, from, to).reduce((top, one) => (one.n > (top?.n || 0) ? one : top), null);
    return [
        seen.views && { valeur: plural(seen.views, 'vue'), texte: `sur ${plural(seen.counted, 'statut')}${from < oldest ? ', 30 jours' : ''}` },
        name?.known && cartes.nomLisible(name.name) && { valeur: cartes.nomLisible(name.name), texte: 'mon numéro 1' },
        record && { valeur: number(record.n), texte: 'mon record en un jour' }
    ].filter(Boolean);
}

async function gather(sock, { period = null, names = true } = {}) {
    const q = await archive.numbers(sock), today = miroir.today();
    const to = period && period.to < today ? period.to : today, from = period?.from || compteurs.before(to, DAYS - 1);
    const now = measure(q, from, to), last = now.messages >= ENOUGH ? earlier(q, from, to, period) : null;
    const { cover } = now;
    return {
        ...now, faits: now.messages >= ENOUGH ? await extras(sock, q, from, to, names) : [],
        stats: now.stats.map((one, i) => ({ ...one, delta: last && one.note !== null && last.stats[i].note !== null ? one.note - last.stats[i].note : null })),
        delta: last ? now.note - last.note : null, versus: last?.versus, titre: period?.week ? 'Ma semaine' : period ? titleOf(period) : 'Ma carte',
        periode: to < today ? `Du ${miroir.shortDate(cover.day)} au ${miroir.shortDate(to)}` : `Depuis le ${miroir.shortDate(cover.day)}`
    };
}

function measure(q, from, to) {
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
    return { cover, messages: all.mine, stats, note: Math.round(60 + 39 * (mean - 30) / 69), title: all.mine ? nickname(stats) : null };
}

// L'image et ses chiffres, ou null s'il n'y a pas assez de messages (aussi la dernière image de commands/wrapped.js)
async function picture(sock, { period, names, theme }, card) {
    card ||= await gather(sock, { period, names });
    if (card.messages < ENOUGH) return null;
    const [photo, ...images] = await Promise.all([names ? miroir.photo(sock, miroir.ownerJid(sock)) : null, ...card.stats.map(({ emoji }) => cartes.emojiImage(emoji))]);
    const who = names ? { nom: cartes.nomLisible(sock.user?.name), photo } : null;
    return { ...card, who, image: await cartes.render(draw({ ...card, who, images }, theme)) };
}

async function run(sock, { refused, period, names, theme }) {
    if (refused) return REFUSALS[refused];
    const card = await gather(sock, { period, names });
    if (card.messages < ENOUGH) {
        const other = period?.label === 'cette semaine' ? ' Essaie « bot fais ma carte de la semaine dernière ».' : '';
        return `Pas encore de carte${period ? ` (${period.label})` : ''} : il me faut au moins ${ENOUGH} messages de toi, j'en ai ${card.messages}. Je compte depuis le ${miroir.longDate(card.cover.since)}.${other}`;
    }
    const { image, who } = await picture(sock, { period, names, theme }, card);
    await miroir.sendImage(sock, image, [
        `Ta carte de joueur : ${card.note} sur 99. ${period ? `Période : ${period.label}.` : 'Elle change avec tes 30 derniers jours.'}`, card.cover.note,
        names && !who.nom ? 'Ton nom n\'est pas dessus : je ne le connais pas, ou je ne sais pas le dessiner.' : '',
        `Pour toi seul, rien n'est publié.${names ? ' Tu peux ajouter « de la semaine », « du mois », « en noir » ou « sans mon nom ».' : ''}`
    ].filter(Boolean).join('\n'));
    return null;
}

module.exports = { run, picture, _internal: { draw, statsOf, titleOf: nickname, gather } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Ma carte de joueur',
    phrases: ['fais ma carte', 'fais ma carte de la semaine', 'fais ma carte 2026', 'fais ma carte en noir', 'fais ma carte sans mon nom'],
    text: 'Une carte comme au foot : ta note sur 99, six statistiques et ton titre. Elle arrive chez toi seulement.',
    options: ['Vitesse de réponse, humour (rires reçus), vocaux, nuit, stickers, fidélité, sur tes 30 derniers jours, ou la semaine, le mois ou l’année demandés', 'L’écart avec la semaine d’avant, tes vues de statuts, ton numéro 1 et ton plus gros jour', 'Bronze, argent, or ou légende, selon ta note']
}];
