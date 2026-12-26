// Mode public (tout le monde) ou privé (propriétaire seul), réglé par .mode. Fichier mode.json, à part
// des compteurs de messages : avant, les deux partageaient messageCount.json, réécrit à chaque message.
const account = require('./account');
const jsonFile = require('./jsonFile');

const file = () => account.dataPath('mode.json');

function isPublic() {
    try {
        const mode = jsonFile.read(file(), null, { lost: () => { setPublic(false); return { isPublic: false }; } });
        if (mode) return mode.isPublic === true;
        // premier démarrage depuis la séparation : l'ancien réglage est repris
        const before = jsonFile.read(account.dataPath('messageCount.json'), {});
        setPublic(before.isPublic === true);
        return before.isPublic === true;
    } catch (error) {
        console.error('Mode illisible :', error.message);
        return false; // dans le doute, mode privé
    }
}

const setPublic = (on) => jsonFile.write(file(), { isPublic: on });

module.exports = { isPublic, setPublic };
