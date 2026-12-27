// Le fichier téléchargé, préparé pour WhatsApp : sa vraie durée, son étiquette (titre, artiste, pochette), et son poids.
//   probe(fichier) -> { seconds, codec }
//   song(fichier, dossier, { title, artist, cover })   le son d'origine est gardé tel quel (m4a ou mp3) ; seul un autre format est converti
//   video(fichier, dossier)                            trop lourde : la qualité baisse
const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(childProcess.execFile);
const maxMb = () => Number(process.env.MEDIA_MAX_MB) || 60; // le plus lourd envoyé par le bot
const sizeMb = (file) => fs.statSync(file).size / 1024 / 1024;
const ffmpeg = (args, minutes = 5) => execFileAsync('ffmpeg', ['-v', 'error', '-y', ...args], { timeout: minutes * 60000, maxBuffer: 10 * 1024 * 1024 });

// seconds : null si illisible
async function probe(file) {
    try {
        const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name:format=duration', '-of', 'default=nw=1', file], { timeout: 20000 });
        return { seconds: Number.parseFloat(/^duration=(.*)$/m.exec(stdout)?.[1]) || null, codec: /^codec_name=(.*)$/m.exec(stdout)?.[1] || null };
    } catch (error) {
        console.error('Durée du fichier illisible :', String(error.stderr || error.message).slice(0, 200));
        return { seconds: null, codec: null };
    }
}

async function fetchCover(url) {
    if (!url) return null;
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
        const data = Buffer.from(await response.arrayBuffer());
        return response.ok && data[0] === 0xff && data[1] === 0xd8 ? data : null; // JPEG seulement
    } catch (error) {
        console.error('Pochette impossible :', error.message); // la chanson part sans
        return null;
    }
}

// L'image de la petite carte, légère. null : pas d'image, l'audio part seul.
async function thumbnailOf(image) {
    try {
        return image && (await require('sharp')(image).resize(200, 200, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer()).toString('base64');
    } catch (error) {
        console.error('Carte de la chanson impossible :', error.message);
        return null;
    }
}

const MP3 = { end: 'mp3', type: 'audio/mpeg', encoder: 'libmp3lame', more: ['-id3v2_version', '3', '-f', 'mp3'] };
const M4A = { end: 'm4a', type: 'audio/mp4', encoder: 'aac', more: ['-movflags', '+faststart', '-f', 'ipod'] };

// cover : la pochette, ou sa promesse (elle arrive pendant le téléchargement)
async function song(source, dir, { title, artist, cover }, { seconds, codec }) {
    const image = await cover;
    const asked = /^mp3$/i.test(process.env.SONG_FORMAT || '') ? MP3 : null; // SONG_FORMAT=mp3 dans .env : toujours en mp3
    const format = asked || (codec === 'mp3' ? MP3 : M4A);
    const heavy = sizeMb(source) > maxMb();
    const copy = !heavy && codec === (format === MP3 ? 'mp3' : 'aac');
    const kbps = heavy ? Math.max(24, Math.min(128, Math.floor(maxMb() * 8192 * 0.93 / seconds))) : 128;
    const file = path.join(dir, `pret.${format.end}`), picture = path.join(dir, 'pochette.jpg');
    const write = (withImage) => ffmpeg(['-i', source, ...(withImage ? ['-i', picture] : []), '-map', '0:a:0', ...(withImage ? ['-map', '1:v:0', '-c:v', 'copy', '-disposition:v:0', 'attached_pic'] : []),
        ...(copy ? ['-c:a', 'copy'] : ['-c:a', format.encoder, '-b:a', `${kbps}k`]), '-map_metadata', '-1', '-metadata', `title=${title}`, ...(artist ? ['-metadata', `artist=${artist}`] : []), ...format.more, file]);
    if (image) fs.writeFileSync(picture, image);
    await write(!!image).catch((error) => {
        if (!image) throw error;
        console.error('Pochette refusée par ffmpeg :', String(error.stderr || error.message).slice(0, 200));
        return write(false);
    });
    return { file, mimetype: format.type, seconds: Math.round(seconds), title, artist, thumbnail: await thumbnailOf(image) };
}

const HEIGHTS = [[900, 720], [500, 480], [250, 360], [120, 240], [0, 144]]; // assez de kbit/s pour cette hauteur
async function video(source, dir, { title, artist }, { seconds }) {
    const about = { mimetype: 'video/mp4', seconds: Math.round(seconds), title, artist };
    if (sizeMb(source) <= maxMb()) return { file: source, ...about };
    const all = maxMb() * 8192 * 0.93 / seconds, sound = all > 300 ? 64 : 32, picture = Math.max(30, Math.floor(all - sound));
    const height = HEIGHTS.find(([least]) => picture >= least)[1];
    console.log(`Vidéo de ${Math.round(sizeMb(source))} Mo : réduite en ${height}p.`);
    const file = path.join(dir, 'pret.mp4');
    await ffmpeg(['-i', source, '-vf', `scale=-2:'min(${height},ih)'${picture < 120 ? ',fps=15' : ''}`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-b:v', `${picture}k`, '-maxrate', `${Math.floor(picture * 1.3)}k`, '-bufsize', `${picture * 4}k`,
        '-c:a', 'aac', '-ac', sound > 32 ? '2' : '1', '-b:a', `${sound}k`, '-movflags', '+faststart', file], 20);
    return { file, ...about };
}

// Les mp3 gardés avant le 27/12/2026 à midi : vérifiés, avec leur étiquette, mais sans fiche
function fromOldTag(file) {
    if (!file.endsWith('.mp3')) return null;
    const { title, artist, image } = require('node-id3').read(fs.readFileSync(file), { noRaw: true }) || {};
    return title ? { mimetype: 'audio/mpeg', title, artist, cover: image?.imageBuffer?.toString('base64') } : null;
}

// La petite carte au-dessus du lecteur : titre, artiste, pochette, sur le même message que l'audio.
// Elle n'ouvre aucun lien. SONG_CARD=non dans .env la coupe. Sans pochette : null, l'audio part seul.
async function cardOf({ title, artist, thumbnail, cover }) {
    if (/^(?:non|off|0)$/i.test(process.env.SONG_CARD || '')) return null;
    const image = thumbnail || (cover && await thumbnailOf(Buffer.from(cover, 'base64')));
    return image ? { title, body: artist || '', mediaType: 1, thumbnail: Buffer.from(image, 'base64'), renderLargerThumbnail: false, showAdAttribution: false } : null;
}

module.exports = { probe, song, video, fetchCover, fromOldTag, cardOf, maxMb };
