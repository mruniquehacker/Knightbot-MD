// « .bot analyse mon amitié avec Awa » : une image, dans ma discussion avec moi-même. Phrases : lib/langageAmitie.js.
// Des chiffres et une phrase pour rire : jamais une conclusion sur ce que l'autre ressent. Les noms sont cachés, sauf « avec les
// noms ». Rien n'est publié, rien n'est écrit à l'autre.
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const miroir = require('../lib/miroir');

const { WIDTH, text, box, emoji, gradient } = cartes;
const { number, plural, duration } = miroir;
const YEAR = 365;

async function gather(sock, who) {
    const q = await archive.numbers(sock);
    const to = miroir.today(), from = compteurs.before(to, YEAR - 1);
    const chat = compteurs.canon(q, who.ids.find((id) => id.endsWith('@s.whatsapp.net')) || who.ids[0]);
    const { me, them, firstDay } = compteurs.between(q, chat, from, to);
    const cover = miroir.coverage(q, from);
    if (!me.n && !them.n) return { cover, empty: true };
    const days = compteurs.sharedDays(q, from, to).get(chat) || [];
    const hours = compteurs.hours(q, from, to, chat);
    return {
        cover, me, them, streak: compteurs.longest(days), now: compteurs.running(days, to), shared: days.length, hour: hours.indexOf(Math.max(...hours)),
        emoji: compteurs.bestEmoji(q, from, to, { chat }), theirEmoji: compteurs.bestEmoji(q, from, to, { chat, mine: false }),
        since: cover.partial ? cover.line : firstDay > from ? `Depuis le ${miroir.longDate(firstDay)}` : 'Les 12 derniers mois'
    };
}

const mean = ({ replies, replyMs }) => (replies ? replyMs / replies : null);
// Pour rire, et seulement d'après un écart vrai. « Moi » et « l'autre » : aucun nom
function jokeOf({ me, them, streak, hour }) {
    const total = me.n + them.n, share = me.n / total;
    if (total < 20) return 'Le début d\'une grande histoire. Ou d\'un petit bonjour.';
    if (share >= 0.7) return 'Je parle, l\'autre écoute. Enfin, j\'espère.';
    if (share <= 0.3) return 'L\'autre écrit le roman, moi je mets les virgules.';
    if (me.voiceSeconds + them.voiceSeconds >= 3600) return 'Avec tous ces vocaux, on aurait pu faire une radio.';
    if (streak.days >= 14) return 'Même les opérateurs prennent des pauses. Pas nous.';
    if (hour < 5) return 'À cette heure-là, même les coqs dorment.';
    if (me.laughs + them.laughs >= total / 5) return 'On écrit peu de choses sérieuses, et c\'est très bien.';
    return Math.abs(share - 0.5) < 0.05 ? 'Moitié-moitié. Même le pain n\'est pas aussi bien partagé.' : 'Un vrai match, sans arbitre.';
}

async function draw(d, other) {
    const mine = '#ffb703', theirs = '#5ce1e6';
    const row = (i, label, left, right, a, b) => {
        const y = 784 + i * 138, total = a + b, middle = total ? 880 * a / total : 440;
        return [
            text(WIDTH / 2, y, label, { size: 32, font: 'medium', anchor: 'middle', opacity: 0.85, max: 420 }), text(100, y, left, { size: 42, color: mine, max: 230 }), text(980, y, right, { size: 42, color: theirs, anchor: 'end', max: 230 }),
            total ? [box(100, y + 24, 880, 22, { radius: 11, color: theirs }), a ? box(100, y + 24, middle, 22, { radius: 11, color: mine }) : '', a && b ? `<rect x="${100 + middle - 4}" y="${y + 18}" width="8" height="34" fill="#241052"/>` : ''] : box(100, y + 24, 880, 22, { radius: 11, opacity: 0.18 })
        ];
    };
    const waits = [mean(d.me), mean(d.them)];
    const wait = (ms) => (ms === null ? '–' : duration(ms));
    const tile = async (x, sign, value, label) => [box(x, 1480, 280, 236, { radius: 36, opacity: 0.12 }), sign ? await emoji(sign, x + 105, 1500, 70) : '', text(x + 140, 1636, value, { size: 46, anchor: 'middle', max: 250 }), text(x + 140, 1684, label, { size: 26, font: 'medium', anchor: 'middle', opacity: 0.85, max: 250 })];
    return cartes.render([
        `<rect width="${WIDTH}" height="${cartes.HEIGHT}" fill="url(#sky)"/>`,
        `<circle cx="430" cy="400" r="190" fill="${mine}" fill-opacity="0.9"/><circle cx="650" cy="400" r="190" fill="${theirs}" fill-opacity="0.75"/>`,
        text(WIDTH / 2, 150, 'NOTRE AMITIÉ EN CHIFFRES', { size: 96, font: 'title', anchor: 'middle', max: 920 }),
        text(370, 418, 'Moi', { size: 54, color: '#241052', anchor: 'middle', max: 190 }), text(724, 418, other || 'L\'autre', { size: 50, color: '#241052', anchor: 'middle', max: 200 }),
        await emoji('🤝', 480, 335, 120),
        text(WIDTH / 2, 650, plural(d.me.n + d.them.n, 'message'), { size: 62, anchor: 'middle' }), text(WIDTH / 2, 694, d.since, { size: 27, font: 'medium', anchor: 'middle', opacity: 0.8, max: 920 }),
        row(0, 'Messages', number(d.me.n), number(d.them.n), d.me.n, d.them.n),
        row(1, 'Discussions lancées', number(d.me.starts), number(d.them.starts), d.me.starts, d.them.starts),
        // la barre la plus longue : la réponse la plus lente
        row(2, 'Temps de réponse moyen', wait(waits[0]), wait(waits[1]), waits[0] !== null && waits[1] !== null ? waits[0] : 0, waits[0] !== null && waits[1] !== null ? waits[1] : 0),
        row(3, 'Vocaux', number(d.me.voices), number(d.them.voices), d.me.voices, d.them.voices),
        row(4, 'Rires donnés', number(d.me.laughs), number(d.them.laughs), d.me.laughs, d.them.laughs),
        await tile(100, '🔥', plural(d.streak.days, 'jour'), 'plus longue suite'), await tile(400, '🌙', `${d.hour} h – ${(d.hour + 1) % 24} h`, 'notre heure'),
        await tile(700, d.emoji && cartes.canDraw(d.emoji.emoji) ? d.emoji.emoji : '⭐', d.emoji ? `${number(d.emoji.n)} ×` : 'Aucun', 'mon emoji ici'),
        text(WIDTH / 2, 1796, jokeOf(d), { size: 33, font: 'medium', anchor: 'middle', max: 940 })
    ], { defs: gradient('sky', ['#241052', '#6a1b7c', '#c43d6b'], { x2: 0.6, y2: 1 }) });
}

// who : la personne trouvée dans mes contacts
async function run(sock, { names }, who) {
    if (!who || who.ids.some((id) => id.endsWith('@g.us'))) return 'Avec qui ? Écris son nom : « .bot analyse mon amitié avec Awa ».';
    const data = await gather(sock, who);
    if (data.empty) return `Je n'ai compté aucun message entre ${who.name} et toi. Je compte depuis le ${miroir.longDate(data.cover.day)}.`;
    await miroir.sendImage(sock, await draw(data, names ? cartes.name(who.name) : ''), [
        'Votre amitié en chiffres. Une réponse compte si elle arrive dans les 6 heures.', data.cover.note,
        `Pour toi seul, rien n'est publié.${names ? '' : ' Pour écrire son nom : ajoute « avec les noms ».'}`
    ].filter(Boolean).join('\n'));
    return null;
}

module.exports = { run, _internal: { draw, gather, jokeOf } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Mon amitié avec quelqu’un',
    phrases: ['analyse mon amitié avec Awa', 'analyse mon amitié avec Awa avec les noms', 'qui fait le plus d’efforts entre Awa et moi ?'],
    text: 'Une image : messages de chacun, qui lance la discussion, temps de réponse, vocaux, rires, plus longue suite de jours. Elle arrive chez toi seulement.',
    options: ['Des chiffres seulement, jamais une conclusion sur les sentiments', 'Le nom est caché, sauf si tu écris « avec les noms »']
}];
