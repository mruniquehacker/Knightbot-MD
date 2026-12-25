// .play / .song / .mp3 / .ytmp3 / .music : cherche une chanson par titre, ou prend un lien YouTube,
// et renvoie l'audio. Remplace les anciennes API (Yupra/Okatsu/apis-keith), devenues indisponibles,
// par yt-dlp.
const fs = require('fs');
const { fetchInfo, downloadMedia, toSearchQuery } = require('../lib/ytdlp');

const MAX_DURATION_SEC = 20 * 60; // 20 minutes

function commandArgs(message) {
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    return text.split(/\s+/).slice(1).join(' ').trim();
}

function sanitizeFileName(name) {
    return String(name || 'audio').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 60) || 'audio';
}

// `overrideQuery` sert à la reconnaissance en langage naturel ("joue-moi ...") dans main.js,
// où le texte entier du message n'est pas une commande ".play <titre>" à découper.
async function songCommand(sock, chatId, message, overrideQuery) {
    const query = (overrideQuery || commandArgs(message)).trim();
    if (!query) {
        await sock.sendMessage(chatId, {
            text: 'Écris un titre ou un lien YouTube. Exemple : .play Tiakola, Cœur de pirate'
        }, { quoted: message });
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
            text: `❌ *${info.title}* dure ${Math.round(info.duration / 60)} min. Le bot ne télécharge pas au-delà de 20 minutes.`
        }, { quoted: message });
        return;
    }

    if (info.thumbnail) {
        try {
            await sock.sendMessage(chatId, {
                image: { url: info.thumbnail },
                caption: `🎵 Téléchargement : *${info.title}*`
            }, { quoted: message });
        } catch (_error) { /* la miniature n'est pas essentielle */ }
    }

    let result;
    try {
        result = await downloadMedia(info.webpage_url || toSearchQuery(query), { kind: 'audio' });
    } catch (error) {
        await sock.sendMessage(chatId, { text: `❌ ${error.message}` }, { quoted: message });
        return;
    }

    try {
        const buffer = fs.readFileSync(result.filePath);
        await sock.sendMessage(chatId, {
            audio: buffer,
            mimetype: 'audio/mpeg',
            fileName: `${sanitizeFileName(info.title)}.mp3`,
            ptt: false
        }, { quoted: message });
    } catch (error) {
        console.error('Envoi audio .play échoué :', error);
        await sock.sendMessage(chatId, { text: "❌ Le fichier n'a pas pu être envoyé." }, { quoted: message });
    } finally {
        result.cleanup();
    }
}

module.exports = songCommand;

module.exports.commands = [
    { name: 'play', aliases: ['mp3', 'ytmp3', 'song', 'music'], run: (c) => songCommand(c.sock, c.chatId, c.message) }
];

// ".bot joue-moi <titre>" / ".bot joue-nous <titre>". Le préfixe ".bot" est obligatoire pour
// qu'une phrase ordinaire ("on joue ça ce soir ?") ne soit pas prise pour une commande.
module.exports.phrases = [{
    match: /^\.bot\s+joue[\s-]?(?:moi|nous)\b[\s:,-]*(.+)/i,
    run: async (c, found) => {
        const query = found[1].trim();
        if (!query) return false;
        await songCommand(c.sock, c.chatId, c.message, query);
        return true;
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "musique",
        "names": [
            "play"
        ],
        "text": "Cherche une chanson et l’envoie en audio.",
        "example": ".play Tiakola, Cœur de pirate",
        "options": [
            "Un titre ou un lien YouTube."
        ],
        "tip": "En phrase : « .bot joue-moi Cœur de pirate »."
    }
];
