// .play / .song / .mp3 / .ytmp3 / .music : cherche une chanson par titre (YouTube et YouTube Music), ou prend un lien
// YouTube, et envoie l'audio. La recherche est dans lib/youtubeSearch.js, l'envoi dans lib/youtubeSend.js.
const { commandArgs } = require('../lib/commandArgs');
const { send } = require('../lib/youtubeSend');

// `overrideQuery` sert aux phrases ".bot ..." (commands/langage.js), où le texte entier du
// message n'est pas une commande ".play <titre>" à découper. Renvoie true si l'audio est parti.
async function songCommand(sock, chatId, message, overrideQuery) {
    const query = (overrideQuery || commandArgs(message)).trim();
    if (query) return send(sock, chatId, message, query);
    await sock.sendMessage(chatId, { text: 'Écris un titre ou un lien YouTube. Exemple : .play Tiakola, Cœur de pirate' }, { quoted: message });
}

module.exports = songCommand;

module.exports.commands = [
    { name: 'play', aliases: ['mp3', 'ytmp3', 'song', 'music'], run: (c) => songCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "musique",
        "names": [
            "play"
        ],
        "phrases": ["joue Cœur de pirate", "télécharge la chanson Calm Down"],
        "text": "Cherche une chanson, même mal écrite, et l’envoie en audio. Pas la bonne ? Réponds avec un numéro.",
        "example": ".play Tiakola, Cœur de pirate",
        "options": [
            "Un titre ou un lien YouTube."
        ]
    }
];
