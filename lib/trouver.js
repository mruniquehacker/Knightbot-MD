// Les résultats à essayer pour une demande, du meilleur au moins bon (la note : lib/notes.js), cherchés seulement quand il en faut.
//
//   identify(ctx)      quelle chanson est-ce, dans les catalogues ? À appeler d'abord ; ne demande rien à YouTube
//   onYoutube(ctx)     générateur de { item, song } ; onSoundcloud(ctx) : le secours, pour une chanson
//   ctx : { query, words, video, refused, songs, trouble, trace }
//     trace(étape, résultats notés) : pour les essais, ce que le bot a vu et pourquoi il a choisi
const ytdlp = require('./ytdlp');
const youtubeSearch = require('./youtubeSearch');
const catalogue = require('./catalogue');
const versions = require('./versions');
const { order } = require('./notes');
const secours = require('./secours');

const { MAX_SEND, plain, recent } = youtubeSearch;
const SONGS = 4; // chansons différentes essayées après des « pas le bon »

const sendable = (items) => items.filter((item) => !item.live && !(item.duration > MAX_SEND)); // un direct en cours n'a pas de fin
const page = (source, words) => recent(`${source}|${plain(words)}`, async () => sendable((await ytdlp.searchPage(source, words)).list));

async function identify(ctx) {
    ctx.songs = await catalogue.identify(ctx.query);
}
const isKnown = (ctx) => ctx.songs.some(({ sure }) => sure);

// La chanson dont je suis sûr, avec toutes ses durées connues. Après « pas le bon » : les autres aussi, celles refusées en dernier.
function toTry(ctx) {
    const songs = [];
    for (const song of ctx.songs) {
        const same = songs.find((other) => plain(other.title) === plain(song.title) && plain(other.artist) === plain(song.artist));
        if (!same) songs.push({ ...song, keys: [song.key] });
        else if (song.sure || !same.sure) { same.durations = [...same.durations, ...song.durations]; same.keys.push(song.key); }
    }
    if (!ctx.refused.items.length) return songs.slice(0, 1).filter(({ sure }) => sure);
    const no = (song) => song.keys.some((key) => ctx.refused.songs.includes(key));
    return [...songs.filter((song) => !no(song)), ...songs.filter(no)].slice(0, SONGS);
}

// « remix », « live »... : le catalogue donne le titre sans eux
function wordsFor(song, query) {
    const base = [song.artist, song.title].filter(Boolean).join(' ');
    return [base, ...query.split(/\s+/).filter((word) => versions.askedVersions(word).length && !versions.found(word, base))].join(' ');
}

// Le résultat est-il bien cette chanson ? Sinon, il part sous son propre titre.
const isSong = (item, song) => !!song && versions.found(song.title, versions.core(item.title)) >= 0.8 && (!song.artist || versions.found(song.artist, `${item.title} ${item.channel || ''}`) >= 0.8);
const pair = (list, song) => list.map((item) => ({ item, song: isSong(item, song) ? song : null }));

async function uploads(ctx, song) {
    const words = wordsFor(song, ctx.words);
    let items = [], ordered = [], trouble = null;
    for (const source of ctx.video ? ['youtube', 'music'] : ['music', 'youtube']) { // l'audio officiel est sur YouTube Music
        try {
            const more = await page(source, words);
            items = [...items, ...more.map((item, rank) => ({ ...item, [source === 'music' ? 'musicRank' : 'youtubeRank']: rank })).filter(({ id }) => !items.some((item) => item.id === id))];
        } catch (error) {
            if (error.general) throw error;
            trouble = error; // une source en panne n'empêche pas l'autre
        }
        ordered = order(items, { query: ctx.words, song, video: ctx.video });
        // la bonne est là : inutile de déranger YouTube une fois de plus
        const best = ordered.find((item) => !ctx.refused.items.includes(`youtube-${item.id}`));
        if (best?.clean && (ctx.video || versions.tier(best, song, false) === 0)) break;
    }
    if (!items.length && trouble) throw trouble;
    ctx.trace?.(`YouTube, « ${words} »`, ordered);
    return ordered;
}

// Avec mes propres mots
async function look(ctx) {
    if (!ctx.seen) {
        try {
            ctx.seen = await youtubeSearch.search(ctx.query, { music: !ctx.video });
        } catch (error) {
            if (error.general) throw error;
            ctx.trouble = error.refused ? error : ctx.trouble;
            ctx.seen = { results: [], words: ctx.query };
        }
    }
    return ctx.seen;
}
async function byWords(ctx) {
    const { results, words } = await look(ctx);
    const said = [ctx.words, words].map((query) => order(results, { query, video: ctx.video }));
    const best = (said[1][0]?.score || 0) > (said[0][0]?.score || 0) ? said[1] : said[0];
    ctx.trace?.(`YouTube, « ${words} »`, best);
    // après « pas le bon » : pas une autre copie de la chanson refusée
    const refused = ctx.songs.filter(({ key }) => ctx.refused.songs.includes(key));
    const again = (item) => refused.some((song) => isSong(item, song));
    return [...best.filter((item) => !again(item)), ...best.filter(again)];
}
const titleOf = (item) => (versions.split(item.title)[0] ? versions.core(item.title) : `${versions.core(item.title)} ${versions.owner(item.channel)}`);

async function* onYoutube(ctx) {
    if (!isKnown(ctx)) {
        const { results, exact, words } = await look(ctx);
        if (exact) ctx.songs = await catalogue.identify(words, { titles: results.filter((item) => item.words >= youtubeSearch.GOOD && !versions.isOther(item, ctx.words)).map(titleOf) });
    }
    const later = [];
    let good = 0;
    for (const song of toTry(ctx)) {
        const list = await uploads(ctx, song);
        const clean = list.filter((item) => item.clean && isSong(item, song));
        good += clean.length;
        yield* pair(clean, song);
        later.push(...pair(list.filter((item) => !clean.includes(item)), song));
    }
    // inconnue, refusée, ou seulement des lives et des remix : mes mots disent peut-être mieux
    if (!good || ctx.refused.items.length) later.push(...pair(await byWords(ctx), null));
    yield* later.sort((a, b) => b.item.score - a.item.score);
}

async function* onSoundcloud(ctx) {
    if (!isKnown(ctx)) ctx.songs = await catalogue.identify(ctx.query, { titles: await secours.titlesFor(ctx.query) });
    const later = [];
    for (const song of toTry(ctx)) {
        const list = order(await secours.list(wordsFor(song, ctx.words)), { query: ctx.words, song });
        ctx.trace?.('SoundCloud', list);
        const clean = list.filter((item) => item.clean && isSong(item, song));
        yield* pair(clean, song);
        later.push(...pair(list.filter((item) => !clean.includes(item)), song));
    }
    if (!later.length) later.push(...pair(order(await secours.list(ctx.query), { query: ctx.words }), null));
    yield* later.sort((a, b) => b.item.score - a.item.score);
}

module.exports = { identify, onYoutube, onSoundcloud };
