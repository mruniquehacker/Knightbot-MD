// Envoie une chanson (.play) ou une vidéo (.video). Un seul message : le fichier. ⏳ sur ma demande pendant la recherche.
//
// 1. Le catalogue (lib/catalogue.js) dit quelle chanson c'est : titre, artiste, durée. Inconnue : mes mots suffisent.
// 2. YouTube Music et YouTube, puis SoundCloud : chaque résultat a une note (lib/notes.js), le meilleur part (lib/trouver.js).
// 3. Le fichier téléchargé doit être complet. Sinon : le suivant.
// Une ligne n'est écrite que si rien ne part, et seulement dans ma discussion avec moi-même. « pas le bon » : lib/choix.js.
const path = require('path');
const crypto = require('crypto');
const ytdlp = require('./ytdlp');
const youtubeGate = require('./youtubeGate');
const youtubeSearch = require('./youtubeSearch');
const catalogue = require('./catalogue');
const versions = require('./versions');
const mediaStore = require('./mediaStore');
const audioFile = require('./audioFile');
const trouver = require('./trouver');
const choix = require('./choix');
const account = require('./account');
const savedState = require('./savedState');
const { pack, unpack } = require('./questions');
const { hourglass, react } = require('./attente');
const startChrono = require('./chrono');

const { MAX_SEND, plain, withoutEmoji } = youtubeSearch;
const TRIES = 4;                   // téléchargements pour une demande, au plus
const PATIENCE_MS = 4 * 60 * 1000; // au-delà, plus de nouvel essai
const RESUME_MS = 15 * 60 * 1000;  // après un arrêt plus long, une chanson n'est plus attendue
const KIND = 'youtube';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cleanName = (name, fallback) => String(name || '').replace(/[\\/:*?"<>|\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || fallback;
const keyOf = ({ source = 'youtube', id }) => `${source}-${id}`;
const urlOf = ({ id, url }) => url || `https://www.youtube.com/watch?v=${id}`;
const askOf = (query, video) => `${video ? 'video' : 'son'}|${plain(query) || query}`;
const thumbnailOf = (item) => item.thumbnail || (!item.source || item.source === 'youtube' ? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg` : null);

// Titre et artiste, pour le nom du fichier : ceux du catalogue, sinon ceux de la page (« Calm Down (Remix) », si je l'ai demandé)
function nameOf(item, song) {
    if (song?.durations.length && item.clean !== false) return { title: song.name, artist: song.artist, cover: song.cover || thumbnailOf(item) };
    const [artist, title] = versions.split(item.title, !!song);
    // la chaîne n'est l'artiste que si ma demande, le titre ou YouTube le disent (« Entends Mon Coeur » publie Alain Moloto)
    const channel = !item.points || item.points.chaine > 0 || item.song || / - topic$|vevo$/i.test(item.channel || '') || song;
    return { title, artist: artist || (channel && String(item.channel || '').replace(/ - topic$|vevo$/i, '').trim()) || undefined, cover: thumbnailOf(item) };
}
const fileName = ({ title, artist }, end) => `${cleanName(artist ? `${artist} - ${title}` : title, 'chanson')}.${end}`;

const reasonFor = (error) => {
    if (error instanceof ytdlp.DownloadError) return error.message;
    console.error('YouTube, erreur imprévue :', error);
    return 'ça n’a pas marché, le détail est dans le terminal du bot.';
};

// ---------------------------------------------------------------------------
// Télécharger, vérifier, garder
// ---------------------------------------------------------------------------

class WrongFile extends Error { }
class NotSent extends Error { }

const kindOf = (video) => (video ? 'video' : 'son');

// Le même média demandé deux fois en même temps : un seul téléchargement, dans ce processus et dans les autres
const arriving = new Map();
function mediaOf(item, song, { video, once, chrono }) {
    const kind = kindOf(video), key = keyOf(item), name = `${kind}|${key}`;
    const kept = mediaStore.find(key, kind);
    if (kept) return kept;
    if (!arriving.has(name)) arriving.set(name, download(item, song, { kind, key, once, chrono }).finally(() => arriving.delete(name)));
    return arriving.get(name);
}

async function download(item, song, { kind, key, once, chrono }) {
    let release;
    while (!(release = mediaStore.claim(key, kind))) {
        await sleep(300);
        const kept = mediaStore.find(key, kind); // un autre processus vient de le finir
        if (kept) return kept;
    }
    let media = null;
    try {
        const { cover, ...name } = nameOf(item, song);
        const picture = kind === 'son' ? audioFile.fetchCover(cover) : null; // pendant le téléchargement
        media = await chrono.time('téléchargement', () => ytdlp.downloadMedia(urlOf(item), {
            kind: kind === 'son' ? 'audio' : 'video', maxHeight: 720, maxSizeMb: audioFile.maxMb(), duration: item.duration, once,
            timeout: Math.max(3 * 60000, (item.duration || 0) * 150), // une longue vidéo a plus de temps
            ...(!item.duration && { maxDuration: MAX_SEND })
        }));
        return await chrono.time('préparation', async () => {
            const facts = await audioFile.probe(media.filePath);
            // Le fichier est-il complet ? Sa durée, comparée à celle annoncée
            if (!facts.seconds || (item.duration && Math.abs(facts.seconds - item.duration) > Math.max(versions.TOLERANCE, item.duration / 50))) throw new WrongFile(`${key} dure ${Math.round(facts.seconds)} s au lieu de ${item.duration} s`);
            if (!item.duration && facts.seconds < 60 && song?.durations.length && Math.min(...song.durations) > 90) throw new WrongFile(`${key} n'est qu'un extrait de ${Math.round(facts.seconds)} s`);
            const dir = path.dirname(media.filePath);
            const ready = kind === 'son' ? await audioFile.song(media.filePath, dir, { ...name, cover: picture }, facts) : await audioFile.video(media.filePath, dir, name, facts);
            return mediaStore.keep(key, kind, ready);
        });
    } finally {
        media?.cleanup();
        release();
    }
}

// Essaie les résultats l'un après l'autre. Renvoie le premier qui a pu être téléchargé, sinon null.
async function firstThatWorks(ctx, results) {
    for await (const { item, song } of results) {
        const key = keyOf(item);
        if (ctx.skip.has(key)) continue;
        if (ctx.tries >= TRIES || Date.now() - ctx.from > PATIENCE_MS) return null;
        ctx.skip.add(key);
        ctx.tries++;
        try {
            return { item, song, media: await mediaOf(item, song, { video: ctx.video, once: ctx.blocks > 0, chrono: ctx.chrono }) };
        } catch (error) {
            if (error.general) throw error;
            console.error(`« ${key} » écarté (${error.message}), le bot passe au suivant.`);
            if (error instanceof WrongFile) continue;
            ctx.trouble = error;
            // YouTube bloque : 2 nouveaux essais (lib/ytdlp.js), puis le résultat suivant, une fois ; ensuite, SoundCloud
            if (error.blocked && ++ctx.blocks >= 2) return null;
        }
    }
    return null;
}

// Un audio normal, ou une vidéo. Rien d'autre sur le message : avec une petite carte (titre, pochette), WhatsApp ne le livrait pas aux autres.
// Le titre, l'artiste et la pochette sont dans le fichier.
function contentOf(media, video) {
    const { file, mimetype, seconds } = media;
    return video ? { video: { url: file }, mimetype, caption: fileName(media, '').slice(0, -1) }
        : { audio: { url: file }, mimetype, ptt: false, ...(seconds && { seconds }), fileName: fileName(media, path.extname(file).slice(1)) };
}

async function deliver(ctx, media) {
    const { sock, chatId, message, video, chrono } = ctx;
    const content = contentOf(media, video);
    try {
        const sent = await chrono.time('envoi', () => sock.sendMessage(chatId, content, { quoted: message }));
        mediaStore.used(media);
        console.log(`${video ? 'Vidéo' : 'Chanson'} : ${chrono.line()}`);
        return sent?.key;
    } catch (error) {
        console.error(`Envoi ${video ? '.video' : '.play'} échoué :`, error);
        throw new NotSent();
    }
}

// ---------------------------------------------------------------------------
// La demande
// ---------------------------------------------------------------------------

// Déjà demandée : le fichier est là, sans rien redemander à personne
function known(asked, video) {
    const before = mediaStore.recall(asked);
    const media = before?.item && mediaStore.find(keyOf(before.item), kindOf(video));
    return media ? { ...before, media } : null;
}

// Dans la file, son tour venu : YouTube, puis SoundCloud pour une chanson
async function fetchBest(ctx) {
    ctx.from = Date.now(); // l'attente ne compte pas
    try {
        const got = await firstThatWorks(ctx, trouver.onYoutube(ctx));
        if (got || ctx.video) return got;
    } catch (error) {
        if (ctx.video) throw error;
        ctx.trouble = error;
    }
    try {
        Object.assign(ctx, { tries: 0, blocks: 0 });
        return await firstThatWorks(ctx, trouver.onSoundcloud(ctx));
    } catch (error) {
        console.error('SoundCloud ne répond pas :', error.message);
        ctx.trouble ||= error;
        return null;
    }
}

const asking = new Map(); // la même demande en même temps : une seule recherche
async function get(ctx, asked) {
    const { video, chrono } = ctx;
    if (ctx.refused.items.length) return youtubeGate.visit(kindOf(video), async () => { await trouver.identify(ctx); return fetchBest(ctx); });
    const ready = known(asked, video);
    if (ready) return ready;
    const waiting = performance.now();
    const identified = chrono.time('catalogue', () => trouver.identify(ctx)); // en attendant son tour
    identified.catch(() => { });
    return youtubeGate.visit(kindOf(video), async () => {
        chrono.add('file', performance.now() - waiting);
        const meanwhile = known(asked, video);
        if (meanwhile) return meanwhile;
        if (!asking.has(asked)) {
            asking.set(asked, (async () => {
                await identified;
                const from = performance.now(), before = (chrono.steps['téléchargement'] || 0) + (chrono.steps['préparation'] || 0);
                const got = await fetchBest(ctx);
                chrono.add('recherche', performance.now() - from - ((chrono.steps['téléchargement'] || 0) + (chrono.steps['préparation'] || 0) - before));
                if (got) mediaStore.remember(asked, { item: got.item, song: got.song });
                return { got, trouble: ctx.trouble };
            })().finally(() => asking.delete(asked)));
        }
        const { got, trouble } = await asking.get(asked);
        ctx.trouble = trouble;
        return got;
    }, { ready: () => !!known(asked, video) });
}

// 'sent', 'none' (vraiment aucun bon résultat) ou 'failed' (panne). Rien de parti : une ligne le dit, dans ma discussion.
async function sendBest(ctx) {
    const { sock, message, query, video } = ctx;
    const asked = askOf(query, video);
    try {
        const got = await get(ctx, asked);
        if (got) {
            const key = await deliver(ctx, got.media);
            // l'audio officiel n'est pas le bon : c'est la chanson qui est fausse. Un autre fichier : essayer d'abord le suivant.
            const official = got.song && versions.tier(got.item, got.song, video) <= 1;
            choix.sent(KIND, message, key, { query, asked, video, item: keyOf(got.item), song: official ? got.song.key : undefined });
            return 'sent';
        }
        await choix.notFound(sock, query, ctx.trouble ? reasonFor(ctx.trouble) : '');
        return ctx.trouble?.general || ctx.trouble?.blocked ? 'failed' : 'none';
    } catch (error) {
        if (error instanceof NotSent) await choix.tellMe(sock, `❌ « ${query} » : WhatsApp a refusé le fichier.`);
        else await choix.notFound(sock, query, reasonFor(error));
        return 'failed';
    }
}

const context = (sock, chatId, message, query, video) => {
    const refused = choix.refused(KIND, askOf(query, video));
    return { sock, chatId, message, query, words: catalogue.spell(query), video, refused, skip: new Set(refused.items), songs: [], tries: 0, blocks: 0, from: Date.now(), trouble: null, chrono: startChrono() };
};

// Un lien : cette vidéo-là, et aucune autre
async function sendLink(sock, chatId, message, url, video) {
    const id = /(?:[?&]v=|youtu\.be\/|\/(?:shorts|embed|live)\/)([\w-]{11})(?![\w-])/.exec(url)?.[1];
    const ctx = { sock, chatId, message, video, chrono: startChrono() };
    const key = id || crypto.createHash('sha256').update(url).digest('hex').slice(0, 32), source = id ? 'youtube' : 'lien';
    const media = mediaStore.find(keyOf({ source, id: key }), kindOf(video)) || await youtubeGate.visit(kindOf(video), async () => {
        const info = await ctx.chrono.time('recherche', () => ytdlp.fetchInfo(url));
        if (info.duration > MAX_SEND) throw new ytdlp.DownloadError(`« ${info.title} » dure ${Math.round(info.duration / 60)} min. Le bot ne télécharge pas au-delà d’1 h 30.`);
        const item = { id: key, source, url: info.webpage_url || url, title: info.title, channel: info.channel || info.uploader, duration: info.duration, thumbnail: info.thumbnail };
        return mediaOf(item, null, { video, chrono: ctx.chrono });
    });
    await deliver(ctx, media);
    return true;
}

async function answer(sock, chatId, message, query, video) {
    if (!ytdlp.looksLikeUrl(query)) return await sendBest(context(sock, chatId, message, query, video)) === 'sent';
    try {
        return await sendLink(sock, chatId, message, query, video);
    } catch (error) {
        const why = error instanceof NotSent ? 'WhatsApp a refusé le fichier.' : error instanceof WrongFile ? 'Le fichier reçu n’est pas complet. Réessaie dans quelques minutes.' : reasonFor(error);
        await choix.tellMe(sock, `❌ ${why}`);
        return false;
    }
}

// Les demandes qui attendent leur tour, sur disque : un redémarrage ne les perd pas
const waiting = savedState('demandes.json', { maxAge: 24 * 3600 * 1000 });
const resumed = account.local(() => ({ done: false }));

/** Une demande : un titre ou un lien. Renvoie true si le média est parti ; sinon la raison est dans ma discussion. */
async function send(sock, chatId, message, query, { video = false } = {}) {
    query = withoutEmoji(query);
    if (!query) {
        await choix.tellMe(sock, `Écris un titre ou un lien YouTube. Exemple : ${video ? '.video' : '.play'} Tiakola, Cœur de pirate`);
        return false;
    }
    const { id } = message.key;
    waiting.set(id, { chatId, message: pack(message), query, video, at: Date.now() });
    try {
        return await hourglass(sock, message, () => answer(sock, chatId, message, query, video));
    } finally {
        waiting.delete(id);
    }
}

// À la première connexion : les demandes que l'arrêt a coupées repartent. Trop vieilles, elles surprendraient : ⏳ est enlevé, et c'est dit.
async function resume(sock) {
    if (resumed().done) return;
    resumed().done = true;
    await Promise.all(waiting.values().map(async ({ chatId, message: packed, query, video, at }) => {
        const message = unpack(packed);
        if (Date.now() - at < RESUME_MS) return send(sock, chatId, message, query, { video });
        waiting.delete(message.key.id);
        await react(sock, message, '');
        return choix.notFound(sock, query, 'le bot a été arrêté pendant la recherche. Redemande-la si tu la veux encore.');
    }));
}

// « pas le bon » : le suivant, en réponse à ma demande du début
choix.register(KIND, (sock, message, wrong) => hourglass(sock, message, () =>
    sendBest(context(sock, wrong.key.remoteJid, unpack(wrong.message), wrong.query, wrong.video))));

module.exports = { send, resume, contentOf };
