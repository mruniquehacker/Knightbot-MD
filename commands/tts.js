const gTTS = require('gtts');
const fs = require('fs');
const path = require('path');

async function ttsCommand(sock, chatId, text, message, language = 'en') {
    if (!text) {
        await sock.sendMessage(chatId, { text: 'Please provide the text for TTS conversion.' });
        return;
    }

    const fileName = `tts-${crypto.randomUUID()}.mp3`;
    const filePath = path.join(__dirname, '..', 'assets', fileName);

    const gtts = new gTTS(text, language);
    gtts.save(filePath, async function (err) {
        if (err) {
            await sock.sendMessage(chatId, { text: 'Error generating TTS audio.' });
            return;
        }

        await sock.sendMessage(chatId, {
            audio: { url: filePath },
            mimetype: 'audio/mpeg'
        }, { quoted: message });

        fs.unlinkSync(filePath);
    });
}

module.exports = ttsCommand;

module.exports.commands = [
    { name: 'tts', run: (c) => ttsCommand(c.sock, c.chatId, c.args, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "outils",
        "names": [
            "tts"
        ],
        "text": "Lit un texte à voix haute (voix anglaise).",
        "example": ".tts Hello everyone",
        "part": "Utile"
    }
];
