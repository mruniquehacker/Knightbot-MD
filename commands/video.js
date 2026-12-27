// .video / .ytmp4 : cherche une vidéo YouTube par titre, ou prend un lien, et l'envoie.
// Tout est dans lib/youtubeSend.js.
const { commandArgs } = require('../lib/commandArgs');
const { send } = require('../lib/youtubeSend');

// Renvoie true si la vidéo est partie
async function videoCommand(sock, chatId, message, overrideQuery) {
    const query = (overrideQuery || commandArgs(message)).trim();
    if (query) return send(sock, chatId, message, query, { video: true });
    await sock.sendMessage(chatId, { text: 'Écris un titre ou un lien YouTube. Exemple : .video Tiakola, Cœur de pirate' }, { quoted: message });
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
        "text": "Cherche une vidéo YouTube, même mal écrite, et l’envoie. Pas la bonne ? Réponds-lui « pas le bon », « non » ou « autre » : la suivante la remplace.",
        "example": ".video Tiakola, Cœur de pirate",
        "options": [
            "Un titre ou un lien YouTube."
        ]
    }
];
