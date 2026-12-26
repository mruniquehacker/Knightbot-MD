// Les listes tirées de l'archive (lib/archive.js) : ce qui a été modifié, dit ou supprimé.
// Ce module prépare les textes ; commands/langage.js les envoie et attend « suite » ou « le 3 ».
const archive = require('../lib/archive');
const nameSearch = require('../lib/nameSearch');
const { dateOf } = require('../lib/myData');
const { getGroupName, formatGmt } = require('./viewonce');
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

const STYLES = {
    edited: (row) => describeVersions(archive.versionsOf(row.id))
};

// Renvoie { text, list } : la page suivante, et la liste à garder en attente
async function page(sock, list) {
    const { title, style, ids, from, size = PAGE } = list;
    const blocks = [];
    for (const [i, id] of ids.slice(from, from + size).entries()) {
        const row = archive.one('SELECT * FROM messages WHERE id = ?', id);
        const head = row && `*${from + i + 1}.* ${when(row.time)} · ${personName(row)} · ${await placeName(sock, row)}`;
        blocks.push(row ? `${head}\n${STYLES[style](row)}` : `*${from + i + 1}.* (effacé : trop ancien)`);
    }
    const next = Math.min(from + size, ids.length);
    const left = ids.length - next;
    const foot = left ? `Encore ${left}. Réponds *suite* pour continuer, ou *le 2* pour voir un message en entier.` : 'Réponds *le 2* pour voir un message en entier.';
    return { text: `${title}\n\n${blocks.join('\n\n')}\n\n${foot}`, list: { ...list, from: next } };
}

const more = (sock, list) => (list.from >= list.ids.length ? { text: 'C\'est tout : la liste est finie.', list } : page(sock, list));

async function content(sock, list, number) {
    const id = list.ids[number - 1];
    if (!id) return { text: `❌ Le ${number} n'est pas dans la liste (${list.ids.length} en tout).` };
    const row = archive.one('SELECT * FROM messages WHERE id = ?', id);
    if (!row) return { text: '❌ Ce message est trop ancien : je ne l\'ai plus.' };
    const versions = archive.versionsOf(id);
    const head = `*${number}.* ${personName(row)} · ${await placeName(sock, row)}\n🕒 ${formatGmt(row.time / 1000)}`;
    return { text: `${head}\n\n${versions.length ? describeVersions(versions) : row.text || '_(sans texte)_'}` };
}

const start = (sock, list) => page(sock, { from: 0, ...list });

// ---------------------------------------------------------------------------
// Les messages modifiés
// ---------------------------------------------------------------------------

function edited(sock, { target, name, period }) {
    const rows = archive.select({ target, period, edited: true });
    const of = name ? ` de ${name}` : '';
    if (!rows.length) return { text: `Rien : je n'ai aucun message modifié${of}${during(period)}.\n${sinceLine()}` };
    return start(sock, { title: `✏️ *Messages modifiés${of}*${during(period)} : ${rows.length}`, style: 'edited', ids: rows.map((row) => row.id) });
}

module.exports = { edited, more, content };
