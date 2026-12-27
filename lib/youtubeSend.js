// Envoie une chanson (.play) ou une vidéo (.video) : le meilleur résultat tout de suite, puis « Pas le bon ? 2… 3… 4… ».
// Le numéro est lu par commands/langage.js (takeAnswer), qui appelle sendChoice.
//
// Une chanson : d'abord les sons déjà gardés (lib/audioStore.js), puis YouTube, puis SoundCloud si YouTube refuse (lib/secours.js).
const fs = require('fs');
const ytdlp = require('./ytdlp');
const youtubeGate = require('./youtubeGate');
const youtubeSearch = require('./youtubeSearch');
const audioStore = require('./audioStore');
const secours = require('./secours');
const { pending, pack, chatOf } = require('./questions');
const repost = require('../commands/repost');

const { MAX_SEND, plain } = youtubeSearch;
const LIST_MS = 10 * 60 * 1000; // la liste attend un numéro
const SHOWN = 4;                // le résultat envoyé et 3 autres
const PATIENCE_MS = 4 * 60 * 1000; // au-delà, plus de nouvel essai avec un autre résultat
const ELSEWHERE = 'YouTube est indisponible pour le moment, je cherche ailleurs.';
const REFUSED = 'YouTube refuse cette chanson, je cherche ailleurs.'; // elle seule : le reste de YouTube marche

const cleanName = (name, fallback) => String(name || fallback).replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 60) || fallback;
// « Cœur De Pirate — Tiakola », sans répéter un artiste déjà dans le titre
const labelOf = ({ title, channel }) => {
    const text = String(title).replace(/\s+/g, ' ').trim().slice(0, 90);
    return channel && !text.toLowerCase().includes(channel.toLowerCase()) ? `${text} — ${channel.slice(0, 40)}` : text;
};
const minutes = (seconds) => (seconds ? ` (${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')})` : '');
const keyOf = ({ source = 'youtube', id }) => `${source}-${id}`;
const urlOf = ({ id, url }) => url || `https://www.youtube.com/watch?v=${id}`;
const slim = ({ id, source, url, title, channel, duration, thumbnail }) => ({ id, source, url, title, channel, duration, thumbnail });

const teller = (sock, chatId, message) => (text) => sock.sendMessage(chatId, { text }, { quoted: message });
const reasonFor = (error) => {
    if (error instanceof ytdlp.DownloadError) return error.message;
    console.error('YouTube, erreur imprévue :', error);
    return 'Ça n’a pas marché. Le détail est dans le terminal du bot.';
};

async function announce(sock, chatId, message, item) {
    const thumbnail = item.thumbnail || (item.source !== 'soundcloud' && item.id && `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`);
    const caption = `⏳ *${labelOf(item)}*`;
    try {
        await sock.sendMessage(chatId, thumbnail ? { image: { url: thumbnail }, caption } : { text: caption }, { quoted: message });
    } catch (_error) { /* la miniature n'est pas essentielle */ }
}

// Le même son demandé deux fois en même temps : un seul téléchargement
const arriving = new Map();
function audioOf(item) {
    const key = keyOf(item);
    const kept = audioStore.read(key);
    if (kept) return Promise.resolve(kept);
    if (!arriving.has(key)) {
        arriving.set(key, (async () => {
            const media = await ytdlp.downloadMedia(urlOf(item), { kind: 'audio', ...(!item.duration && { maxDuration: MAX_SEND }) });
            try {
                const data = fs.readFileSync(media.filePath);
                audioStore.keep(key, data);
                return data;
            } finally {
                media.cleanup();
            }
        })().finally(() => arriving.delete(key)));
    }
    return arriving.get(key);
}

// Télécharge puis envoie. Lève une DownloadError si le téléchargement échoue ; false si WhatsApp refuse le fichier.
async function deliver(sock, chatId, message, item, video) {
    let media, data;
    if (!video) data = await audioOf(item);
    else media = await ytdlp.downloadMedia(urlOf(item), { kind: 'video', maxHeight: 720, ...(!item.duration && { maxDuration: MAX_SEND }) });
    try {
        await sock.sendMessage(chatId, video
            ? { video: fs.readFileSync(media.filePath), mimetype: 'video/mp4', fileName: `${cleanName(item.title, 'video')}.mp4`, caption: `*${item.title}*` }
            : { audio: data, mimetype: 'audio/mpeg', fileName: `${cleanName(item.title, 'audio')}.mp3`, ptt: false }, { quoted: message });
        return true;
    } catch (error) {
        console.error(`Envoi ${video ? '.video' : '.play'} échoué :`, error);
        await teller(sock, chatId, message)("❌ Le fichier n'a pas pu être envoyé.");
        return false;
    } finally {
        media?.cleanup();
    }
}

// Essaie les résultats l'un après l'autre : { sent, failed }. sent: null, WhatsApp a refusé le fichier (déjà dit).
// Aucun ne se télécharge : l'erreur du dernier. Une panne générale : inutile d'insister.
async function firstThatWorks(sock, chatId, message, items, video) {
    const from = Date.now(), failed = [];
    for (const item of items.slice(0, SHOWN)) {
        try {
            return { sent: await deliver(sock, chatId, message, item, video) ? item : null, failed };
        } catch (error) {
            failed.push(item);
            if (error.general || Date.now() - from > PATIENCE_MS || failed.length === Math.min(SHOWN, items.length)) throw error;
            console.error(`« ${keyOf(item)} » impossible à télécharger, le bot passe au résultat suivant.`);
        }
    }
}

// La liste « Pas le bon ? ». offered : rien n'est parti, la liste commence à 1.
async function showList(sock, chatId, message, choices, { video, intro = [], offered = false }) {
    const from = offered ? 0 : 1;
    const lines = choices.slice(from).map((choice, i) => `${i + from + 1}. ${labelOf(choice)}${offered ? minutes(choice.duration) : ''}`);
    if (lines.length) {
        repost.clearChoice(); // le prochain numéro répond à cette liste-ci
        pending.set(chatOf(sock, message), {
            kind: 'youtube', message: pack(message), video, offered, until: Date.now() + LIST_MS, choices: choices.map(slim)
        }, LIST_MS);
    }
    const text = [...intro, ...(lines.length ? [`${offered ? '' : 'Pas le bon ?\n'}${lines.join('\n')}\n\nRéponds avec le numéro (10 minutes).`] : [])].join('\n\n');
    if (text) await teller(sock, chatId, message)(text);
}

// Un lien : cette vidéo-là, et aucune autre
async function sendLink(sock, chatId, message, url, video) {
    const id = /(?:[?&]v=|youtu\.be\/|\/(?:shorts|embed|live)\/)([\w-]{11})(?![\w-])/.exec(url)?.[1];
    if (!video && id && audioStore.has(`youtube-${id}`)) return deliver(sock, chatId, message, { id, title: 'audio' }, false);
    return youtubeGate.visit(async () => {
        const info = await ytdlp.fetchInfo(url);
        if (info.duration > MAX_SEND) throw new ytdlp.DownloadError(`*${info.title}* dure ${Math.round(info.duration / 60)} min. Le bot ne télécharge pas au-delà de 20 minutes.`);
        await announce(sock, chatId, message, { title: info.title, thumbnail: info.thumbnail });
        // rangé sous son numéro YouTube, pour resservir ; un autre site n'en a pas
        const item = { id: id || `lien${Date.now()}`, source: id ? 'youtube' : 'lien', url: info.webpage_url || url, title: info.title, duration: info.duration };
        return deliver(sock, chatId, message, item, video);
    });
}

async function fromYoutube(sock, chatId, message, query, video) {
    const { results, exact } = await youtubeSearch.search(query, { music: !video });
    try {
        await announce(sock, chatId, message, results[0]);
        return { ...await firstThatWorks(sock, chatId, message, results, video), results, exact };
    } catch (error) {
        // tous refusés, ou YouTube fermé : le secours sait au moins quelle chanson chercher
        throw Object.assign(error, { known: exact ? results[0] : undefined, refused: !error.general || error.blocked });
    }
}

// La même chanson sur SoundCloud. Envoyée seulement si c'est bien elle ; sinon proposée. null : rien d'envoyé, c'est dit.
// why : pourquoi YouTube a refusé
async function fromElsewhere(sock, chatId, message, query, known, why) {
    const tell = teller(sock, chatId, message);
    await tell(why.blocked ? ELSEWHERE : REFUSED);
    let verified, others;
    try {
        ({ verified, others } = await secours.find(query, { known }));
    } catch (error) {
        console.error('Secours impossible :', error.message);
        await tell(`❌ ${why.message}\nSoundCloud ne répond pas non plus.`);
        return null;
    }
    let failed = [];
    if (verified.length) {
        try {
            const { sent, failed: missed } = await firstThatWorks(sock, chatId, message, verified, false);
            return sent && { sent, failed: missed, results: [...verified, ...others], exact: true };
        } catch (error) {
            console.error('Son du secours impossible :', error.message);
            failed = verified.slice(0, SHOWN);
        }
    }
    const near = others.filter((item) => !failed.includes(item)).slice(0, SHOWN - 1);
    if (!near.length) await tell(`❌ ${why.message}\nJe n'ai pas trouvé cette chanson ailleurs.`);
    else await showList(sock, chatId, message, near, { video: false, offered: true, intro: ['Je n\'ai pas trouvé la version originale ailleurs. Ce qui s\'en rapproche (remix, live, autre durée) :'] });
    return null;
}

async function sendBest(sock, chatId, message, query, video) {
    const words = plain(query) || query;
    // déjà demandée : le son et sa liste sont là, sans rien redemander à personne
    const known = !video && audioStore.recall(words);
    if (known && audioStore.has(keyOf(known.choices[0]))) {
        if (!await deliver(sock, chatId, message, known.choices[0], false)) return false;
        await showList(sock, chatId, message, known.choices, { video });
        return true;
    }

    let answer;
    try {
        answer = await youtubeGate.visit(() => fromYoutube(sock, chatId, message, query, video));
    } catch (error) {
        if (video || !(error.blocked || error.refused)) throw error;
        answer = await fromElsewhere(sock, chatId, message, query, error.known, error);
    }
    if (!answer?.sent) return false;

    const { sent, failed, results, exact } = answer;
    const choices = [sent, ...results.filter((result) => result !== sent && !failed.includes(result)).slice(0, SHOWN - 1)].map(slim);
    const intro = !exact ? [`Je n'ai pas trouvé exactement « ${query} ». Le plus proche : *${labelOf(sent)}*`]
        : failed.length ? [`Envoyé : *${labelOf(sent)}*. Le premier résultat ne se télécharge pas.`] : sent.source === 'soundcloud' ? [`Trouvé sur SoundCloud : *${labelOf(sent)}*`] : [];
    if (!video && exact) audioStore.remember(words, { choices });
    await showList(sock, chatId, message, choices, { video, intro });
    return true;
}

/** Une demande : un titre ou un lien. Renvoie true si le média est parti ; sinon la raison a été dite. */
async function send(sock, chatId, message, query, { video = false } = {}) {
    try {
        return await (ytdlp.looksLikeUrl(query) ? sendLink : sendBest)(sock, chatId, message, query, video);
    } catch (error) {
        await teller(sock, chatId, message)(`❌ ${reasonFor(error)}${error.blocked && video ? ' Le secours ne marche que pour la musique (.play).' : ''}`);
        return false;
    }
}

/** Le numéro choisi dans la liste. La liste reste jusqu'à la fin de ses 10 minutes : on peut en essayer un autre. */
async function sendChoice(sock, chatId, chat, waiting, message, picked) {
    pending.delete(chat); // pendant l'envoi, un second « 2 » ne le renvoie pas
    const { video } = waiting;
    try {
        const ready = !video && audioStore.has(keyOf(picked));
        const get = async () => {
            if (!ready) await announce(sock, chatId, message, picked);
            return deliver(sock, chatId, message, picked, video);
        };
        await (ready || picked.source === 'soundcloud' ? get() : youtubeGate.visit(get));
    } catch (error) {
        if (error.blocked && !video) {
            const answer = await fromElsewhere(sock, chatId, message, `${picked.title} ${picked.channel || ''}`.trim(), picked, error).catch((other) => teller(sock, chatId, message)(`❌ ${reasonFor(other)}`));
            if (answer?.sent) await teller(sock, chatId, message)(`Trouvé sur SoundCloud : *${labelOf(answer.sent)}*`);
        } else await teller(sock, chatId, message)(`❌ ${reasonFor(error)}`);
    } finally {
        const left = waiting.until - Date.now();
        if (left > 0 && !pending.get(chat)) pending.set(chat, waiting, left);
    }
}

module.exports = { send, sendChoice };
