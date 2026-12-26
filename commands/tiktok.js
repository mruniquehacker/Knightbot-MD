// .tiktok / .tt <lien> : télécharge une vidéo TikTok, avec yt-dlp.
// .tiktok <compte> <mots-clés> (ou chaîne <compte>, ou @<compte>) : la vidéo récente de ce compte qui correspond le mieux.
// Compte introuvable, vide ou sans rapport : recherche large (lib/tiktokSearch.js), 3 résultats numérotés ; je réponds
// avec le numéro (commands/langage.js, takeAnswer).
const fs = require('fs');
const { fetchInfo, downloadMedia, listChannelVideos, bestKeywordMatch, NOT_INSTALLED_MESSAGE } = require('../lib/ytdlp');
const tiktokSearch = require('../lib/tiktokSearch');
const { pending, pack, chatOf } = require('../lib/questions');
const repost = require('./repost');

const MAX_DURATION_SEC = 10 * 60;
const PROPOSED = 3;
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
// et, à défaut, ".tiktok <nom> <mots...>" tout court (le 1er mot = la chaîne) : si cette
// chaîne n'existe pas, la recherche large prend tous les mots.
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
            text: 'Donne un lien TikTok, ou des mots à chercher.\n' +
                'Exemple : .tiktok tiakola speed\n' +
                'Dans un compte précis : .tiktok @<compte> <mots>'
        }, { quoted: message });
        return;
    }

    try {
        await sock.sendMessage(chatId, { react: { text: '🔄', key: message.key } });
    } catch (_error) { /* non bloquant */ }

    if (url) {
        return downloadAndSend(sock, chatId, message, url);
    }

    let videos = [];
    try {
        videos = await listChannelVideos(`https://www.tiktok.com/@${search.handle}`);
    } catch (error) {
        if (error.message === NOT_INSTALLED_MESSAGE) {
            await sock.sendMessage(chatId, { text: `❌ ${error.message}` }, { quoted: message });
            return;
        }
        // compte introuvable ou vide : la recherche large prend la suite
    }

    const match = bestKeywordMatch(videos, search.keywords);
    if (!match) return propose(sock, chatId, message, [search.handle, ...search.keywords].join(' '));

    const videoUrl = match.url || match.webpage_url || `https://www.tiktok.com/@${search.handle}/video/${match.id}`;
    return downloadAndSend(sock, chatId, message, videoUrl, match.title);
}

// Recherche large : 3 résultats numérotés, puis j'attends mon numéro. Rien n'est envoyé avant.
async function propose(sock, chatId, message, words) {
    const say = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    let found;
    try {
        found = (await tiktokSearch.searchTiktok(words)).slice(0, PROPOSED);
    } catch (error) {
        console.error('Recherche TikTok échouée :', error.message);
        return say(`❌ Je n'ai pas trouvé de compte TikTok avec une vidéo pour « ${words} », et la recherche ne répond pas pour le moment. Réessaie dans quelques minutes, ou donne le lien de la vidéo.`);
    }
    if (!found.length) return say(`❌ Je n’ai rien trouvé sur TikTok pour « ${words} ». Essaie avec d'autres mots, ou donne le lien de la vidéo.`);

    repost.clearChoice(); // le prochain numéro répond à cette liste-ci
    pending.set(chatOf(sock, message), { kind: 'tiktok', message: pack(message), choices: found });
    return say(`Je n'ai pas trouvé exactement « ${words} ». Voici ce qui s'en rapproche sur TikTok :\n\n` +
        `${found.map(({ title, account }, i) => `${i + 1}. ${title}\n    @${account}`).join('\n')}\n\nRéponds juste avec le numéro (5 minutes).`);
}

module.exports = tiktokCommand;
module.exports.send = (sock, chatId, message, { url, title }) => downloadAndSend(sock, chatId, message, url, title);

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
        "text": "Télécharge une vidéo TikTok. Si le compte n’est pas trouvé, le bot propose 3 vidéos : réponds avec le numéro.",
        "example": ".tiktok https://vm.tiktok.com/xxxx",
        "options": [
            ".tiktok <mots> : cherche une vidéo",
            ".tiktok @<compte> <mots> : cherche dans ce compte"
        ]
    }
];
