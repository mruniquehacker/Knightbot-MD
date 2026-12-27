// Au démarrage : yt-dlp, Node 22 et ffmpeg sont-ils là ? S'il manque quelque chose, une ligne pour le propriétaire du bot,
// dans sa discussion avec lui-même (lib/alerts.js). Aucun appel à Internet.
const childProcess = require('child_process');
const { promisify } = require('util');
const { BINARY, OLDEST } = require('./ytdlp');
const alerts = require('./alerts');

const NODE = 22;
const execFileAsync = promisify(childProcess.execFile);

// La ligne à envoyer, ou null si tout est là
async function missing({ run = (name, args) => execFileAsync(name, args, { timeout: 20000 }), node = process.versions.node } = {}) {
    const version = async (name, option) => {
        try {
            return (await run(name, [option])).stdout.trim() || '?';
        } catch (error) {
            if (error.code === 'ENOENT') return null; // pas installé
            console.error(`${name} : vérification impossible :`, error.message);
            return '?';
        }
    };
    const [ytdlp, ffmpeg, ffprobe] = await Promise.all([version(BINARY, '--version'), version('ffmpeg', '-version'), version('ffprobe', '-version')]);
    const list = [];
    if (!ytdlp) list.push('yt-dlp');
    else if (/^\d{4}\./.test(ytdlp) && ytdlp < OLDEST) list.push(`yt-dlp plus récent (${ytdlp} est trop ancien)`);
    if (parseInt(node, 10) < NODE) list.push(`Node ${NODE} ou plus (ici ${node})`);
    if (!ffmpeg || !ffprobe) list.push('ffmpeg');
    return list.length ? `⚠️ Il manque sur le serveur du bot : ${list.join(', ')}. Sans ça, la musique et les vidéos ne marchent pas bien.` : null;
}

async function report() {
    const line = await missing();
    if (line) alerts.tell(line, 'installation');
}

module.exports = { missing, report };
