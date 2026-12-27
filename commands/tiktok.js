// .tiktok / .tt <lien> : télécharge une vidéo TikTok, avec yt-dlp.
// .tiktok <compte> <mots-clés> (ou chaîne <compte>, ou @<compte>) : la vidéo récente de ce compte qui correspond le mieux.
// Compte introuvable, vide ou sans rapport : recherche large (lib/tiktokSearch.js). La meilleure vidéo part, sans question ;
// « pas le bon » en réponse envoie la suivante (lib/choix.js).
const fs = require('fs');
const { fetchInfo, downloadMedia, listChannelVideos, bestKeywordMatch, DownloadError, NOT_INSTALLED_MESSAGE } = require('../lib/ytdlp');
const tiktokSearch = require('../lib/tiktokSearch');
const { unpack } = require('../lib/questions');
const choix = require('../lib/choix');
const { hourglass } = require('../lib/attente');

const MAX_DURATION_SEC = 10 * 60;
const TRIES = 3; // vidéos essayées, au plus
const KIND = 'tiktok';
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

const say = (sock, chatId, message, text) => sock.sendMessage(chatId, { text }, { quoted: message });

// Renvoie la clé du message envoyé. Lève une DownloadError, avec la vraie raison.
async function downloadAndSend(sock, chatId, message, url, fallbackTitle) {
    const info = await fetchInfo(url);
    if (info.duration > MAX_DURATION_SEC) throw new DownloadError(`Cette vidéo dure ${Math.round(info.duration / 60)} min, trop long pour être envoyé.`);
    const result = await downloadMedia(info.webpage_url || url, { kind: 'video', maxHeight: 1080 });
    try {
        const title = info.title || fallbackTitle;
        const sent = await sock.sendMessage(chatId, {
            video: fs.readFileSync(result.filePath), mimetype: 'video/mp4', caption: title ? `🎵 ${title}` : undefined
        }, { quoted: message });
        return sent?.key;
    } catch (error) {
        console.error('Envoi vidéo .tiktok échoué :', error);
        throw new DownloadError('Le fichier n\'a pas pu être envoyé.', { general: true });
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

    return hourglass(sock, message, async () => {
        if (url) {
            try {
                await downloadAndSend(sock, chatId, message, url);
                return true;
            } catch (error) {
                await say(sock, chatId, message, `❌ ${reasonFor(error)}`);
                return false;
            }
        }
        return await sendBest(sock, chatId, message, [search.handle, ...search.keywords].join(' '), search) === 'sent';
    });
}

const reasonFor = (error) => {
    if (error instanceof DownloadError) return error.message;
    console.error('TikTok, erreur imprévue :', error);
    return 'ça n’a pas marché, le détail est dans le terminal du bot.';
};

// Dans le compte nommé
async function inAccount({ handle, keywords }, skip) {
    let videos = [];
    try {
        videos = await listChannelVideos(`https://www.tiktok.com/@${handle}`);
    } catch (error) {
        if (error.message === NOT_INSTALLED_MESSAGE) throw error;
        // compte introuvable ou vide : la recherche large prend la suite
    }
    const urlOf = (video) => video.url || video.webpage_url || `https://www.tiktok.com/@${handle}/video/${video.id}`;
    const match = bestKeywordMatch(videos.filter((video) => !skip.includes(urlOf(video))), keywords);
    return match ? [{ url: urlOf(match), title: match.title }] : [];
}

// La meilleure vidéo, sinon la suivante, sans rien demander (lib/choix.js). 'sent', 'none' ou 'failed'
async function sendBest(sock, chatId, message, words, search) {
    const asked = words.toLowerCase();
    const skip = choix.refused(KIND, asked).items;
    let trouble = null;
    try {
        const wide = async () => {
            try {
                return await tiktokSearch.searchTiktok(words);
            } catch (error) {
                console.error('Recherche TikTok échouée :', error.message);
                throw new DownloadError('la recherche TikTok ne répond pas pour le moment. Réessaie dans quelques minutes, ou donne le lien de la vidéo.', { general: true });
            }
        };
        for (const list of [() => inAccount(search, skip), wide]) {
            for (const { url, title } of (await list()).filter((video) => !skip.includes(video.url)).slice(0, TRIES)) {
                try {
                    const key = await downloadAndSend(sock, chatId, message, url, title);
                    choix.sent(KIND, message, key, { query: words, asked, item: url, search });
                    return 'sent';
                } catch (error) {
                    if (error.general) throw error;
                    trouble = error;
                    console.error('Vidéo TikTok écartée, le bot passe à la suivante :', error.message);
                }
            }
        }
    } catch (error) {
        await choix.notFound(sock, words, reasonFor(error));
        return 'failed';
    }
    await choix.notFound(sock, words, trouble ? reasonFor(trouble) : '');
    return 'none';
}

// « pas le bon »
choix.register(KIND, (sock, message, wrong) => hourglass(sock, message, () =>
    sendBest(sock, wrong.key.remoteJid, unpack(wrong.message), wrong.query, wrong.search)));

module.exports = tiktokCommand;

module.exports.commands = [
    { name: 'tiktok', aliases: ['tt'], late: true, run: (c) => tiktokCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "videos",
        "names": [
            "tiktok"
        ],
        "phrases": ["cherche tiakola speed sur tiktok", "télécharge https://vm.tiktok.com/…"],
        "text": "Télécharge une vidéo TikTok, par lien ou par mots. Pas la bonne ? Réponds-lui « pas le bon » : la suivante la remplace.",
        "example": ".tiktok https://vm.tiktok.com/xxxx",
        "options": [
            ".tiktok <mots> : cherche une vidéo",
            ".tiktok @<compte> <mots> : cherche dans ce compte"
        ]
    }
];
