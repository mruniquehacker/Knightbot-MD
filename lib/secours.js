// Le secours pour la musique, quand YouTube refuse : la même chanson sur SoundCloud, notée comme sur YouTube.
// SoundCloud est plein de remix, de versions accélérées et d'extraits de 30 secondes : le titre, l'artiste et la durée
// sont comparés à la vraie chanson (catalogue public de Deezer, sinon ce que YouTube avait trouvé).
//
//   find(mots, { known }) -> { verified, others }   verified : la même chanson. others : s'en rapproche, à proposer seulement.
//   known : le résultat YouTube qu'on n'a pas pu télécharger, s'il y en a un.
const ytdlp = require('./ytdlp');
const { rate, recent, matches, coverage, wordsOf, plain, VARIANTS, GOOD, MAX_SEND } = require('./youtubeSearch');

// Une autre version de la chanson, sauf si je l'ai demandée
const VERSIONS = [...Object.values(VARIANTS),
    /\b(?:remix|rmx|refix|rework|mashup|blend|bootleg|flip|repitched|rearranged|fast|chopped|amapiano|jersey|phonk|hardtekk|type beat|beat|acapella|acoustic|acoustique)\b/, /\blive\b/, / x /, /\bdj\b/, /\bpreview\b|\bsnippet\b|\bextrait\b/];
const SURE = 0.75; // la chanson de Deezer doit porter presque tous mes mots, artiste compris
const near = (a, b) => Math.abs(a - b) <= Math.max(8, 0.05 * b);
const found = (words, text) => { const asked = wordsOf(words); return asked.length ? coverage(asked, matches(asked, wordsOf(text))) : 0; };
// « Calm Down (Official Music Video) ft. X » -> « Calm Down »
const core = (title) => String(title).replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s(?:feat|ft)\b.*$/i, ' ').replace(/["“”]/g, ' ').trim() || String(title);

// La vraie chanson : { title, artist, durations }. null : inconnue, la durée ne peut pas être vérifiée.
async function reference(query, known) {
    // YouTube a donné la bonne vidéo : son titre précise ma demande, fautes comprises
    const asked = known ? `${core(known.title)} ${found(known.channel || '', known.title) > 0.5 ? '' : known.channel || ''}`.replace(/official|vevo| - topic/gi, ' ').trim() : query;
    try {
        const response = await fetch(`https://api.deezer.com/search?limit=15&q=${encodeURIComponent(asked)}`, { signal: AbortSignal.timeout(8000) });
        const { data, error } = await response.json();
        if (error) throw new Error(error.message || 'refus');
        const songs = (data || []).filter(({ title, artist, duration }) => title && artist?.name && duration)
            .map((song, i) => ({ title: song.title, artist: song.artist.name, duration: song.duration, ...rate(asked, { title: song.title, channel: song.artist.name, duration: song.duration, youtubeRank: i }, { music: true }) }))
            // « King Nasir Dance Phonk » n'est pas « king nasir dance », et un nom d'artiste seul ne dit pas quelle chanson
            .filter((song) => found(core(song.title), asked) >= GOOD && !VERSIONS.some((pattern) => pattern.test(` ${plain(song.title)} `) && !pattern.test(` ${plain(asked)} `)))
            .sort((a, b) => b.score - a.score);
        const [best] = songs;
        if (best && best.words >= SURE) {
            const same = songs.filter((song) => plain(core(song.title)) === plain(core(best.title)) && plain(song.artist) === plain(best.artist));
            return { title: core(best.title), artist: best.artist, durations: same.map(({ duration }) => duration), names: same.map(({ title, artist }) => `${title} ${artist}`).join(' ') };
        }
    } catch (error) {
        console.error('Deezer ne répond pas, durée comparée à YouTube :', error.message);
    }
    if (!known?.duration) return null;
    const [artist, ...rest] = core(known.title).split(/\s[-–—]\s/);
    return rest.length ? { title: rest.join(' '), artist, durations: [known.duration] } : { title: core(known.title), artist: known.channel || '', durations: [known.duration] };
}

// « Francis Mercier & Magic System - Premier Gaou » : un autre nom devant le titre, c'est la version de quelqu'un d'autre.
// Un invité (« feat. ») ne compte pas.
function hasStranger(item, song, query) {
    const [artists, ...rest] = String(item.title).split(/\s[-–—]\s/);
    if (!rest.length) return false;
    const known = `${song.names || ''} ${song.artist} ${song.title} ${query}`;
    return wordsOf(artists.replace(/\s(?:feat|ft)\b.*$/i, '')).some((word) => word.length > 2 && !/^\d+$/.test(word) && !found(word, known));
}

// Est-ce la même chanson, dans la même version ?
function isSame(item, song, query) {
    const text = `${item.title} ${item.channel || ''}`, title = ` ${plain(item.title)} `, wanted = ` ${plain(`${query} ${song.title} ${song.artist}`)} `;
    // « Vérité (Jefe) » : entre parenthèses, c'est l'album, pas le titre
    return found(song.title, core(item.title)) >= 0.8 && (!song.artist || found(song.artist, text) >= 0.8)
        && !hasStranger(item, song, query)
        && !!item.duration && song.durations.some((duration) => near(item.duration, duration))
        && !VERSIONS.some((pattern) => pattern.test(title) !== pattern.test(wanted) && (pattern.test(title) || pattern.test(` ${plain(query)} `)));
}

async function findNow(query, known) {
    const song = await reference(query, known);
    const words = song ? `${song.artist} ${song.title}` : known ? `${core(known.title)} ${known.channel || ''}`.trim() : query;
    const { list } = await ytdlp.searchPage('soundcloud', words);
    const asked = song || known ? words : query;
    const rated = list.map((item, i) => ({ ...item, source: 'soundcloud', ...rate(asked, { ...item, youtubeRank: i }, { music: true }) }))
        // moins de 35 secondes : un extrait, sauf si la chanson est vraiment courte
        .filter((item) => item.words >= GOOD && !(item.duration > MAX_SEND) && !(item.duration < 35 && !song?.durations.some((duration) => duration < 40)))
        .sort((a, b) => b.score - a.score);
    const verified = song ? rated.filter((item) => isSame(item, song, query)) : [];
    return { song, verified, others: rated.filter((item) => !verified.includes(item)) };
}

const find = (query, { known } = {}) => recent(`secours|${plain(query)}|${known?.id || ''}`, () => findNow(query, known));

module.exports = { find };
