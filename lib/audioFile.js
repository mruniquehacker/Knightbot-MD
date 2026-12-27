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

module.exports = { durationOf, tag, readTag };
