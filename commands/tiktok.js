// .tiktok / .tt <lien> : télécharge une vidéo TikTok. Remplace Siputzx/ttdl (scraping cassé) par yt-dlp.
// TikTok ne propose pas de recherche globale fiable sans compte, mais yt-dlp sait lister les vidéos
// d'une chaîne précise : .tiktok chaîne <nom> <mots-clés> (ou .tiktok @<nom> <mots-clés>) cherche
// parmi les vidéos récentes de cette chaîne celle qui correspond le mieux aux mots-clés.
const fs = require('fs');
const { fetchInfo, downloadMedia, listChannelVideos, bestKeywordMatch } = require('../lib/ytdlp');

const MAX_DURATION_SEC = 10 * 60;
const CHANNEL_WORD = /^(cha[iî]ne|compte|profil|channel)$/i;

const TIKTOK_PATTERN = /https?:\/\/(?:www\.|vm\.|vt\.|m\.)?tiktok\.com\/\S+/i;

function commandArgs(message) {
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    return text.split(/\s+/).slice(1).join(' ').trim();
}

function extractLink(message) {
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    const match = text.match(TIKTOK_PATTERN);
    return match ? match[0] : '';
}

// Reconnaît ".tiktok chaîne <nom> <mots...>", ".tiktok compte <nom> <mots...>", ".tiktok @<nom> <mots...>",
// et, à défaut, ".tiktok <nom> <mots...>" tout court (le 1er mot = la chaîne) — TikTok n'ayant pas
// de recherche globale, le premier mot est de toute façon traité comme une chaîne dans tous les cas.
// Retourne null seulement s'il n'y a pas assez de mots pour désigner une chaîne.
function parseChannelSearch(text) {
    const tokens = text.split(/\s+/).filter(Boolean);
    const used = new Set();
    let handle = null;

    const atIndex = tokens.findIndex((t) => t.startsWith('@') && t.length > 1);
    if (atIndex >= 0) {
        handle = tokens[atIndex];
        used.add(atIndex);
    } else {
        const wordIndex = tokens.findIndex((t) => CHANNEL_WORD.test(t));
        if (wordIndex >= 0 && tokens[wordIndex + 1]) {
            handle = tokens[wordIndex + 1];
            used.add(wordIndex);
            used.add(wordIndex + 1);
        } else if (tokens.length >= 1) {
            // Pas de marqueur explicite : on prend le premier mot comme nom de chaîne.
            handle = tokens[0];
            used.add(0);
        }
    }
    if (!handle) return null;

    const cleanHandle = handle.replace(/^@/, '').replace(/[^\w.]/g, '');
    if (!cleanHandle) return null;
    const keywords = tokens.filter((_, i) => !used.has(i));
    return { handle: cleanHandle, keywords };
}

async function downloadAndSend(sock, chatId, message, url, fallbackTitle) {
    let info;
    try {
        info = await fetchInfo(url);
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ ${error.message}` }, { quoted: message });
        return;
    }

    if (info.duration && info.duration > MAX_DURATION_SEC) {
        await sock.sendMessage(chatId, { text: `❌ Cette vidéo dure ${Math.round(info.duration / 60)} min, trop long pour être envoyé.` }, { quoted: message });
        return;
    }

    let result;
    try {
        result = await downloadMedia(info.webpage_url || url, { kind: 'video', maxHeight: 1080 });
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ ${error.message}` }, { quoted: message });
        return;
    }

    try {
        const buffer = fs.readFileSync(result.filePath);
        await sock.sendMessage(chatId, {
            video: buffer,
            mimetype: 'video/mp4',
            caption: info.title || fallbackTitle ? `🎵 ${info.title || fallbackTitle}` : undefined
        }, { quoted: message });
        return true;
    } catch (error) {
        console.error('Envoi vidéo .tiktok échoué :', error);
        await sock.sendMessage(chatId, { text: "❌ Le fichier n'a pas pu être envoyé." }, { quoted: message });
    } finally {
        result.cleanup();
    }
}

async function tiktokCommand(sock, chatId, message) {
    const url = extractLink(message);
    const search = url ? null : parseChannelSearch(commandArgs(message));

    if (!url && !search) {
        await sock.sendMessage(chatId, {
            text: 'Donne un lien TikTok, ou cherche sur une chaîne précise :\n' +
                '.tiktok chaîne <nom> <mots-clés>\n' +
                'Exemple : .tiktok chaîne family tiakola speed\n' +
                "(TikTok ne permet pas encore une recherche sur l'ensemble du site, seulement sur une chaîne nommée.)"
        }, { quoted: message });
        return;
    }

    try {
        await sock.sendMessage(chatId, { react: { text: '🔄', key: message.key } });
    } catch (_error) { /* non bloquant */ }

    if (url) {
        return downloadAndSend(sock, chatId, message, url);
    }

    let videos;
    try {
        videos = await listChannelVideos(`https://www.tiktok.com/@${search.handle}`);
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ ${error.message}` }, { quoted: message });
        return;
    }

    const match = bestKeywordMatch(videos, search.keywords);
    if (!match) {
        await sock.sendMessage(chatId, {
            text: `❌ Aucune vidéo de @${search.handle} ne correspond à « ${search.keywords.join(' ')} » parmi les plus récentes.`
        }, { quoted: message });
        return;
    }

    const videoUrl = match.url || match.webpage_url || `https://www.tiktok.com/@${search.handle}/video/${match.id}`;
    return downloadAndSend(sock, chatId, message, videoUrl, match.title);
}

module.exports = tiktokCommand;

module.exports.commands = [
    { name: 'tiktok', aliases: ['tt'], run: (c) => tiktokCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "videos",
        "names": [
            "tiktok"
        ],
        "phrases": ["cherche tiakola speed sur tiktok", "télécharge https://vm.tiktok.com/…"],
        "text": "Télécharge une vidéo TikTok.",
        "example": ".tiktok https://vm.tiktok.com/xxxx",
        "options": [
            ".tiktok chaîne <nom> <mots-clés> : cherche dans une chaîne",
            ".tiktok @<nom> <mots-clés> : la même chose"
        ]
    }
];
