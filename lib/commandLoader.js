// Charge les commandes du dossier commands/ : ajouter un fichier suffit.
//
// Un module peut exporter :
//   module.exports.commands  = [{ name, aliases, run(ctx), ...options }]
//   module.exports.intercept = async (sock, message) => true si le message est traité
//   module.exports.interceptFirst = true : son intercept passe avant tous les autres
//   module.exports.help      = [{ section, names, text, example, options, tip, part, who }] pour .menu (lib/menu.js)
// (un fichier sans aucun de ces exports est un simple module d'aide)
//
// main.js ne lance une commande que pour le propriétaire du numéro relié. Un jeu qu'il a lancé reçoit
// les réponses des autres par « intercept », jamais par une commande.
//
// Options d'une commande :
//   access: 'owner'     réservée au propriétaire du compte
//   access: 'server'    réservée au propriétaire du serveur, sur le compte principal
//   groupOnly: true     seulement dans un groupe
//   botAdmin: true      dans un groupe, le bot doit être admin
//   senderAdmin: true   (avec botAdmin) l'expéditeur doit être admin, sauf le compte du bot
//   noArgs: true        ".ping" oui, ".ping abc" non
//   needsArgs: true     ".mention on" oui, ".mention" non
//   soon: true          cachée : absente du menu, répond « Bientôt disponible » sans rien lancer
//
// Rien d'automatique n'est visible par les autres : ni « écrit… », ni message lu. Une commande longue peut
// mettre UNE réaction, sur la commande tapée (c.message.key), pour dire « je m'en occupe ».
const account = require('./account');
const fs = require('fs');
const path = require('path');
const isAdmin = require('./isAdmin');

const COMMANDS_DIR = path.join(__dirname, '..', 'commands');
const COMMAND_PATTERN = /^\.([\p{L}\p{N}_-]+)([\s\S]*)$/u;

function loadCommands(dir = COMMANDS_DIR) {
    const byName = new Map();
    const intercepts = [];
    const help = [];
    const errors = [];
    const report = (text) => {
        errors.push(text);
        console.error(`[commandes] ${text}`);
    };

    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
        let plugin;
        try {
            plugin = require(path.join(dir, file));
        } catch (error) {
            report(`${file} non chargé : ${error.message}`); // les autres commandes restent disponibles
            continue;
        }
        if (plugin.intercept) intercepts[plugin.interceptFirst ? 'unshift' : 'push'](plugin.intercept);
        if (plugin.help) help.push(...plugin.help);
        for (const command of plugin.commands || []) {
            for (const name of [command.name, ...(command.aliases || [])]) {
                if (byName.has(name)) report(`.${name} déclarée deux fois (${byName.get(name).file} et ${file})`);
                else byName.set(name, { ...command, file });
            }
        }
    }

    // Retrouve la commande tapée : nom exact, jamais un début de mot
    function find(userMessage) {
        const match = userMessage.match(COMMAND_PATTERN);
        if (!match) return null;
        const [, name, rest] = match;
        const command = byName.get(name);
        if (!command) return null;
        if (command.soon) return { command, name, rest };
        const hasArgs = rest.trim() !== '';
        if ((command.noArgs && hasArgs) || (command.needsArgs && !hasArgs)) return null;
        return { command, name, rest };
    }

    return { find, byName, intercepts, help, errors };
}

// Vérifie les permissions puis lance la commande. Renvoie false si elle a été refusée.
async function runCommand(command, ctx) {
    const { sock, message, chatId, senderId, isGroup } = ctx;
    const refuse = async (text) => {
        await sock.sendMessage(chatId, { text }, { quoted: message });
        return false;
    };

    if (command.soon) return refuse('🕓 Bientôt disponible.');

    if (isGroup && command.botAdmin) {
        const status = await isAdmin(sock, chatId, senderId);
        ctx.isSenderAdmin = status.isSenderAdmin;
        ctx.isBotAdmin = status.isBotAdmin;
        if (status.unknown) return refuse(isAdmin.UNKNOWN);
        if (!ctx.isBotAdmin) return refuse('Please make the bot an admin to use admin commands.');
        if (command.senderAdmin && !ctx.isSenderAdmin && !ctx.fromMe) {
            return refuse('Sorry, only group admins can use this command.');
        }
    }
    if (command.access === 'owner' && !ctx.isOwner) {
        return refuse('❌ This command is only available for the owner!');
    }
    if (command.access === 'server' && !(ctx.isOwner && account.current().main)) {
        return refuse('❌ This command is only available for the bot administrator!');
    }
    if (command.groupOnly && !isGroup) return refuse('This command can only be used in groups.');

    await command.run(ctx);
    return true;
}

module.exports = { loadCommands, runCommand };
