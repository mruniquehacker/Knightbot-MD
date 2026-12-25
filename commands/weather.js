const axios = require('axios');

module.exports = async function (sock, chatId, message, city) {
    try {
        const apiKey = process.env.OPENWEATHER_API_KEY;
        const response = await axios.get(`https://api.openweathermap.org/data/2.5/weather?q=${city}&appid=${apiKey}&units=metric`);
        const weather = response.data;
        const weatherText = `Weather in ${weather.name}: ${weather.weather[0].description}. Temperature: ${weather.main.temp}°C.`;
        await sock.sendMessage(chatId, { text: weatherText }, { quoted: message }   );
    } catch (error) {
        console.error('Error fetching weather:', error);
        await sock.sendMessage(chatId, { text: 'Sorry, I could not fetch the weather right now.' }, { quoted: message } );
    }
};

module.exports.commands = [{
    name: 'weather',
    run: async (c) => {
        if (c.args) return module.exports(c.sock, c.chatId, c.message, c.args);
        await c.sock.sendMessage(c.chatId, { text: 'Please specify a city, e.g., .weather London' }, { quoted: c.message });
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "outils",
        "names": [
            "weather"
        ],
        "text": "Météo d’une ville.",
        "example": ".weather Lomé",
        "part": "Utile"
    }
];
