// Recherche dans l'archive : sans accents ni majuscules, avec les fautes de frappe.
const archive = require('./archive');
const { normalize, distance } = require('./nameSearch');

const PART = 2000; // messages lus d'un coup : entre deux parts, le bot traite les messages reçus
const STOP = new Set(('le la les l un une des de du d a au aux et ou en dans sur pour par avec que qu qui quoi ce cet cette ces je j tu t il elle on nous vous ils elles ' +
    'me m te se s mon ma mes ton ta tes son sa ses est es suis ai as ne n pas y the of to is').split(' '));
const NUMBER = /\+?\d(?:[ .-]?\d){7,}/; // au moins 8 chiffres
const LINK = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|info|app|tg|fr|me|io|co|be|ly|gl|tv|africa)\b/i;

// Mots importants d'un sujet. « de la » seul : on garde tout.
function wordsOf(topic) {
    const all = normalize(topic).split(' ').filter(Boolean);
    const strong = all.filter((word) => !STOP.has(word));
    return strong.length ? strong : all;
}

// À quel point un mot écrit ressemble à un mot cherché : 1, 0.9 (pluriel, début), 0.7 (faute), 0
function likeness(wanted, word) {
    if (wanted === word) return 1;
    if (/\d/.test(wanted) || wanted.length < 4 || word.length < 4) return 0; // 5000 n'est pas 500
    if (word.startsWith(wanted) || (wanted.startsWith(word) && wanted.length - word.length <= 2)) return 0.9;
    const limit = wanted.length >= 8 ? 2 : 1;
    if (Math.abs(wanted.length - word.length) > limit) return 0;
    return distance(wanted, word) <= limit ? 0.7 : 0;
}

// Renvoie une fonction : texte -> note (0 : ne parle pas du sujet)
function scorer(topic) {
    const wanted = wordsOf(topic);
    if (!wanted.length) return (text) => (String(text).includes(topic.trim()) ? 1 : 0); // un emoji
    const phrase = normalize(topic);
    const known = wanted.map(() => new Map()); // les mêmes mots reviennent : chacun n'est comparé qu'une fois
    const needed = wanted.length <= 2 ? wanted.length : Math.ceil(wanted.length * 0.6);
    return (text) => {
        const clean = normalize(text);
        const words = clean.split(' ');
        let total = 0, found = 0;
        wanted.forEach((want, i) => {
            let best = 0;
            for (const word of words) {
                let score = known[i].get(word);
                if (score === undefined) known[i].set(word, score = likeness(want, word));
                if (score > best) best = score;
            }
            if (best) found++;
            total += best;
        });
        return found < needed ? 0 : total / wanted.length + (wanted.length > 1 && clean.includes(phrase) ? 0.5 : 0);
    };
}

const pause = () => new Promise((resolve) => setImmediate(resolve));

/**
 * filter : { who, place, mine, period, types } (lib/archive.js) ; holds : 'link' ou 'number', seulement les textes qui en contiennent ; topic : le sujet.
 * oldestFirst : dans l'ordre des dates ; sinon les plus ressemblants, puis les plus récents.
 * Renvoie les numéros des messages.
 */
async function search({ topic, holds, oldestFirst, ...filter }) {
    const score = topic ? scorer(topic) : () => 1;
    const must = { link: LINK, number: NUMBER }[holds];
    const found = [];
    for (let after = null; ;) {
        const rows = archive.texts(filter, after, PART);
        for (const row of rows) {
            // un message modifié compte par n'importe laquelle de ses versions
            const texts = row.edited ? archive.versionsOf(row.id).map((v) => v.text || '') : [row.text];
            const best = Math.max(...texts.map((text) => (must && !must.test(text) ? 0 : score(text))));
            if (best > 0) found.push({ id: row.id, time: row.time, score: best });
        }
        if (rows.length < PART) break;
        after = rows.at(-1).id;
        await pause();
    }
    found.sort(oldestFirst ? (a, b) => a.time - b.time || a.id - b.id : (a, b) => b.score - a.score || b.time - a.time || b.id - a.id);
    return found.map((item) => item.id);
}

module.exports = { search, scorer };
