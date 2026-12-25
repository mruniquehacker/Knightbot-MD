const account = require('../lib/account');
const fs = require('fs');
const path = require('path');
const isAdmin = require('../lib/isAdmin');
const isAccountOwner = require('../lib/isOwner');

async function unbanCommand(sock, chatId, message) {
    // Restrict in groups to admins; in private to the owner
    const isGroup = chatId.endsWith('@g.us');
    if (isGroup) {
        const senderId = message.key.participant || message.key.remoteJid;
        const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
        if (!isBotAdmin) {
            await sock.sendMessage(chatId, { text: 'Please make the bot an admin to use .unban' }, { quoted: message });
            return;
        }
        if (!isSenderAdmin && !message.key.fromMe) {
            await sock.sendMessage(chatId, { text: 'Only group admins can use .unban' }, { quoted: message });
            return;
        }
    } else {
        const senderId = message.key.participant || message.key.remoteJid;
        if (!message.key.fromMe && !await isAccountOwner(senderId, sock, chatId)) {
            await sock.sendMessage(chatId, { text: 'Only the owner can use .unban in private chat' }, { quoted: message });
            return;
        }
    }
    let userToUnban;
    
    // Check for mentioned users
    if (message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length > 0) {
        userToUnban = message.message.extendedTextMessage.contextInfo.mentionedJid[0];
    }
    // Check for replied message
    else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
        userToUnban = message.message.extendedTextMessage.contextInfo.participant;
    }
    
    if (!userToUnban) {
        await sock.sendMessage(chatId, { 
            text: 'Please mention the user or reply to their message to unban!' 
        }, { quoted: message });
        return;
    }

    try {
        const bannedUsers = JSON.parse(fs.readFileSync(account.dataPath('banned.json')));
        const index = bannedUsers.indexOf(userToUnban);
        if (index > -1) {
            bannedUsers.splice(index, 1);
            fs.writeFileSync(account.dataPath('banned.json'), JSON.stringify(bannedUsers, null, 2));
            
            await sock.sendMessage(chatId, { 
                text: `Successfully unbanned ${userToUnban.split('@')[0]}!`,
                mentions: [userToUnban] 
            });
        } else {
            await sock.sendMessage(chatId, { 
                text: `${userToUnban.split('@')[0]} is not banned!`,
                mentions: [userToUnban] 
            });
        }
    } catch (error) {
        console.error('Error in unban command:', error);
        await sock.sendMessage(chatId, { text: 'Failed to unban user!' }, { quoted: message });
    }
}

module.exports = unbanCommand;

module.exports.commands = [{
    name: 'unban', botAdmin: true, senderAdmin: true,
    run: async (c) => {
        if (!c.isGroup && !c.isOwner) {
            return c.sock.sendMessage(c.chatId, { text: 'Only the owner can use .unban in private chat.' }, { quoted: c.message });
        }
        await unbanCommand(c.sock, c.chatId, c.message);
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "unban"
        ],
        "text": "Lève l’interdiction.",
        "example": ".unban @nom",
        "tip": "Mentionne la personne ou réponds à son message.",
        "part": "Membres"
    }
];
