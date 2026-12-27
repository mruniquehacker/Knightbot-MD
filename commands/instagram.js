// .instagram / .insta / .ig <lien> : télécharge une publication Instagram (photo ou vidéo/reel).
// Remplace ruhend-scraper (scraping cassé) par yt-dlp.
// Limite connue : pour un carrousel (plusieurs photos/vidéos dans un seul post), yt-dlp ne récupère
// en général que le premier élément.
const fs = require('fs');
const { fetchInfo, downloadMedia } = require('../lib/ytdlp');
const { hourglass } = require('../lib/attente');

const MAX_DURATION_SEC = 15 * 60;

const INSTAGRAM_PATTERN = /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/\S+/i;

function extractLink(message) {
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    const match = text.match(INSTAGRAM_PATTERN);
    return match ? match[0] : '';
}

async function instagramCommand(sock, chatId, message) {
    const url = extractLink(message);
    if (!url) {
        await sock.sendMessage(chatId, { text: 'Donne un lien Instagram valide (post, reel ou vidéo). Exemple : .ig https://www.instagram.com/reel/...' }, { quoted: message });
        return;
    }

    return hourglass(sock, message, () => fetchMedia(sock, chatId, message, url));
}

async function fetchMedia(sock, chatId, message, url) {
    let info;
    try {
        info = await fetchInfo(url);
    } catch (error) {
        await sock.sendMessage(chatId, {
            text: `❌ ${error.message}\nLe post est peut-être privé.`
        }, { quoted: message });
        return;
    }

    if (info.duration && info.duration > MAX_DURATION_SEC) {
        await sock.sendMessage(chatId, { text: `❌ Cette vidéo dure ${Math.round(info.duration / 60)} min, trop long pour être envoyé.` }, { quoted: message });
        return;
    }

    const isImagePost = !info.duration && (info.ext === 'jpg' || info.ext === 'webp' || info.vcodec === 'none');

    let result;
    try {
        result = await downloadMedia(info.webpage_url || url, { kind: isImagePost ? 'image' : 'video', maxHeight: 1080 });
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ ${error.message}` }, { quoted: message });
        return;
    }

    try {
        const buffer = fs.readFileSync(result.filePath);
        if (isImagePost) {
            await sock.sendMessage(chatId, { image: buffer, caption: info.title || undefined }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, { video: buffer, mimetype: 'video/mp4', caption: info.title || undefined }, { quoted: message });
        }
        return true;
    } catch (error) {
        console.error('Envoi .instagram échoué :', error);
        await sock.sendMessage(chatId, { text: "❌ Le fichier n'a pas pu être envoyé." }, { quoted: message });
    } finally {
        result.cleanup();
    }
}

module.exports = instagramCommand;

module.exports.commands = [
    { name: 'instagram', aliases: ['insta', 'ig'], run: (c) => instagramCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "videos",
        "names": [
            "instagram"
        ],
        "phrases": ["télécharge https://www.instagram.com/reel/…"],
        "text": "Télécharge une photo, une vidéo ou un reel Instagram.",
        "example": ".ig https://www.instagram.com/reel/…"
    }
];
