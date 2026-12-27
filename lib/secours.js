// Le secours pour la musique, quand YouTube refuse ou n'a pas la bonne version : SoundCloud.
// SoundCloud est plein de remix, de versions accélérées et d'extraits de 30 secondes : chaque résultat est comparé
// à la vraie chanson (lib/versions.js), comme ceux de YouTube.
const ytdlp = require('./ytdlp');
const { recent, plain, rate, GOOD } = require('./youtubeSearch');

const list = (words) => recent(`soundcloud|${plain(words)}`, async () => (await ytdlp.searchPage('soundcloud', words)).list.map((item) => ({ ...item, source: 'soundcloud' })));

// Des titres bien écrits pour une chanson que le catalogue ne reconnaît pas avec mes mots
async function titlesFor(query) {
    return (await list(query)).map((item, i) => ({ title: item.title, ...rate(query, { ...item, youtubeRank: i }, { music: true }) }))
        .filter(({ words }) => words >= GOOD).sort((a, b) => b.score - a.score).map(({ title }) => title);
}

module.exports = { list, titlesFor };
