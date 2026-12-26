// .wasted @nom : « Wasted » sur la photo d'une personne.
const { EFFECTS } = require('../lib/montage');
const { photoFor, targetOf } = require('../lib/photo');

async function wastedCommand(sock, chatId, message) {
    const who = targetOf(message);
    if (!who) return sock.sendMessage(chatId, { text: 'Mentionne une personne ou réponds à son message.' }, { quoted: message });
    try {
        await sock.sendMessage(chatId, {
            image: await EFFECTS.wasted(await photoFor(sock, message)), caption: `⚰️ @${who.split('@')[0]} 💀 Repose en paix !`, mentions: [who]
        }, { quoted: message });
    } catch (error) {
        console.error('Erreur .wasted :', error);
        await sock.sendMessage(chatId, { text: '❌ Cette photo n’a pas pu être lue. Essaie avec une autre.' }, { quoted: message });
    }
}

module.exports = wastedCommand;

module.exports.commands = [{ name: 'wasted', aliases: ['waste'], run: (c) => wastedCommand(c.sock, c.chatId, c.message) }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Entre membres', names: ['wasted'], text: 'Affiche « Wasted » sur la photo d’une personne.', example: '.wasted @nom', tip: 'Mentionne la personne ou réponds à son message.' }
];
