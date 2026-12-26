// .quote : une citation ou un proverbe au hasard.
const { pick } = require('../lib/textes');

const write = ({ texte, auteur }) => `« ${texte} »\n— ${auteur}`;

module.exports.commands = [{
    name: 'quote', noArgs: true,
    run: (c) => c.sock.sendMessage(c.chatId, { text: write(pick('citations')) }, { quoted: c.message })
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Textes', names: ['quote'], text: 'Une citation ou un proverbe.', example: '.quote' }
];
