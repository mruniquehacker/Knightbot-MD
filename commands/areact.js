const { handleAreactCommand } = require('../lib/reactions');

module.exports.commands = [
    { name: 'areact', aliases: ['autoreact', 'autoreaction'], access: 'owner', run: (c) => handleAreactCommand(c.sock, c.chatId, c.message, c.isOwner) }
];
