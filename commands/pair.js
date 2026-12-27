// .pair <numéro> relie un utilisateur, .unpair <numéro> le coupe. Propriétaire du serveur seul.
const account = require('../lib/account');
const live = require('../lib/live');
const supervisor = require('../lib/supervisor');

const USAGE = (command) => `Usage : .${command} <numéro avec l'indicatif>\nExemple : .${command} 22890000000`;

const tutorial = (number) => [
    `📱 *Relier le +${number}*`,
    'Sur ce téléphone :',
    '1. Ouvre WhatsApp › Appareils connectés',
    '2. Touche « Associer un appareil »',
    '3. Choisis « Associer avec un numéro de téléphone »',
    '4. Tape le code du message suivant',
    '',
    '⏳ Valable environ 2 minutes.'
].join('\n');

// Envoie dans la discussion, même après une reconnexion ; les réponses partent dans l'ordre
function replier(c, to) {
    const me = account.current();
    let queue = Promise.resolve();
    return (...texts) => {
        queue = queue.then(() => account.run(me, async () => {
            for (const text of texts) await (live.socket() || c.sock).sendMessage(to, { text });
        })).catch((error) => console.error('Réponse .pair non envoyée :', error.message));
        return queue;
    };
}

function ask(c, action, number, onEvent) {
    if (!supervisor.request(action, number, onEvent)) {
        return c.sock.sendMessage(c.chatId, { text: '❌ Impossible : le bot doit être lancé avec « npm start ».' }, { quoted: c.message });
    }
}

async function pairCommand(c) {
    const number = account.readNumber(c.args);
    if (!number) return c.sock.sendMessage(c.chatId, { text: USAGE('pair') }, { quoted: c.message });

    // un code de liaison ne s'affiche jamais dans un groupe
    const to = c.isGroup ? `${account.current().number}@s.whatsapp.net` : c.chatId;
    const reply = replier(c, to);
    if (c.isGroup) await c.sock.sendMessage(c.chatId, { text: '📩 Je t\'envoie la suite en privé.' }, { quoted: c.message });

    return ask(c, 'pair', number, ({ event, code, coded, reason }) => {
        if (event === 'code') return reply(tutorial(number), code);
        if (event === 'open') return reply(coded ? `✅ Le +${number} est relié.` : `✅ Le +${number} est reconnecté, sans code.`);
        if (event === 'already') return reply(`✅ Le +${number} est déjà connecté.`);
        if (event === 'expired') return reply(`⌛ Le code a expiré, personne ne l'a entré à temps. Refais .pair ${number} quand la personne est prête.`);
        if (event === 'failed') return reply(`❌ Liaison du +${number} impossible : ${reason || 'erreur inconnue'}.`);
    });
}

async function unpairCommand(c) {
    const number = account.readNumber(c.args);
    if (!number) return c.sock.sendMessage(c.chatId, { text: USAGE('unpair') }, { quoted: c.message });
    const reply = replier(c, c.chatId);

    return ask(c, 'unpair', number, ({ event, reason }) => {
        if (event === 'stopped') return reply(`✅ Le +${number} est coupé. Sa session est gardée : .pair ${number} le reconnecte sans code.`);
        if (event === 'already') return reply(`Le +${number} est déjà coupé.`);
        if (event === 'failed') return reply(`❌ Impossible de couper le +${number} : ${reason}.`);
    });
}

module.exports = pairCommand;
module.exports.commands = [
    { name: 'pair', access: 'server', run: pairCommand },
    { name: 'unpair', access: 'server', run: unpairCommand }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        section: 'owner',
        names: ['pair'], phrases: ['relie le numéro 22890000000'],
        text: 'Relie le numéro d\'un utilisateur : petit guide, puis le code seul.',
        example: '.pair 22890000000',
        tip: 'Tape-la dans ta discussion avec la personne : elle reçoit directement le guide et le code.'
    },
    {
        section: 'owner',
        names: ['unpair'], phrases: ['coupe le numéro 22890000000'],
        text: 'Coupe un compte sans le déconnecter du téléphone. Il reste coupé après un redémarrage.',
        example: '.unpair 22890000000'
    }
];
