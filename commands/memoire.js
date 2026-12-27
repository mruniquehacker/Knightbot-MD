// Les listes tirées de l'archive (lib/archive.js) : ce qui a été modifié, dit ou supprimé.
// Ce module prépare les textes ; commands/langage.js les envoie et attend « suite » ou « le 3 ».
const account = require('../lib/account');
const archive = require('../lib/archive');
const nameSearch = require('../lib/nameSearch');
const { dateOf } = require('../lib/myData');
const { search } = require('../lib/recherche');
const { getGroupName, formatGmt } = require('./viewonce');
const { LABELS, keptMessage, sendEntry } = require('./antidelete');
const { describeVersions } = require('./modifies');

const PAGE = 5;

const when = (ms) => formatGmt(ms / 1000).replace(/\/\d{4} à (\d\d:\d\d):.*$/, ' à $1'); // 26/12 à 14:03

function personName(row, ids = [row.author, row.author_alt]) {
    if (row.from_me && ids[0] === row.author) return 'Moi';
    if (ids.includes(`${account.current().number}@s.whatsapp.net`)) return 'toi'; // un message que j'ai supprimé en admin
    const saved = nameSearch.getContacts().find((contact) => contact.ids.some((id) => ids.includes(id)));
    const phone = ids.find((id) => id?.endsWith('@s.whatsapp.net'));
    return saved?.name || (ids[0] === row.author && row.name) || (phone ? `+${phone.split('@')[0]}` : 'numéro masqué');
}
// pushName : le nom que la personne s'est donné, si je n'en connais pas d'autre
const nameOf = (ids, pushName) => {
    const name = personName({ author: ids[0], author_alt: ids[1], from_me: 0, name: archive.nameSeen(ids) }, ids);
    return pushName && /^\+|numéro masqué|^un contact$/.test(name) ? pushName : name;
};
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
    if (row.deleted_at) {
        const other = row.deleted_by && ![row.author, row.author_alt].includes(row.deleted_by); // un admin
        lines.push(`🗑️ supprimé le ${when(row.deleted_at)}${other ? ` par ${personName(row, [row.deleted_by, row.deleted_by_alt])}` : ''}`);
    }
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

// Le message en entier. Une photo, un vocal... : renvoyé aussi, s'il est encore gardé ({ sent: true }).
async function content(sock, list, number) {
    const id = list.ids[number - 1];
    if (!id) return { text: `❌ Le ${number} n'est pas dans la liste (${list.ids.length} en tout).` };
    const row = archive.one('SELECT * FROM messages WHERE id = ?', id);
    if (!row) return { text: '❌ Ce message est trop ancien : je ne l\'ai plus.' };
    const versions = archive.versionsOf(id);
    const head = `*${number}.* ${personName(row)} · ${await placeName(sock, row)}\n🕒 ${formatGmt(row.time / 1000)}`;
    const gone = row.deleted_at ? `\n🗑️ Supprimé le : ${formatGmt(row.deleted_at / 1000)}` : '';
    const all = versions.length ? `\n\n${describeVersions(versions)}` : '';
    const kept = row.type !== 'text' && keptMessage(row.msg_id);
    if (kept) {
        await sendEntry(sock, kept.kind, kept.name, kept.entry, `${head}${gone}${all}`);
        return { sent: true };
    }
    const media = row.type === 'text' ? ''
        : `\n\n📎 ${LABELS[row.type] || 'Média'} : ${row.from_me ? 'je ne garde pas les médias que tu envoies.' : 'je ne l\'ai plus, les médias sont gardés 3 jours.'}`;
    return { text: `${head}${gone}${all || (row.text ? `\n\n${row.text}` : media ? '' : '\n\n_(sans texte)_')}${media}` };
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
// Le dossier des supprimés
// ---------------------------------------------------------------------------

function deleted(sock, { who, name, mine, place, placeLabel, period }) {
    const rows = archive.changes({ who, mine, place, period });
    const by = `${name ? ` par ${name}` : mine ? ' par toi' : ''}${placeLabel ? ` (${placeLabel})` : ''}${during(period)}`;
    if (!rows.length) return { text: `Rien : aucun message supprimé ou modifié${by}.\n${sinceLine()}` };
    return start(sock, { title: `🗑️ *Supprimés et modifiés${by}* : ${rows.length}`, style: 'said', ids: rows.map((row) => row.id), size: 10 });
}

// ---------------------------------------------------------------------------
// « Qu'est-ce que X m'a dit sur … ? » et le détecteur de mytho
// ---------------------------------------------------------------------------

const TYPES = { image: ['image'], video: ['video', 'ptv'], voice: ['voice', 'audio'], document: ['document'] };
const THINGS = { link: 'un lien', number: 'un numéro', image: 'une photo', video: 'une vidéo', voice: 'un vocal', document: 'un document' };

// who, place : personnes ou discussion déjà trouvées ; name, placeLabel : leurs noms
async function find(sock, { mytho, who, name, mine, place, placeLabel, topic, kind, period }) {
    const ids = await search({
        who, place, mine, period, topic, types: TYPES[kind], holds: kind,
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

module.exports = { edited, deleted, find, more, content, personName, nameOf, placeName, when };

// Description pour .menu (lib/menu.js)
const own = { section: 'memoire', names: ['bot'] };
module.exports.help = [
    {
        ...own, title: 'Messages supprimés : la liste',
        phrases: ['montre-moi tout ce que Awa a supprimé cette semaine', 'montre-moi les messages supprimés ici'],
        text: 'Une liste datée, dans ta discussion avec toi-même.',
        options: ['« suite » : les suivants', '« le 3 » : recevoir le numéro 3, photo ou vocal compris']
    },
    {
        ...own, title: 'Messages modifiés',
        phrases: ['montre-moi les messages modifiés de Awa', 'coupe les messages modifiés ici', 'active les messages modifiés'],
        text: 'Quand quelqu\'un modifie un message, tu reçois AVANT et APRÈS. Activé au départ, à part des messages supprimés.'
    },
    {
        ...own, title: 'Retrouver un message',
        phrases: ['qu\'est-ce que Awa m\'a dit sur le loyer ?', 'retrouve le lien que Awa a envoyé hier', 'cherche le loyer dans ce groupe'],
        text: 'Cherche dans tes discussions gardées par le bot, même avec des fautes ou sans accents.'
    },
    {
        ...own, title: 'Détecteur de mytho',
        phrases: ['détecteur de mytho sur Awa : samedi'],
        text: 'Tout ce que la personne a dit sur un sujet, dans l\'ordre des dates, modifié et supprimé compris. À toi de juger.'
    },
    {
        ...own, title: 'Mes données',
        phrases: ['qu\'est-ce que tu gardes sur moi ?', 'garde mes messages 7 jours', 'efface toutes mes données'],
        text: 'Le texte de tes discussions est gardé 30 jours au départ.',
        options: ['Durée possible : 7, 30 ou 90 jours', 'Tout effacer demande une confirmation']
    },
    {
        ...own, title: 'Phrases ratées',
        phrases: ['phrases ratées', 'oublie mes choix'],
        text: 'Les phrases que je n\'ai pas comprises, gardées 30 jours sans les noms. « Oublie mes choix » : j\'oublie tes réponses à « Tu voulais dire ».'
    }
];
