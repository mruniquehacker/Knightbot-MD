// .weather <ville> : météo du moment, avec Open-Meteo (gratuit, sans clé).
const SKY = {
    0: '☀️ Ciel dégagé', 1: '🌤️ Plutôt dégagé', 2: '⛅ Partiellement nuageux', 3: '☁️ Couvert', 45: '🌫️ Brouillard', 48: '🌫️ Brouillard givrant',
    51: '🌦️ Bruine légère', 53: '🌦️ Bruine', 55: '🌦️ Forte bruine', 56: '🌧️ Bruine verglaçante', 57: '🌧️ Forte bruine verglaçante',
    61: '🌧️ Pluie légère', 63: '🌧️ Pluie', 65: '🌧️ Forte pluie', 66: '🌧️ Pluie verglaçante', 67: '🌧️ Forte pluie verglaçante',
    71: '🌨️ Neige légère', 73: '🌨️ Neige', 75: '🌨️ Forte neige', 77: '🌨️ Grains de neige', 80: '🌦️ Averses légères', 81: '🌧️ Averses', 82: '⛈️ Fortes averses',
    85: '🌨️ Averses de neige', 86: '🌨️ Fortes averses de neige', 95: '⛈️ Orage', 96: '⛈️ Orage avec grêle', 99: '⛈️ Violent orage avec grêle'
};

async function ask(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`réponse ${response.status}`);
    return response.json();
}

async function weatherCommand(sock, chatId, message, city) {
    const say = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    if (!city) return say('Donne une ville. Exemple : .weather Lomé');
    try {
        const [name, country] = city.split(',').map((part) => part.trim());
        const { results = [] } = await ask(`https://geocoding-api.open-meteo.com/v1/search?count=10&language=fr&name=${encodeURIComponent(name)}`);
        const place = (country && results.find((r) => [r.country, r.country_code, r.admin1].some((x) => x?.toLowerCase() === country.toLowerCase()))) || results[0];
        if (!place) return say(`❌ Je ne trouve pas la ville « ${city} ». Vérifie l’orthographe.`);
        const { current: now, daily } = await ask(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
            '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
            '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1');
        const round = (value) => Math.round(value);
        return say(`*${[place.name, place.country].filter(Boolean).join(', ')}*\n${SKY[now.weather_code] || 'Temps inconnu'}\n` +
            `🌡️ ${round(now.temperature_2m)} °C (ressenti ${round(now.apparent_temperature)} °C)\n` +
            `↕️ Aujourd’hui : de ${round(daily.temperature_2m_min[0])} à ${round(daily.temperature_2m_max[0])} °C\n` +
            `☔ Risque de pluie : ${daily.precipitation_probability_max[0] ?? '?'} %\n💧 Humidité : ${now.relative_humidity_2m} %\n💨 Vent : ${round(now.wind_speed_10m)} km/h`);
    } catch (error) {
        console.error('Erreur .weather :', error);
        return say('❌ Le service météo ne répond pas pour le moment. Réessaie plus tard.');
    }
}

module.exports = weatherCommand;

module.exports.commands = [{ name: 'weather', run: (c) => weatherCommand(c.sock, c.chatId, c.message, c.rawArgs) }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'outils', part: 'Utile', names: ['weather'], phrases: ['météo à Lomé', 'quel temps fait-il à Kara ?'], text: 'Météo d’une ville.', example: '.weather Lomé', options: ['Deux villes du même nom : .weather Paris, France'] }
];
