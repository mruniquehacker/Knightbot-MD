// « .bot fais mon bilan 2026 » : une image, dans ma discussion avec moi-même. « en noir » : la version sombre ; « sans les noms » :
// noms et photos cachés. Phrases : lib/langageBilan.js ; chiffres : lib/compteurs.js ; dessin : lib/cartes.js. Rien n'est publié.
const archive = require('../lib/archive');
const cartes = require('../lib/cartes');
const compteurs = require('../lib/compteurs');
const miroir = require('../lib/miroir');
const { REFUSALS } = require('../lib/langageBilan');
const { getGroupName } = require('./viewonce');

// Le modèle : tests/bilan-clair.png. Un bloc sans donnée disparaît, les autres prennent sa place.
//   { titre, periode, envoyes, recus, top: [{ nom, photo, total }], vocaux (secondes), parHeure: [24 nombres], emoji: { nombre, image },
//     groupe: { nom, total }, masque }
function draw(d, theme) {
    const p = cartes.page(theme), { nombre, pluriel } = cartes;
    const total = d.envoyes + d.recus;
    let y = p.titre(d.titre, 'en messages.', d.periode);
    y = p.vedette(y, { chiffre: nombre(total), sous: total > 1 ? 'messages' : 'message', part: total ? d.envoyes / total : 0.5, gauche: pluriel(d.envoyes, 'envoyé'), droite: pluriel(d.recus, 'reçu') });
    if (d.top.length) y = p.personnes(y, d.top.length > 1 ? `Mon top ${d.top.length}` : 'Mon numéro 1', d.top.map((one) => ({ ...one, valeur: nombre(one.total) })), d.masque);
    return p.svg(p.tuiles(y, [
        d.vocaux > 0 && ((x, yy) => { p.chiffre(x, yy, cartes.duree(d.vocaux), 'de vocaux envoyés'); p.ondes(x, yy); }),
        d.parHeure.some(Boolean) && ((x, yy, w) => { p.chiffre(x, yy, `${d.parHeure.indexOf(Math.max(...d.parHeure))}\u00A0h`, 'mon heure de pointe'); p.heures(x, yy, w, d.parHeure); }),
        d.emoji && ((x, yy, w) => { p.chiffre(x, yy, nombre(d.emoji.nombre), 'fois mon emoji', 'préféré'); p.image(d.emoji.image, x + w - 28 - 148, yy + 40, 148); }),
        d.groupe && ((x, yy) => p.chiffre(x, yy, nombre(d.groupe.total), 'messages dans', d.masque || !cartes.propre(d.groupe.nom) ? 'mon groupe préféré' : cartes.tient(cartes.coupe(cartes.propre(d.groupe.nom), 22), 31, 396), { fort: true }))
    ].filter(Boolean)));
}

// « Mon 2026 », « Mon novembre », « Ma semaine »
const titleOf = ({ label, week }) => (week ? 'Ma semaine' : `Mon ${label.replace(/(\D) \d{4}$/, '$1')}`);

async function gather(sock, { period, names }) {
    const q = await archive.numbers(sock);
    const { from, to, week } = period;
    const all = compteurs.totals(q, from, to);
    const cover = miroir.coverage(q, from, all.firstDay);
    if (!all.mine && !all.theirs) return { cover, empty: true };
    const [group] = compteurs.top(q, from, to, { groups: true, limit: 1 });
    // les emojis sont comptés par mois : pour une semaine, d'après les textes encore gardés
    const best = week ? compteurs.weekEmoji(q, from, to) : compteurs.bestEmoji(q, from, to);
    const [top, image, groupName] = await Promise.all([
        Promise.all(compteurs.top(q, from, to).map(async ({ chat, n }) => ({ total: n, ...(names && await miroir.face(sock, chat)) }))),
        best && cartes.emojiImage(best.emoji), group && names ? getGroupName(sock, group.chat) : ''
    ]);
    return {
        cover, titre: titleOf(period), masque: !names, envoyes: all.mine, recus: all.theirs, top, vocaux: all.voiceSeconds, parHeure: compteurs.hours(q, from, to),
        periode: to < miroir.today() ? `Du ${miroir.shortDate(cover.day)} au ${miroir.shortDate(to)}` : `Depuis le ${miroir.shortDate(cover.day)}`,
        emoji: best && { signe: best.emoji, nombre: best.n, image }, groupe: group && { nom: groupName, total: group.n }
    };
}

// Renvoie la réponse à écrire, ou null : l'image suffit
async function run(sock, intent) {
    if (intent.refused) return REFUSALS[intent.refused];
    const data = await gather(sock, intent);
    if (data.empty) return `Je n'ai compté aucun message pour cette période (${intent.period.label}). Je compte depuis le ${miroir.longDate(data.cover.since)}.`;
    await miroir.sendImage(sock, await cartes.render(draw(data, intent.theme)), [
        `Ton bilan : ${intent.period.label}. Messages privés et groupes.${data.emoji && !data.emoji.image ? ` Emoji préféré : ${data.emoji.signe}.` : ''}`, data.cover.note,
        `Pour toi seul, rien n'est publié.${intent.names ? ' Tu peux ajouter « en noir » ou « sans les noms ».' : ''}`
    ].filter(Boolean).join('\n'));
    return null;
}

module.exports = { run, titleOf, _internal: { draw, gather } };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Mon bilan',
    phrases: ['fais mon bilan 2026', 'fais mon bilan en noir', 'fais mon bilan sans les noms', 'fais mon bilan du mois'],
    text: 'Une image avec tes messages, ton top 5, tes vocaux, ton heure, ton emoji et ton groupe le plus vivant. Elle arrive chez toi seulement.',
    options: ['Les noms et les photos sont affichés, sauf si tu écris « sans les noms »', 'La date sur l’image est celle du plus ancien message compté', 'Jamais comptés : les messages du bot, les commandes, les réactions']
}];
