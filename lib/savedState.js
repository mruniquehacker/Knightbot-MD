// Petite mémoire par compte, gardée aussi sur disque : jeux et questions en cours survivent à un redémarrage.
//   const games = savedState('pendu.json', { maxAge: 24 * 3600 * 1000 });
//   games.get(clé)   games.values()   games.set(clé, valeur)   games.delete(clé)
// Après avoir modifié une valeur, refaire set() : c'est lui qui écrit. Les valeurs doivent tenir dans du JSON.
// maxAge : une valeur sans changement depuis ce temps est oubliée. revive : refait un objet après lecture.
const account = require('./account');
const jsonFile = require('./jsonFile');

function savedState(name, { maxAge = Infinity, revive = (value) => value } = {}) {
    const memory = account.local(() => {
        const saved = jsonFile.read(account.dataPath(name), {}, { backup: false });
        return new Map(Object.entries(saved).map(([key, { at, value }]) => [key, { at, value: revive(value) }]));
    });
    const fresh = () => {
        const all = memory();
        for (const [key, { at }] of all) if (Date.now() - at >= maxAge) all.delete(key);
        return all;
    };
    const save = () => {
        try {
            jsonFile.write(account.dataPath(name), Object.fromEntries(fresh()), { backup: false });
        } catch (error) {
            // la partie ou la question continue ; seul un redémarrage la perdrait
            console.error(`${name} non enregistré :`, error.message);
        }
    };
    return {
        get: (key) => fresh().get(key)?.value,
        values: () => [...fresh().values()].map(({ value }) => value),
        set: (key, value) => { memory().set(key, { at: Date.now(), value }); save(); },
        delete: (key) => { if (memory().delete(key)) save(); }
    };
}

module.exports = savedState;
