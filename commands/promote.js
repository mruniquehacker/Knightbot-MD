const { changeMembers, refusals } = require('../lib/groupMembers');

// Function to handle manual promotions via command
async function promoteCommand(sock, chatId, mentionedJids, message) {
    let userToPromote = [];
    
    // Check for mentioned users
    if (mentionedJids && mentionedJids.length > 0) {
        userToPromote = mentionedJids;
    }
    // Check for replied message
    else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
        userToPromote = [message.message.extendedTextMessage.contextInfo.participant];
    }
    
    // If no user found through either method
    if (userToPromote.length === 0) {
        await sock.sendMessage(chatId, { 
            text: 'Please mention the user or reply to their message to promote!'
        });
        return;
    }

    try {
        const { done, refused } = await changeMembers(sock, chatId, userToPromote, 'promote');
        if (refused.length) {
            await sock.sendMessage(chatId, { text: refusals(refused, 'nommer admin').join('\n'), mentions: refused.map(({ jid }) => jid) });
        }
        if (!done.length) return;
        userToPromote = done;
        
        // Get usernames for each promoted user
        const usernames = await Promise.all(userToPromote.map(async jid => {
            
            return `@${jid.split('@')[0]}`;
        }));

        // Get promoter's name (the bot user in this case)
        const promoterJid = sock.user.id;
        
        const promotionMessage = `*『 GROUP PROMOTION 』*\n\n` +
            `👥 *Promoted User${userToPromote.length > 1 ? 's' : ''}:*\n` +
            `${usernames.map(name => `• ${name}`).join('\n')}\n\n` +
            `👑 *Promoted By:* @${promoterJid.split('@')[0]}\n\n` +
            `📅 *Date:* ${new Date().toLocaleString()}`;
        await sock.sendMessage(chatId, { 
            text: promotionMessage,
            mentions: [...userToPromote, promoterJid]
        });
    } catch (error) {
        console.error('Error in promote command:', error);
        await sock.sendMessage(chatId, { text: 'Failed to promote user(s)!'});
    }
}

module.exports = { promoteCommand };

module.exports.commands = [
    { name: 'promote', botAdmin: true, senderAdmin: true, run: (c) => promoteCommand(c.sock, c.chatId, c.mentioned, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "groupes",
        "names": [
            "promote"
        ],
        "phrases": ["nomme Awa admin"],
        "text": "Nomme une personne administratrice.",
        "example": ".promote @nom",
        "tip": "Mentionne la personne ou réponds à son message.",
        "part": "Membres"
    }
];
