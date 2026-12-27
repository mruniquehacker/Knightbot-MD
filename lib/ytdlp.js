// Téléchargement audio/vidéo via yt-dlp (YouTube, TikTok, Instagram, etc.)
// Remplace les API communautaires instables utilisées jusqu'ici par .song/.play/.video/.tiktok/.instagram.
//
// Prérequis sur le serveur qui exécute le bot : yt-dlp et ffmpeg installés
// (`pip install -U "yt-dlp[default]"` : avec yt-dlp-ejs, pour YouTube ; `ffmpeg` déjà requis par les stickers).

const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');
const os = require('os');
const youtubeGate = require('./youtubeGate');

const execFileAsync = promisify(execFile);
const BINARY = process.env.YTDLP_PATH || 'yt-dlp';

let version = null; // mis en cache après le premier essai réussi ('' : pas installé)
let asking = null;

// Demandé dès le démarrage du bot (lib/connection.js) : la première chanson n'attend pas la réponse (plus d'1 seconde)
async function isAvailable() {
    if (version === null) {
        asking ||= execFileAsync(BINARY, ['--version'], { timeout: 10000 }).then(({ stdout }) => stdout.trim() || 'inconnue', () => '');
        version = await asking;
        asking = null;
    }
    return !!version;
}

// Les options de TOUS les appels à yt-dlp, à ce seul endroit.
// YouTube cache ses vidéos derrière de petits calculs en JavaScript. Pour les résoudre, yt-dlp a besoin :
//   - d'un moteur : Node, celui qui fait déjà tourner le bot (son chemin exact, où qu'il soit installé) ;
//   - d'un résolveur : fourni avec yt-dlp, sinon téléchargé une fois depuis GitHub.
// Ces deux options n'existent que depuis la version 2025.11.12.
const JS_ENGINE = ['--js-runtimes', `node:${process.execPath}`, '--remote-components', 'ejs:github'];
// Le lecteur intégré aux autres sites est moins souvent refusé (« Sign in to confirm you're not a bot »)
const PLAYERS = ['--extractor-args', 'youtube:player_client=default,web_embedded'];
const OLDEST = '2025.11.12';
const YOUTUBE = /^ytsearch|^https?:\/\/(?:[\w-]+\.)*(?:youtube\.com|youtu\.be|youtube-nocookie\.com)(?:[/?#]|$)/i;
// Tout appel à yt-dlp passe ici. Ceux qui vont chez YouTube attendent leur tour (lib/youtubeGate.js).
function run(args, options) {
    const youtube = args.some((arg) => YOUTUBE.test(arg));
    const call = () => execFileAsync(BINARY, [
        ...(version >= OLDEST && /^\d{4}\./.test(version) ? JS_ENGINE : []), ...PLAYERS,
        // les avertissements de YouTube disent si le moteur manque
        ...args.filter((arg) => !youtube || arg !== '--no-warnings')
    ], { maxBuffer: 50 * 1024 * 1024, ...options });
    return youtube ? youtubeGate.run(call) : call();
}

const NOT_INSTALLED_MESSAGE =
    `yt-dlp n'est pas installé sur ce serveur. L'administrateur du bot doit lancer : pip install -U "yt-dlp[default]"`;

function looksLikeUrl(text) {
    return /^https?:\/\//i.test(String(text || '').trim());
}

// Erreur déjà écrite en mots simples : son message peut partir dans WhatsApp tel quel.
// general : vaut pour toutes les vidéos (Internet coupé, disque plein...), en essayer une autre ne sert à rien.
// blocked : YouTube refuse le bot pour le moment (lib/youtubeGate.js). refused : YouTube cache ce qu'on lui demande.
class DownloadError extends Error {
    constructor(message, { general = false, blocked = false, refused = false } = {}) {
        super(message);
        Object.assign(this, { general, blocked, refused });
    }
}
const INSTALL = 'Problème d’installation sur le serveur du bot (moteur JavaScript), pas une panne de YouTube. Le détail est dans le terminal.';
const CLOSED = 'YouTube est indisponible pour le moment. Réessaie dans quelques minutes.';

const REASONS = [
    [/Unsupported URL|is not a valid URL/i, "Ce lien n'est pas reconnu par le bot."],
    [/Sign in to confirm (you.?re not a bot|it.?s you)/i, 'YouTube demande une vérification que le bot ne peut pas faire ici. Réessaie plus tard ou avec une autre vidéo.', { general: true }],
    [/age[- ]restricted|confirm your age/i, 'Cette vidéo est restreinte par âge, le bot ne peut pas la récupérer.'],
    [/members[- ]only|Join this channel/i, 'Cette vidéo est réservée aux abonnés payants de la chaîne.'],
    [/Private video|video is private|account is private/i, 'Ce contenu est privé.'],
    [/(not|n.t) (made this video )?available (in|from) your (country|location)|geo.?restrict/i, "Cette vidéo n'est pas autorisée dans ce pays."],
    [/live event will begin|Premieres in/i, "Cette vidéo n'a pas encore commencé."],
    [/Video unavailable|has been removed|no longer available/i, "Cette vidéo n'est plus disponible."],
    [/empty media response|login[_ ]required|--cookies/i, 'Ce contenu est privé, ou le site demande d’être connecté pour le voir.'],
    [/No video results|no results found/i, 'Aucun résultat trouvé.'],
    [/DRM protected/i, 'Ce son est protégé, le bot ne peut pas le récupérer.'],
    [/HTTP Error 404/i, "Ce contenu n'existe plus (lien mort)."],
    [/HTTP Error 429|Too Many Requests/i, 'Le site trouve qu’on lui demande trop de choses. Réessaie dans quelques minutes.', { general: true }],
    [/name resolution|getaddrinfo|Failed to resolve|Network is unreachable|Connection (refused|reset)/i, 'Le bot n’arrive pas à joindre le site. Vérifie la connexion Internet du serveur.', { general: true }],
    [/No space left/i, "Il n'y a plus de place sur le disque du serveur.", { general: true }],
    [/ff(?:mpeg|probe)[^\n]*not found/i, 'Le fichier est arrivé, mais ffmpeg manque sur le serveur pour le préparer.', { general: true }],
    [/ffmpeg|ffprobe/i, 'Le fichier est arrivé, mais il n’a pas pu être préparé pour WhatsApp.'],
    [/ETIMEDOUT|timed? ?out/i, 'Le téléchargement a pris trop de temps et a été arrêté.'],
    [/HTTP Error 40[13]|Forbidden|needs to be reloaded|format is not available|data blocks|file is empty/i, 'Le site refuse de donner ce contenu pour le moment, même en essayant d’autres formats. Réessaie dans quelques minutes, ou avec un autre titre.']
];
// Refus où un autre format, ou une autre façon de demander, peut marcher
const WORTH_RETRYING = /HTTP Error 40[13]|Forbidden|needs to be reloaded|format is not available|data blocks|file is empty/i;

const rawText = youtubeGate.errorText;
const RETRY_MS = 2000; // YouTube bloque : 2 s, puis 4 s avant de redemander

// Traduit une erreur de yt-dlp en mots simples. Le texte technique, en anglais, reste dans le terminal du bot.
function friendlyError(error) {
    if (error instanceof DownloadError) return error;
    const raw = rawText(error);
    if (error?.code === 'ENOENT') return new DownloadError(NOT_INSTALLED_MESSAGE, { general: true });
    const solver = youtubeGate.SOLVER.test(youtubeGate.rawText(error)) && (error.closed || WORTH_RETRYING.test(raw));
    console.error('yt-dlp :', (solver ? youtubeGate.rawText(error).trim() : raw).slice(0, 900));
    if (solver) return new DownloadError(INSTALL, { general: true, blocked: !!error.closed });
    if (error?.closed) return new DownloadError(CLOSED, { blocked: true });
    if (error?.killed) return new DownloadError('Le téléchargement a pris trop de temps et a été arrêté.');
    const reason = REASONS.find(([pattern]) => pattern.test(raw));
    return new DownloadError(...(reason ? reason.slice(1) : [ 'Ce contenu n’a pas pu être récupéré. Réessaie dans quelques minutes, ou avec un autre lien.']));
}

// D'autres lecteurs de YouTube (sans effet sur les autres sites) : ils remplacent PLAYERS, donné avant
const OTHER_PLAYERS = ['--extractor-args', 'youtube:player_client=mweb,android_vr'];

// Lance yt-dlp avec chaque façon de demander, l'une après l'autre, tant que le site refuse. `between` nettoie entre deux essais.
async function runWithFallbacks(attempts, options, between = () => { }) {
    const left = [...attempts];
    for (let i = 1; ; i++) {
        try {
            return await run(left.shift(), options);
        } catch (error) {
            if (!left.length || error.killed || !(error.closed || WORTH_RETRYING.test(rawText(error)))) throw error;
            console.error(`yt-dlp : refusé (essai ${i} sur ${attempts.length}), le bot essaie autrement.`);
            between();
            if (!error.closed) continue;
            // « Sign in to confirm you're not a bot » : un autre lecteur passe souvent (vu en vrai le 27/12/2026), il vient donc d'abord
            const other = left.findIndex((args) => args.includes(OTHER_PLAYERS[1]));
            if (other > 0) left.unshift(...left.splice(other, 1));
            await new Promise((resolve) => setTimeout(resolve, RETRY_MS * i));
        }
    }
}

// Récupère les infos (titre, durée, miniature, lien final) SANS télécharger.
async function fetchInfo(query, { timeout = 30000 } = {}) {
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE, { general: true });
    const args = ['--dump-json', '--no-playlist', '--no-warnings', '--skip-download', query];
    try {
        const { stdout } = await runWithFallbacks([args, [...OTHER_PLAYERS, ...args], args], { timeout });
        const firstLine = stdout.split('\n').find((l) => l.trim());
        if (!firstLine) throw new DownloadError('Aucun résultat trouvé.');
        return JSON.parse(firstLine);
    } catch (error) {
        throw friendlyError(error);
    }
}

// Une ligne de réponse = un élément ; une ligne illisible n'empêche pas les autres
const readLines = (stdout) => stdout.split('\n').filter((l) => l.trim())
    .map((l) => { try { return JSON.parse(l); } catch (_e) { return null; } }).filter(Boolean);

// ---------------------------------------------------------------------------
// Recherche (notée et choisie par lib/youtubeSearch.js)
// ---------------------------------------------------------------------------

const SOURCES = {
    youtube: (words) => [`ytsearch10:${words}`],
    page: (words) => ['--playlist-end', '10', `https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`],
    soundcloud: (words) => [`scsearch10:${words}`],
    music: (words) => ['--playlist-end', '10', `https://music.youtube.com/search?q=${encodeURIComponent(words)}`]
};
const textOf = (node) => (node?.runs || []).map(({ text }) => text).join('').trim();
// Tous les morceaux de ce nom, où qu'ils soient dans la réponse de YouTube
function pick(node, name, found = []) {
    if (Array.isArray(node)) node.forEach((value) => pick(value, name, found));
    else if (node && typeof node === 'object') for (const [key, value] of Object.entries(node)) { if (key === name) found.push(value); pick(value, name, found); }
    return found;
}
const secondsOf = (text) => { const found = /(?:^|\s)(?:(\d+):)?(\d{1,2}):(\d\d)(?:$|\s)/.exec(text); return found ? Number(found[1] || 0) * 3600 + Number(found[2]) * 60 + Number(found[3]) : null; };
const countOf = (text) => { const found = /([\d.,]+)\s*([KMB])?\s+(?:plays|views)/i.exec(text); return found ? Math.round(parseFloat(found[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[found[2]?.toUpperCase()] || 1)) : null; };

// YouTube Music : yt-dlp ne garde que le titre. L'artiste, la durée et les écoutes sont dans la réponse brute.
function readMusic(page) {
    const rows = new Map();
    for (const row of pick(page, 'musicResponsiveListItemRenderer')) {
        const id = row.playlistItemData?.videoId;
        if (!id) continue;
        const [title, ...rest] = pick(row.flexColumns, 'musicResponsiveListItemFlexColumnRenderer').map(({ text }) => textOf(text));
        const parts = rest.join(' • ').split(' • ');
        const kind = /^(?:Song|Video|Episode)$/.test(parts[0]) ? parts.shift() : null;
        const details = rest.join(' ');
        rows.set(id, { id, title, channel: parts[0] || null, duration: secondsOf(details), views: countOf(details), song: kind === 'Song' || (!kind && / plays/.test(details)) });
    }
    return rows;
}

/**
 * Cherche sans télécharger : { source, list, corrected, hidden }.
 * list : [{ id, title, channel, duration, views, verified, live, song }] ; SoundCloud : url et image en plus. corrected : l'orthographe proposée par YouTube.
 * hidden : YouTube cache ses résultats (« Confirm your age »). yt-dlp ne le dit pas : il renvoie zéro résultat et « réussi ».
 */
async function searchPage(source, words, { timeout = source === 'soundcloud' ? 60000 : 25000 } = {}) { // SoundCloud : 12 s, et 50 s la première fois
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE, { general: true });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytrecherche-')); // les réponses brutes de YouTube
    try {
        const args = ['--flat-playlist', '--dump-json', '--no-warnings', '--write-pages', ...SOURCES[source](words)];
        const { stdout } = await runWithFallbacks([args, args, args], { timeout, cwd: dir });
        if (source === 'soundcloud') {
            const list = readLines(stdout).filter(({ id }) => /^\d+$/.test(id)).map((item) => ({
                id: item.id, title: item.title || 'Sans titre', channel: item.artist && item.artist !== item.uploader ? `${item.artist}, ${item.uploader}` : item.uploader || null,
                duration: Math.round(item.duration) || null, views: item.view_count || null, url: item.webpage_url || item.url, thumbnail: item.thumbnails?.find(({ id }) => id === 't300x300')?.url
            }));
            return { source, list };
        }
        const pages = fs.readdirSync(dir).filter((name) => /search/.test(name) && name.endsWith('.dump'))
            .map((name) => { try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch (_e) { return null; } }).filter(Boolean); // les pages web ne sont pas du JSON
        const songs = source === 'music' ? readMusic(pages) : new Map();
        const list = readLines(stdout).filter(({ id, ie_key: site }) => /^[\w-]{11}$/.test(id) && (!site || site === 'Youtube')).map((item) => ({
            id: item.id, title: item.title || songs.get(item.id)?.title || 'Sans titre', channel: item.channel || item.uploader || songs.get(item.id)?.channel || null,
            duration: item.duration || songs.get(item.id)?.duration || null, views: item.view_count || songs.get(item.id)?.views || null,
            verified: !!item.channel_is_verified, live: /^is_(?:live|upcoming)$/.test(item.live_status || ''), song: !!songs.get(item.id)?.song
        }));
        const [fix] = pages.flatMap((page) => [...pick(page, 'showingResultsForRenderer'), ...pick(page, 'didYouMeanRenderer')]);
        const hidden = !list.length && /Confirm your age|may be inappropriate/i.test(JSON.stringify(pages));
        if (hidden) console.error(`yt-dlp : YouTube cache les résultats de cette recherche (${source}) et demande de confirmer son âge.`);
        return { source, list, corrected: textOf(fix?.correctedQuery) || null, hidden };
    } catch (error) {
        throw friendlyError(error);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// L'orthographe que YouTube propose quand on tape dans sa barre de recherche. null : aucune idée.
async function suggest(words) {
    const response = await youtubeGate.run(() => fetch(`https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(words)}`, { signal: AbortSignal.timeout(5000) }));
    if (!response.ok) return null;
    return JSON.parse(await response.text())[1]?.[0] || null;
}

// Photos et vidéos d'une publication (Instagram), sans les télécharger : [{ video, url }]
async function fetchPost(url, { timeout = 45000 } = {}) {
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE, { general: true });
    let stdout;
    try {
        ({ stdout } = await run(['--dump-json', '--no-warnings', '--ignore-no-formats-error', url], { timeout }));
    } catch (error) {
        if (!error.stdout?.trim()) throw friendlyError(error);
        stdout = error.stdout; // un élément illisible n'empêche pas les autres
    }
    const items = readLines(stdout).map((info) => {
        // une vidéo complète (pas en morceaux), la plus petite d'au moins 480 points de haut ; une photo n'a que des aperçus
        const videos = (info.formats || []).filter((f) => f.vcodec !== 'none' && f.ext === 'mp4' && /^https?$/.test(f.protocol || 'https'))
            .sort((a, b) => (a.height || 0) - (b.height || 0));
        const video = videos.find((f) => (f.height || 0) >= 480) || videos[videos.length - 1];
        const photo = (info.thumbnails || []).slice(-1)[0];
        return video ? { video: true, url: video.url } : photo ? { video: false, url: photo.url } : null;
    }).filter(Boolean);
    if (!items.length) throw new DownloadError('Aucune photo ni vidéo trouvée dans cette publication.');
    return items;
}

// Formats demandés, dans l'ordre. Le premier est le meilleur ; les suivants passent souvent quand il est refusé (403) :
// la même chose en petits morceaux (HLS), puis un seul fichier déjà complet avec un autre lecteur.
// Trop lourd : une qualité plus basse. Le son est pris tel quel, en m4a, que WhatsApp lit sur Android et iPhone : rien à convertir.
function formatAttempts(kind, maxHeight, maxSizeMb, duration) {
    if (kind === 'image') return [[]]; // une photo : pas de choix
    if (kind === 'audio') {
        const raw = ['--fixup', 'never']; // lib/audioFile.js refait le fichier de toute façon
        return [
            [...raw, '-f', `ba[ext=m4a][filesize<${maxSizeMb}M]/wa[ext=m4a]/ba[ext=mp3]/ba/b`],
            [...raw, '-f', 'ba[protocol^=m3u8]/ba[ext=m4a]/b'], [...raw, ...OTHER_PLAYERS, '-f', 'ba[ext=m4a]/ba/b']
        ];
    }
    const low = `[height<=${maxHeight}]`, light = `[filesize<${maxSizeMb}M]`, mp4 = ['--merge-output-format', 'mp4', '-N', '4'];
    const h264 = "[vcodec~='^(avc1|h264)']"; // lu par tous les téléphones, contrairement à l'AV1 que YouTube met en premier
    const any = `bv*${low}${light}+ba/b${low}${light}/best${light}/best${low}/best`;
    // le son prend sa part du poids : 1 Mo par minute
    const sound = Math.ceil(duration ? Math.min(duration / 60 * 1.05 + 1, maxSizeMb * 0.4) : maxSizeMb * 0.3), picture = maxSizeMb - sound;
    const fit = (field) => `bv*${h264}${low}[${field}<${picture}M]+ba[ext=m4a][filesize<${sound}M]/bv*${h264}${low}[${field}<${picture}M]+wa[ext=m4a]`;
    return [
        ['-f', `${fit('filesize')}/${fit('filesize_approx')}/b${h264}${low}${light}/wv*${h264}[height>=144]+wa[ext=m4a]/${any}`, ...mp4],
        ['-f', `bv*[protocol^=m3u8]${h264}${low}+ba[protocol^=m3u8]/b[protocol^=m3u8]${low}/b${low}`, ...mp4],
        [...OTHER_PLAYERS, '-f', `b${low}/bv*${low}+ba/b`, ...mp4]
    ];
}

// Télécharge réellement le média (le son tel quel, ou une vidéo mp4 plafonnée en qualité/poids)
// et renvoie le chemin du fichier obtenu, à nettoyer avec cleanup() une fois envoyé.
async function downloadMedia(query, { kind, maxHeight = 720, maxSizeMb = 60, duration, maxDuration, once = false, tmpRoot, timeout = 180000 } = {}) {
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE, { general: true });
    const dir = fs.mkdtempSync(path.join(tmpRoot || os.tmpdir(), 'ytdlp-'));
    // durée inconnue avant le téléchargement : yt-dlp refuse lui-même une vidéo trop longue ou un direct
    const limit = maxDuration ? ['--match-filters', `duration<=?${maxDuration} & !is_live`] : [];
    const common = [...limit, '--no-playlist', '--no-warnings', '-o', path.join(dir, '%(id)s.%(ext)s'), '--print', 'after_move:filepath', query];
    const attempts = formatAttempts(kind, maxHeight, maxSizeMb, duration).slice(0, once ? 1 : undefined).map((format) => [...format, ...common]);
    const empty = () => fs.readdirSync(dir).forEach((name) => fs.rmSync(path.join(dir, name), { recursive: true, force: true }));

    try {
        const { stdout } = await runWithFallbacks(attempts, { timeout }, empty);
        const filePath = stdout.trim().split('\n').filter(Boolean).pop();
        if (!filePath || !fs.existsSync(filePath)) throw new DownloadError('Le fichier est introuvable après le téléchargement.');
        return { filePath, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
    } catch (error) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw friendlyError(error);
    }
}

// Enlève les accents et la ponctuation pour comparer des mots-clés sans se soucier de la casse/accents.
function normalizeText(text) {
    return String(text || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

// Liste les vidéos récentes d'une chaîne/compte (playlist "à plat", sans télécharger), pour pouvoir
// chercher une vidéo par mots-clés sur une chaîne nommée (ex. ".tiktok chaîne family tiakola speed").
async function listChannelVideos(channelUrl, { limit = 25, timeout = 30000 } = {}) {
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE, { general: true });
    try {
        const { stdout } = await run(['--flat-playlist', '--dump-json', '--no-warnings', '--playlist-end', String(limit), channelUrl], { timeout });
        return readLines(stdout);
    } catch (error) {
        throw friendlyError(error);
    }
}

// Choisit, parmi les vidéos d'une chaîne (triées du plus récent au plus ancien), celle dont le
// titre/la description contient le plus de mots-clés demandés. Retourne null si aucune ne matche.
function bestKeywordMatch(videos, keywords) {
    const normKeywords = (keywords || []).map(normalizeText).filter(Boolean);
    if (!normKeywords.length) return videos[0] || null;
    let best = null;
    let bestScore = 0;
    for (const video of videos) {
        const haystack = normalizeText(`${video.title || ''} ${video.description || ''}`);
        const score = normKeywords.reduce((acc, kw) => acc + (haystack.includes(kw) ? 1 : 0), 0);
        if (score > bestScore) { bestScore = score; best = video; }
    }
    return bestScore > 0 ? best : null;
}

module.exports = {
    BINARY, OLDEST, isAvailable, looksLikeUrl, searchPage, suggest, fetchInfo, fetchPost, downloadMedia, DownloadError, NOT_INSTALLED_MESSAGE,
    normalizeText, listChannelVideos, bestKeywordMatch
};
