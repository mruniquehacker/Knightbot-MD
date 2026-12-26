const { isJidGroup } = require('@whiskeysockets/baileys');
const { getAntilink, incrementWarningCount, resetWarningCount } = require('../lib/index');
const isAccountOwner = require('./isOwner');
const isAdmin = require('../lib/isAdmin');
const alerts = require('./alerts');
const { changeMembers, refusals, tag } = require('./groupMembers');
const { unwrap } = require('./messageContent');
const config = require('../config');

const WARN_COUNT = config.WARN_COUNT || 3;

// Un vrai lien, pas une phrase sans espace après le point (« d'accord.merci ») :
//   http(s)://... ou www. ; un nom de site suivi d'une page (wa.me/228...) ;
//   un nom de site seul, avec une terminaison qui n'est pas un mot courant. Une adresse mail n'est pas un lien.
const NAME = '(?<![\\p{L}\\p{N}@._-])(?=[^\\s/]*[a-z])(?:[a-z0-9-]+\\.)+';
const LINK = new RegExp([
    'https?:\\/\\/\\S', '(?<![\\p{L}\\p{N}@])www\\.[a-z0-9-]+\\.',
    `${NAME}[a-z]{2,}\\/[^\\s]`,
    `${NAME}(?:com|net|org|xyz|io|fr|tg|bj|sn|gh|ng|bf)(?![\\p{L}\\p{N}@-]|\\.[\\p{L}\\p{N}])`
].join('|'), 'iu');
const containsLink = (text) => LINK.test(text);

// Texte d'un message, ou légende d'une photo, d'une vidéo, d'un document
function textOf(message) {
    const { content } = unwrap(message);
    return content?.conversation || content?.extendedTextMessage?.text || content?.imageMessage?.caption ||
        content?.videoMessage?.caption || content?.documentMessage?.caption || '';
}

async function Antilink(msg, sock) {
    const jid = msg.key.remoteJid;
    const sender = msg.key.participant;
    if (!isJidGroup(jid) || !sender || msg.key.fromMe) return;

    const setting = await getAntilink(jid, 'on');
    if (!setting || !containsLink(textOf(msg.message))) return;
    if (await isAccountOwner(sender, sock, jid)) return;

    const { isSenderAdmin, isBotAdmin, unknown } = await isAdmin(sock, jid, sender);
    if (isSenderAdmin) return;
    if (unknown) {
        // sans la liste des membres, l'auteur est peut-être un admin : on ne punit personne
        return alerts.tell('⚠️ Antilink : un lien n\'a pas été contrôlé dans un de tes groupes, car WhatsApp ne m\'a pas donné la liste des admins.', `antilink:liste:${jid}`);
    }
    if (!isBotAdmin) {
        return alerts.tell('⚠️ Antilink : je ne peux pas supprimer un lien dans un de tes groupes, car je n\'y suis pas admin.', `antilink:admin:${jid}`);
    }

    const say = (text) => sock.sendMessage(jid, { text, mentions: [sender] });
    const kick = async (why) => {
        const { refused } = await changeMembers(sock, jid, [sender], 'remove');
        if (refused.length) return refusals(refused, 'exclure')[0]; // ses avertissements restent
        await resetWarningCount(jid, sender);
        return `${tag(sender)} a été exclu ${why}.`;
    };
    await sock.sendMessage(jid, { delete: msg.key });

    if (setting.action === 'kick') return say(await kick('pour avoir envoyé un lien'));
    if (setting.action !== 'warn') return say(`${tag(sender)}, les liens sont interdits ici.`);
    const count = await incrementWarningCount(jid, sender);
    if (count < WARN_COUNT) return say(`${tag(sender)}, avertissement ${count}/${WARN_COUNT} : les liens sont interdits ici.`);
    return say(await kick(`après ${WARN_COUNT} avertissements`));
}

module.exports = { Antilink, containsLink };
