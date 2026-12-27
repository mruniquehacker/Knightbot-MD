// Les fichiers que je confie au bot : contenu d'un statut verrouillé, d'un statut programmé, coffre. Un dossier par compte
// (data/reserve). Rien ne s'y efface tout seul : la fonction qui a mis un fichier est la seule à l'enlever.
//   put(nom, octets)   écrit et vérifie ; lève une erreur si c'est impossible
//   file(nom)          son chemin, ou null s'il a disparu
const fs = require('fs');
const path = require('path');
const account = require('./account');

const dir = () => account.dataPath('reserve');
function place(name) {
    if (!/^[a-z]+-[\w-]+$/i.test(name)) throw new Error('fichier sans nom valable');
    return path.join(dir(), name);
}

function put(name, bytes) {
    const target = place(name);
    const part = `${target}.part`;
    fs.mkdirSync(dir(), { recursive: true });
    try {
        const fd = fs.openSync(part, 'w');
        try {
            fs.writeFileSync(fd, bytes);
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
        if (fs.statSync(part).size !== bytes.length) throw new Error('fichier incomplet');
        fs.renameSync(part, target);
    } catch (error) {
        fs.rmSync(part, { force: true });
        throw error;
    }
    return name;
}
const file = (name) => (fs.existsSync(place(name)) ? place(name) : null);
const remove = (name) => fs.rmSync(place(name), { force: true });

// Un statut ou un média gardé, comme un message ordinaire : { type, text, extra } et son fichier
function contentOf({ type, text, extra = {} }, name) {
    if (type === 'text') return { text };
    const url = name && file(name);
    if (!url) throw new Error('le fichier gardé a disparu');
    const { mimetype, seconds } = extra;
    const caption = text || undefined;
    if (type === 'image') return { image: { url }, caption, ...(mimetype && { mimetype }) };
    if (type === 'video') return { video: { url }, caption, mimetype: mimetype || 'video/mp4', gifPlayback: !!extra.gif, ...(seconds && { seconds }) };
    if (type === 'ptv') return { video: { url }, ptv: true, mimetype: mimetype || 'video/mp4' };
    if (type === 'sticker') return { sticker: { url } };
    if (type === 'document') return { document: { url }, caption, mimetype: mimetype || 'application/octet-stream', fileName: extra.fileName || 'document' };
    return { audio: { url }, mimetype: mimetype || 'audio/ogg; codecs=opus', ptt: type === 'voice', ...(seconds && { seconds }) };
}

module.exports = { put, file, remove, contentOf };
