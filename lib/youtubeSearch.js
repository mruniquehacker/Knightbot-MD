// Recherche sur YouTube et YouTube Music : plusieurs résultats, une note pour chacun, le meilleur d'abord.
//
//   search(mots, { music })  -> { results, tries, exact, words }   words : ma demande, corrigée ou sans son bavardage   results : [{ id, title, channel, duration, views, url, score, points }]
//   Lève une DownloadError, avec la vraie raison, si YouTube refuse ou ne répond pas. « Aucun résultat » : seulement après 3 essais.
//
// Essais, l'un après l'autre tant que rien ne ressemble assez : la phrase ; avec l'orthographe corrigée ; puis sans ses derniers
// mots, un par un (« pour ma future go », « stp »).
const ytdlp = require('./ytdlp');
const { distance } = require('./nameSearch');
const { soundOf } = require('./langageProche');

const GOOD = 0.6;             // part des mots demandés retrouvés : à partir d'ici, inutile de chercher autrement
const MAX_SEND = 90 * 60;     // au-delà, le bot n'envoie pas (secondes)
const MAX_TRIES = 5;          // recherches pour une demande, au plus
const CACHE_MS = 6 * 3600 * 1000, CACHE_SIZE = 300;

// ---------------------------------------------------------------------------
// Les mots
// ---------------------------------------------------------------------------

const plain = (text) => String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .replace(/['’`]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Les émojis ne disent rien de la chanson
const withoutEmoji = (text) => String(text || '').replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u{FE0F}\u{200D}\u{20E3}]/gu, ' ').replace(/\s+/g, ' ').trim();
const wordsOf = (text) => plain(text).split(' ').filter(Boolean);
// ces mots aident peu à reconnaître une chanson
const LIGHT = new Set(('a au aux avec by c ce ces d dans de des du en et feat for ft i in is it l la le les me mes moi mon my n of on ou par pour prod qui s sa sur the to un une y you ' +
    'son chanson musique music song titre audio clip video official officiel lyrics paroles mp3 mp4').split(' '));
const weightOf = (word) => (LIGHT.has(word) ? 0.15 : 1);

// « tant » et « temps », « fame » et « femme », « root » et « route » : un titre écrit à l'oreille
const nasal = (word) => soundOf(word.replace(/oo/g, 'ou')).replace(/[ae][mn](?![aeiou])/g, '~').replace(/~p$/, '~');
const single = (word) => word.replace(/(.)\1+/g, '$1');

// Deux mots se ressemblent-ils ? De 0 à 1.
function alike(a, b) {
    if (a === b) return 1;
    const short = Math.min(a.length, b.length);
    if (short >= 3 && single(a) === single(b)) return 0.9; // « fal », « fall »
    if (short < 4 || /\d/.test(a + b)) return 0;
    const wrong = distance(a, b);
    if (wrong === 1) return 0.9;
    if (soundOf(a) === soundOf(b)) return 0.9;
    if (nasal(a) === nasal(b)) return 0.8;
    return wrong === 2 && short >= 6 ? 0.75 : 0;
}

// Pour chaque mot demandé, le plus ressemblant du résultat. Les mots collés ou coupés comptent (« burnaboy », « burna boy »).
function matches(asked, found) {
    const pairs = found.slice(1).map((word, i) => found[i] + word);
    const values = asked.map((word) => Math.max(0, ...found.map((other) => alike(word, other)), ...pairs.map((other) => alike(word, other))));
    asked.slice(1).forEach((word, i) => {
        const value = Math.max(0, ...found.map((other) => alike(asked[i] + word, other)));
        values[i] = Math.max(values[i], value);
        values[i + 1] = Math.max(values[i + 1], value);
    });
    return values;
}
const sum = (list) => list.reduce((total, value) => total + value, 0);
const coverage = (asked, values) => sum(values.map((value, i) => value * weightOf(asked[i]))) / (sum(asked.map(weightOf)) || 1);

// ---------------------------------------------------------------------------
// La note
// ---------------------------------------------------------------------------

// Ce qu'on n'a presque jamais voulu, sauf si on l'a demandé
const VARIANTS = {
    meme: /\bmemes?\b/, vs: /\b(?:vs|versus)\b/, reaction: /\b(?:reactions?|reacts?|reacting|reagit)\b/, cover: /\b(?:covers?|reprise)\b/,
    karaoke: /\b(?:karaoke|instrumental|instru)\b/, 'sped up': /\b(?:sped ?up|speed ?up|nightcore)\b/, slowed: /\b(?:slowed|reverb|ralenti)\b|\bslow$/,
    edit: /\bedits?\b|\bamv\b/, '1 hour': /\b\d+ ?(?:h|hr|hrs|hours?|heures?)\b|\b(?:loop|looped)\b|en boucle/, tutorial: /\b(?:tutorial|tuto|tutoriel|how to|lesson)\b/, parodie: /\b(?:parodie|parody)\b/
};
const LONG = /\b(?:mix|album|full|complet|live|concert|set|playlist|compilation|\d+ ?(?:h|hours?|heures?|min|minutes?))\b/;
const SHORT = /\b(?:short|shorts|intro|jingle|sonnerie|extrait|tiktok)\b/;
const CHANNEL_NOISE = /\b(?:official|officiel|vevo|topic|music|musique|tv|channel|chaine)\b|vevo\b/g;

/** Note un résultat : { score, points, words }. points : le détail, pour comprendre un choix. */
function rate(query, item, { music = false } = {}) {
    const asked = wordsOf(query), wanted = plain(query), title = plain(item.title), channel = plain(item.channel);
    const found = wordsOf(`${item.title} ${item.channel || ''}`);
    const values = matches(asked, found);
    const words = coverage(asked, values);
    const points = { mots: 52 * words };
    // un titre qui ne dit presque rien d'autre
    const inTitle = wordsOf(item.title).filter((word) => !LIGHT.has(word));
    points.mots += 6 * (inTitle.length ? Math.min(1, inTitle.filter((word) => asked.some((other) => alike(word, other))).length / inTitle.length) : 0);

    points.rang = Math.max(0, 10 - Math.min(...[item.youtubeRank, item.musicRank].filter((rank) => rank !== undefined))) + (item.youtubeRank !== undefined && item.musicRank !== undefined ? 3 : 0) - (item.later ? 10 : 0);
    points.rang = Math.max(0, points.rang);

    const official = /\b(?:official|officiel|oficial)\b/.test(title), named = music ? /\b(?:audio|clip|video|music)\b/ : /\b(?:clip|video|music)\b/;
    points.officiel = (official ? (named.test(title) ? 10 : 6) : 0) + (item.song ? 6 : 0);

    // la chaîne de l'artiste : son nom est dans ma demande, ou au début du titre
    const owner = wordsOf(channel.replace(CHANNEL_NOISE, ' '));
    const mine = owner.length && owner.every((word) => asked.some((other) => alike(word, other)));
    points.chaine = (mine ? 10 : owner.length && title.startsWith(`${owner.join(' ')} `) ? 6 : 0) + (item.verified ? 4 : 0);

    points.vues = item.views ? Math.max(-6, Math.min(15, (Math.log10(item.views) - 3) * 2.6)) : 0;

    let malus = 0;
    for (const pattern of Object.values(VARIANTS)) {
        if (pattern.test(wanted)) malus += pattern.test(title) ? -10 : 25; // demandé : ceux qui n'en sont pas reculent
        else if (pattern.test(title)) malus += 22;
        else if (pattern.test(channel)) malus += 12; // une chaîne « Noob Meme », « Karaoke TV »
    }
    points.malus = -Math.min(45, malus);
    points.duree = music && item.duration && ((item.duration < 60 && !SHORT.test(wanted)) || (item.duration > 600 && !LONG.test(wanted))) ? -30 : 0;

    return { score: Math.round(sum(Object.values(points))), points: Object.fromEntries(Object.entries(points).map(([name, value]) => [name, Math.round(value)])), words };
}

// ---------------------------------------------------------------------------
// Les essais
// ---------------------------------------------------------------------------

// Interroge YouTube, puis YouTube Music pour une chanson. Une source en panne n'empêche pas l'autre.
// Le moins de demandes possible : YouTube Music seulement si YouTube n'a pas déjà une vidéo qui porte tous mes mots, sans défaut.
async function look(words, music) {
    const ask = (source) => ytdlp.searchPage(source, words).catch((error) => ({ source, list: [], error }));
    const answers = [await ask('youtube')];
    const clear = answers[0].list.some((item, i) => { const { words: found, points } = rate(words, { ...item, youtubeRank: i }, { music }); return !points.malus && !(item.duration < 60) && (found >= 0.95 || (found >= 0.8 && points.officiel + points.chaine >= 10)); });
    if (music && !clear) answers.push(await ask('music'));
    // rien sur YouTube : la même recherche, sans le filtre « vidéos seulement » de yt-dlp, donne parfois des résultats.
    // Plus lente (5 s), mais YouTube Music seul change d'avis d'une fois à l'autre.
    if (!answers[0].list.length && !answers[0].error) answers.push(await ask('page'));
    // une vidéo introuvable sur YouTube est parfois sur YouTube Music
    if (!music && !answers.some(({ list }) => list.length)) answers.push(await ask('music'));

    const byId = new Map();
    for (const { source, list } of answers) {
        list.forEach((item, i) => {
            const known = byId.get(item.id) || {};
            const rank = source === 'music' ? { musicRank: i } : { youtubeRank: i };
            byId.set(item.id, { ...item, ...Object.fromEntries(Object.entries(known).filter(([, value]) => value !== undefined && value !== null)), ...rank, song: item.song || known.song });
        });
    }
    return {
        items: [...byId.values()].filter((item) => !item.live), corrected: answers.map((answer) => answer.corrected).find(Boolean),
        hidden: answers.some((answer) => answer.hidden), errors: answers.map((answer) => answer.error).filter(Boolean)
    };
}

// Ce qu'on ajoute après un titre, et qui n'en fait pas partie
const CHATTER = /(?:[\s,]+(?:stp|svp|please|pour (?:ma|mon|mes|ta|ton|moi|nous|elle|lui)(?:\s+[\p{L}'’]+){0,3}|(?:mon |ma |mes )(?:fr[èe]re|gars|pote|bro|go|ch[ée]rie?|c[œo]e?ur|b[ée]b[ée]|amour|reine|ami|amie|vieux|grand)|fr[èe]re|bro|merci|vite(?: fait)?))+$/iu;
// La même demande sans ses derniers mots, un par un, jamais coupée sur « de » ou « pour » : « a b pour ma go » -> « a b pour ma », « a b »
function shorter(query) {
    const words = query.split(/\s+/).filter((word) => plain(word));
    const list = [];
    for (let end = words.length - 1; end > 0; end--) {
        const kept = words.slice(0, end);
        if (weightOf(plain(kept.at(-1))) === 1) list.push(kept.join(' '));
    }
    return list;
}

// L'orthographe proposée par YouTube (known), sinon celle des titres trouvés
async function corrected(query, tries) {
    const same = (text) => plain(text) === plain(query);
    const given = tries.map((attempt) => attempt.corrected).find((text) => text && !same(text));
    if (given) return { words: given, known: true };
    const suggested = await ytdlp.suggest(query).catch(() => null); // pas de réponse : on se passe de cette aide
    if (suggested && !same(suggested)) return { words: suggested, known: true };
    const titles = tries.flatMap(({ items }) => items.flatMap((item) => wordsOf(`${item.title} ${item.channel || ''}`)));
    const fixed = wordsOf(query).map((word) => {
        if (weightOf(word) < 1 || titles.includes(word)) return word;
        return titles.map((other) => [other, alike(word, other)]).sort((a, b) => b[1] - a[1]).find(([, value]) => value >= 0.75)?.[0] || word;
    }).join(' ');
    return same(fixed) ? null : { words: fixed };
}

async function searchNow(query, music) {
    const tries = [], done = new Set(), all = new Map();
    const spellings = [query]; // ce que j'ai écrit, et la même chose corrigée par YouTube
    const attempt = async (words) => {
        if (!words || done.has(plain(words))) return;
        done.add(plain(words));
        const answer = await look(words, music);
        tries.push({ words, ...answer });
        for (const item of answer.items) if (!all.has(item.id)) all.set(item.id, { ...item, later: tries.length > 1 });
        if (answer.corrected && plain(words) === plain(query)) spellings.push(answer.corrected);
    };
    // toujours noté selon ce qui a été demandé, jamais selon la phrase raccourcie
    const best = (item) => spellings.map((words) => rate(words, item, { music })).reduce((a, b) => (b.score > a.score ? b : a));
    const ranked = () => [...all.values()].map((item) => ({ ...item, ...best(item) })).sort((a, b) => b.score - a.score);
    // YouTube est fermé : inutile de redemander autrement
    const closed = () => tries.some(({ errors }) => errors.some((error) => error.blocked));
    const enough = () => closed() || ranked().slice(0, 3).some(({ words }) => words >= GOOD);
    // un début de ma phrase est tout entier dans un résultat déjà reçu : le reste était du bavardage
    const cuts = shorter(query);
    const cut = () => {
        const kept = cuts.find((words) => wordsOf(words).filter((word) => weightOf(word) === 1).length > 1 && [...all.values()].some((item) => rate(words, item, { music }).words >= 0.85));
        if (kept && !spellings.includes(kept)) spellings.push(kept);
        return !!kept;
    };

    await attempt(query);
    const chatter = CHATTER.exec(query)?.[0];
    if (!enough() && !(chatter && cut())) {
        const fix = await corrected(query, tries);
        if (fix?.known) spellings.push(fix.words);
        await attempt(fix?.words);
        for (const words of cuts) {
            if (enough() || cut() || tries.length >= MAX_TRIES) break;
            await attempt(words);
        }
    }
    if (!closed() && !ranked().some(({ words }) => words > 0) && tries.length < MAX_TRIES) await attempt(`${query} ${music ? 'music' : 'video'}`); // un seul mot : rien à enlever

    const results = ranked().filter(({ words }) => words > 0);
    if (!results.length) {
        const [error] = tries.flatMap(({ errors }) => errors);
        if (error) throw error;
        if (tries.some(({ hidden }) => hidden)) throw new ytdlp.DownloadError('YouTube cache les résultats de cette recherche : il demande de se connecter pour confirmer son âge. Essaie avec d’autres mots, ou colle le lien de la vidéo.', { refused: true });
        throw new ytdlp.DownloadError(`Aucun résultat pour « ${query} », même en cherchant de ${tries.length} façons. Essaie avec d’autres mots, ou colle le lien.`);
    }
    const sendable = results.filter(({ duration }) => !duration || duration <= MAX_SEND);
    if (!sendable.length) throw new ytdlp.DownloadError(`*${results[0].title}* dure ${Math.round(results[0].duration / 60)} min. Le bot ne télécharge pas au-delà d’1 h 30.`);
    // la même vidéo, publiée deux fois sous le même titre par la même chaîne
    const seen = new Set();
    const distinct = sendable.filter(({ title, channel }) => { const key = `${plain(title)}|${plain(channel)}`; return !seen.has(key) && seen.add(key); });
    return { results: distinct, tries: tries.map(({ words }) => words), exact: distinct[0].words >= GOOD, words: spellings.at(-1) };
}

// ---------------------------------------------------------------------------
// Les recherches récentes, en mémoire (publiques, communes à tous les comptes) : une seule demande pour la même phrase
// ---------------------------------------------------------------------------

const cache = new Map();
const search = (query, { music = false } = {}) => recent(`${music ? 'son' : 'video'}|${plain(query) || query}`, () => searchNow(query, music));
function recent(key, task) {
    const kept = cache.get(key);
    if (kept && Date.now() - kept.at < CACHE_MS) {
        cache.delete(key);
        cache.set(key, kept); // la plus récemment demandée part en dernier
        return kept.answer;
    }
    const answer = task();
    cache.set(key, { at: Date.now(), answer });
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    answer.catch(() => { if (cache.get(key)?.answer === answer) cache.delete(key); }); // un échec n'est jamais retenu
    return answer;
}

module.exports = { search, rate, recent, matches, coverage, wordsOf, plain, withoutEmoji, shorter, CHATTER, VARIANTS, LONG, GOOD, MAX_SEND };
