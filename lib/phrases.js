// Ce que le bot retient de mes phrases, un fichier par compte :
//   phrases-apprises.json   mes choix (« Tu voulais dire : 1… 2… 3… ? ») : la même phrase marche directement après
//   phrases-ratees.json     les phrases non comprises, 30 jours, sans les noms de contacts, les numéros ni les liens
// Rien n'en sort : ni envoi, ni terminal.
const account = require('./account');
const jsonFile = require('./jsonFile');
const nameSearch = require('./nameSearch');
const { keyOf, isKnownWord, wordsOf, rank } = require('./langageProche');

const LEARNED = 'phrases-apprises.json', MISSED = 'phrases-ratees.json';
const DAYS = 30, DAY = 24 * 3600 * 1000;
const MAX = 500; // de chaque : les plus anciennes partent
const fresh = ({ at }) => Date.now() - at < DAYS * DAY;

// --- Mes choix ---------------------------------------------------------------

const choices = () => jsonFile.read(account.dataPath(LEARNED), []);
const recall = (key) => choices().find((choice) => choice.key === key);
function learn(text, { sentence, careful }) {
    const key = keyOf(text);
    if (!key) return;
    jsonFile.update(account.dataPath(LEARNED), [], (list) => {
        const kept = list.filter((choice) => choice.key !== key).slice(1 - MAX);
        list.splice(0, list.length, ...kept, { key, sentence, careful: !!careful, at: Date.now() });
    });
}
function forget() {
    const count = choices().length;
    if (count) jsonFile.write(account.dataPath(LEARNED), []);
    return count;
}

// --- Les phrases ratées ------------------------------------------------------

// Remplace les noms, les numéros et les liens. Dans le doute, un mot inconnu qui a l'air d'un nom est caché aussi.
function anonymous(text) {
    const plain = nameSearch.normalize;
    const names = nameSearch.getContacts().map(({ name }) => plain(name)).filter(Boolean);
    const whole = new Set(names);
    const parts = [...new Set(names.flatMap((name) => name.split(' ')).filter((word) => word.length >= 3))];
    const isName = (word) => parts.some((part) => part === word || (word.length >= 4 && part.length >= 4 && nameSearch.distance(part, word) <= 1));
    // là où la phrase la plus proche attend un nom
    const guessed = new Set(rank(text).slice(0, 3).flatMap(({ holes }) => (holes.nom ? plain(holes.nom).split(' ') : [])));

    const words = wordsOf(text).filter((word, i, all) => word.from !== all[i - 1]?.from);
    const hide = new Map();
    words.forEach((word, i) => {
        const said = plain(word.raw);
        if (/^http/i.test(word.raw)) hide.set(i, '[lien]');
        else if (word.raw.replace(/\D/g, '').length >= 6) hide.set(i, '[numéro]');
        else if (text[word.from - 1] === '@') hide.set(i, '[nom]');
        else if (said.length >= 2 && !isKnownWord(said) && (isName(said) || guessed.has(said) || (i > 0 && /^\p{Lu}/u.test(word.raw)))) hide.set(i, '[nom]');
        // un contact qui s'appelle comme un mot courant, ou en plusieurs mots
        for (let k = 1; k <= 5 && i + k <= words.length; k++) {
            const together = words.slice(i, i + k).map(({ raw }) => plain(raw)).join(' ');
            if (whole.has(together) && together.length >= 3) for (let j = i; j < i + k; j++) hide.set(j, '[nom]');
        }
    });
    let out = '', at = 0;
    words.forEach((word, i) => {
        if (!hide.has(i)) return;
        const between = text.slice(at, word.from);
        if (!(hide.get(i) === '[nom]' && hide.get(i - 1) === '[nom]' && /^\s*$/.test(between))) out += between + hide.get(i);
        at = word.to;
    });
    return (out + text.slice(at)).replace(/@\[nom\]/g, '[nom]').trim().slice(0, 300);
}

const missed = () => jsonFile.read(account.dataPath(MISSED), [], { backup: false }).filter(fresh);
function change(edit) {
    jsonFile.write(account.dataPath(MISSED), edit(missed()).slice(-MAX), { backup: false }); // sans copie : une phrase effacée l'est partout
}
// proposed : le bot a proposé des choix. Retirée si l'un d'eux est pris. Renvoie la phrase gardée.
function miss(text, proposed = false) {
    try {
        const phrase = anonymous(text);
        if (phrase) change((list) => [...list.filter((entry) => entry.phrase !== phrase), { phrase, proposed, at: Date.now() }]);
        return phrase;
    } catch (error) {
        console.error('Phrase non comprise pas enregistrée :', error.message); // la réponse part quand même
        return null;
    }
}
function solved(phrase) {
    if (missed().some((entry) => entry.phrase === phrase)) change((list) => list.filter((entry) => entry.phrase !== phrase));
}

const SHOWN = 50;
function report() {
    const list = missed().reverse();
    if (!list.length) return `Aucune phrase ratée ces ${DAYS} derniers jours.`;
    const date = (at) => new Date(at).toISOString().slice(5, 10).split('-').reverse().join('/');
    const group = (title, items) => (items.length ? ['', title, ...items.map(({ phrase, at }) => `• ${phrase} (${date(at)})`)] : []);
    const shown = list.slice(0, SHOWN);
    return [
        `📝 *Phrases ratées* : ${list.length} en ${DAYS} jours`,
        ...group('*Pas comprises*', shown.filter(({ proposed }) => !proposed)),
        ...group('*J\'ai proposé, tu n\'as rien choisi*', shown.filter(({ proposed }) => proposed)),
        ...(list.length > SHOWN ? ['', `… et ${list.length - SHOWN} plus anciennes.`] : []),
        '', `Les noms, numéros et liens sont cachés. Chaque phrase s'efface après ${DAYS} jours.`
    ].join('\n');
}

const counts = () => ({ learned: choices().length, missed: missed().length });
function erase() {
    jsonFile.write(account.dataPath(LEARNED), []);
    jsonFile.write(account.dataPath(MISSED), [], { backup: false });
}

// Au bout de 30 jours, elles s'effacent même si personne ne parle au bot
function purge() {
    const all = jsonFile.read(account.dataPath(MISSED), [], { backup: false });
    if (!all.every(fresh)) change((list) => list);
}
setInterval(() => account.forEach(() => {
    try { purge(); } catch (error) { console.error('Phrases ratées non nettoyées :', error.message); }
}), 3600 * 1000).unref();

module.exports = { recall, learn, forget, miss, solved, report, counts, erase, purge, anonymous };
