// Les listes tirées de l'archive (lib/archive.js) : ce qui a été modifié, dit ou supprimé.
// Ce module prépare les textes ; commands/langage.js les envoie et attend « suite » ou « le 3 ».
const archive = require('../lib/archive');
const nameSearch = require('../lib/nameSearch');
const { dateOf } = require('../lib/myData');
const { search } = require('../lib/recherche');
const { getGroupName, formatGmt } = require('./viewonce');
const { LABELS } = require('./antidelete');
const { describeVersions } = require('./modifies');

const PAGE = 5;

const when = (ms) => formatGmt(ms / 1000).replace(/\/\d{4} à (\d\d:\d\d):.*$/, ' à $1'); // 26/12 à 14:03

function personName(row) {
    if (row.from_me) return 'Moi';
    const ids = [row.author, row.author_alt];
    const saved = nameSearch.getContacts().find((contact) => contact.ids.some((id) => ids.includes(id)));
    const phone = ids.find((id) => id?.endsWith('@s.whatsapp.net'));
    return saved?.name || row.name || (phone ? `+${phone.split('@')[0]}` : 'numéro masqué');
}
const placeName = async (sock, row) => (row.chat.endsWith('@g.us') ? `groupe ${await getGroupName(sock, row.chat)}` : 'discussion privée');

// { from, to, label } -> « (hier) »
const during = (period) => (period ? ` (${period.label})` : '');
const sinceLine = () => {
    const { since, days } = archive.stats();
    return `Je garde les textes depuis le ${dateOf(since)}, ${days} jours au plus.`;
};

// ---------------------------------------------------------------------------
// Une liste : { title, style, ids, from, size }. Seulement des numéros de messages, jamais leur texte.
// ---------------------------------------------------------------------------

const cut = (text, max = 400) => (text.length > max ? `${text.slice(0, max)}…` : text);

// Ce qui a été écrit, puis ce qui a changé. Des faits et des dates, jamais un avis.
function said(row) {
    const label = row.type === 'text' ? '' : `[${LABELS[row.type] || 'Média'}] `;
    const lines = [`${label}${row.text ? `« ${cut(row.text)} »` : ''}`.trim() || '_(sans texte)_'];
    const versions = archive.versionsOf(row.id).slice(0, -1);
    for (const { text } of versions) lines.push(`✏️ modifié, avant : ${text === null ? '_je ne l\'ai pas_' : `« ${cut(text)} »`}`);
    if (row.deleted_at) lines.push(`🗑️ supprimé le ${when(row.deleted_at)}`);
    return lines.join('\n');
}

const STYLES = {
    edited: (row) => describeVersions(archive.versionsOf(row.id)),
    said
};

// Renvoie { text, list } : la page suivante, et la liste à garder en attente
async function page(sock, list) {
    const { title, style, ids, from, size = PAGE, note = '' } = list;
    const blocks = [];
    for (const [i, id] of ids.slice(from, from + size).entries()) {
        const row = archive.one('SELECT * FROM messages WHERE id = ?', id);
        const head = row && `*${from + i + 1}.* ${when(row.time)} · ${personName(row)} · ${await placeName(sock, row)}`;
        blocks.push(row ? `${head}\n${STYLES[style](row)}` : `*${from + i + 1}.* (effacé : trop ancien)`);
    }
    const next = Math.min(from + size, ids.length);
    const left = ids.length - next;
    const foot = left ? `Encore ${left}. Réponds *suite* pour continuer, ou *le 2* pour voir un message en entier.` : 'Réponds *le 2* pour voir un message en entier.';
    return { text: `${title}\n\n${blocks.join('\n\n')}\n\n${note}${foot}`, list: { ...list, from: next } };
}

const more = (sock, list) => (list.from >= list.ids.length ? { text: 'C\'est tout : la liste est finie.', list } : page(sock, list));

async function content(sock, list, number) {
    const id = list.ids[number - 1];
    if (!id) return { text: `❌ Le ${number} n'est pas dans la liste (${list.ids.length} en tout).` };
    const row = archive.one('SELECT * FROM messages WHERE id = ?', id);
    if (!row) return { text: '❌ Ce message est trop ancien : je ne l\'ai plus.' };
    const versions = archive.versionsOf(id);
    const head = `*${number}.* ${personName(row)} · ${await placeName(sock, row)}\n🕒 ${formatGmt(row.time / 1000)}`;
    const gone = row.deleted_at ? `\n🗑️ Supprimé le : ${formatGmt(row.deleted_at / 1000)}` : '';
    return { text: `${head}${gone}\n\n${versions.length ? describeVersions(versions) : row.text || '_(sans texte)_'}` };
}

const start = (sock, list) => page(sock, { from: 0, ...list });

// ---------------------------------------------------------------------------
// Les messages modifiés
// ---------------------------------------------------------------------------

function edited(sock, { target, name, period }) {
    const rows = archive.select({ [target?.scope === 'chat' ? 'place' : 'who']: target, period, edited: true });
    const of = name ? ` de ${name}` : '';
    if (!rows.length) return { text: `Rien : je n'ai aucun message modifié${of}${during(period)}.\n${sinceLine()}` };
    return start(sock, { title: `✏️ *Messages modifiés${of}*${during(period)} : ${rows.length}`, style: 'edited', ids: rows.map((row) => row.id) });
}

// ---------------------------------------------------------------------------
// « Qu'est-ce que X m'a dit sur … ? » et le détecteur de mytho
// ---------------------------------------------------------------------------

const TYPES = { image: ['image'], video: ['video', 'ptv'], voice: ['voice', 'audio'], document: ['document'] };
const THINGS = { link: 'un lien', image: 'une photo', video: 'une vidéo', voice: 'un vocal', document: 'un document' };

// who, place : personnes ou discussion déjà trouvées ; name, placeLabel : leurs noms
async function find(sock, { mytho, who, name, mine, place, placeLabel, topic, kind, period }) {
    const ids = await search({
        who, place, mine, period, topic, types: TYPES[kind], link: kind === 'link',
        // sans sujet ni genre (« ce qu'il m'a dit hier ») : la discussion dans l'ordre
        oldestFirst: mytho || (!topic && !kind)
    });
    const about = [
        name ? ` de ${name}` : mine ? ' de toi' : '', topic ? ` sur « ${topic} »` : '',
        placeLabel ? ` (${placeLabel})` : '', during(period)
    ].join('');
    if (!ids.length) return { text: `Rien trouvé${about}${kind ? ` avec ${THINGS[kind]}` : ''}.\n${sinceLine()}` };
    const count = `${ids.length} message${ids.length > 1 ? 's' : ''}`;
    if (mytho) {
        return start(sock, {
            title: `🕰️ *Ce que ${name} a écrit sur « ${topic} »*${during(period)}\n${count}, du plus ancien au plus récent.`,
            style: 'said', ids, size: 10, note: 'Je montre, à toi de juger.\n'
        });
    }
    return start(sock, { title: `🔎 *Trouvé${about}* : ${count}`, style: 'said', ids });
}

module.exports = { edited, find, more, content };
