// « .bot qui ne m'écrit plus ? », « mon premier message du matin ? », « qui réagit le plus à mes messages ? » : une réponse courte,
// dans ma discussion avec moi-même. Phrases : lib/langageProches.js ; chiffres : lib/compteurs.js. Rien n'est écrit à personne.
const archive = require('../lib/archive');
const compteurs = require('../lib/compteurs');
const miroir = require('../lib/miroir');

const { plural, longDate, DAY } = miroir;
const SHOWN = 5;
const QUIET = 14;        // jours sans un message : « ne m'écrit plus »
const BEFORE = 90;       // la période d'avant, pour savoir qui m'écrivait
const REGULAR = 3;       // jours différents où la personne m'avait écrit
const YEAR = 365;
const MORNING = 5 * 60;  // une journée va de 5 h à 5 h

const nameOf = (jid) => miroir.person(jid).name;
const hourOf = (minutes) => `${Math.floor(minutes / 60) % 24} h ${String(minutes % 60).padStart(2, '0')}`;
const line = (q, from) => miroir.coverage(q, from).line || 'Sur les 12 derniers mois';

function quiet(q) {
    const today = miroir.today();
    const recent = compteurs.before(today, QUIET - 1), from = compteurs.before(recent, BEFORE);
    const cover = miroir.coverage(q, from);
    const all = compteurs.received(q, from, today);
    const people = [...Map.groupBy(all, ({ chat }) => chat)].map(([chat, days]) => ({ chat, days: days.length, n: days.reduce((sum, { n }) => sum + n, 0), last: days.at(-1).day }));
    const gone = people.filter(({ days, last }) => days >= REGULAR && last < recent).sort((a, b) => b.n - a.n);
    // je compte depuis trop peu de temps, et WhatsApp n'a rien donné d'avant : le dire, au lieu de « personne »
    const start = Date.parse(cover.day), enough = start + (QUIET + REGULAR) * DAY;
    if (!gone.length && cover.partial && !cover.history && Date.now() < enough) return `Trop tôt pour le dire : je compte depuis le ${longDate(cover.day)}. Redemande-moi après le ${longDate(enough)}.`;
    if (!gone.length) return `Personne : tous ceux qui t'écrivaient régulièrement t'ont écrit dans les ${QUIET} derniers jours.${cover.partial ? ` ${cover.line}.` : ''}`;
    const more = gone.length > SHOWN ? `\n… et ${plural(gone.length - SHOWN, 'autre')}` : '';
    return `💤 *Plus de message depuis ${QUIET} jours ou plus*\n${gone.slice(0, SHOWN).map(({ chat, last, days }) => `• ${nameOf(chat)} : le dernier, le ${longDate(last)} (avant : ${plural(days, 'jour')} avec des messages)`).join('\n')}${more}\n\nEn privé seulement, d'après les ${BEFORE} jours d'avant.${cover.partial ? ` ${cover.line}.` : ''} Je n'écris à personne.`;
}

const EDGES = {
    first: { mine: true, title: '🌅 *Ton premier message de la journée*', none: 'Je n\'ai compté aucun message privé de toi', day: 'Aujourd\'hui' },
    firstToMe: { mine: false, title: '🌅 *Qui t\'écrit en premier*', none: 'Je n\'ai compté aucun message privé reçu', day: 'Aujourd\'hui' },
    last: { mine: true, last: true, title: '🌙 *Ton dernier message de la journée*', none: 'Je n\'ai compté aucun message privé de toi', day: 'Hier' }
};
function edge(q, what) {
    const { mine, last, title, none, day } = EDGES[what];
    // une journée va de 5 h à 5 h ; « le dernier » d'aujourd'hui n'est pas encore connu
    const today = compteurs.lifeDay(Date.now()), to = last ? compteurs.before(today) : today, from = compteurs.before(to, YEAR - 1);
    const days = compteurs.edges(q, from, to, { last, mine });
    if (!days.length) return `${none}${last ? ' avant aujourd\'hui' : ''}. ${line(q, from)}.`;
    const top = [...Map.groupBy(days, ({ chat }) => chat)].map(([chat, list]) => ({ chat, n: list.length })).sort((a, b) => b.n - a.n).slice(0, 3);
    const minutes = days.map(({ at }) => { const date = new Date(at); return (date.getUTCHours() * 60 + date.getUTCMinutes() - MORNING + 1440) % 1440; }).sort((a, b) => a - b);
    const usual = minutes[Math.floor(minutes.length / 2)] + MORNING;
    const latest = days.find((one) => one.day === to);
    const time = latest && new Date(latest.at);
    return [
        title, ...top.map(({ chat, n }) => `• ${nameOf(chat)} : ${plural(n, 'jour')} sur ${days.length}`), '',
        `${days.length > 1 ? `D'habitude vers ${hourOf(usual)} (GMT). ` : ''}${latest ? `${day} : ${nameOf(latest.chat)}, à ${hourOf(time.getUTCHours() * 60 + time.getUTCMinutes())}${days.length > 1 ? '' : ' (GMT)'}. ` : ''}${line(q, from)}, en privé seulement.`
    ].join('\n');
}

const GIVERS = {
    reactions: { kind: 'reactions', title: '❤️ *Qui réagit le plus à tes messages*', one: 'réaction', none: 'Je n\'ai compté aucune réaction à tes messages' },
    laughs: { kind: 'laughs', title: '😂 *Qui rit le plus à tes messages*', one: 'rire', none: 'Je n\'ai compté aucun rire à tes messages' },
    funny: { kind: 'laughs', mine: true, title: '🤣 *Qui te fait le plus rire*', one: 'rire', none: 'Je n\'ai compté aucun rire de toi en privé' }
};
function givers(q, what) {
    const { kind, mine, title, one, none } = GIVERS[what];
    const today = miroir.today(), from = compteurs.before(today, YEAR - 1);
    const list = compteurs.givers(q, from, today, kind, { mine });
    if (!list.length) return `${none}. ${line(q, from)}.`;
    return `${title}\n${list.slice(0, SHOWN).map(({ person, n }, i) => `${i + 1}. ${nameOf(person)} : ${plural(n, one)}`).join('\n')}\n\n${line(q, from)}, ${mine ? 'en privé seulement' : 'en privé et dans les groupes'}.${kind === 'laughs' ? ' Un rire : « mdr », 😂 et les autres, en réponse.' : ''}`;
}

async function run(sock, { what }) {
    const q = await archive.numbers(sock);
    return what === 'quiet' ? quiet(q) : EDGES[what] ? edge(q, what) : givers(q, what);
}

module.exports = { run };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'miroir', names: ['bot'], title: 'Mes proches',
    phrases: ['qui ne m’écrit plus ?', 'mon premier message du matin ?', 'à qui je parle le plus tard ?', 'qui m’écrit en premier le matin ?', 'qui réagit le plus à mes messages ?', 'qui me fait le plus rire ?'],
    text: 'Une réponse courte, avec de vrais chiffres, chez toi seulement.',
    options: ['« Ne m’écrit plus » : t’écrivait régulièrement, et rien depuis 14 jours', 'Le bot n’écrit à personne']
}];
