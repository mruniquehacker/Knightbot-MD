// Les chansons et les vidéos déjà téléchargées, communes à tous les comptes : redemandées, elles repartent tout de suite.
//   accounts/.sons/<source>-<id>.m4a, .mp3 ou .mp4   le fichier, prêt à envoyer
//   accounts/.sons/<le même nom>.json                sa fiche : titre, artiste, durée, image de la carte, nombre de demandes
//   accounts/.sons/<empreinte>.json                  une demande déjà faite -> son résultat. L'empreinte ne dit ni les mots ni qui les a écrits.
// Au-delà de la limite (CACHE_MAX_MB dans .env, 2000 Mo sinon), les moins demandées sont effacées.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const account = require('./account');
const audioFile = require('./audioFile');
const lock = require('./verrou');

const maxBytes = () => (Number(process.env.CACHE_MAX_MB || process.env.SOUNDS_MAX_MB) || 2000) * 1024 * 1024;
const DAY = 24 * 3600 * 1000;
const SEARCH_MS = 30 * DAY;
const FRESH_MS = 10 * 60 * 1000;    // vient de servir : peut-être en train de partir
const MEDIA = /\.(?:m4a|mp3|mp4)$/;
const ENDS = { son: ['m4a', 'mp3'], video: ['mp4'] };

const dir = () => path.join(account.root(), '.sons');
const fileOf = (key, end) => {
    if (!/^[a-z]+-[\w-]+$/i.test(key)) throw new Error('média sans identifiant valable');
    return path.join(dir(), `${key}.${end}`);
};
const searchFile = (query) => path.join(dir(), `${crypto.createHash('sha256').update(query).digest('hex').slice(0, 32)}.json`);

const quietly = (what, task) => {
    try {
        return task();
    } catch (error) {
        if (error.code !== 'ENOENT') console.error(`${what} :`, error.message); // la chanson part quand même
        return null;
    }
};
// Écrit à côté, puis à sa place : jamais de fichier à moitié écrit
function put(file, write) {
    fs.mkdirSync(dir(), { recursive: true });
    const part = `${file}.${process.pid}.part`;
    try {
        write(part);
        fs.renameSync(part, file);
    } catch (error) {
        fs.rmSync(part, { force: true });
        throw error;
    }
}
const putJson = (file, value) => put(file, (part) => fs.writeFileSync(part, JSON.stringify(value)));

/** { file, title, artist, seconds, thumbnail... } ou null. kind : 'son' ou 'video' */
function find(key, kind) {
    return quietly('Média gardé illisible', () => {
        for (const end of ENDS[kind]) {
            const file = fileOf(key, end);
            if (!fs.existsSync(file) || !fs.statSync(file).size) continue;
            // un mp3 gardé avant les fiches : tout est dans son étiquette
            const about = fs.existsSync(`${file}.json`) ? JSON.parse(fs.readFileSync(`${file}.json`, 'utf8')) : audioFile.fromOldTag(file);
            if (about) return { ...about, file };
        }
        return null;
    });
}

// Range un fichier prêt et sa fiche. Renvoie le média gardé.
function keep(key, kind, ready) {
    const { file: from, ...about } = ready;
    const file = fileOf(key, kind === 'video' ? 'mp4' : path.extname(from).slice(1));
    put(file, (part) => fs.copyFileSync(from, part));
    putJson(`${file}.json`, { ...about, count: 0, at: Date.now() });
    quietly('Ménage des médias gardés impossible', clean);
    return { ...about, file };
}

// Une demande de plus pour ce média
function used({ file, ...about }) {
    quietly('Demande non comptée', () => putJson(`${file}.json`, { ...about, count: (about.count || 0) + 1, at: Date.now() }));
}

// Combien il est demandé ; compte moitié moins chaque mois sans demande
const worth = ({ count = 0, at }) => count * 2 ** (-(Date.now() - at) / (30 * DAY));

function clean() {
    const medias = [];
    let total = 0;
    for (const name of fs.readdirSync(dir())) {
        const file = path.join(dir(), name);
        quietly('Média gardé illisible', () => {
            const { size, mtimeMs } = fs.statSync(file);
            if (MEDIA.test(name)) {
                const about = quietly('Fiche illisible', () => JSON.parse(fs.readFileSync(`${file}.json`, 'utf8'))) || { at: mtimeMs };
                medias.push({ file, size, at: about.at, worth: worth(about) });
                total += size;
            } else if (Date.now() - mtimeMs > (name.endsWith('.part') ? 3600 * 1000 : SEARCH_MS) && !MEDIA.test(name.replace(/\.json$/, ''))) fs.rmSync(file, { force: true });
        });
    }
    for (const { file, size, at } of medias.sort((a, b) => a.worth - b.worth || a.at - b.at)) {
        if (total <= maxBytes()) return;
        if (Date.now() - at < FRESH_MS) continue;
        fs.rmSync(file, { force: true });
        fs.rmSync(`${file}.json`, { force: true });
        total -= size;
    }
}

// query : déjà réduite à ses mots. value : { item, song }
function recall(query) {
    return quietly('Recherche gardée illisible', () => {
        const file = searchFile(query);
        if (Date.now() - fs.statSync(file).mtimeMs > SEARCH_MS) return null;
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    });
}
const remember = (query, value) => quietly('Recherche non gardée', () => putJson(searchFile(query), value));

// Un seul processus télécharge ce média. null : un autre s'en occupe.
function claim(key, kind) {
    fs.mkdirSync(dir(), { recursive: true });
    return lock(`${fileOf(key, kind)}.verrou`, 20 * 60 * 1000);
}

module.exports = { find, keep, used, recall, remember, claim };
