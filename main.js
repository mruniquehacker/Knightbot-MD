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
const { isPublic: isPublicMode } = require('./lib/mode');
const { senderOf } = require('./lib/identity');
const { reasonOf } = require('./lib/groupMembers');
const isAccountOwner = require('./lib/isOwner');
const { loadCommands, runCommand } = require('./lib/commandLoader');
const { addCommandReaction } = require('./lib/reactions');
const { Antilink } = require('./lib/antilink');
const { handleBadwordDetection } = require('./lib/antibadword');

// Modules qui agissent aussi en dehors des commandes
const { handleAutotypingForMessage, showTypingAfterCommand } = require('./commands/autotyping');
const { handleAutoread } = require('./commands/autoread');
const { handleTicTacToeMove } = require('./commands/tictactoe');
const { incrementMessageCount } = require('./commands/topmembers');
const { handleTagDetection } = require('./commands/antitag');
const { handleMentionDetection } = require('./commands/mention');
const { handleChatbotResponse } = require('./commands/chatbot');
const { readState: readPmBlockerState } = require('./commands/pmblocker');
const { handleJoinEvent } = require('./commands/welcome');
const { handleLeaveEvent } = require('./commands/goodbye');
const { handlePromotionEvent } = require('./commands/promote');
const { handleDemotionEvent } = require('./commands/demote');
const { handleStatusUpdate } = require('./commands/autostatus');
const ownerCommand = require('./commands/owner');

global.packname = settings.packname;
global.author = settings.author;

const commands = loadCommands();

// Tout ce qu'une commande peut utiliser
function buildContext(sock, message, senderId, isSenderOwner) {
    const chatId = message.key.remoteJid;
    const content = message.message;
    const rawText = (content.conversation?.trim() ||
        content.extendedTextMessage?.text?.trim() ||
        content.imageMessage?.caption?.trim() ||
        content.videoMessage?.caption?.trim() ||
        '');
    const userMessage = (rawText || content.buttonsResponseMessage?.selectedButtonId?.trim() || '')
        .toLowerCase().replace(/\.\s+/g, '.').trim();
    const contextInfo = content.extendedTextMessage?.contextInfo;

    return {
        sock, message, chatId, senderId,
        isGroup: chatId.endsWith('@g.us'),
        rawText, userMessage,
        fromMe: !!message.key.fromMe,
        isOwner: !!(message.key.fromMe || isSenderOwner),
        isSenderAdmin: false,
        isBotAdmin: false,
        quoted: contextInfo?.quotedMessage,
        mentioned: contextInfo?.mentionedJid || [],
        skipReaction: false
    };
}

async function handleButton(sock, message) {
    const buttonId = message.message.buttonsResponseMessage?.selectedButtonId;
    const chatId = message.key.remoteJid;
    if (buttonId === 'owner') {
        await ownerCommand(sock, chatId);
        return true;
    }
    if (buttonId === 'support') {
        await sock.sendMessage(chatId, { text: `🔗 *Support*\n\n${settings.groupLink}` }, { quoted: message });
        return true;
    }
    return false;
}

// La modération : pour tous les membres, bannis compris, quel que soit le mode.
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

// Ce qui s'applique à tous les messages d'un groupe qui ne sont pas une commande
async function watchGroupMessage(ctx, answerWithChatbot) {
    const { sock, chatId, message, senderId, userMessage } = ctx;
    await handleMentionDetection(sock, chatId, message);
    if (answerWithChatbot) await handleChatbotResponse(sock, chatId, message, userMessage, senderId);
}

// Exécute la commande tapée. Renvoie false s'il ne faut ni "écrit..." ni réaction.
async function dispatch(ctx) {
    const found = commands.find(ctx.userMessage);

    if (!found) {
        // commande inconnue : le message reste soumis à la surveillance du groupe
        if (ctx.isGroup) {
            if (ctx.userMessage) await handleChatbotResponse(ctx.sock, ctx.chatId, ctx.message, ctx.userMessage, ctx.senderId);
            await watchGroupMessage(ctx, false);
        }
        return true;
    }

    const { command, name, rest } = found;
    Object.assign(ctx, {
        command: name,
        rest,
        args: rest.trim(),
        rawArgs: ctx.rawText.replace(/^\.\s*[\p{L}\p{N}_-]+/u, '').trim()
    });

    if (!(await runCommand(command, ctx))) return false;
    if (command.react === false || ctx.skipReaction) return false;
    if (command.typing) await showTypingAfterCommand(ctx.sock, ctx.chatId);
    return true;
}

// Seulement les messages reçus en direct ('notify'). Ceux reçus hors ligne ('append') sont enregistrés
// par lib/connection.js, mais n'exécutent aucune commande et ne reçoivent aucune réponse.
async function handleMessages(sock, { messages, type }) {
    if (type !== 'notify') return;
    for (const message of messages || []) await handleMessage(sock, message);
}

async function handleMessage(sock, message) {
    if (!message?.message) return;
    const chatId = message.key?.remoteJid;
    let isCommand = false; // une erreur n'est dite qu'à celui qui a tapé une vraie commande
    try {
        await handleAutoread(sock, message);

        // Suppressions : traitées par commands/antidelete.js (appelé par lib/connection.js)
        if (message.message.protocolMessage?.type === 0) return;

        // Modules qui prennent la main avant tout le reste (.sup, .repost...) :
        // ni réaction ni "écrit..." dans la discussion
        for (const intercept of commands.intercepts) {
            if (await intercept(sock, message)) return;
        }

        const senderId = message.key.participant || message.key.remoteJid;
        const isSenderOwner = await isAccountOwner(senderId, sock, chatId);
        if (await handleButton(sock, message)) return;

        const ctx = buildContext(sock, message, senderId, isSenderOwner);
        const { userMessage, isGroup } = ctx;

        if (userMessage.startsWith('.')) {
            console.log(`📝 [${account.current().number}] Command used in ${isGroup ? 'group' : 'private'}: ${userMessage}`);
        }
        const allowed = isPublicMode() || ctx.isOwner;
        if (isGroup) await moderate(ctx);

        // Moi, je ne suis jamais banni : mes commandes marchent aussi dans la discussion d'une personne bannie
        if (!ctx.isOwner && !userMessage.startsWith('.unban') && await isBanned(sock, senderOf(message.key))) {
            // on ne répond que de temps en temps, pour éviter le spam
            if (allowed && userMessage.startsWith('.') && Math.random() < 0.1) {
                await sock.sendMessage(chatId, { text: '❌ You are banned from using the bot. Contact an admin to get unbanned.' });
            }
            return;
        }

        // Coup joué au morpion
        if (/^[1-9]$/.test(userMessage) || userMessage === 'surrender') {
            await handleTicTacToeMove(sock, chatId, senderId, userMessage);
            return;
        }

        if (!message.key.fromMe) {
            try {
                incrementMessageCount(chatId, senderId);
            } catch (error) {
                console.error('Message non compté (.topmembers) :', error.message);
            }
        }

        // Blocage des messages privés (.pmblocker)
        if (!isGroup && !ctx.isOwner) {
            try {
                const pmState = readPmBlockerState();
                if (pmState.enabled) {
                    await sock.sendMessage(chatId, { text: pmState.message || 'Private messages are blocked. Please contact the owner in groups only.' });
                    await new Promise((resolve) => setTimeout(resolve, 1500));
                    try { await sock.updateBlockStatus(chatId, 'block'); } catch (e) { }
                    return;
                }
            } catch (e) { }
        }

        if (!userMessage.startsWith('.')) {
            await handleAutotypingForMessage(sock, chatId, userMessage);
            if (isGroup) await watchGroupMessage(ctx, allowed);
            return;
        }

        if (!allowed) return;

        isCommand = !!commands.find(userMessage);
        if (await dispatch(ctx)) await addCommandReaction(sock, message);
    } catch (error) {
        console.error('❌ Erreur sur un message :', error);
        if (isCommand) await sock.sendMessage(chatId, { text: `❌ La commande n'a pas marché : ${reasonOf(error)}.` });
    }
}

async function handleGroupParticipantUpdate(sock, update) {
    try {
        const { id, participants, action, author } = update;
        if (!id.endsWith('@g.us')) return;

        // Les promotions ne sont annoncées qu'en mode public
        if (action === 'promote') {
            if (isPublicMode()) await handlePromotionEvent(sock, id, participants, author);
        } else if (action === 'demote') {
            if (isPublicMode()) await handleDemotionEvent(sock, id, participants, author);
        } else if (action === 'add') {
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
    handleStatus: (sock, status) => handleStatusUpdate(sock, status)
};
