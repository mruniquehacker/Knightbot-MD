// .video / .ytmp4 : cherche une vidéo par titre, ou prend un lien YouTube, et l'envoie.
// Remplace les anciennes API (Yupra/Okatsu), devenues indisponibles, par yt-dlp.
const fs = require('fs');
const { fetchInfo, downloadMedia, toSearchQuery } = require('../lib/ytdlp');

const MAX_DURATION_SEC = 20 * 60; // 20 minutes : au-delà, le fichier devient trop gros pour WhatsApp
const MAX_HEIGHT = 720;

function commandArgs(message) {
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    return text.split(/\s+/).slice(1).join(' ').trim();
}

function sanitizeFileName(name) {
    return String(name || 'video').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 60) || 'video';
}

async function videoCommand(sock, chatId, message, overrideQuery) {
    const query = overrideQuery || commandArgs(message);
    if (!query) {
        await sock.sendMessage(chatId, { text: 'Écris un titre ou un lien YouTube. Exemple : .video Tiakola, Cœur de pirate' }, { quoted: message });
        return;
    }

    let info;
    try {
        info = await fetchInfo(toSearchQuery(query));
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ ${error.message}` }, { quoted: message });
        return;
    }

    if (info.duration && info.duration > MAX_DURATION_SEC) {
        await sock.sendMessage(chatId, {
            text: `❌ *${info.title}* dure ${Math.round(info.duration / 60)} min. Le bot ne télécharge pas une vidéo de plus de 20 minutes.`
        }, { quoted: message });
        return;
    }

    if (info.thumbnail) {
        try {
            await sock.sendMessage(chatId, { image: { url: info.thumbnail }, caption: `*${info.title}*\nTéléchargement...` }, { quoted: message });
        } catch (_error) { /* la miniature n'est pas essentielle */ }
    }

    let result;
    try {
        result = await downloadMedia(info.webpage_url || toSearchQuery(query), { kind: 'video', maxHeight: MAX_HEIGHT });
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ ${error.message}` }, { quoted: message });
        return;
    }

    try {
        const buffer = fs.readFileSync(result.filePath);
        await sock.sendMessage(chatId, {
            video: buffer,
            mimetype: 'video/mp4',
            fileName: `${sanitizeFileName(info.title)}.mp4`,
            caption: `*${info.title}*`
        }, { quoted: message });
        return true;
    } catch (error) {
        console.error('Envoi vidéo .video échoué :', error);
        await sock.sendMessage(chatId, { text: "❌ Le fichier n'a pas pu être envoyé." }, { quoted: message });
    } finally {
        result.cleanup();
    }
}

module.exports = videoCommand;

module.exports.commands = [
    { name: 'video', aliases: ['ytmp4'], run: (c) => videoCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "videos",
        "names": [
            "video"
        ],
        "phrases": ["joue la vidéo La nocturne de Tiakola", "envoie-moi le clip de Cœur de pirate"],
        "text": "Cherche une vidéo YouTube et l’envoie.",
        "example": ".video Tiakola, Cœur de pirate",
        "options": [
            "Un titre ou un lien YouTube."
        ]
    }
];
