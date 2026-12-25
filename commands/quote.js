const fetch = require('node-fetch');

module.exports = async function quoteCommand(sock, chatId, message) {
    try {
        const shizokeys = 'shizo';
        const res = await fetch(`https://shizoapi.onrender.com/api/texts/quotes?apikey=${shizokeys}`);
        
        if (!res.ok) {
            throw await res.text();
        }
        
        const json = await res.json();
        const quoteMessage = json.result;

        // Send the quote message
        await sock.sendMessage(chatId, { text: quoteMessage }, { quoted: message });
    } catch (error) {
        console.error('Error in quote command:', error);
        await sock.sendMessage(chatId, { text: '❌ Failed to get quote. Please try again later!' }, { quoted: message });
    }
};

module.exports.commands = [{
    name: 'quote',
    // ".quote" : citation ; ".quote abc" : citation d'anime
    run: (c) => c.args
        ? require('./anime').animeCommand(c.sock, c.chatId, c.message, ['quote'])
        : module.exports(c.sock, c.chatId, c.message)
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "jeux",
        "names": [
            "quote"
        ],
        "text": "Une citation.",
        "example": ".quote",
        "options": [
            ".quote anime : citation d’anime"
        ],
        "part": "Textes"
    }
];
