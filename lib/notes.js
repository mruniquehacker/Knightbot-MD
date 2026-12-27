// La note d'un résultat (YouTube ou SoundCloud) pour une demande. Aucun critère n'élimine : un live, un remix, une longue durée
// ou l'absence dans les catalogues baissent la note, c'est tout. Le meilleur part dès qu'il ressemble à la demande.
//
//   noteOf(résultat, { query, song, video })  -> { score, points, like }   song : la chanson des catalogues, ou null
//   order(résultats, demande)                 -> ceux qui ressemblent, du meilleur au moins bon
//   like : le titre ou l'artiste ressemble à la demande. clean : ni autre version, ni durée étrange.
const { rate, wordsOf, plain } = require('./youtubeSearch');
const versions = require('./versions');

const LIKE = 0.5;    // part de mes mots retrouvés
const NAMED = 0.8;   // le titre, ou l'artiste, est tout entier dans ma demande

// Secondes d'écart avec la vraie chanson
function lengthPoints(item, song, query, video) {
    if (!item.duration) return -5;
    if (song?.durations.length) {
        const gap = Math.min(...song.durations.map((duration) => Math.abs(item.duration - duration)));
        if (video) return gap <= 120 ? 5 : -10; // un clip a souvent une introduction
        if (gap <= versions.TOLERANCE) return 15 - gap / 2;
        return item.duration < 60 ? -40 : Math.max(-30, versions.TOLERANCE - gap); // moins d'une minute : un extrait
    }
    if (item.duration < 60 && !video) return -30;
    if (video || versions.LONG.test(plain(query))) return 0;
    return item.duration > 3600 ? -25 : item.duration > 1200 ? -15 : item.duration > 600 ? -6 : 0; // un chant de louange dure souvent 10 minutes
}

function noteOf(item, { query, song = null, video = false }) {
    // écrite à ma façon, ou comme dans le catalogue : la plus ressemblante des deux
    const mine = rate(query, item, { music: !video });
    const theirs = song ? rate(`${song.artist} ${song.title}`, item, { music: !video }) : mine;
    const words = Math.max(mine.words, theirs.words);
    const points = { ...(theirs.points.mots > mine.points.mots ? theirs : mine).points };
    points.mots -= 40 * (1 - words); // un mot qui manque compte plus que des millions de vues
    delete points.malus; // compté plus bas, avec toutes les versions
    points.duree = lengthPoints(item, song, query, video);

    const [artist, title] = versions.split(item.title);
    const allowed = song ? `${query} ${song.title} ${song.artist}` : query;
    let version = versions.isOther(item, allowed) ? -45 : 0;
    const asked = versions.askedVersions(query);
    if (asked.length) version += asked.every((pattern) => versions.has(pattern, `${item.title} ${item.channel || ''}`)) ? 25 : -45;
    points.version = version;
    if (song) {
        points.titre = 55 * versions.found(song.title, versions.core(item.title)) - 35;
        points.artiste = song.artist ? 15 * versions.found(song.artist, `${item.title} ${item.channel || ''}`) - (versions.hasStranger(item, song, query) ? 25 : 0) : 0;
        // je sais quelle chanson c'est : la bonne source compte plus que les vues
        points.source = (video ? [30, 20, 15, 0] : [28, 21, 14, 7, 0])[versions.tier(item, song, video)] - (video && /\baudio\b/.test(plain(item.title)) ? 15 : 0);
        points.vues = Math.max(0, points.vues) / 3;
        delete points.officiel;
        delete points.chaine;
    } else if (artist && versions.hasStranger(item, { artist: '', title: '' }, query) && wordsOf(artist).some((word) => word.length > 2 && versions.found(word, query))) {
        points.artiste = -15; // « Francis Mercier & Rema » quand je demande Rema
    }

    const named = (text) => wordsOf(text).some((word) => word.length > 2) && versions.found(text, query) >= NAMED;
    const like = words >= LIKE || named(title) || (!!artist && named(artist)) || named(versions.owner(item.channel));
    const score = Math.round(Object.values(points).reduce((total, value) => total + value, 0));
    return { score, points: Object.fromEntries(Object.entries(points).map(([name, value]) => [name, Math.round(value)])), words, like, clean: !version && points.duree > -15 };
}

const order = (items, ask) => items.map((item) => ({ ...item, ...noteOf(item, ask) })).filter(({ like }) => like).sort((a, b) => b.score - a.score);

module.exports = { noteOf, order };
