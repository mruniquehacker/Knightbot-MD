// .restart, .reboot, « .bot redémarre » : redémarre le bot avec le code du dossier. Le propriétaire du bot seul
// (settings.ownerNumber, depuis son téléphone), dans n'importe quelle discussion. Pour tous les autres : rien, pas même une réponse.
// La vérification du code, l'arrêt et le retour en arrière sont dans gardien.js. Tout est dit dans ma discussion avec moi-même.
const settings = require('../settings');
const account = require('../lib/account');
const envois = require('../lib/envois');
const supervisor = require('../lib/supervisor');
const { toNumber } = require('./viewonce');

const LATE_MS = 60 * 1000; // une demande plus vieille n'est jamais faite
const STARTED = Date.now();

const mayRestart = () => account.current().number === settings.ownerNumber;

function sayWait(ms) {
    const seconds = Math.max(1, Math.ceil(ms / 1000));
    const minutes = Math.floor(seconds / 60), rest = seconds % 60;
    return [minutes && `${minutes} min`, rest && `${rest} s`].filter(Boolean).join(' ');
}

function restart({ message }) {
    if (!message.key.fromMe || !mayRestart()) return console.log(`[${account.current().number}] .restart ignoré : réservé au propriétaire du bot.`);
    const me = account.current();
    const { id } = message.key;
    // une clé par message : la même demande n'a qu'une réponse
    const say = (text) => account.run(me, () => envois.add(`restart:${id}`, text));

    const at = toNumber(message.messageTimestamp) * 1000;
    if (Date.now() - at > LATE_MS || at + 1000 <= STARTED) return say('⏳ Ton .restart est arrivé en retard : je ne l\'ai pas fait. Renvoie-le si tu le veux toujours.');

    const asked = supervisor.request('restart', id, ({ event, reason, wait }) => {
        if (event === 'going') return say('🔄 Je redémarre. Je finis d\'abord les envois en cours.');
        if (event === 'failed') return say(`❌ Je n'ai pas redémarré, le nouveau code a une erreur : ${reason}`);
        if (event === 'tooSoon') return say(`⏳ J'ai redémarré il y a moins de 2 minutes. Réessaie dans ${sayWait(wait)}.`);
        if (event === 'busy') return say('⏳ Un redémarrage est déjà en cours.');
        if (event === 'alone') return say('❌ Je ne peux pas redémarrer tout seul : je n\'ai pas été lancé avec PM2. Sur l\'ordinateur : pm2 start ecosystem.config.js');
    });
    if (!asked) return say('❌ Je ne peux pas redémarrer tout seul : je n\'ai pas été lancé avec PM2. Sur l\'ordinateur : pm2 start ecosystem.config.js');
}

module.exports = { mayRestart };
module.exports.commands = [{ name: 'restart', aliases: ['reboot'], run: restart }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        section: 'owner',
        names: ['restart'], phrases: ['redémarre'],
        text: 'Redémarre le bot avec le nouveau code, après l\'avoir vérifié. S\'il plante, la version d\'avant revient toute seule.',
        example: '.restart',
        tip: 'Marche dans toutes les discussions. La réponse arrive dans ta discussion avec toi-même.'
    }
];
