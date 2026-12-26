const { ban } = require('../lib/isBanned');
const { identitiesOf, idsOfMember, findMember, ownIds } = require('../lib/identity');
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

    // Numéro ET identifiant masqué : la personne est reconnue partout
    const ids = await identitiesOf(sock, [userToBan]);
    if (isGroup) {
        const { participants = [] } = await sock.groupMetadata(chatId).catch(() => ({}));
        const member = findMember(participants, ids);
        for (const id of member ? idsOfMember(member) : []) if (!ids.includes(id)) ids.push(id);
    }
    if (ids.some((id) => ownIds(sock).includes(id)) || await isAccountOwner(userToBan, sock, chatId)) {
        await sock.sendMessage(chatId, { text: 'You cannot ban the bot account.' }, { quoted: message });
        return;
    }

    try {
        const added = ban(ids);
        await sock.sendMessage(chatId, {
            text: added ? `Successfully banned @${userToBan.split('@')[0]}!` : `${userToBan.split('@')[0]} is already banned!`,
            mentions: [userToBan]
        });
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
        "phrases": ["bannis Paul", "ignore Paul"],
        "text": "Le bot ignore cette personne : plus de réponse à ses mentions, plus comptée dans .topmembers.",
        "example": ".ban @nom",
        "tip": "Mentionne la personne ou réponds à son message. En privé : propriétaire seul.",
        "part": "Membres"
    }
];
