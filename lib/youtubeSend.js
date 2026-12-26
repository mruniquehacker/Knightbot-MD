// Envoie une chanson (.play) ou une vidéo (.video) de YouTube : le meilleur résultat tout de suite, puis « Pas le bon ? 2… 3… 4… ».
// Le numéro est lu par commands/langage.js (takeAnswer), qui appelle sendChoice.
const fs = require('fs');
const ytdlp = require('./ytdlp');
const youtubeSearch = require('./youtubeSearch');
const { pending, pack, chatOf } = require('./questions');
const repost = require('../commands/repost');

const { MAX_SEND } = youtubeSearch;
const LIST_MS = 10 * 60 * 1000; // la liste attend un numéro
const SHOWN = 4;                // le résultat envoyé et 3 autres
const PATIENCE_MS = 4 * 60 * 1000; // au-delà, plus de nouvel essai avec un autre résultat

const cleanName = (name, fallback) => String(name || fallback).replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 60) || fallback;
const urlOf = (id) => `https://www.youtube.com/watch?v=${id}`;
// « Cœur De Pirate — Tiakola », sans répéter un artiste déjà dans le titre
const labelOf = ({ title, channel }) => {
    const text = String(title).replace(/\s+/g, ' ').trim().slice(0, 90);
    return channel && !text.toLowerCase().includes(channel.toLowerCase()) ? `${text} — ${channel.slice(0, 40)}` : text;
};

const teller = (sock, chatId, message) => (text) => sock.sendMessage(chatId, { text }, { quoted: message });

async function announce(sock, chatId, message, { title, thumbnail }) {
    try {
        await sock.sendMessage(chatId, { image: { url: thumbnail }, caption: `⏳ *${title}*` }, { quoted: message });
    } catch (_error) { /* la miniature n'est pas essentielle */ }
}

// Télécharge puis envoie. Lève une DownloadError si le téléchargement échoue ; false si WhatsApp refuse le fichier.
async function deliver(sock, chatId, message, { url, title, duration }, video) {
    const media = await ytdlp.downloadMedia(url, { kind: video ? 'video' : 'audio', maxHeight: 720, ...(!duration && { maxDuration: MAX_SEND }) });
    try {
        const buffer = fs.readFileSync(media.filePath);
        await sock.sendMessage(chatId, video
            ? { video: buffer, mimetype: 'video/mp4', fileName: `${cleanName(title, 'video')}.mp4`, caption: `*${title}*` }
            : { audio: buffer, mimetype: 'audio/mpeg', fileName: `${cleanName(title, 'audio')}.mp3`, ptt: false }, { quoted: message });
        return true;
    } catch (error) {
        console.error(`Envoi ${video ? '.video' : '.play'} échoué :`, error);
        await teller(sock, chatId, message)("❌ Le fichier n'a pas pu être envoyé.");
        return false;
    } finally {
        media.cleanup();
    }
}

// Un lien : cette vidéo-là, et aucune autre
async function sendLink(sock, chatId, message, url, video) {
    const info = await ytdlp.fetchInfo(url);
    if (info.duration > MAX_SEND) throw new ytdlp.DownloadError(`*${info.title}* dure ${Math.round(info.duration / 60)} min. Le bot ne télécharge pas au-delà de 20 minutes.`);
    if (info.thumbnail) await announce(sock, chatId, message, info);
    return deliver(sock, chatId, message, { ...info, url: info.webpage_url || url }, video);
}

async function sendBest(sock, chatId, message, query, video) {
    const { results, exact } = await youtubeSearch.search(query, { music: !video });
    const from = Date.now();
    await announce(sock, chatId, message, { title: labelOf(results[0]), thumbnail: `https://i.ytimg.com/vi/${results[0].id}/hqdefault.jpg` });

    // un résultat qui ne se télécharge pas : le suivant, sans déranger. Une panne générale : inutile d'insister.
    const failed = [];
    let sent = null;
    for (const result of results.slice(0, SHOWN)) {
        try {
            if (!await deliver(sock, chatId, message, { ...result, url: urlOf(result.id) }, video)) return false;
            sent = result;
            break;
        } catch (error) {
            failed.push(result);
            if (error.general || Date.now() - from > PATIENCE_MS || failed.length === Math.min(SHOWN, results.length)) throw error;
            console.error(`YouTube : « ${result.id} » impossible à télécharger, le bot passe au résultat suivant.`);
        }
    }

    const others = results.filter((result) => result !== sent && !failed.includes(result)).slice(0, SHOWN - 1);
    const lines = [
        ...(!exact ? [`Je n'ai pas trouvé exactement « ${query} ». Le plus proche : *${labelOf(sent)}*`] : failed.length ? [`Envoyé : *${labelOf(sent)}*. Le premier résultat ne se télécharge pas.`] : []),
        ...(others.length ? [`Pas le bon ?\n${others.map((other, i) => `${i + 2}. ${labelOf(other)}`).join('\n')}\n\nRéponds avec le numéro (10 minutes).`] : [])
    ];
    if (others.length) {
        repost.clearChoice(); // le prochain numéro répond à cette liste-ci
        pending.set(chatOf(sock, message), {
            kind: 'youtube', message: pack(message), video, until: Date.now() + LIST_MS,
            choices: [sent, ...others].map(({ id, title, channel, duration }) => ({ id, title, channel, duration }))
        }, LIST_MS);
    }
    if (lines.length) await teller(sock, chatId, message)(lines.join('\n\n'));
    return true;
}

/** Une demande : un titre ou un lien. Renvoie true si le média est parti ; sinon la raison a été dite. */
async function send(sock, chatId, message, query, { video = false } = {}) {
    try {
        return await (ytdlp.looksLikeUrl(query) ? sendLink : sendBest)(sock, chatId, message, query, video);
    } catch (error) {
        if (!(error instanceof ytdlp.DownloadError)) console.error('YouTube, erreur imprévue :', error);
        await teller(sock, chatId, message)(`❌ ${error instanceof ytdlp.DownloadError ? error.message : 'Ça n’a pas marché. Le détail est dans le terminal du bot.'}`);
        return false;
    }
}

/** Le numéro choisi dans la liste. La liste reste jusqu'à la fin de ses 10 minutes : on peut en essayer un autre. */
async function sendChoice(sock, chatId, chat, waiting, message, picked) {
    pending.delete(chat); // pendant l'envoi, un second « 2 » ne le renvoie pas
    try {
        await announce(sock, chatId, message, { title: labelOf(picked), thumbnail: `https://i.ytimg.com/vi/${picked.id}/hqdefault.jpg` });
        await deliver(sock, chatId, message, { ...picked, url: urlOf(picked.id) }, waiting.video);
    } catch (error) {
        if (!(error instanceof ytdlp.DownloadError)) console.error('YouTube, erreur imprévue :', error);
        await teller(sock, chatId, message)(`❌ ${error instanceof ytdlp.DownloadError ? error.message : 'Ça n’a pas marché. Le détail est dans le terminal du bot.'}`);
    } finally {
        const left = waiting.until - Date.now();
        if (left > 0 && !pending.get(chat)) pending.set(chat, waiting, left);
    }
}

module.exports = { send, sendChoice };
