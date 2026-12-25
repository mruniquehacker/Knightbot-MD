const fetch = require('node-fetch');

async function shayariCommand(sock, chatId, message) {
    try {
        const response = await fetch('https://shizoapi.onrender.com/api/texts/shayari?apikey=shizo');
        const data = await response.json();
        
        if (!data || !data.result) {
            throw new Error('Invalid response from API');
        }

        const buttons = [
            { buttonId: '.shayari', buttonText: { displayText: 'Shayari 🪄' }, type: 1 },
            { buttonId: '.roseday', buttonText: { displayText: '🌹 RoseDay' }, type: 1 }
        ];

        await sock.sendMessage(chatId, { 
            text: data.result,
            buttons: buttons,
            headerType: 1
        }, { quoted: message });
    } catch (error) {
        console.error('Error in shayari command:', error);
        await sock.sendMessage(chatId, { 
            text: '❌ Failed to fetch shayari. Please try again later.',
        }, { quoted: message });
    }
}

module.exports = { shayariCommand };

module.exports.commands = [
    { name: 'shayari', aliases: ['shayri'], noArgs: true, run: (c) => shayariCommand(c.sock, c.chatId, c.message) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "jeux",
        "names": [
            "shayari"
        ],
        "text": "Un court poème (shayari).",
        "example": ".shayari",
        "part": "Textes"
    }
];
