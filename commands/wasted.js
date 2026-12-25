const axios = require('axios');

async function wastedCommand(sock, chatId, message) {
    let userToWaste;
    
    // Check for mentioned users
    if (message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.length > 0) {
        userToWaste = message.message.extendedTextMessage.contextInfo.mentionedJid[0];
    }
    // Check for replied message
    else if (message.message?.extendedTextMessage?.contextInfo?.participant) {
        userToWaste = message.message.extendedTextMessage.contextInfo.participant;
    }
    
    if (!userToWaste) {
        await sock.sendMessage(chatId, { 
            text: 'Please mention someone or reply to their message to waste them!' 
        }, { quoted: message });
        return;
    }

    try {
        // Get user's profile picture
        let profilePic;
        try {
            profilePic = await sock.profilePictureUrl(userToWaste, 'image');
        } catch {
            profilePic = 'https://i.imgur.com/2wzGhpF.jpeg'; // Default image if no profile pic
        }

        // Get the wasted effect image
        const wastedResponse = await axios.get(
            `https://some-random-api.com/canvas/overlay/wasted?avatar=${encodeURIComponent(profilePic)}`,
            { responseType: 'arraybuffer' }
        );

        // Send the wasted image
        await sock.sendMessage(chatId, {
            image: Buffer.from(wastedResponse.data),
            caption: `⚰️ *Wasted* : ${userToWaste.split('@')[0]} 💀\n\nRest in pieces!`,
            mentions: [userToWaste]
        });

    } catch (error) {
        console.error('Error in wasted command:', error);
        await sock.sendMessage(chatId, { 
            text: 'Failed to create wasted image! Try again later.' 
        }, { quoted: message });
    }
}

module.exports = wastedCommand;

module.exports.commands = [
    { name: 'wasted', aliases: ['waste'], run: (c) => wastedCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "jeux",
        "names": [
            "wasted"
        ],
        "text": "Affiche « Wasted » sur la photo d’une personne.",
        "example": ".wasted @nom",
        "tip": "Mentionne la personne ou réponds à son message.",
        "part": "Entre membres"
    }
];
