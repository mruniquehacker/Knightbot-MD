// « Qui a quitté le groupe ? » : départs, exclusions (par qui), nouveaux admins, changements de nom et de photo.
// Phrases : lib/langageSorties.js ; réponse, chez moi seulement : commands/langage.js ; alertes : commands/radar.js.
// Le bot n'écrit rien dans le groupe : le message d'au revoir (.goodbye) est un autre réglage.
const archive = require('../lib/archive');
const { ownIds, findMember } = require('../lib/identity');
const { REFUSALS } = require('../lib/langageSorties');
const { getGroupName } = require('./viewonce');
const { personName, when } = require('./memoire');

const SHOWN = 15;
const ICONS = { left: '🚪', admin: '👑', name: '✏️', photo: '🖼️' };
const WORDS = { left: 'les départs', admin: 'les nouveaux admins', name: 'les changements de nom', photo: 'les changements de photo' };
const NONE = { left: 'Aucun départ', admin: 'Aucun nouvel admin', name: 'Aucun changement de nom', photo: 'Aucun changement de photo' };
const TITLES = { left: 'Départs', admin: 'Nouveaux admins', name: 'Changements de nom', photo: 'Changements de photo' };

const andList = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} et ${list.at(-1)}` : list[0]);
const nameOf = (ids) => personName({ author: ids[0], author_alt: ids[1], from_me: 0, name: archive.nameSeen(ids) }, ids);
const describeMoves = ({ moves, who, place }) => `${who && moves.length === 1 ? `le départ de ${who.name}` : andList(moves.map((kind) => WORDS[kind]))}, dans ${place ? place.name : 'tous tes groupes'}`;

// { kind, people: [[ids]], actor: [ids], alone, detail } -> « Awa a retiré Paul de Famille ». group vide : sans le nom du groupe.
function sentence({ kind, people, actor, alone, detail }, group) {
    const by = actor.length && !alone ? nameOf(actor) : null;
    const names = people.map(nameOf), who = names.length ? andList(names.slice(0, 5)) + (names.length > 5 ? ` (${names.length} en tout)` : '') : '';
    const I = by === 'toi', me = names.length === 1 && names[0] === 'toi';
    const did = (verb) => (I ? `Tu as ${verb}` : `${by || 'Quelqu\'un'} ${me ? 't\'a' : 'a'} ${verb}`);
    const of = group ? ` de ${group}` : '';
    if (kind === 'name') return `${did('changé le nom')}${of} : « ${detail} »`;
    if (kind === 'photo') return `${did(detail === 'removed' ? 'retiré la photo' : 'changé la photo')}${of}`;
    if (kind === 'admin') return `${did('nommé')}${me ? '' : ` ${who}`} admin${of}`;
    if (alone) return me ? `Tu as quitté ${group || 'le groupe'}` : `${who} a quitté ${group || 'le groupe'}`;
    return `${did('retiré')}${me ? '' : ` ${who}`}${of || ' du groupe'}`;
}

// WhatsApp annonce un départ volontaire aux admins, pas toujours aux autres membres
async function hiddenNote(sock, place) {
    const other = 'Là où tu n\'es pas admin, WhatsApp peut me cacher les départs volontaires.';
    if (!place) return other;
    try {
        const { participants = [] } = await sock.groupMetadata(place.ids.find((id) => id.endsWith('@g.us')));
        return findMember(participants, ownIds(sock))?.admin ? '' : 'Tu n\'es pas admin de ce groupe : WhatsApp peut me cacher les départs volontaires.';
    } catch (_) {
        return other;
    }
}

// null : ce n'est pas une liste, l'alerte est notée par commands/radar.js
async function run(sock, intent, { who, place }) {
    if (intent.refused) return { text: REFUSALS[intent.refused] };
    if (place && !place.ids.some((id) => id.endsWith('@g.us'))) return { text: `« ${place.name} » n'est pas un groupe. ${REFUSALS.here}` };
    if (intent.place?.type === 'here' && !place) return { text: REFUSALS.here };
    if (intent.action !== 'moves_show') return null;

    const { moves, period } = intent;
    const ids = (row) => [row.person, row.person_alt].filter(Boolean);
    const rows = archive.moves({ chats: place?.ids, from: period?.from, to: period?.to })
        .filter((row) => moves.includes(row.kind) && (!who || ids(row).some((id) => who.ids.includes(id))));
    const since = archive.metaTime('moves_since');
    const missing = !period || period.from < since ? `Je note ces changements depuis le ${when(since)}.` : '';
    const notes = [missing, moves.includes('left') ? await hiddenNote(sock, place) : ''].filter(Boolean).join('\n');
    const where = `${place ? `dans ${place.name}` : 'dans tes groupes'}${period ? ` (${period.label})` : ''}`;
    if (!rows.length) return { text: `${moves.length > 1 ? 'Rien n\'a changé' : who ? `Aucun départ de ${who.name}` : NONE[moves[0]]} ${where}.${notes ? `\n${notes}` : ''}` };

    const lines = [];
    for (const row of rows.slice(0, SHOWN)) {
        const actor = [row.by, row.by_alt].filter(Boolean);
        const move = { kind: row.kind, people: row.person ? [ids(row)] : [], actor, alone: row.kind === 'left' && row.by === null, detail: row.detail };
        lines.push(`${ICONS[row.kind]} ${when(row.time)} : ${sentence(move, place ? '' : await getGroupName(sock, row.chat))}`);
    }
    if (rows.length > SHOWN) lines.push(`… et ${rows.length - SHOWN} de plus`);
    return { text: [`*${moves.length > 1 ? 'Ce qui a changé' : TITLES[moves[0]]} ${where}*`, lines.join('\n'), notes].filter(Boolean).join('\n\n') };
}

module.exports = { run, hiddenNote, sentence, describeMoves, ICONS };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'echappe', names: ['bot'], title: 'Sorties discrètes',
    phrases: ['qui a quitté le groupe ?', 'préviens-moi quand quelqu\'un part', 'qui est devenu admin ?', 'préviens-moi de tout ce qui change dans ce groupe', 'arrête de me prévenir des départs'],
    text: 'Départs, exclusions (par qui), nouveaux admins, nom et photo changés. Chez toi seulement, rien dans le groupe.',
    options: ['Écrite dans un groupe : ce groupe. Écrite chez toi : tous tes groupes', 'Si tu n\'es pas admin, WhatsApp peut cacher les départs volontaires']
}];
