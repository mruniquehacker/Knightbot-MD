// Le fichier téléchargé : sa vraie durée, et son étiquette (titre, artiste, pochette) écrite dedans.
const childProcess = require('child_process');
const { promisify } = require('util');
const NodeID3 = require('node-id3');

const execFileAsync = promisify(childProcess.execFile);

// En secondes. null : illisible.
async function durationOf(file) {
    try {
        const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 20000 });
        return Number.parseFloat(stdout) || null;
    } catch (error) {
        console.error('Durée du fichier illisible :', String(error.stderr || error.message).slice(0, 200));
        return null;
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

async function tag(data, { title, artist, cover }) {
    const image = await fetchCover(cover);
    return NodeID3.write({
        title, ...(artist && { artist }),
        ...(image && { image: { mime: 'image/jpeg', type: { id: 3, name: 'front cover' }, description: 'Pochette', imageBuffer: image } })
    }, NodeID3.removeTagsFromBuffer(data) || data);
}

const readTag = (data) => { const { title, artist } = NodeID3.read(data, { noRaw: true }) || {}; return title ? { title, artist } : null; };

// La petite carte au-dessus du lecteur : titre, artiste, pochette, sur le même message que l'audio.
// Elle n'ouvre aucun lien. SONG_CARD=non dans .env la coupe. Sans pochette lisible : null, l'audio part seul.
async function cardOf(data) {
    if (/^(?:non|off|0)$/i.test(process.env.SONG_CARD || '')) return null;
    try {
        const { title, artist, image } = NodeID3.read(data, { noRaw: true }) || {};
        if (!title || !image?.imageBuffer) return null;
        const thumbnail = await require('sharp')(image.imageBuffer).resize(200, 200, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
        return { title, body: artist || '', mediaType: 1, thumbnail, renderLargerThumbnail: false, showAdAttribution: false };
    } catch (error) {
        console.error('Carte de la chanson impossible :', error.message);
        return null;
    }
}

module.exports = { durationOf, tag, readTag, cardOf };
