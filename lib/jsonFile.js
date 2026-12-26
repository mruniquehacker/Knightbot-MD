// Lecture et écriture des fichiers de réglages. Tous passent par ici :
//   - un arrêt brutal ne laisse jamais un fichier à moitié écrit (écriture à côté, puis renommage) ;
//   - une copie (.bak) est gardée, et reprise si le fichier est abîmé ;
//   - sans copie, le fichier abîmé est mis de côté (.abime-<date>), jamais effacé, et on prévient.
const fs = require('fs');
const path = require('path');

let onDamage = () => { };
const copied = new Set(); // fichiers dont la copie existe déjà

function replace(file, data, durable) {
    const part = `${file}.${process.pid}.part`;
    try {
        const fd = fs.openSync(part, 'w');
        try {
            fs.writeFileSync(fd, data);
            if (durable) fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
        fs.renameSync(part, file);
    } catch (error) {
        fs.rmSync(part, { force: true });
        throw error;
    }
}

function copy(file, text) {
    try {
        replace(`${file}.bak`, text, false);
        copied.add(file);
    } catch (error) {
        console.error(`Copie de ${path.basename(file)} impossible :`, error.message);
    }
}

/**
 * Écrit data. Lève une erreur si c'est impossible : ne jamais annoncer « fait » avant.
 * durable : attend que le disque ait vraiment écrit. backup : garde une copie.
 */
function write(file, data, { durable = true, backup = true } = {}) {
    const text = JSON.stringify(data, null, 2);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    replace(file, text, durable);
    if (backup) copy(file, text);
}

const parse = (file) => {
    try {
        return { data: JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch (error) {
        return { error };
    }
};

/**
 * Lit un fichier. Absent : fallback. Abîmé : sa copie, sinon lost() ou fallback, et on prévient.
 * backup: false pour un fichier sans copie, qui se refait tout seul (personne n'est prévenu).
 */
function read(file, fallback = null, { backup = true, lost } = {}) {
    const { data, error } = parse(file);
    if (!error) {
        if (backup && !copied.has(file)) copy(file, JSON.stringify(data, null, 2));
        return data;
    }
    const start = () => structuredClone(fallback);
    if (error.code === 'ENOENT') return start();
    if (!(error instanceof SyntaxError)) throw error; // disque ou droits : le fichier est peut-être bon

    const saved = backup ? parse(`${file}.bak`) : { error };
    fs.renameSync(file, `${file}.abime-${Date.now()}`);
    if (!saved.error) {
        replace(file, JSON.stringify(saved.data, null, 2), true);
        onDamage({ file, restored: true });
        return saved.data;
    }
    if (backup) onDamage({ file, restored: false });
    return lost ? lost() : start();
}

// Relit juste avant d'écrire, sans attente entre les deux : une autre commande a pu changer le fichier
function update(file, fallback, change, options) {
    const data = read(file, fallback, options);
    const result = change(data);
    write(file, data, options);
    return result;
}

module.exports = { read, write, update, whenDamaged: (listener) => { onDamage = listener; } };
