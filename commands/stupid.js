// .stupid : dessin moqueur avec la photo d'une personne et ton texte.
const montage = require('../lib/montage');
const { photoFor, targetOf } = require('../lib/photo');

async function stupidCommand(c) {
    const who = targetOf(c.message) || c.senderId;
    const text = c.rawArgs.replace(/@\d+/g, '').trim().slice(0, 40) || 'je suis bête';
    try {
        const image = await montage.stupid(await photoFor(c.sock, c.message), text);
        await c.sock.sendMessage(c.chatId, { image, caption: `*@${who.split('@')[0]}*`, mentions: [who] }, { quoted: c.message });
    } catch (error) {
        console.error('Erreur .stupid :', error);
        await c.sock.sendMessage(c.chatId, { text: `❌ ${/décor/.test(error.message) ? error.message : 'Cette photo n’a pas pu être lue. Essaie avec une autre.'}` }, { quoted: c.message });
    }
}

module.exports = { stupidCommand };

module.exports.commands = [{ name: 'stupid', aliases: ['itssostupid', 'iss'], run: stupidCommand }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Entre membres', names: ['stupid'], text: 'Carte moqueuse avec la photo d’une personne et ton texte.', example: '.stupid @nom il a oublié' }
];
