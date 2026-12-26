// .simp : carte « simp » avec la photo d'une personne.
const montage = require('../lib/montage');
const { photoFor } = require('../lib/photo');

async function simpCommand(sock, chatId, message) {
    try {
        await sock.sendMessage(chatId, { image: await montage.simp(await photoFor(sock, message)) }, { quoted: message });
    } catch (error) {
        console.error('Erreur .simp :', error);
        await sock.sendMessage(chatId, { text: '❌ Cette photo n’a pas pu être lue. Essaie avec une autre.' }, { quoted: message });
    }
}

module.exports = { simpCommand };

module.exports.commands = [{ name: 'simp', run: (c) => simpCommand(c.sock, c.chatId, c.message) }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Entre membres', names: ['simp'], text: 'Carte « simp » avec la photo d’une personne.', example: '.simp @nom' }
];
