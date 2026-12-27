// Ce qu'on sait d'un résultat (YouTube ou SoundCloud) : son titre, son artiste, sa version. La note est dans lib/notes.js.
const { matches, coverage, wordsOf, plain, VARIANTS, LONG } = require('./youtubeSearch');

const TOLERANCE = 10; // secondes

// Une autre version de la chanson, sauf si je l'ai demandée
const VERSIONS = [...Object.values(VARIANTS),
    /\b(?:remix|rmx|refix|rework)\b/, /\b(?:mashup|blend|medley)\b/, /\bbootleg\b/, /\bflip\b/, /\b(?:repitched|rearranged|chopped)\b/, /\bfast\b/, /\bamapiano\b/, /\bjersey\b/, /\bphonk\b/, /\bhardtekk\b/,
    /\bbeat\b/, /\bacapella\b/, /\b(?:acoustic|acoustique)\b/, /\blo ?fi\b/, /\b8d\b/, /\bbass boosted\b/, /\bextended\b/, /\bmix\b/, /\b(?:8 bit|16 bit|emulation|tribute|originally performed|made famous|in the style of)\b/,
    /\b(?:live|concert|session|unplugged|performance)\b/, / x /, /\bdj\b/, /\b(?:preview|snippet|extrait|teaser|trailer|short|shorts|status|ringtone|sonnerie)\b/];
// Une chaîne qui ne publie que des reprises, des karaokés...
const CHANNELS = [VARIANTS.cover, VARIANTS.karaoke, VARIANTS['sped up'], VARIANTS.slowed, VARIANTS.meme, VARIANTS.reaction, /\bremix(?:es|er)?\b/, /\btribute\b/];

const has = (pattern, text) => pattern.test(` ${plain(text)} `);
const near = (a, b) => Math.abs(a - b) <= TOLERANCE;
const found = (words, text) => { const asked = wordsOf(words); return asked.length ? coverage(asked, matches(asked, wordsOf(text))) : 0; };
// « Calm Down (Official Music Video) ft. X » -> « Calm Down »
const core = (title) => String(title).replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s(?:feat|ft)\b.*$/i, ' ').replace(/["“”]/g, ' ').replace(/\s+/g, ' ').trim() || String(title);
// « Artiste - Titre » -> [artiste, titre]
const split = (title, whole = false) => { const text = whole ? String(title) : core(title), [artist, ...rest] = text.split(/\s[-–—|]\s/); return rest.length ? [artist, rest[0]] : [null, text]; };

const askedVersions = (query) => VERSIONS.filter((pattern) => has(pattern, query));
// « Radio Edit », « Remastered 2011 » : la même chanson
const sameSong = (title) => String(title).replace(/[([]?\b(?:radio edit|album version|original mix|original version|single version|(?:\d{4} )?remaster(?:ed|isé)?(?: \d{4})?)\b[)\]]?/gi, ' ').replace(/\s+/g, ' ').trim() || String(title);
// allowed : ma demande, le vrai titre et l'artiste (« Beat It », « DJ Kerozen »)
const isOther = (item, allowed) => VERSIONS.some((pattern) => has(pattern, sameSong(item.title)) && !has(pattern, allowed))
    || CHANNELS.some((pattern) => has(pattern, item.channel || '') && !has(pattern, allowed));

// « Francis Mercier & Magic System - Premier Gaou » : un autre nom devant le titre, c'est la version de quelqu'un d'autre.
// Un invité (« feat. ») ne compte pas.
function hasStranger(item, song, query) {
    const [artists, ...rest] = String(item.title).split(/\s[-–—]\s/);
    if (!rest.length) return false;
    const known = `${song.full || ''} ${song.artist} ${song.title} ${query}`;
    return wordsOf(artists.replace(/\s(?:feat|ft)\b.*$/i, '')).some((word) => word.length > 2 && !/^\d+$/.test(word) && !found(word, known));
}

// « RemaVEVO », « Rema - Topic » -> « rema »
const owner = (channel) => plain(channel).replace(/\b(?:official|officiel|vevo|topic|music|musique|tv|channel|chaine)\b|vevo\b/g, ' ').replace(/\s+/g, ' ').trim();

const OFFICIAL = /\b(?:official|officiel|oficial)\b/;
// L'ordre voulu : 0 audio officiel, 1 chaîne de l'artiste, 2 clip officiel, 3 paroles, 4 le reste. Pour une vidéo, le clip d'abord.
function tier(item, song, video) {
    const title = plain(item.title), channel = String(item.channel || '');
    const names = wordsOf(owner(channel)), artist = wordsOf(song.artist);
    const mine = names.length > 0 && artist.length > 0 && (names.join('') === artist.join('') || names.every((word) => artist.includes(word)));
    const clip = OFFICIAL.test(title) && !/\baudio\b/.test(title);
    if (video) return clip && mine ? 0 : clip ? 1 : mine && !item.song && !/ - topic$/i.test(channel) ? 2 : 3;
    if (item.song || / - topic$/i.test(channel) || (/\baudio\b/.test(title) && (mine || OFFICIAL.test(title)))) return 0;
    return mine ? 1 : clip ? 2 : /\b(?:lyrics?|paroles?)\b/.test(title) ? 3 : 4;
}

module.exports = { VERSIONS, TOLERANCE, LONG, has, near, found, core, sameSong, split, owner, askedVersions, isOther, hasStranger, tier };
