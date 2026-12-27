// .play / .song / .mp3 / .ytmp3 / .music : cherche une chanson par titre (YouTube et YouTube Music), ou prend un lien
// YouTube, et envoie le fichier audio, seul. Tout est dans lib/youtubeSend.js.
const { commandArgs } = require('../lib/commandArgs');
const { send } = require('../lib/youtubeSend');

// `overrideQuery` sert aux phrases ".bot ..." (commands/langage.js), où le texte entier du
// message n'est pas une commande ".play <titre>" à découper. Renvoie true si l'audio est parti.
async function songCommand(sock, chatId, message, overrideQuery) {
    const query = (overrideQuery || commandArgs(message)).trim();
    return send(sock, chatId, message, query);
}

module.exports = songCommand;

module.exports.commands = [
    { name: 'play', aliases: ['mp3', 'ytmp3', 'song', 'music'], late: true, run: (c) => songCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "musique",
        "names": [
            "play"
        ],
        "phrases": ["joue Cœur de pirate", "télécharge la chanson Calm Down"],
        "text": "Cherche une chanson, même mal écrite, et l’envoie en audio, jusqu’à 1 h 30. La vraie version d’abord ; un remix ou un live si tu le demandes, ou s’il n’y a rien d’autre. ⏳ : elle attend son tour. Pas la bonne ? Réponds-lui « pas le bon », « non » ou « autre » : la suivante la remplace.",
        "example": ".play Tiakola, Cœur de pirate",
        "options": [
            "Un titre ou un lien YouTube."
        ]
    }
];
