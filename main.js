// Traitement des messages : modération, puis commandes.
// Les commandes ne sont pas listées ici : lib/commandLoader.js les charge depuis commands/.
const account = require('./lib/account');
const fs = require('fs');
const path = require('path');

// Fichiers temporaires dans le dossier du bot (évite de remplir /tmp sur les hébergeurs)
const customTemp = path.join(process.cwd(), 'temp');
if (!fs.existsSync(customTemp)) fs.mkdirSync(customTemp, { recursive: true });
process.env.TMPDIR = customTemp;
process.env.TEMP = customTemp;
process.env.TMP = customTemp;

setInterval(() => {
    fs.readdir(customTemp, (err, files) => {
        if (err) return;
        for (const file of files) {
            const filePath = path.join(customTemp, file);
            fs.stat(filePath, (err, stats) => {
                if (!err && Date.now() - stats.mtimeMs > 3 * 60 * 60 * 1000) {
                    fs.unlink(filePath, () => { });
                }
            });
        }
    });
    console.log('🧹 Temp folder auto-cleaned');
}, 3 * 60 * 60 * 1000);

const settings = require('./settings');
const { isBanned } = require('./lib/isBanned');
const { senderOf } = require('./lib/identity');
const { reasonOf } = require('./lib/groupMembers');
const isAccountOwner = require('./lib/isOwner');
const { loadCommands, runCommand } = require('./lib/commandLoader');
const { buildContext, withCommand } = require('./lib/context');
const { Antilink } = require('./lib/antilink');
const { handleBadwordDetection } = require('./lib/antibadword');
const langage = require('./commands/langage');

// Modules qui agissent aussi en dehors des commandes
const { incrementMessageCount } = require('./commands/topmembers');
const { handleTagDetection } = require('./commands/antitag');
const { handleMentionDetection } = require('./commands/mention');
const { handleJoinEvent } = require('./commands/welcome');
const { handleLeaveEvent } = require('./commands/goodbye');

global.packname = settings.packname;
global.author = settings.author;

const commands = loadCommands();

// La modération : pour tous les membres, bannis compris.
// Chaque contrôle est à part : une panne de l'un n'arrête pas les autres.
async function moderate(ctx) {
    const { sock, chatId, message, senderId, userMessage } = ctx;
    const checks = {
        antibadword: () => userMessage && handleBadwordDetection(sock, chatId, message, userMessage, senderId),
        antilink: () => Antilink(message, sock),
        // une commande connue peut mentionner plusieurs personnes
        antitag: () => !commands.find(userMessage) && handleTagDetection(sock, chatId, message, senderId)
    };
    for (const [name, check] of Object.entries(checks)) {
        try {
            await check();
        } catch (error) {
            console.error(`Modération, ${name} :`, error);
        }
    }
}

// Exécute la commande tapée.
async function dispatch(ctx) {
    const found = commands.find(ctx.userMessage);

    if (!found) {
        // commande inconnue : le message peut quand même mentionner le compte
        if (ctx.isGroup) await handleMentionDetection(ctx.sock, ctx.chatId, ctx.message);
        return;
    }

    await runCommand(found.command, withCommand(ctx, found));
}

// Ma demande, reçue après une coupure, est-elle sans risque (musique, menu, recherche) ? Dans le doute, non.
function mayRunLate(sock, message) {
    const found = commands.find(buildContext(sock, message, message.key.remoteJid, true).userMessage);
    return found ? !!found.command.late : langage.mayRunLate(sock, message);
}

// Seulement les messages reçus en direct ('notify'). Ceux reçus hors ligne ('append') sont enregistrés par
// lib/connection.js, qui ne donne ici que mes demandes de moins d'une minute et sans risque (mayRunLate).
async function handleMessages(sock, { messages, type }) {
    if (type !== 'notify') return;
    for (const message of messages || []) await handleMessage(sock, message);
}

async function handleMessage(sock, message) {
    if (!message?.message) return;
    const chatId = message.key?.remoteJid;
    let isCommand = false; // une erreur n'est dite qu'à celui qui a tapé une vraie commande
    try {
        // Suppressions : traitées par commands/antidelete.js (appelé par lib/connection.js)
        if (message.message.protocolMessage?.type === 0) return;

        // Modules qui prennent la main avant tout le reste (.sup, .repost...)
        for (const intercept of commands.intercepts) {
            if (await intercept(sock, message)) return;
        }

        const senderId = message.key.participant || message.key.remoteJid;
        const isSenderOwner = await isAccountOwner(senderId, sock, chatId);

        const ctx = buildContext(sock, message, senderId, isSenderOwner);
        const { userMessage, isGroup } = ctx;

        // le nom de la commande seulement : ce qui suit est du contenu privé
        const typed = commands.find(userMessage);
        if (typed) console.log(`📝 [${account.current().number}] Command used in ${isGroup ? 'group' : 'private'}: .${typed.name}`);
        if (isGroup) await moderate(ctx);

        // Moi, je ne suis jamais banni : mes commandes marchent aussi dans la discussion d'une personne bannie
        if (!ctx.isOwner && await isBanned(sock, senderOf(message.key))) return;

        if (!message.key.fromMe) {
            try {
                incrementMessageCount(chatId, senderId);
            } catch (error) {
                console.error('Message non compté (.topmembers) :', error.message);
            }
        }

        if (!userMessage.startsWith('.')) {
            if (isGroup) await handleMentionDetection(sock, chatId, message);
            return;
        }

        // Seul le propriétaire du numéro relié lance des commandes, admin du groupe ou non
        if (!ctx.isOwner) return;

        isCommand = !!commands.find(userMessage);
        await dispatch(ctx);
    } catch (error) {
        console.error('❌ Erreur sur un message :', error);
        if (isCommand) await sock.sendMessage(chatId, { text: `❌ La commande n'a pas marché : ${reasonOf(error)}.` });
    }
}

async function handleGroupParticipantUpdate(sock, update) {
    try {
        const { id, participants, action } = update;
        if (!id.endsWith('@g.us')) return;

        // Seulement .welcome et .goodbye, s'ils sont activés. Un changement d'admin n'est jamais annoncé.
        if (action === 'add') {
            await handleJoinEvent(sock, id, participants);
        } else if (action === 'remove') {
            await handleLeaveEvent(sock, id, participants);
        }
    } catch (error) {
        console.error('Error in handleGroupParticipantUpdate:', error);
    }
}

module.exports = {
    handleMessages,
    handleGroupParticipantUpdate,
    mayRunLate
};
