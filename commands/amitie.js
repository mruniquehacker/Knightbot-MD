// « .bot analyse mon amitié avec Awa » : une image, dans ma discussion avec moi-même. Phrases : lib/langageAmitie.js.
// Des chiffres et une phrase pour rire : jamais une conclusion sur ce que l'autre ressent. « sans les noms » : noms et photos
// cachés. Rien n'est publié, rien n'est écrit à l'autre.
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const miroir = require('../lib/miroir');

const { number, plural, duration } = miroir;
const YEAR = 365;

async function gather(sock, who) {
    const q = await archive.numbers(sock);
    const to = miroir.today(), from = compteurs.before(to, YEAR - 1);
    const chat = compteurs.canon(q, who.ids.find((id) => id.endsWith('@s.whatsapp.net')) || who.ids[0]);
    const { me, them, firstDay } = compteurs.between(q, chat, from, to);
    const cover = miroir.coverage(q, from, firstDay);
    if (!me.n && !them.n) return { cover, empty: true };
    const days = compteurs.sharedDays(q, from, to).get(chat) || [];
    const hours = compteurs.hours(q, from, to, chat);
    return {
        chat, cover, me, them, hours, streak: compteurs.longest(days), now: compteurs.running(days, to), shared: days.length, hour: hours.indexOf(Math.max(...hours)),
        emoji: compteurs.bestEmoji(q, from, to, { chat }), theirEmoji: compteurs.bestEmoji(q, from, to, { chat, mine: false }),
        periode: `Depuis le ${miroir.shortDate(cover.day)}`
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

// other : { nom, photo } de l'autre personne ; me : ma photo ; images : { feu, mien, sien }
function draw(d, { other, me, images, masque }, theme) {
    const p = cartes.page(theme), { c, t } = p, { nombre, M, W, L } = cartes;
    const nom = masque ? '' : cartes.nomLisible(other.nom), court = nom ? cartes.tient(nom, 30, 300) : 'L\'autre';
    const total = d.me.n + d.them.n, waits = [mean(d.me), mean(d.them)], wait = (ms) => (ms === null ? '–' : duration(ms));
    let y = p.titre(nom ? `${cartes.tient(nom, 108, 1100)} et moi` : 'Notre amitié', 'en messages.', d.periode);
    y = p.vedette(y, { chiffre: nombre(total), sous: total > 1 ? 'messages' : 'message', part: d.me.n / total, gauche: `${nombre(d.me.n)} moi`, droite: `${nombre(d.them.n)} ${nom ? court : 'l\'autre'}` });
    // qui fait quoi : deux colonnes, le plus grand chiffre en gras (la réponse la plus rapide)
    const rows = [
        ['Discussions lancées', d.me.starts, d.them.starts], ['Temps de réponse', ...waits.map(wait), waits[0] === null ? 1 : waits[1] === null ? 0 : waits[0] <= waits[1] ? 0 : 1],
        ['Vocaux', d.me.voices, d.them.voices], ['Rires donnés', d.me.laughs, d.them.laughs]
    ];
    const columns = [L - M - 40 - 230, L - M - 40 - 60], high = 124 + rows.length * 76 + 14;
    p.carte(M, y, W, high);
    t(M + 40, y + 78, 34, 700, c.texte, 'Qui fait quoi', { ls: -0.8 });
    p.avatar(columns[0], y + 68, 32, 0, { nom: 'Moi', photo: me, masque, signe: 'M' });
    p.avatar(columns[1], y + 68, 32, 2, { nom: nom || 'Contact 2', photo: other.photo, masque, signe: nom ? '' : '?' });
    rows.forEach(([label, mine, theirs, best = mine === theirs ? -1 : mine > theirs ? 0 : 1], i) => {
        const line = y + 124 + i * 76;
        if (i) p.trait(M + 40, line, W - 80);
        t(M + 40, line + 50, 34, 600, c.texte, label, { ls: -0.8 });
        [mine, theirs].forEach((value, side) => t(columns[side], line + 50, 34, side === best ? 700 : 500, side === best ? c.texte : c.gris, typeof value === 'number' ? nombre(value) : value, { a: 'middle', ls: -0.8 }));
    });
    y += high + cartes.G;
    const emoji = (one, image, words, second) => one && ((x, yy, w) => { p.chiffre(x, yy, nombre(one.n), words, second); p.image(image, x + w - 28 - 148, yy + 40, 148); });
    y = p.tuiles(y, [
        d.streak.days > 0 && ((x, yy, w) => { p.chiffre(x, yy, cartes.pluriel(d.streak.days, 'j', 'j').replace(' ', '\u00A0'), 'de suite, notre', 'record'); p.image(images.feu, x + w - 28 - 148, yy + 40, 148); }),
        (x, yy, w) => { p.chiffre(x, yy, `${d.hour}\u00A0h`, 'notre heure de pointe'); p.heures(x, yy, w, d.hours); },
        emoji(d.emoji, images.mien, 'fois mon emoji', 'préféré ici'), emoji(d.theirEmoji, images.sien, nom ? 'fois le sien,' : 'fois l\'emoji', nom ? 'son préféré' : 'de l\'autre')
    ].filter(Boolean));
    t(L / 2, y + 26, 28, 500, c.gris, jokeOf(d), { a: 'middle', ls: -0.4 });
    return p.svg(y + 44);
}

// who : la personne trouvée dans mes contacts
async function run(sock, { names, theme }, who) {
    if (!who || who.ids.some((id) => id.endsWith('@g.us'))) return 'Avec qui ? Écris son nom : « .bot analyse mon amitié avec Awa ».';
    const data = await gather(sock, who);
    if (data.empty) return `Je n'ai compté aucun message entre ${who.name} et toi. Je compte depuis le ${miroir.longDate(data.cover.since)}.`;
    const [photo, me, feu, mien, sien] = await Promise.all([
        names ? miroir.photo(sock, data.chat) : null, names ? miroir.photo(sock, miroir.ownerJid(sock)) : null,
        ...['🔥', data.emoji?.emoji, data.theirEmoji?.emoji].map((one) => one && cartes.emojiImage(one))
    ]);
    const lost = [data.emoji && !mien && `ton emoji ici : ${data.emoji.emoji}`, data.theirEmoji && !sien && `le sien : ${data.theirEmoji.emoji}`].filter(Boolean).join(', ');
    await miroir.sendImage(sock, await cartes.render(draw(data, { other: { nom: who.name, photo }, me, images: { feu, mien, sien }, masque: !names }, theme)), [
        `Votre amitié en chiffres. Une réponse compte si elle arrive dans les 6 heures.${lost ? ` Emojis : ${lost}.` : ''}`, data.cover.note,
        `Pour toi seul, rien n'est publié.${names ? ' Tu peux ajouter « en noir » ou « sans les noms ».' : ''}`
    ].filter(Boolean).join('\n'));
    return null;
}

module.exports = { run, _internal: { draw, gather, jokeOf } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Mon amitié avec quelqu’un',
    phrases: ['analyse mon amitié avec Awa', 'analyse mon amitié avec Awa en noir', 'analyse mon amitié avec Awa sans les noms', 'qui fait le plus d’efforts entre Awa et moi ?'],
    text: 'Une image : messages de chacun, qui lance la discussion, temps de réponse, vocaux, rires, plus longue suite de jours. Elle arrive chez toi seulement.',
    options: ['Des chiffres seulement, jamais une conclusion sur les sentiments', 'Le nom et les photos sont affichés, sauf si tu écris « sans les noms »']
}];
