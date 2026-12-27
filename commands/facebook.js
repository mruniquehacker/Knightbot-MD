// .facebook / .fb <lien> : télécharge une vidéo Facebook avec yt-dlp.
const fs = require('fs');
const { fetchInfo, downloadMedia, DownloadError } = require('../lib/ytdlp');
const { hourglass } = require('../lib/attente');

const LINK = /https?:\/\/(?:[\w-]+\.)?(?:facebook\.com|fb\.watch|fb\.com)\/\S+/i;
const MAX_MINUTES = 15;
const MAX_MB = 60;

async function facebookCommand(sock, chatId, message, link) {
    const say = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    const url = link.match(LINK)?.[0];
    if (!url) return say('Donne un lien de vidéo Facebook. Exemple : .fb https://www.facebook.com/watch/?v=…');
    return hourglass(sock, message, () => fetchVideo(sock, chatId, message, url, say));
}

async function fetchVideo(sock, chatId, message, url, say) {
    let media;
    try {
        const info = await fetchInfo(url);
        if (info.duration > MAX_MINUTES * 60) return say(`❌ Cette vidéo dure ${Math.round(info.duration / 60)} min. Le maximum est ${MAX_MINUTES} min.`);
        media = await downloadMedia(info.webpage_url || url, { kind: 'video', maxHeight: 720, maxSizeMb: MAX_MB });
        const size = fs.statSync(media.filePath).size / 1024 / 1024;
        if (size > MAX_MB) return say(`❌ Cette vidéo pèse ${Math.round(size)} Mo. Le maximum est ${MAX_MB} Mo.`);
        await sock.sendMessage(chatId, {
            video: fs.readFileSync(media.filePath), mimetype: 'video/mp4', caption: info.title || undefined
        }, { quoted: message });
    } catch (error) {
        console.error('Erreur .facebook :', error);
        await say(error instanceof DownloadError ? `❌ ${error.message}\nLa vidéo est peut-être privée ou supprimée.` : "❌ Le fichier n'a pas pu être envoyé.");
    } finally {
        media?.cleanup();
    }
}

module.exports = facebookCommand;

module.exports.commands = [
    { name: 'facebook', aliases: ['fb'], run: (c) => facebookCommand(c.sock, c.chatId, c.message, c.rawArgs) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'videos', names: ['facebook'], phrases: ['télécharge https://www.facebook.com/…'], text: 'Télécharge une vidéo Facebook.', example: '.fb https://www.facebook.com/…' }
];
