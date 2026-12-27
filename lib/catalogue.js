// Quelle chanson est demandée ? Les catalogues publics de Deezer, puis d'iTunes (sans clé) donnent le vrai titre,
// l'artiste, la durée et la pochette, même si la demande est mal écrite.
//
//   identify(mots, { titles }) -> [{ key, title, full, artist, durations, cover, words, sure }], la plus probable d'abord
//   titles : des titres trouvés ailleurs (YouTube, SoundCloud), quand mes mots seuls ne suffisent pas.
//   Vide : inconnue des catalogues. Une panne n'est pas une erreur : la chanson est alors inconnue, et c'est noté dans le terminal.
const { recent, matches, coverage, wordsOf, plain, shorter } = require('./youtubeSearch');
const { found, core, has, sameSong, askedVersions, isOther } = require('./versions');

const SURE = 0.75; // titre et artiste portent presque tous mes mots
const CLOSE = 0.6;
const SAME_SECONDS = 3;
// ce que je veux recevoir, pas un mot de la chanson
const NOISE = /\b(?:clips?|vid[ée]os?|audios?|mp3|mp4|lyrics|paroles|officiel(?:le)?|official|chanson|musique|music|son de|titre)\b/gi;

const get = async (url) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`réponse ${response.status}`);
    return response.json();
};
const SOURCES = {
    Deezer: async (words) => {
        const { data, error } = await get(`https://api.deezer.com/search?limit=20&q=${encodeURIComponent(words)}`);
        if (error) throw new Error(error.message || 'refus');
        return (data || []).map(({ title, artist, album, duration, rank }) => ({ title, artist: artist?.name, duration, cover: album?.cover_big, fame: Math.min(1, (rank || 0) / 1e6) }));
    },
    iTunes: async (words) => ((await get(`https://itunes.apple.com/search?media=music&entity=song&limit=15&term=${encodeURIComponent(words)}`)).results || [])
        .map(({ trackName, artistName, trackTimeMillis, artworkUrl100 }, i) => ({ title: trackName, artist: artistName, duration: Math.round(trackTimeMillis / 1000), cover: artworkUrl100?.replace('100x100', '600x600'), fame: Math.max(0, 0.6 - i / 20) }))
};
const ask = (source, words) => recent(`${source}|${plain(words)}`, () => SOURCES[source](words)).catch((error) => {
    console.error(`${source} ne répond pas :`, error.message);
    return [];
});

// « (Next Gen) » : peut-être une autre version. « (feat. X) » : la même
const asidesOf = (title) => [...title.matchAll(/[([]((?!feat|ft|with|avec)[^)\]]+)[)\]]/gi)].map(([, name]) => name);

// rows : dans l'ordre du catalogue
function grade(rows, query, variants) {
    const asked = wordsOf(query);
    return rows.map((row, i) => {
        const { artist, duration } = row, title = row.title && sameSong(row.title);
        if (!title || !artist || !duration) return null;
        const words = coverage(asked, matches(asked, wordsOf(`${title} ${artist}`)));
        const inArtist = found(artist, query), asides = asidesOf(title);
        // « Sip (Alcohol) » : ce qui est entre parenthèses est parfois le nom qu'on retient
        const inTitle = Math.max(found(core(title), query), ...(inArtist >= 0.8 ? asides.map((name) => found(name, query)) : []));
        // mes mots ne sont que l'artiste : son titre le plus écouté
        const byArtist = inArtist >= 0.8 && found(query, artist) >= 0.9;
        if (words < CLOSE || (!byArtist && inTitle < CLOSE)) return null;
        if (isOther({ title, channel: artist }, byArtist ? `${query} ${artist}` : query) || variants.some((pattern) => !has(pattern, title))) return null;
        const unclear = asides.filter((name) => found(name, query) < CLOSE).length;
        return { ...row, title, words, score: 60 * words + 14 * inTitle + 8 * (inArtist >= 0.8) + (byArtist ? 40 : 14) * row.fame + Math.max(0, 6 - i / 2) - 8 * unclear, clear: !unclear };
    }).filter(Boolean);
}

// Un titre, un artiste, une durée : une chanson. Les rééditions de même durée n'en font qu'une.
function group(graded) {
    const songs = [];
    for (const row of graded.sort((a, b) => b.score - a.score)) {
        const title = core(row.title);
        const same = songs.find((song) => plain(song.title) === plain(title) && plain(song.artist) === plain(row.artist) && Math.abs(song.durations[0] - row.duration) <= SAME_SECONDS);
        if (same) {
            same.full += ` ${row.title}`;
            if (row.fame > same.fame) Object.assign(same, { name: row.title, fame: row.fame, cover: row.cover || same.cover }); // le titre de la plus écoutée
        }
        else songs.push({ key: `${plain(title)}|${plain(row.artist)}|${row.duration}`, title, name: row.title, full: row.title, fame: row.fame, artist: row.artist, durations: [row.duration], cover: row.cover, words: row.words, sure: row.words >= SURE });
    }
    return songs;
}

// la version demandée, mal écrite elle aussi
const MISSPELT = [[/\b(?:rimix|remixe|remics|rmix|rimixe)\b/g, 'remix'], [/\b(?:slowd|slowded|slowet)\b/g, 'slowed'], [/\b(?:speed up|spedup|sped)\b(?! up)/g, 'sped up'], [/\b(?:akoustique|acoustik|akoustik)\b/g, 'acoustic'], [/\blaive\b/g, 'live']];
const spell = (text) => MISSPELT.reduce((words, [wrong, right]) => words.replace(wrong, right), plain(text));
const tidy = (text) => spell(text).replace(NOISE, ' ').replace(/\s+/g, ' ').trim() || plain(text);

async function identify(query, { titles = [] } = {}) {
    const words = tidy(query);
    const variants = askedVersions(words);
    const search = async (text, wanted = variants) => {
        let rows = grade(await ask('Deezer', text), words, wanted);
        if (!rows.some((row) => row.words >= SURE && row.clear)) rows = [...rows, ...grade(await ask('iTunes', text), words, wanted)];
        return rows;
    };
    const sure = (rows) => rows.some((row) => row.words >= SURE);

    let rows = await search(words);
    // un mot trop mal écrit bloque le catalogue : sans lui, un par un
    // Deezer n'a que des remix, mais il écrit bien le titre et l'artiste : iTunes a peut-être l'original
    if (!rows.some((row) => row.words >= SURE && row.clear)) {
        const near = (await ask('Deezer', words)).find(({ title, artist }) => title && artist && found(words, `${title} ${artist}`) >= SURE && found(core(title), words) >= CLOSE);
        if (near) rows = [...rows, ...grade(await ask('iTunes', `${near.artist} ${core(near.title)}`), words, variants)];
    }
    // « cœur de pirate de tiakola pour ma future go » : les derniers mots n'en font pas partie, si le début dit déjà tout le titre
    // et tout l'artiste
    if (!sure(rows)) {
        const starts = shorter(words).filter((start) => start.includes(' ')).slice(0, 6);
        const answers = await Promise.all(starts.map(async (start) => grade(await ask('Deezer', start), start, askedVersions(start))
            .filter(({ title, artist, words: said }) => said >= SURE && found(core(title), start) >= 0.8 && found(artist, start) >= 0.8)));
        const longest = answers.find((more) => more.length);
        if (longest) return group(longest);
    }
    const list = words.split(' ');
    if (!sure(rows) && !titles.length && list.length > 1 && list.length <= 7) {
        rows = [...rows, ...(await Promise.all(list.map((_, i) => ask('Deezer', list.filter((__, j) => j !== i).join(' '))))).flatMap((more) => grade(more, words, variants))];
    }
    // un titre trouvé ailleurs et bien écrit, lui : il remplace mes mots
    for (const title of titles.slice(0, 3).map(tidy)) if (!sure(rows)) rows = [...rows, ...grade(await ask('Deezer', title), title, variants)];

    // un remix, un live que le catalogue n'a pas : l'original dit au moins le titre et l'artiste, mais pas la durée
    if (variants.length && !sure(rows)) {
        const bare = variants.reduce((text, pattern) => text.replace(pattern, ' '), ` ${words} `).replace(/\s+/g, ' ').trim();
        if (bare) return (await identify(bare)).map((song) => ({ ...song, key: `${song.key}|version`, durations: [] }));
    }
    return group(rows);
}

module.exports = { identify, spell };
