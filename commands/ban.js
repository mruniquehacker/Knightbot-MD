const account = require('../lib/account');
const fs = require('fs');
const isAdmin = require('../lib/isAdmin');
const isAccountOwner = require('../lib/isOwner');

async function banCommand(sock, chatId, message) {
    // Restrict in groups to admins; in private to the owner
    const isGroup = chatId.endsWith('@g.us');
    if (isGroup) {
        const senderId = message.key.participant || message.key.remoteJid;
        const { isSenderAdmin, isBotAdmin } = await isAdmin(sock, chatId, senderId);
        if (!isBotAdmin) {
            await sock.sendMessage(chatId, { text: 'Please make the bot an admin to use .ban' }, { quoted: message });
            return;
        }
        if (!isSenderAdmin && !message.key.fromMe) {
            await sock.sendMessage(chatId, { text: 'Only group admins can use .ban' }, { quoted: message });
            return;
        }
    } else {
        const senderId = message.key.participant || message.key.remoteJid;
        if (!message.key.fromMe && !await isAccountOwner(senderId, sock, chatId)) {
            await sock.sendMessage(chatId, { text: 'Only the owner can use .ban in private chat' }, { quoted: message });
            return;
        }
    }
    let userToBan;
    
    // Check for mentioned users
    if (message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length > 0) {
        userToBan = message.message.extendedTextMessage.contextInfo.mentionedJid[0];
    }
    // Check for replied message
    else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
        userToBan = message.message.extendedTextMessage.contextInfo.participant;
    }
    
    if (!userToBan) {
        await sock.sendMessage(chatId, { 
            text: 'Please mention the user or reply to their message to ban!' 
        });
        return;
    }

    // Prevent banning the bot itself
    try {
        const botId = sock.user.id.split(':')[0] + '@s.whatsapp.net';
        if (userToBan === botId || userToBan === botId.replace('@s.whatsapp.net', '@lid')) {
            await sock.sendMessage(chatId, { text: 'You cannot ban the bot account.' }, { quoted: message });
            return;
        }
    } catch {}

    try {
        // Add user to banned list
        const bannedUsers = JSON.parse(fs.readFileSync(account.dataPath('banned.json')));
        if (!bannedUsers.includes(userToBan)) {
            bannedUsers.push(userToBan);
            fs.writeFileSync(account.dataPath('banned.json'), JSON.stringify(bannedUsers, null, 2));
            
            await sock.sendMessage(chatId, { 
                text: `Successfully banned @${userToBan.split('@')[0]}!`,
                mentions: [userToBan] 
            });
        } else {
            await sock.sendMessage(chatId, { 
                text: `${userToBan.split('@')[0]} is already banned!`,
                mentions: [userToBan] 
            });
        }
    } catch (error) {
        console.error('Error in ban command:', error);
        await sock.sendMessage(chatId, { text: 'Failed to ban user!' });
    }
}

module.exports = banCommand;

module.exports.commands = [{
    name: 'ban', botAdmin: true, senderAdmin: true,
    run: async (c) => {
        if (!c.isGroup && !c.isOwner) {
            return c.sock.sendMessage(c.chatId, { text: 'Only the owner can use .ban in private chat.' }, { quoted: c.message });
        }
        await banCommand(c.sock, c.chatId, c.message);
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "ban"
        ],
        "text": "Interdit à une personne d’utiliser le bot.",
        "example": ".ban @nom",
        "tip": "Mentionne la personne ou réponds à son message. En privé : propriétaire seul.",
        "part": "Membres"
    }
];
