// Personnes bannies (.ban) : banned.json, une liste d'identifiants, numéros et @lid mélangés
const account = require('./account');
const jsonFile = require('./jsonFile');
const { identitiesOf } = require('./identity');

const file = () => account.dataPath('banned.json');

// jids : les identifiants de la personne donnés par WhatsApp
async function isBanned(sock, jids) {
    try {
        const banned = jsonFile.read(file(), []);
        if (!banned.length) return false;
        return (await identitiesOf(sock, jids)).some((id) => banned.includes(id));
    } catch (error) {
        console.error('Liste des bannis illisible :', error.message);
        return false;
    }
}

// Renvoient false si rien n'a changé
const ban = (ids) => jsonFile.update(file(), [], (banned) => {
    if (ids.some((id) => banned.includes(id))) return false;
    banned.push(...ids);
    return true;
});
const unban = (ids) => jsonFile.update(file(), [], (banned) => {
    const kept = banned.filter((id) => !ids.includes(id));
    return kept.length !== banned.splice(0, banned.length, ...kept).length;
});

module.exports = { isBanned, ban, unban };
