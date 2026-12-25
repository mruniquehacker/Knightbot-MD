const isAdmin = require('../lib/isAdmin');

async function muteCommand(sock, chatId, senderId, message, durationInMinutes) {
    

    const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
    if (!isBotAdmin) {
        await sock.sendMessage(chatId, { text: 'Please make the bot an admin first.' }, { quoted: message });
        return;
    }

    if (!isSenderAdmin) {
        await sock.sendMessage(chatId, { text: 'Only group admins can use the mute command.' }, { quoted: message });
        return;
    }

    try {
        // Mute the group
        await sock.groupSettingUpdate(chatId, 'announcement');
        
        if (durationInMinutes !== undefined && durationInMinutes > 0) {
            const durationInMilliseconds = durationInMinutes * 60 * 1000;
            await sock.sendMessage(chatId, { text: `The group has been muted for ${durationInMinutes} minutes.` }, { quoted: message });
            
            // Set timeout to unmute after duration
            setTimeout(async () => {
                try {
                    await sock.groupSettingUpdate(chatId, 'not_announcement');
                    await sock.sendMessage(chatId, { text: 'The group has been unmuted.' });
                } catch (unmuteError) {
                    console.error('Error unmuting group:', unmuteError);
                }
            }, durationInMilliseconds);
        } else {
            await sock.sendMessage(chatId, { text: 'The group has been muted.' }, { quoted: message });
        }
    } catch (error) {
        console.error('Error muting/unmuting the group:', error);
        await sock.sendMessage(chatId, { text: 'An error occurred while muting/unmuting the group. Please try again.' }, { quoted: message });
    }
}

module.exports = muteCommand;

module.exports.commands = [{
    name: 'mute', botAdmin: true, senderAdmin: true,
    run: async (c) => {
        const argument = c.userMessage.split(/\s+/)[1];
        const minutes = argument === undefined ? undefined : parseInt(argument, 10);
        if (argument !== undefined && (isNaN(minutes) || minutes <= 0)) {
            return c.sock.sendMessage(c.chatId, { text: 'Please provide a valid number of minutes or use .mute with no number to mute immediately.' }, { quoted: c.message });
        }
        await muteCommand(c.sock, c.chatId, c.senderId, c.message, minutes);
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "mute"
        ],
        "text": "Ferme le groupe : seuls les admins peuvent écrire.",
        "example": ".mute 30",
        "options": [
            ".mute : sans limite",
            ".mute <minutes> : rouvre ensuite"
        ],
        "part": "Discussion"
    }
];
