// Envoie une chanson (.play) ou une vidéo (.video). Un seul message : le fichier. ⏳ sur ma demande pendant la recherche.
//
// 1. Le catalogue (lib/catalogue.js) dit quelle chanson c'est : titre, artiste, durée.
// 2. YouTube Music puis YouTube ; SoundCloud (lib/secours.js) si YouTube refuse. Seules les bonnes versions restent
//    (lib/versions.js), de l'audio officiel aux paroles.
// 3. La durée du fichier téléchargé est vérifiée avant l'envoi. Mauvaise : le suivant.
// Une ligne n'est écrite que si rien ne part, et seulement dans ma discussion avec moi-même. « pas le bon » : lib/choix.js.
const fs = require('fs');
const ytdlp = require('./ytdlp');
const youtubeGate = require('./youtubeGate');
const youtubeSearch = require('./youtubeSearch');
const catalogue = require('./catalogue');
const versions = require('./versions');
const audioStore = require('./audioStore');
const audioFile = require('./audioFile');
const secours = require('./secours');
const choix = require('./choix');
const { unpack } = require('./questions');
const { hourglass } = require('./attente');

const { MAX_SEND, plain, recent } = youtubeSearch;
const TRIES = 4;                   // téléchargements pour une demande, au plus
const PATIENCE_MS = 4 * 60 * 1000; // au-delà, plus de nouvel essai
const KIND = 'youtube';

const cleanName = (name, fallback) => String(name || '').replace(/[\\/:*?"<>|\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || fallback;
const keyOf = ({ source = 'youtube', id }) => `${source}-${id}`;
const urlOf = ({ id, url }) => url || `https://www.youtube.com/watch?v=${id}`;
const askOf = (query, video) => `${video ? 'video' : 'son'}|${plain(query) || query}`;
const thumbnailOf = (item) => item.thumbnail || (!item.source || item.source === 'youtube' ? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg` : null);

// Titre et artiste, pour le nom du fichier : ceux du catalogue, sinon ceux de la page (« Calm Down (Remix) », si je l'ai demandé)
function nameOf(item, song) {
    if (song?.durations.length) return { title: song.name, artist: song.artist, cover: song.cover || thumbnailOf(item) };
    const [artist, title] = versions.split(item.title, !!song);
    return { title, artist: artist || String(item.channel || '').replace(/ - topic$|vevo$/i, '').trim() || undefined, cover: thumbnailOf(item) };
}
const fileName = ({ title, artist }, end) => `${cleanName(artist ? `${artist} - ${title}` : title, 'chanson')}.${end}`;

const reasonFor = (error) => {
    if (error instanceof ytdlp.DownloadError) return error.message;
    console.error('YouTube, erreur imprévue :', error);
    return 'ça n’a pas marché, le détail est dans le terminal du bot.';
};

// ---------------------------------------------------------------------------
// Télécharger, vérifier, envoyer
// ---------------------------------------------------------------------------

class WrongFile extends Error { }
class NotSent extends Error { }

// La durée du fichier, comparée à celle de la chanson (une vidéo : à celle annoncée, un clip peut être plus long)
async function check(filePath, item, song, video) {
    const wanted = !video && song?.durations.length ? song.durations : item.duration ? [item.duration] : [];
    if (!wanted.length) return;
    const real = await audioFile.durationOf(filePath);
    if (!real || !wanted.some((duration) => versions.near(real, duration))) throw new WrongFile(`${keyOf(item)} dure ${Math.round(real)} s au lieu de ${wanted.join(' ou ')} s`);
}

// Un son gardé, déjà vérifié et étiqueté. Ceux d'avant le 27/12/2026 ne l'étaient pas : ils sont retéléchargés.
function keptOf(key) {
    const data = audioStore.has(key) && audioStore.read(key);
    return data && audioFile.readTag(data) ? data : null;
}

// Le même son demandé deux fois en même temps : un seul téléchargement
const arriving = new Map();
function audioOf(item, song) {
    const key = keyOf(item);
    const kept = keptOf(key);
    if (kept) return Promise.resolve(kept);
    if (!arriving.has(key)) {
        arriving.set(key, (async () => {
            const media = await ytdlp.downloadMedia(urlOf(item), { kind: 'audio', ...(!item.duration && { maxDuration: MAX_SEND }) });
            try {
                await check(media.filePath, item, song, false);
                const data = await audioFile.tag(fs.readFileSync(media.filePath), nameOf(item, song));
                audioStore.keep(key, data);
                return data;
            } finally {
                media.cleanup();
            }
        })().finally(() => arriving.delete(key)));
    }
    return arriving.get(key);
}

// Renvoie la clé du message envoyé. Lève DownloadError, WrongFile (mauvaise durée) ou NotSent (WhatsApp refuse).
async function deliver(ctx, item, song) {
    const { sock, chatId, message, video } = ctx;
    let content;
    if (video) {
        const media = await ytdlp.downloadMedia(urlOf(item), { kind: 'video', maxHeight: 720, ...(!item.duration && { maxDuration: MAX_SEND }) });
        try {
            await check(media.filePath, item, song, true);
            content = { video: fs.readFileSync(media.filePath), mimetype: 'video/mp4', caption: fileName(nameOf(item, song), '').slice(0, -1) };
        } finally {
            media.cleanup();
        }
    } else {
        const data = await audioOf(item, song);
        const card = await audioFile.cardOf(data);
        // un audio qui se lit dans la discussion. WhatsApp n'en transmet pas le nom : il est dans la carte, et dans le fichier.
        content = {
            audio: data, mimetype: 'audio/mpeg', ptt: false, fileName: fileName(audioFile.readTag(data) || nameOf(item, song), 'mp3'),
            ...(card && { contextInfo: { externalAdReply: card } })
        };
    }
    try {
        return (await sock.sendMessage(chatId, content, { quoted: message }))?.key;
    } catch (error) {
        console.error(`Envoi ${video ? '.video' : '.play'} échoué :`, error);
        throw new NotSent();
    }
}

// Essaie les bons résultats l'un après l'autre. Renvoie celui qui est parti, sinon null.
async function firstThatWorks(ctx, items, song) {
    for (const item of items) {
        const key = keyOf(item);
        if (ctx.skip.has(key)) continue;
        if (ctx.tries >= TRIES || Date.now() - ctx.from > PATIENCE_MS) return null;
        ctx.skip.add(key);
        ctx.tries++;
        try {
            return { item, song, key: await deliver(ctx, item, song) };
        } catch (error) {
            if (error instanceof NotSent || error.general) throw error;
            if (!(error instanceof WrongFile)) ctx.trouble = error;
            console.error(`« ${key} » écarté (${error.message}), le bot passe au suivant.`);
        }
    }
    return null;
}

// ---------------------------------------------------------------------------
// Chercher
// ---------------------------------------------------------------------------

const page = (source, words) => recent(`${source}|${plain(words)}`, async () => (await ytdlp.searchPage(source, words)).list.filter((item) => !item.live && !(item.duration > MAX_SEND)));
const wordsFor = (song, query) => [song.artist, song.title, ...(song.durations.length ? [] : [query.split(/\s+/).filter((word) => versions.askedVersions(word).length).join(' ')])].filter(Boolean).join(' ');

async function youtubeUploads(ctx, song) {
    const words = wordsFor(song, ctx.words);
    const pick = (items) => versions.rank(items, song, ctx.words, { video: ctx.video });
    let items = [], trouble;
    for (const source of ctx.video ? ['youtube'] : ['music', 'youtube']) { // l'audio officiel est sur YouTube Music
        try {
            const more = await page(source, words);
            items = [...items, ...more.filter(({ id }) => !items.some((item) => item.id === id))];
        } catch (error) {
            if (error.general) throw error;
            trouble = error; // une source en panne n'empêche pas l'autre
        }
        // l'audio officiel est là : inutile de déranger YouTube une fois de plus
        const best = pick(items).filter((item) => !ctx.skip.has(keyOf(item)));
        if (best[0] && versions.tier(best[0], song, ctx.video) === 0) break;
    }
    if (!items.length && trouble) throw trouble;
    return pick(items);
}

// Absente des catalogues : seulement une vidéo qui porte mes mots, sans être une autre version, sur une chaîne vérifiée ou officielle
const trusted = (results, ctx) => results.filter((item) => item.words >= 0.8 && !versions.isOther(item, ctx.words) && !(item.points.duree < 0)
    && (item.points.chaine + item.points.officiel >= 4 || (ctx.video && item.score >= 60)));

// Les chansons à essayer, dans l'ordre. Une première demande : seulement celle dont je suis sûr, dans ses différentes durées.
// Après « pas le bon » : les autres aussi, celles refusées en dernier.
function toTry(ctx) {
    const [best] = ctx.songs;
    const sure = ctx.songs.filter((song) => song.sure && best.sure && plain(song.title) === plain(best.title) && plain(song.artist) === plain(best.artist));
    if (!ctx.refused.items.length) return sure;
    const list = [...sure, ...ctx.songs.filter((song) => !sure.includes(song))].slice(0, 5);
    const no = (song) => ctx.refused.songs.includes(song.key);
    return [...list.filter((song) => !no(song)), ...list.filter(no)];
}

async function viaYoutube(ctx) {
    let results = null;
    const look = async () => { results ||= await youtubeSearch.search(ctx.query, { music: !ctx.video }).catch((error) => { if (error.general) throw error; ctx.trouble = error.refused ? error : ctx.trouble; return { results: [] }; }); return results; };
    if (!ctx.songs.some(({ sure }) => sure)) {
        const { results: list, exact } = await look();
        if (exact) ctx.songs = await catalogue.identify(ctx.query, { titles: list.filter((item) => item.words >= youtubeSearch.GOOD && !versions.isOther(item, ctx.words)).map(titleOf) });
    }
    for (const song of toTry(ctx)) {
        const sent = await firstThatWorks(ctx, await youtubeUploads(ctx, song), song);
        if (sent) return sent;
    }
    // une vidéo n'est pas toujours une chanson
    if (toTry(ctx).length && !ctx.video && !ctx.refused.items.length) return null;
    return firstThatWorks(ctx, trusted((await look()).results, ctx), null);
}
const titleOf = (item) => (versions.split(item.title)[0] ? versions.core(item.title) : `${versions.core(item.title)} ${String(item.channel || '').replace(/ - topic$|vevo$/i, '')}`);

async function viaSoundcloud(ctx) {
    if (!ctx.songs.some(({ sure }) => sure)) ctx.songs = await catalogue.identify(ctx.query, { titles: await secours.titlesFor(ctx.query) });
    for (const song of toTry(ctx)) {
        const items = versions.rank(await secours.list(wordsFor(song, ctx.words)), song, ctx.words);
        const sent = await firstThatWorks(ctx, items, song);
        if (sent) return sent;
    }
    return null;
}

// ---------------------------------------------------------------------------
// La demande
// ---------------------------------------------------------------------------

// 'sent', 'none' (vraiment aucun bon résultat) ou 'failed' (panne). Rien de parti : une ligne le dit, dans ma discussion.
async function sendBest(ctx) {
    const { sock, message, query, video } = ctx;
    const asked = askOf(query, video);
    const first = !ctx.refused.items.length;
    try {
        // déjà demandée : le son est là, sans rien redemander à personne
        const known = first && !video && audioStore.recall(asked);
        let sent = null;
        if (known?.item && keptOf(keyOf(known.item))) sent = await firstThatWorks(ctx, [known.item], known.song);
        if (!sent) {
            ctx.songs = await catalogue.identify(query);
            let closed = null;
            try {
                sent = await youtubeGate.visit(() => viaYoutube(ctx));
            } catch (error) {
                if (video || error instanceof NotSent) throw error;
                closed = error;
            }
            if (!sent && !video) {
                try {
                    sent = await viaSoundcloud(ctx);
                } catch (error) {
                    console.error('SoundCloud ne répond pas :', error.message);
                    ctx.trouble = closed || ctx.trouble;
                }
                if (closed && !sent) ctx.trouble = closed;
            }
            if (sent && first && !video) audioStore.remember(asked, { item: sent.item, song: sent.song });
        }
        if (sent) {
            // l'audio officiel n'est pas le bon : c'est la chanson qui est fausse. Un autre fichier : essayer d'abord le suivant.
            const official = sent.song && versions.tier(sent.item, sent.song, video) <= 1;
            choix.sent(KIND, message, sent.key, { query, asked, video, item: keyOf(sent.item), song: official ? sent.song.key : undefined });
            return 'sent';
        }
        await choix.notFound(sock, query, ctx.trouble ? reasonFor(ctx.trouble) : '');
        return ctx.trouble?.general ? 'failed' : 'none';
    } catch (error) {
        if (error instanceof NotSent) await choix.tellMe(sock, `❌ « ${query} » : WhatsApp a refusé le fichier.`);
        else await choix.notFound(sock, query, reasonFor(error));
        return 'failed';
    }
}

const context = (sock, chatId, message, query, video) => {
    const refused = choix.refused(KIND, askOf(query, video));
    return { sock, chatId, message, query, words: catalogue.spell(query), video, refused, skip: new Set(refused.items), songs: [], tries: 0, from: Date.now(), trouble: null };
};

// Un lien : cette vidéo-là, et aucune autre
async function sendLink(sock, chatId, message, url, video) {
    const id = /(?:[?&]v=|youtu\.be\/|\/(?:shorts|embed|live)\/)([\w-]{11})(?![\w-])/.exec(url)?.[1];
    const ctx = { sock, chatId, message, video };
    if (!video && id && keptOf(`youtube-${id}`)) return !!await deliver(ctx, { id, title: 'chanson' }, null);
    return youtubeGate.visit(async () => {
        const info = await ytdlp.fetchInfo(url);
        if (info.duration > MAX_SEND) throw new ytdlp.DownloadError(`« ${info.title} » dure ${Math.round(info.duration / 60)} min. Le bot ne télécharge pas au-delà de 20 minutes.`);
        // rangé sous son numéro YouTube, pour resservir ; un autre site n'en a pas
        const item = { id: id || `lien${Date.now()}`, source: id ? 'youtube' : 'lien', url: info.webpage_url || url, title: info.title, channel: info.channel || info.uploader, duration: info.duration };
        await deliver(ctx, item, null);
        return true;
    });
}

/** Une demande : un titre ou un lien. Renvoie true si le média est parti ; sinon la raison est dans ma discussion. */
function send(sock, chatId, message, query, { video = false } = {}) {
    return hourglass(sock, message, async () => {
        if (!ytdlp.looksLikeUrl(query)) return await sendBest(context(sock, chatId, message, query, video)) === 'sent';
        try {
            return await sendLink(sock, chatId, message, query, video);
        } catch (error) {
            const why = error instanceof NotSent ? 'WhatsApp a refusé le fichier.' : error instanceof WrongFile ? 'Le fichier reçu n’est pas complet. Réessaie dans quelques minutes.' : reasonFor(error);
            await choix.tellMe(sock, `❌ ${why}`);
            return false;
        }
    });
}

// « pas le bon » : le suivant, en réponse à ma demande du début
choix.register(KIND, (sock, message, wrong) => hourglass(sock, message, () =>
    sendBest(context(sock, wrong.key.remoteJid, unpack(wrong.message), wrong.query, wrong.video))));

module.exports = { send };
