// .warnings @nom : avertissements d'une personne dans ce groupe.
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const { loadUserGroupData } = require('../lib/index');
const { identitiesOf } = require('../lib/identity');
const { targetOf } = require('../lib/photo');

async function warningsCommand(c) {
    const say = (text, mentions = []) => c.sock.sendMessage(c.chatId, { text, mentions }, { quoted: c.message });
    const person = targetOf(c.message);
    if (!person) return say('Mentionne une personne ou réponds à son message. Exemple : .warnings @nom');
    // la même personne peut avoir été notée par son numéro ou par son identifiant masqué
    const ids = await identitiesOf(c.sock, [person]);
    const total = (counts = {}) => ids.reduce((sum, id) => sum + (Number(counts[id]) || 0), 0);
    const given = total(jsonFile.read(account.dataPath('warnings.json'), {})[c.chatId]);
    const automatic = total(loadUserGroupData().warnings?.[c.chatId]);
    const lines = [`⚠️ @${person.split('@')[0]} : ${given} avertissement(s) sur 3 (.warn)`];
    if (automatic) lines.push(`Avertissements automatiques (liens, gros mots) : ${automatic}`);
    return say(lines.join('\n'), [person]);
}

module.exports = warningsCommand;

module.exports.commands = [{ name: 'warnings', groupOnly: true, run: warningsCommand }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'groupes', part: 'Membres', names: ['warnings'], phrases: ['combien d\'avertissements a Paul ?'], text: 'Affiche les avertissements d’une personne.', example: '.warnings @nom', tip: 'Mentionne la personne ou réponds à son message.' }
];
