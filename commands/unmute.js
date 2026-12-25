async function unmuteCommand(sock, chatId) {
    await sock.groupSettingUpdate(chatId, 'not_announcement'); // Unmute the group
    await sock.sendMessage(chatId, { text: 'The group has been unmuted.' });
}

module.exports = unmuteCommand;

module.exports.commands = [
    { name: 'unmute', noArgs: true, botAdmin: true, senderAdmin: true, run: (c) => unmuteCommand(c.sock, c.chatId, c.senderId) }
];
