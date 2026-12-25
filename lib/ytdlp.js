// Téléchargement audio/vidéo via yt-dlp (YouTube, TikTok, Instagram, etc.)
// Remplace les API communautaires instables utilisées jusqu'ici par .song/.play/.video/.tiktok/.instagram.
//
// Prérequis sur le serveur qui exécute le bot : yt-dlp et ffmpeg installés
// (`pip install -U yt-dlp`, `ffmpeg` déjà requis par les stickers).

const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');
const os = require('os');

const execFileAsync = promisify(execFile);
const BINARY = process.env.YTDLP_PATH || 'yt-dlp';

let availability = null; // mis en cache après le premier essai

async function isAvailable() {
    if (availability !== null) return availability;
    try {
        await execFileAsync(BINARY, ['--version'], { timeout: 10000 });
        availability = true;
    } catch (_error) {
        availability = false;
    }
    return availability;
}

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

// Traduit une erreur de yt-dlp en message compréhensible pour l'utilisateur du bot
function friendlyError(error) {
    const raw = String(error?.stderr || error?.message || error || '');
    const firstLine = raw.split('\n').find((l) => l.trim()) || raw;
    if (error?.code === 'ENOENT' || /ENOENT/i.test(raw)) return NOT_INSTALLED_MESSAGE;
    if (/Unsupported URL/i.test(raw)) return "Ce lien n'est pas reconnu par le bot.";
    if (/Private video|This video is private/i.test(raw)) return 'Ce contenu est privé.';
    if (/Video unavailable/i.test(raw)) return "Cette vidéo n'est plus disponible.";
    if (/age[- ]restricted|Sign in to confirm your age/i.test(raw)) return 'Cette vidéo est restreinte par âge, le bot ne peut pas la récupérer.';
    if (/Sign in to confirm (you.?re not a bot|it.?s you)/i.test(raw)) return 'YouTube demande une vérification que le bot ne peut pas faire ici. Réessaie plus tard ou avec une autre vidéo.';
    if (/No video results|no results found/i.test(raw)) return 'Aucun résultat trouvé.';
    if (/ETIMEDOUT|timed? out/i.test(raw)) return 'Le téléchargement a pris trop de temps et a été arrêté.';
    if (/HTTP Error 404/i.test(raw)) return "Ce contenu n'existe plus (lien mort).";
    return `Téléchargement impossible : ${firstLine.replace(/^ERROR:\s*/i, '').slice(0, 200)}`;
}

// Récupère les infos (titre, durée, miniature, lien final) SANS télécharger.
// Pour une recherche ("ytsearchN:..."), c'est aussi ce qui choisit la vidéo exacte
// qu'on téléchargera ensuite (via info.webpage_url), pour ne pas tomber sur une autre.
async function fetchInfo(query, { timeout = 30000 } = {}) {
    if (!(await isAvailable())) throw new Error(NOT_INSTALLED_MESSAGE);
    try {
        const { stdout } = await execFileAsync(
            BINARY,
            ['--dump-json', '--no-playlist', '--no-warnings', '--skip-download', query],
            { timeout, maxBuffer: 20 * 1024 * 1024 }
        );
        const firstLine = stdout.split('\n').find((l) => l.trim());
        if (!firstLine) throw new Error('Aucun résultat trouvé.');
        return JSON.parse(firstLine);
    } catch (error) {
        throw new Error(error instanceof SyntaxError ? 'Réponse de yt-dlp illisible.' : friendlyError(error));
    }
}

// Télécharge réellement le média (audio extrait en mp3, ou vidéo mp4 plafonnée en qualité/poids)
// et renvoie le chemin du fichier obtenu, à nettoyer avec cleanup() une fois envoyé.
async function downloadMedia(query, { kind, maxHeight = 720, maxSizeMb = 60, tmpRoot, timeout = 180000 } = {}) {
    if (!(await isAvailable())) throw new Error(NOT_INSTALLED_MESSAGE);
    const dir = fs.mkdtempSync(path.join(tmpRoot || os.tmpdir(), 'ytdlp-'));
    const args = ['--no-playlist', '--no-warnings', '-o', path.join(dir, '%(id)s.%(ext)s')];

    if (kind === 'audio') {
        args.push('-x', '--audio-format', 'mp3', '--audio-quality', '5');
    } else if (kind === 'image') {
        // Une photo (post Instagram non vidéo) : pas de sélection de flux vidéo/audio.
    } else {
        args.push(
            '-f',
            `bv*[height<=${maxHeight}][filesize<${maxSizeMb}M]+ba/b[height<=${maxHeight}][filesize<${maxSizeMb}M]/best[filesize<${maxSizeMb}M]/best[height<=${maxHeight}]/best`,
            '--merge-output-format', 'mp4'
        );
    }
    args.push('--print', 'after_move:filepath', query);

    try {
        const { stdout } = await execFileAsync(BINARY, args, { timeout, maxBuffer: 20 * 1024 * 1024 });
        const filePath = stdout.trim().split('\n').filter(Boolean).pop();
        if (!filePath || !fs.existsSync(filePath)) throw new Error('Fichier introuvable après le téléchargement.');
        return { filePath, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
    } catch (error) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw new Error(friendlyError(error));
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
    if (!(await isAvailable())) throw new Error(NOT_INSTALLED_MESSAGE);
    try {
        const { stdout } = await execFileAsync(
            BINARY,
            ['--flat-playlist', '--dump-json', '--no-warnings', '--playlist-end', String(limit), channelUrl],
            { timeout, maxBuffer: 20 * 1024 * 1024 }
        );
        return stdout
            .split('\n')
            .filter((l) => l.trim())
            .map((l) => { try { return JSON.parse(l); } catch (_e) { return null; } })
            .filter(Boolean);
    } catch (error) {
        throw new Error(friendlyError(error));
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
    isAvailable, looksLikeUrl, toSearchQuery, fetchInfo, downloadMedia, NOT_INSTALLED_MESSAGE,
    normalizeText, listChannelVideos, bestKeywordMatch
};
