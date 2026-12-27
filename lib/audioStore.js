// Les sons déjà téléchargés, communs à tous les comptes : une chanson demandée deux fois n'est téléchargée qu'une fois.
//   accounts/.sons/<source>-<id>.mp3    le son
//   accounts/.sons/<empreinte>.json     une recherche déjà faite -> ses résultats. L'empreinte ne dit ni les mots ni qui les a écrits.
// Au-delà de la limite, ceux qu'on n'a pas demandés depuis le plus longtemps sont effacés.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const account = require('./account');

const maxBytes = () => (Number(process.env.SOUNDS_MAX_MB) || 1000) * 1024 * 1024;
const SEARCH_MS = 30 * 24 * 3600 * 1000;

const dir = () => path.join(account.root(), '.sons');
const fileOf = (key) => {
    if (!/^[a-z]+-[\w-]+$/i.test(key)) throw new Error('son sans identifiant valable');
    return path.join(dir(), `${key}.mp3`);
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
function put(file, data) {
    fs.mkdirSync(dir(), { recursive: true });
    const part = `${file}.${process.pid}.part`;
    try {
        fs.writeFileSync(part, data);
        fs.renameSync(part, file);
    } catch (error) {
        fs.rmSync(part, { force: true });
        throw error;
    }
}

function read(key) {
    return quietly('Son gardé illisible', () => {
        const file = fileOf(key);
        const data = fs.readFileSync(file);
        fs.utimesSync(file, new Date(), new Date()); // demandé à l'instant : effacé en dernier
        return data.length ? data : null;
    });
}
const has = (key) => fs.existsSync(fileOf(key));

function keep(key, data) {
    quietly('Son non gardé', () => { put(fileOf(key), data); clean(); });
}

// Efface les plus anciens jusqu'à repasser sous la limite
function clean() {
    const files = fs.readdirSync(dir()).map((name) => quietly('Son gardé illisible', () => {
        const { size, mtimeMs } = fs.statSync(path.join(dir(), name));
        return { name, size, at: mtimeMs };
    })).filter(Boolean).sort((a, b) => a.at - b.at);
    let total = files.reduce((sum, { size }) => sum + size, 0);
    for (const { name, size, at } of files) {
        const forgotten = !name.endsWith('.mp3') && Date.now() - at > (name.endsWith('.part') ? 3600 * 1000 : SEARCH_MS);
        if (!forgotten && (total <= maxBytes() || !name.endsWith('.mp3'))) continue;
        quietly('Vieux son non effacé', () => { fs.rmSync(path.join(dir(), name), { force: true }); total -= size; });
    }
}

// query : déjà réduite à ses mots. value : { choices }, le premier est celui qui a été envoyé.
function recall(query) {
    return quietly('Recherche gardée illisible', () => {
        const file = searchFile(query);
        if (Date.now() - fs.statSync(file).mtimeMs > SEARCH_MS) return null;
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    });
}
const remember = (query, value) => quietly('Recherche non gardée', () => put(searchFile(query), JSON.stringify(value)));

module.exports = { read, has, keep, recall, remember };
