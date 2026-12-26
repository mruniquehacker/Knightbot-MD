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

const execFileAsync = promisify(execFile);
const BINARY = process.env.YTDLP_PATH || 'yt-dlp';

let version = null; // mis en cache après le premier essai réussi ('' : pas installé)

async function isAvailable() {
    if (version === null) {
        try {
            version = (await execFileAsync(BINARY, ['--version'], { timeout: 10000 })).stdout.trim() || 'inconnue';
        } catch (_error) {
            version = '';
        }
    }
    return !!version;
}

// YouTube cache ses vidéos derrière de petits calculs en JavaScript. yt-dlp sait les résoudre (yt-dlp-ejs, fourni avec lui)
// s'il a un moteur : Deno s'il est installé, et sinon Node, celui qui fait déjà tourner le bot. Sans moteur, YouTube finit
// par refuser les fichiers (erreur 403). L'option n'existe que depuis la version 2025.11.12.
const JS_ENGINE = ['--js-runtimes', `node:${process.execPath}`];
const run = (args, options) => execFileAsync(
    BINARY, [...(version >= '2025.11.12' && /^\d{4}\./.test(version) ? JS_ENGINE : []), ...args], { maxBuffer: 50 * 1024 * 1024, ...options }
);

const NOT_INSTALLED_MESSAGE =
    "yt-dlp n'est pas installé sur ce serveur. L'administrateur du bot doit lancer : pip install -U yt-dlp";

function looksLikeUrl(text) {
    return /^https?:\/\//i.test(String(text || '').trim());
}

// "Tiakola Cœur de pirate" -> "ytsearch1:Tiakola Cœur de pirate" ; un lien reste tel quel
function toSearchQuery(text) {
    const trimmed = String(text || '').trim();
    return looksLikeUrl(trimmed) ? trimmed : `ytsearch1:${trimmed}`;
}

// Erreur déjà écrite en mots simples : son message peut partir dans WhatsApp tel quel.
class DownloadError extends Error { }

const REASONS = [
    [/Unsupported URL|is not a valid URL/i, "Ce lien n'est pas reconnu par le bot."],
    [/Sign in to confirm (you.?re not a bot|it.?s you)/i, 'YouTube demande une vérification que le bot ne peut pas faire ici. Réessaie plus tard ou avec une autre vidéo.'],
    [/age[- ]restricted|confirm your age/i, 'Cette vidéo est restreinte par âge, le bot ne peut pas la récupérer.'],
    [/members[- ]only|Join this channel/i, 'Cette vidéo est réservée aux abonnés payants de la chaîne.'],
    [/Private video|video is private|account is private/i, 'Ce contenu est privé.'],
    [/(not|n.t) (made this video )?available (in|from) your (country|location)|geo.?restrict/i, "Cette vidéo n'est pas autorisée dans ce pays."],
    [/live event will begin|Premieres in/i, "Cette vidéo n'a pas encore commencé."],
    [/Video unavailable|has been removed|no longer available/i, "Cette vidéo n'est plus disponible."],
    [/empty media response|login[_ ]required|--cookies/i, 'Ce contenu est privé, ou le site demande d’être connecté pour le voir.'],
    [/No video results|no results found/i, 'Aucun résultat trouvé.'],
    [/HTTP Error 404/i, "Ce contenu n'existe plus (lien mort)."],
    [/HTTP Error 429|Too Many Requests/i, 'Le site trouve qu’on lui demande trop de choses. Réessaie dans quelques minutes.'],
    [/name resolution|getaddrinfo|Failed to resolve|Network is unreachable|Connection (refused|reset)/i, 'Le bot n’arrive pas à joindre le site. Vérifie la connexion Internet du serveur.'],
    [/No space left/i, "Il n'y a plus de place sur le disque du serveur."],
    [/ffmpeg|ffprobe/i, 'Le fichier est arrivé, mais il n’a pas pu être préparé pour WhatsApp.'],
    [/ETIMEDOUT|timed? ?out/i, 'Le téléchargement a pris trop de temps et a été arrêté.'],
    [/HTTP Error 40[13]|Forbidden|needs to be reloaded|format is not available|data blocks|file is empty/i, 'Le site refuse de donner ce contenu pour le moment, même en essayant d’autres formats. Réessaie dans quelques minutes, ou avec un autre titre.']
];
// Refus où un autre format, ou une autre façon de demander, peut marcher
const WORTH_RETRYING = /HTTP Error 40[13]|Forbidden|needs to be reloaded|format is not available|data blocks|file is empty|not a bot/i;

const rawText = (error) => String(error?.stderr?.trim() || error?.message || error || '');

// Traduit une erreur de yt-dlp en mots simples. Le texte technique, en anglais, reste dans le terminal du bot.
function friendlyError(error) {
    if (error instanceof DownloadError) return error;
    const raw = rawText(error);
    if (error?.code === 'ENOENT') return new DownloadError(NOT_INSTALLED_MESSAGE);
    console.error('yt-dlp :', raw.slice(0, 600));
    if (error?.killed) return new DownloadError('Le téléchargement a pris trop de temps et a été arrêté.');
    const reason = REASONS.find(([pattern]) => pattern.test(raw));
    return new DownloadError(reason ? reason[1] : 'Ce contenu n’a pas pu être récupéré. Réessaie dans quelques minutes, ou avec un autre lien.');
}

// Lance yt-dlp avec chaque façon de demander, l'une après l'autre, tant que le site refuse. `between` nettoie entre deux essais.
async function runWithFallbacks(attempts, options, between = () => { }) {
    for (const [i, args] of attempts.entries()) {
        try {
            return await run(args, options);
        } catch (error) {
            if (i === attempts.length - 1 || error.killed || !WORTH_RETRYING.test(rawText(error))) throw error;
            console.error(`yt-dlp : refusé (essai ${i + 1} sur ${attempts.length}), le bot essaie autrement.`);
            between();
        }
    }
}

// D'autres lecteurs de YouTube (sans effet sur les autres sites)
const OTHER_PLAYERS = ['--extractor-args', 'youtube:player_client=mweb,android_vr'];

// Récupère les infos (titre, durée, miniature, lien final) SANS télécharger.
// Pour une recherche ("ytsearchN:..."), c'est aussi ce qui choisit la vidéo exacte
// qu'on téléchargera ensuite (via info.webpage_url), pour ne pas tomber sur une autre.
async function fetchInfo(query, { timeout = 30000 } = {}) {
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE);
    const args = ['--dump-json', '--no-playlist', '--no-warnings', '--skip-download', query];
    try {
        const { stdout } = await runWithFallbacks([args, [...OTHER_PLAYERS, ...args]], { timeout });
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

// Photos et vidéos d'une publication (Instagram), sans les télécharger : [{ video, url }]
async function fetchPost(url, { timeout = 45000 } = {}) {
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE);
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
// la même vidéo en petits morceaux (HLS), puis un seul fichier déjà complet avec un autre lecteur, puis n'importe quel format.
function formatAttempts(kind, maxHeight, maxSizeMb) {
    if (kind === 'image') return [[]]; // une photo : pas de choix
    if (kind === 'audio') {
        const mp3 = ['-x', '--audio-format', 'mp3', '--audio-quality', '5'];
        return [mp3, [...mp3, '-f', 'ba[ext=m4a]/ba[protocol^=m3u8]/b'], [...mp3, '-f', 'ba[protocol^=m3u8]/b'], [...mp3, ...OTHER_PLAYERS, '-f', 'ba/b']];
    }
    const low = `[height<=${maxHeight}]`, light = `[filesize<${maxSizeMb}M]`, mp4 = ['--merge-output-format', 'mp4'];
    const h264 = "[vcodec~='^(avc1|h264)']"; // lu par tous les téléphones, contrairement à l'AV1 que YouTube met en premier
    const any = `bv*${low}${light}+ba/b${low}${light}/best${light}/best${low}/best`;
    return [
        ['-f', `bv*${h264}${low}${light}+ba[ext=m4a]/b${h264}${low}${light}/${any}`, ...mp4],
        ['-f', `bv*[protocol^=m3u8]${h264}${low}+ba[protocol^=m3u8]/b[protocol^=m3u8]${low}/b${low}`, ...mp4],
        [...OTHER_PLAYERS, '-f', `b${low}/bv*${low}+ba/b`, ...mp4],
        ['-f', any, ...mp4]
    ];
}

// Télécharge réellement le média (audio extrait en mp3, ou vidéo mp4 plafonnée en qualité/poids)
// et renvoie le chemin du fichier obtenu, à nettoyer avec cleanup() une fois envoyé.
async function downloadMedia(query, { kind, maxHeight = 720, maxSizeMb = 60, tmpRoot, timeout = 180000 } = {}) {
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE);
    const dir = fs.mkdtempSync(path.join(tmpRoot || os.tmpdir(), 'ytdlp-'));
    const common = ['--no-playlist', '--no-warnings', '-o', path.join(dir, '%(id)s.%(ext)s'), '--print', 'after_move:filepath', query];
    const attempts = formatAttempts(kind, maxHeight, maxSizeMb).map((format) => [...format, ...common]);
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
    if (!(await isAvailable())) throw new DownloadError(NOT_INSTALLED_MESSAGE);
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
    isAvailable, looksLikeUrl, toSearchQuery, fetchInfo, fetchPost, downloadMedia, DownloadError, NOT_INSTALLED_MESSAGE,
    normalizeText, listChannelVideos, bestKeywordMatch
};
