// « Qui a lu mon message sans répondre ? ». Phrases : lib/langageVu.js ; réponse, chez moi seulement : commands/langage.js.
// Lit les accusés de lecture et les réactions gardés par lib/archive.js. N'écrit rien, n'envoie rien aux personnes.
const archive = require('../lib/archive');
const { identitiesOf, nameMe } = require('../lib/identity');
const { REFUSALS } = require('../lib/langageVu');
const { getGroupName } = require('./viewonce');
const { LABELS } = require('./antidelete');
const { personName, when } = require('./memoire');

const SHOWN = 20;
const HIDDEN = 'Ceux qui ont coupé leurs confirmations de lecture n\'apparaissent pas.';
const clock = (ms) => new Date(ms).toISOString().slice(11, 16);
const cut = (text, max = 60) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max)}…` : line; };

// Noms écrits une fois ; ceux que WhatsApp masque sont comptés
function listOf(people, line) {
    const named = people.filter(({ name }) => name !== 'numéro masqué'), masked = people.length - named.length;
    const lines = named.slice(0, SHOWN).map(line);
    if (named.length > SHOWN) lines.push(`… et ${named.length - SHOWN} de plus`);
    if (masked) lines.push(`${lines.length ? 'et ' : ''}${masked} dont WhatsApp cache le numéro`);
    return lines.join('\n');
}

async function run(sock, { refused, all }, { quoted, place }) {
    if (refused) return REFUSALS[refused];
    let row;
    if (quoted) {
        row = archive.mineById(quoted);
        if (!row) return 'Je n\'ai pas ce message parmi les tiens. Réponds à un message que TU as écrit, après mon démarrage (mes propres réponses ne comptent pas).';
    } else {
        if (!place) return 'Quel message ? Réponds-lui dans le groupe avec « .bot qui a lu sans répondre ? », ou écris ici « .bot qui a lu mon message dans le groupe Famille ? ».';
        [row] = archive.select({ mine: true, place: { ids: await identitiesOf(sock, place) } });
        if (!row) return 'Je n\'ai aucun message de toi dans cette discussion.';
    }

    // une personne peut être connue par son numéro ici, et par son identifiant caché là
    const answered = new Set();
    for (const { author, author_alt: alt } of archive.writersAfter(row)) for (const id of await identitiesOf(sock, [author, alt])) answered.add(id);
    const readers = new Map();
    for (const one of archive.seenOf(row)) {
        const ids = await identitiesOf(sock, [one.person]);
        const key = ids.find((id) => !id.endsWith('@lid')) || ids[0];
        const known = readers.get(key) || { name: personName({ author: ids[0], author_alt: ids[1], from_me: 0, name: archive.nameSeen(ids) }, ids), at: null, silent: !ids.some((id) => answered.has(id)) };
        known.at ??= one.read_at;
        if (one.reacted_at) known.silent = false;
        if (one.read_at || one.reacted_at) readers.set(key, known);
    }

    const people = [...readers.values()], silent = people.filter((one) => one.silent), spoke = people.filter((one) => !one.silent);
    const isGroup = row.chat.endsWith('@g.us');
    const body = row.text ? `« ${cut(nameMe(sock, row.text))} »` : LABELS[row.type] || 'Média';
    const what = `${body}, ${isGroup ? await getGroupName(sock, row.chat) : 'en privé'}, le ${when(row.time)}`;
    const since = archive.metaTime('seen_since');
    const notes = [since > row.time + 1000 ? `Je note les lectures depuis le ${when(since)} seulement : il en manque peut-être.` : '', HIDDEN].filter(Boolean).join('\n');
    const line = ({ name, at }) => (at ? `• ${name}, lu à ${clock(at)}` : `• ${name}`);

    if (!people.length) return `👀 Personne ne l'a lu, d'après WhatsApp.\n${what}\n\n${notes}`;
    const blocks = [];
    if (silent.length) blocks.push(`👀 *${silent.length} ${silent.length > 1 ? 'ont lu' : 'a lu'} sans répondre*\n${what}\n\n${listOf(silent, line)}`);
    else blocks.push(`👀 Tous ceux qui l'ont lu ont répondu.\n${what}`);
    // « répondre » : avoir écrit dans la discussion après ce message, ou y avoir réagi
    if (spoke.length) blocks.push(all ? `*${spoke.length} ${spoke.length > 1 ? 'ont lu et écrit ou réagi' : 'a lu et écrit ou réagi'} depuis*\n${listOf(spoke, line)}`
        : `${spoke.length} ${spoke.length > 1 ? 'autres ont lu puis écrit ou réagi' : 'autre a lu puis écrit ou réagi'}.`);
    return [...blocks, notes].join('\n\n');
}

module.exports = { run };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'echappe', names: ['bot'], title: 'Vu sans réponse',
    phrases: ['qui a lu mon message sans répondre ?', 'qui a lu mon message dans le groupe Famille ?'],
    text: 'Ceux qui ont lu ton message et n\'ont rien écrit depuis. Réponds à ton message, sinon je prends ton dernier. La liste arrive chez toi seulement.',
    options: ['Ceux qui ont coupé leurs confirmations de lecture n\'apparaissent pas']
}];
