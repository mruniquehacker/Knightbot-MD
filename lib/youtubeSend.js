// Envoie une chanson (.play) ou une vidéo (.video). Un seul message : le fichier. ⏳ sur ma demande pendant la recherche.
//
// 1. Le catalogue (lib/catalogue.js) dit quelle chanson c'est : titre, artiste, durée. Inconnue : mes mots suffisent.
// 2. YouTube Music et YouTube, puis SoundCloud : chaque résultat a une note (lib/notes.js), le meilleur part (lib/trouver.js).
// 3. Le fichier téléchargé doit être complet. Sinon : le suivant.
// Une ligne n'est écrite que si rien ne part, et seulement dans ma discussion avec moi-même. « pas le bon » : lib/choix.js.
const fs = require('fs');
const ytdlp = require('./ytdlp');
const youtubeGate = require('./youtubeGate');
const youtubeSearch = require('./youtubeSearch');
const catalogue = require('./catalogue');
const versions = require('./versions');
const audioStore = require('./audioStore');
const audioFile = require('./audioFile');
const trouver = require('./trouver');
const choix = require('./choix');
const { unpack } = require('./questions');
const { hourglass } = require('./attente');

const { MAX_SEND, plain, withoutEmoji } = youtubeSearch;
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
    if (song?.durations.length && item.clean !== false) return { title: song.name, artist: song.artist, cover: song.cover || thumbnailOf(item) };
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

// Le fichier est-il complet ? Sa durée, comparée à celle annoncée
async function check(filePath, item) {
    const real = await audioFile.durationOf(filePath);
    if (!real || (item.duration && !versions.near(real, item.duration))) throw new WrongFile(`${keyOf(item)} dure ${Math.round(real)} s au lieu de ${item.duration} s`);
}

// Un son gardé, déjà vérifié et étiqueté. Ceux d'avant le 27/12/2026 ne l'étaient pas : ils sont retéléchargés.
function keptOf(key) {
    const data = audioStore.has(key) && audioStore.read(key);
    return data && audioFile.readTag(data) ? data : null;
}

// Le même son demandé deux fois en même temps : un seul téléchargement
const arriving = new Map();
function audioOf(item, song, once) {
    const key = keyOf(item);
    const kept = keptOf(key);
    if (kept) return Promise.resolve(kept);
    if (!arriving.has(key)) {
        arriving.set(key, (async () => {
            const media = await ytdlp.downloadMedia(urlOf(item), { kind: 'audio', once, ...(!item.duration && { maxDuration: MAX_SEND }) });
            try {
                await check(media.filePath, item);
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
        const media = await ytdlp.downloadMedia(urlOf(item), { kind: 'video', maxHeight: 720, once: ctx.blocks > 0, ...(!item.duration && { maxDuration: MAX_SEND }) });
        try {
            await check(media.filePath, item);
            content = { video: fs.readFileSync(media.filePath), mimetype: 'video/mp4', caption: fileName(nameOf(item, song), '').slice(0, -1) };
        } finally {
            media.cleanup();
        }
    } else {
        const data = await audioOf(item, song, ctx.blocks > 0);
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

// Essaie les résultats l'un après l'autre. Renvoie celui qui est parti, sinon null.
async function firstThatWorks(ctx, results) {
    for await (const { item, song } of results) {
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
            // YouTube bloque : 2 nouveaux essais (lib/ytdlp.js), puis le résultat suivant, une fois ; ensuite, SoundCloud
            if (error.blocked && ++ctx.blocks >= 2) return null;
            console.error(`« ${key} » écarté (${error.message}), le bot passe au suivant.`);
        }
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
        if (known?.item && keptOf(keyOf(known.item))) sent = await firstThatWorks(ctx, [known]);
        if (!sent) {
            await trouver.identify(ctx);
            sent = await youtubeGate.visit(video ? 'video' : 'son', async () => {
                ctx.from = Date.now(); // l'attente dans la file ne compte pas
                try {
                    const done = await firstThatWorks(ctx, trouver.onYoutube(ctx));
                    if (done || video) return done;
                } catch (error) {
                    if (video || error instanceof NotSent) throw error;
                    ctx.trouble = error;
                }
                try {
                    Object.assign(ctx, { tries: 0, blocks: 0 });
                    return await firstThatWorks(ctx, trouver.onSoundcloud(ctx));
                } catch (error) {
                    if (error instanceof NotSent) throw error;
                    console.error('SoundCloud ne répond pas :', error.message);
                    ctx.trouble ||= error;
                    return null;
                }
            });
            if (sent && first && !video) audioStore.remember(asked, { item: sent.item, song: sent.song });
        }
        if (sent) {
            // l'audio officiel n'est pas le bon : c'est la chanson qui est fausse. Un autre fichier : essayer d'abord le suivant.
            const official = sent.song && versions.tier(sent.item, sent.song, video) <= 1;
            choix.sent(KIND, message, sent.key, { query, asked, video, item: keyOf(sent.item), song: official ? sent.song.key : undefined });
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
    return { sock, chatId, message, query, words: catalogue.spell(query), video, refused, skip: new Set(refused.items), songs: [], tries: 0, blocks: 0, from: Date.now(), trouble: null };
};

// Un lien : cette vidéo-là, et aucune autre
async function sendLink(sock, chatId, message, url, video) {
    const id = /(?:[?&]v=|youtu\.be\/|\/(?:shorts|embed|live)\/)([\w-]{11})(?![\w-])/.exec(url)?.[1];
    const ctx = { sock, chatId, message, video };
    if (!video && id && keptOf(`youtube-${id}`)) return !!await deliver(ctx, { id, title: 'chanson' }, null);
    return youtubeGate.visit(video ? 'video' : 'son', async () => {
        const info = await ytdlp.fetchInfo(url);
        if (info.duration > MAX_SEND) throw new ytdlp.DownloadError(`« ${info.title} » dure ${Math.round(info.duration / 60)} min. Le bot ne télécharge pas au-delà d’1 h 30.`);
        // rangé sous son numéro YouTube, pour resservir ; un autre site n'en a pas
        const item = { id: id || `lien${Date.now()}`, source: id ? 'youtube' : 'lien', url: info.webpage_url || url, title: info.title, channel: info.channel || info.uploader, duration: info.duration };
        await deliver(ctx, item, null);
        return true;
    });
}

/** Une demande : un titre ou un lien. Renvoie true si le média est parti ; sinon la raison est dans ma discussion. */
function send(sock, chatId, message, query, { video = false } = {}) {
    query = withoutEmoji(query) || query;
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
