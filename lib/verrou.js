// Un verrou entre les processus du bot : un fichier que personne ne peut créer deux fois.
// Repris si son processus est mort ou s'il est trop vieux. lock(fichier, âge maximum) -> fonction qui le rend, ou null s'il est pris.
const fs = require('fs');

function lock(where, maxAge) {
    for (let i = 0; i < 2; i++) {
        try {
            fs.writeFileSync(where, `${process.pid} ${Date.now()}`, { flag: 'wx' });
            return () => fs.rmSync(where, { force: true });
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }
        try {
            const [pid, since] = fs.readFileSync(where, 'utf8').split(' ').map(Number);
            if (!pid && Date.now() - fs.statSync(where).mtimeMs < 5000) return null; // en train d'être écrit
            if (pid && Date.now() - since < maxAge) { process.kill(pid, 0); return null; } // lève ESRCH si ce processus est mort
        } catch (error) {
            if (error.code === 'EPERM') return null; // vivant, chez un autre utilisateur
            if (error.code === 'ENOENT') continue;
            if (error.code !== 'ESRCH') throw error;
        }
        fs.rmSync(where, { force: true });
    }
    return null;
}

module.exports = lock;
