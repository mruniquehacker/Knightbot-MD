// « Qui regarde le plus mes statuts ? », « qui ne regarde plus mes statuts ? ». Phrases : lib/langageFans.js.
// Compte les vues envoyées par WhatsApp, gardées 30 jours par lib/archive.js. N'écrit rien, n'envoie rien aux personnes.
// Aucun chiffre deviné : un statut pour lequel WhatsApp n'a rien envoyé n'est pas compté, et c'est dit.
const archive = require('../lib/archive');
const { identitiesOf } = require('../lib/identity');
const { REFUSALS } = require('../lib/langageFans');
const { LABELS } = require('./antidelete');
const { nameOf, when } = require('./memoire');

const DAY = 24 * 3600 * 1000;
const RECENT = 7 * DAY;
const ENOUGH = 3;       // statuts récents et anciens, pour oser dire que quelqu'un ne regarde plus
const SHOWN = 10;
const WAIT_MS = 15 * 60 * 1000; // un statut tout neuf n'a peut-être pas encore été vu
const HIDDEN = 'Ceux qui ont coupé leurs confirmations de lecture n\'apparaissent pas.';
const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const clock = (ms) => new Date(ms).toISOString().slice(11, 16);

// Une personne peut être connue par son numéro ici, et par son identifiant caché là
async function gather(sock, statuses) {
    const people = new Map(), keys = new Map();
    const keyOf = async (id) => {
        if (!keys.has(id)) {
            const ids = await identitiesOf(sock, [id]);
            keys.set(id, { key: ids.find((one) => !one.endsWith('@lid')) || ids[0], ids });
        }
        return keys.get(id);
    };
    for (const status of statuses) {
        const seen = new Set();
        for (const { person, time } of status.views) {
            const { key, ids } = await keyOf(person);
            if (seen.has(key)) continue; // compté une fois par statut
            const one = people.get(key) || { ids, seen: [], first: 0 };
            if (!seen.size) one.first++;
            seen.add(key);
            one.seen.push({ status, time });
            people.set(key, one);
        }
    }
    return [...people.values()].map((one) => ({ ...one, name: nameOf(one.ids) }));
}

const masked = (list) => list.filter(({ name }) => name === 'numéro masqué').length;
// Noms écrits, puis combien d'autres, sans inventer de nom
function ranking(list, line) {
    const named = list.filter(({ name }) => name !== 'numéro masqué');
    const lines = named.slice(0, SHOWN).map((one, i) => `${i + 1}. ${line(one)}`);
    if (named.length > SHOWN) lines.push(`… et ${plural(named.length - SHOWN, 'autre personne', 'autres personnes')}`);
    if (masked(list)) lines.push(`${lines.length ? 'et ' : ''}${masked(list)} dont WhatsApp cache le numéro`);
    return lines.join('\n');
}

// Ce que je ne vois pas : dit à chaque fois
function limits(all, counted) {
    const deaf = all.filter(({ byBot, heard, time }) => !byBot && !heard && Date.now() - time > WAIT_MS).length;
    const since = archive.metaTime('views_since');
    return [
        deaf && `⚠️ WhatsApp ne m'a envoyé aucune vue pour ${plural(deaf, 'statut publié', 'statuts publiés')} depuis ton téléphone : ${deaf > 1 ? 'ils ne sont pas comptés' : 'il n\'est pas compté'}. Ton téléphone, lui, les montre (l'œil sous ton statut).`,
        HIDDEN, counted && Date.now() - since < 30 * DAY && `Je compte depuis le ${when(since)}.`
    ].filter(Boolean).join('\n');
}
const nothing = (all) => {
    if (!all.length) return `Je n'ai encore noté aucun de tes statuts. Je compte ceux publiés depuis le ${when(archive.metaTime('views_since'))}.`;
    return `Je n'ai reçu aucune vue pour tes ${plural(all.length, 'dernier statut', 'derniers statuts')}. Si tes propres confirmations de lecture sont coupées, WhatsApp n'en donne aucune.\n${limits(all)}`;
};

async function one(sock, all, quoted) {
    const status = quoted ? all.find(({ id }) => id === quoted) : all[0];
    if (!status) return quoted ? 'Ce n\'est pas un de tes statuts des 30 derniers jours, ou je ne l\'ai pas vu passer. Sans répondre à un message, je prends ton dernier.' : nothing(all);
    const what = `${quoted ? 'ce statut' : 'ton dernier statut'} (${(LABELS[status.type] || 'texte').toLowerCase()}, ${when(status.time)})`;
    if (!status.heard && !status.byBot) return `Je ne peux pas te dire qui a vu ${what} : tu l'as publié depuis ton téléphone, et WhatsApp ne m'envoie pas ses vues. Ton téléphone les montre : ouvre ton statut, puis l'œil en bas.`;
    const people = (await gather(sock, [status])).sort((a, b) => a.seen[0].time - b.seen[0].time);
    if (!people.length) return `👀 Personne n'a encore vu ${what}, d'après WhatsApp.\n${HIDDEN}`;
    return `👀 *${plural(people.length, 'personne a', 'personnes ont')} vu ${what}*\n\n${ranking(people, ({ name, seen }) => `${name}, à ${clock(seen[0].time)}`)}\n\n${HIDDEN}`;
}

async function person(sock, all, counted, who) {
    const ids = await identitiesOf(sock, who.ids);
    const found = (await gather(sock, counted)).find((one) => one.ids.some((id) => ids.includes(id)));
    if (!found) return `${who.name} : aucune vue reçue sur ${plural(counted.length, 'statut suivi', 'statuts suivis')}. Cette personne a pu couper ses confirmations de lecture, ou ne pas faire partie de ceux qui voient tes statuts.\n\n${limits(all, true)}`;
    const last = Math.max(...found.seen.map(({ time }) => time));
    return `👀 ${who.name} a vu ${plural(found.seen.length, 'statut')} sur ${counted.length} en 30 jours${found.first ? `, ${found.first} fois en premier` : ''}. Dernière fois : ${when(last)}.\n\n${limits(all, true)}`;
}

function gone(all, counted, people) {
    const border = Date.now() - RECENT;
    // un statut réservé à quelques personnes ne prouve pas que les autres ne regardent plus
    const open = counted.filter(({ limited }) => !limited);
    const recent = open.filter(({ time }) => time >= border), before = open.length - recent.length;
    if (recent.length < ENOUGH || before < ENOUGH) {
        return `Pas encore assez de statuts pour comparer : il m'en faut ${ENOUGH} de cette semaine et ${ENOUGH} d'avant. J'en ai ${recent.length} et ${before}.\n\n${limits(all, true)}`;
    }
    const lost = people.map((one) => ({ ...one, last: Math.max(...one.seen.map(({ time }) => time)) }))
        .filter(({ seen, last }) => last < border && seen.every(({ status }) => status.time < border) && seen.length >= ENOUGH).sort((a, b) => b.seen.length - a.seen.length);
    if (!lost.length) return `👍 Personne : ceux qui regardaient souvent tes statuts en ont encore vu un depuis 7 jours.\n\n${limits(all, true)}`;
    return `👋 *Ne regardent plus depuis 7 jours*\n${plural(recent.length, 'statut')} cette semaine, aucun vu par :\n\n${ranking(lost, ({ name, seen, last }) => `${name} : ${seen.length} vus avant, le dernier le ${when(last)}`)}\n\n` +
        `Peut-être aussi : confirmations de lecture coupées depuis, ou personne exclue de tes statuts.\n${limits(all, true)}`;
}

async function run(sock, { refused, what }, { quoted, who }) {
    if (refused) return REFUSALS[refused];
    const all = archive.myStatuses();
    if (what === 'one') return one(sock, all, quoted);
    const counted = all.filter(({ heard }) => heard);
    if (!counted.some(({ views }) => views.length)) return nothing(all);
    if (what === 'person') return person(sock, all, counted, who);
    const people = await gather(sock, counted);
    if (what === 'gone') return gone(all, counted, people);
    const head = `${plural(counted.length, 'statut suivi', 'statuts suivis')}, 30 derniers jours`;
    if (what === 'first') {
        const list = people.filter(({ first }) => first).sort((a, b) => b.first - a.first || b.seen.length - a.seen.length);
        return `⚡ *Les premiers à regarder tes statuts*\n${head}\n\n${ranking(list, ({ name, first }) => `${name} : ${first} fois en premier`)}\n\n${limits(all, true)}`;
    }
    people.sort((a, b) => b.seen.length - a.seen.length || b.first - a.first);
    return `🏆 *Tes fans*\n${head}\n\n${ranking(people, ({ name, seen, first }) => `${name} : ${plural(seen.length, 'vu')}${first ? `, ${first} fois en premier` : ''}`)}\n\n${limits(all, true)}`;
}

module.exports = { run, gather };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts', names: ['bot'], title: 'Mes fans',
    phrases: ['qui regarde le plus mes statuts ?', 'qui regarde mes statuts en premier ?', 'qui ne regarde plus mes statuts ?', 'qui a vu mon dernier statut ?', 'est-ce que Awa regarde mes statuts ?'],
    text: 'Le classement de ceux qui regardent tes statuts, sur 30 jours. La liste arrive chez toi seulement.',
    options: ['Je compte seulement les vues que WhatsApp m’envoie, et je te dis lesquelles manquent', 'Ceux qui ont coupé leurs confirmations de lecture n’apparaissent pas']
}];
