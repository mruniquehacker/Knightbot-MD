// Le rapport du matin : un seul message avec ce que j'ai raté. Phrases : lib/langageRapport.js ; réponse : commands/langage.js.
// rapport.json du compte : { on, time : minutes depuis minuit, last : dernier jour envoyé }. Coupé au départ.
// Il lit l'archive et les statuts gardés : aucun réglage des autres fonctions ne le vide, et il n'en change aucun.
const account = require('../lib/account');
const archive = require('../lib/archive');
const envois = require('../lib/envois');
const horloge = require('../lib/horloge');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const { pending, pack } = require('../lib/questions');
const { identitiesOf, ownIds, nameMe } = require('../lib/identity');
const { REFUSALS } = require('../lib/langageRapport');
const { sayTime, startOfDay } = require('../lib/avenir');
const { getGroupName } = require('./viewonce');
const { LABELS, statusStore } = require('./antidelete');
const { personName, when } = require('./memoire');

const DAY = 24 * 3600 * 1000;
const MINUTE = 60 * 1000;
const SHOWN = 3;        // lignes par partie, au plus
const CLOSE = 5;        // les « proches » : les 5 personnes avec qui j'écris le plus
const LATE = 6 * 60;    // bot éteint à l'heure dite : le rapport part encore pendant 6 heures
const SETTLE = 45 * 1000; // après une connexion, le temps de recevoir les messages de la nuit

const file = () => account.dataPath('rapport.json');
const load = () => ({ on: false, time: 7 * 60, last: 0, ...jsonFile.read(file(), {}) });
const sending = account.local(() => ({ busy: false }));

// --- Le contenu ------------------------------------------------------------------

const cut = (text, max = 70) => { const line = text.replace(/\s+/g, ' ').trim(); return line.length > max ? `${line.slice(0, max)}…` : line; };
const quote = (text) => (text === null ? '(texte inconnu)' : text ? `« ${cut(text)} »` : '(sans texte)');
const bodyOf = (row) => [row.type === 'text' ? '' : LABELS[row.type] || 'Média', row.text || row.type === 'text' ? quote(row.text) : ''].filter(Boolean).join(' ');
const ofDeparture = (person, alt) => personName({ author: person, author_alt: alt, from_me: 0, name: null });

// Renvoie { text, ids, empty } : ids, les messages numérotés, pour « le 2 »
async function build(sock, period, { title = '🌙 *Ce que tu as raté*', late = '' } = {}) {
    const me = await identitiesOf(sock, ownIds(sock));
    const mine = (...jids) => jids.some((jid) => me.includes(jid));
    const inside = (at) => at >= period.from && at < (period.to ?? Infinity);
    const where = async (row) => (row.chat.endsWith('@g.us') ? `${personName(row)} dans ${await getGroupName(sock, row.chat)}` : personName(row));
    const ids = [], seen = new Set(), blocks = [];

    // un message n'apparaît qu'une fois, dans la première partie qui le concerne
    async function part(emoji, one, many, rows, line) {
        const fresh = rows.filter((row) => !seen.has(row.id));
        if (!fresh.length) return;
        const lines = [];
        for (const row of fresh) seen.add(row.id);
        for (const row of fresh.slice(0, SHOWN)) lines.push(`${ids.push(row.id)}. ${await where(row)} : ${line(row)}`);
        const more = fresh.length > SHOWN ? `\n… et ${fresh.length - SHOWN} de plus` : '';
        blocks.push(`${emoji} *${fresh.length} ${fresh.length > 1 ? many : one}*\n${lines.join('\n')}${more}`);
    }

    const changed = archive.changes({ period }).filter((row) => !mine(row.deleted_by, row.deleted_by_alt));
    await part('🗑️', 'message supprimé', 'messages supprimés', changed.filter((row) => row.deleted_at && inside(row.deleted_at)), bodyOf);
    await part('✏️', 'message modifié', 'messages modifiés', changed.filter((row) => row.edited && !row.deleted_at), (row) => {
        const [before, after] = archive.versionsOf(row.id).slice(-2);
        return `${quote(before.text)} → ${quote(after.text)}`;
    });
    await part('👁️', 'vue unique', 'vues uniques', archive.viewOnces(period), bodyOf);
    await part('💬', 'message pour toi dans un groupe', 'messages pour toi dans des groupes', archive.forMe(sock, period).map((row) => ({ ...row, text: nameMe(sock, row.text) })), bodyOf);

    const left = archive.departures(period).filter((row) => !(row.by ? mine(row.by, row.by_alt) : mine(row.person, row.person_alt)));
    if (left.length) {
        const lines = [];
        for (const row of left.slice(-SHOWN)) {
            const group = await getGroupName(sock, row.chat);
            const who = mine(row.person, row.person_alt) ? null : ofDeparture(row.person, row.person_alt);
            lines.push(row.by ? `${ofDeparture(row.by, row.by_alt)} ${who ? `a retiré ${who}` : 't\'a retiré'} de ${group}` : `${who} ${row.by === null ? 'a quitté' : 'n\'est plus dans'} ${group}`);
        }
        blocks.push(`🚪 *${left.length} départ${left.length > 1 ? 's' : ''} de groupe*\n${lines.join('\n')}${left.length > SHOWN ? `\n… et ${left.length - SHOWN} de plus` : ''}`);
    }

    const statuses = await closeStatuses(sock, inside);
    if (statuses.length) blocks.push(`🟢 *Statuts de tes proches*\n${statuses.map(({ name, count, gone }) => `${name} : ${count}${gone ? ` (${gone} supprimé${gone > 1 ? 's' : ''})` : ''}`).join('\n')}`);

    // l'archive ne sait rien d'avant son premier jour : dit, jamais caché
    const { since } = archive.stats();
    const short = since > period.from ? `Je garde tes messages depuis le ${when(since)} seulement.` : '';
    const notes = [short, late].filter(Boolean);
    if (!blocks.length) return { text: [`🌙 Rien à signaler (${period.label}).`, ...notes].join(' '), ids };
    if (ids.length) notes.unshift('Réponds *le 1* pour voir un message en entier.');
    return { text: [`${title} (${period.label})`, ...blocks, notes.join('\n')].filter(Boolean).join('\n\n'), ids };
}

async function closeStatuses(sock, inside) {
    const people = [];
    for (const chat of archive.closest(CLOSE)) people.push(await identitiesOf(sock, [chat]));
    const found = new Map();
    for (const { entry } of statusStore.all()) {
        if (entry.type === 'album' || entry.groupStatus || !inside(entry.time)) continue;
        const ids = await identitiesOf(sock, entry.senderIds);
        const rank = people.findIndex((person) => person.some((id) => ids.includes(id)));
        if (rank < 0) continue;
        const one = found.get(rank) || { name: personName({ author: ids.find((id) => !id.endsWith('@lid')) || ids[0], author_alt: ids[1], from_me: 0, name: entry.pushName }, ids), count: 0, gone: 0 };
        one.count++;
        if (entry.revoked) one.gone++;
        found.set(rank, one);
    }
    return [...found].sort(([a], [b]) => a - b).map(([, one]) => one);
}

// Sans moment dit : les dernières 24 heures
const lastDay = () => ({ from: Date.now() - DAY, to: null, label: 'depuis 24 heures' });
const night = (now) => ({ from: startOfDay(now) - 3 * 3600 * 1000, to: null, label: 'cette nuit' });

// --- Le réglage ------------------------------------------------------------------

const minuteOf = (now) => Math.floor((now - startOfDay(now)) / MINUTE);
const STOP = '« .bot arrête le rapport du matin »';

function set({ on, time }) {
    const now = Date.now();
    const before = load();
    // l'heure d'aujourd'hui est passée : le premier part demain
    const passed = minuteOf(now) >= time;
    jsonFile.write(file(), on ? { on: true, time, last: passed ? startOfDay(now) : before.last === startOfDay(now) && before.on ? before.last : 0 } : { ...before, on: false });
    if (load().on !== on) throw new Error('le réglage n\'est pas sur le disque');
    if (!on) return { text: before.on ? '✅ Plus de rapport du matin.' : 'Il était déjà coupé : je ne t\'envoie aucun rapport.' };
    return { text: `✅ Un rapport chaque matin à ${sayTime(time)} (heure GMT), le premier ${load().last ? 'demain' : 'aujourd\'hui'}. Pour l'arrêter : ${STOP}.` };
}

function state() {
    const { on, time } = load();
    return { text: on ? `Le rapport part chaque matin à ${sayTime(time)} (heure GMT). Pour l'arrêter : ${STOP}.` : 'Le rapport du matin est coupé. Pour l\'activer : « .bot envoie-moi un rapport tous les matins à 7h ».' };
}

// « le 2 », en réponse au rapport de 7 h : toute la matinée, sauf si une autre question attend déjà
function waitForNumber(ids) {
    if (!ids.length || pending.get('moi')) return;
    const me = `${account.current().number}@s.whatsapp.net`;
    const message = pack({ key: { remoteJid: me, fromMe: true, id: 'rapport' }, message: { conversation: '' } });
    pending.set('moi', { kind: 'list', message, intent: { action: 'report_now' }, list: listOf(ids) }, LATE * MINUTE);
}

// À l'heure dite, une seule fois par jour, même après un redémarrage
async function morning() {
    const now = Date.now();
    const { on, time, last } = load();
    const today = startOfDay(now), late = minuteOf(now) - time;
    const memory = sending();
    if (!on || memory.busy || last === today || late < 0 || late > LATE || now - live.since() < SETTLE) return;
    memory.busy = true;
    try {
        const excuse = late > 15 ? `(Prévu à ${sayTime(time)}.)` : '';
        const { text, ids } = await build(live.socket(), night(now), { title: '☀️ *Bonjour ! Ce que tu as raté*', late: excuse });
        envois.add(`rapport:${new Date(today).toISOString().slice(0, 10)}`, text);
        jsonFile.update(file(), {}, (data) => { data.last = today; });
        waitForNumber(ids);
    } finally {
        memory.busy = false;
    }
}
horloge.every(morning);

// Pour commands/memoire.js : les messages numérotés du rapport
const listOf = (ids) => ({ ids, from: ids.length });

// Renvoie { text, list } ; list : ce que « le 2 » voudra dire
async function run(sock, intent) {
    if (intent.refused) return { text: REFUSALS[intent.refused] };
    if (intent.action === 'report_state') return state();
    if (intent.action === 'report_set') return set(intent);
    const { text, ids } = await build(sock, intent.period || lastDay());
    return { text, list: ids.length ? listOf(ids) : null };
}

module.exports = {
    isOn: () => load().on, setGeneral: (on) => set({ on, time: load().time }), // pour le menu : l'heure choisie avant, sinon 7 h
    run, question: ({ time }) => `Un rapport chaque matin à ${sayTime(time)} ? Réponds *oui* (5 minutes).`
};

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'echappe', names: ['bot'], title: 'Rapport du matin',
    phrases: ['qu\'est-ce que j\'ai raté cette nuit ?', 'envoie-moi un rapport tous les matins à 7h', 'arrête le rapport du matin'],
    text: 'Un seul message : supprimés, modifiés, vues uniques, messages pour toi dans les groupes, départs, statuts des 5 personnes avec qui tu écris le plus. Coupé au départ.',
    options: ['« le 2 » : voir le message numéro 2 en entier']
}];
