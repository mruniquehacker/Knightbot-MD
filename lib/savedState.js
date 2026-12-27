// Petite mémoire par compte, gardée aussi sur disque : les questions en cours survivent à un redémarrage.
//   const games = savedState('parties.json', { maxAge: 24 * 3600 * 1000 });
//   games.get(clé)   games.values()   games.entries()   games.set(clé, valeur, durée)   games.delete(clé)   games.clear()
// durée : pour cette valeur seulement, à la place de maxAge.
// Après avoir modifié une valeur, refaire set() : c'est lui qui écrit. Les valeurs doivent tenir dans du JSON.
// maxAge : une valeur sans changement depuis ce temps est oubliée. revive : refait un objet après lecture.
const account = require('./account');
const jsonFile = require('./jsonFile');

function savedState(name, { maxAge = Infinity, revive = (value) => value } = {}) {
    const memory = account.local(() => {
        const saved = jsonFile.read(account.dataPath(name), {}, { backup: false });
        return new Map(Object.entries(saved).map(([key, { at, value, life }]) => [key, { at, value: revive(value), life }]));
    });
    const fresh = () => {
        const all = memory();
        for (const [key, { at, life = maxAge }] of all) if (Date.now() - at >= life) all.delete(key);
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
        entries: () => [...fresh()].map(([key, { value }]) => [key, value]),
        set: (key, value, life) => { memory().set(key, { at: Date.now(), value, life }); save(); },
        delete: (key) => { if (memory().delete(key)) save(); },
        clear: () => { memory().clear(); save(); }
    };
}

module.exports = savedState;
