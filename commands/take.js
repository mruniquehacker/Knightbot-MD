// .take / .steal <nom> : reprend un sticker sous un autre nom de pack. Son son est gardé ; « sans son » l'enlève.
const settings = require('../settings');
const { sign } = require('../lib/stickerMedia');
const { sendSticker, download, quotedIn, mediaIn, MUTE } = require('./sticker');
const antidelete = require('./antidelete');

async function takeCommand(sock, chatId, message, args) {
    const say = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    const quoted = quotedIn(message);
    const found = quoted && mediaIn(quoted.message, ['sticker']);
    if (!found) return say('Réponds à un sticker avec .take <nom du pack>. Exemple : .take MawuLabs');

    const mute = MUTE.test(args);
    const packname = args.replace(MUTE, '').trim() || settings.packname;
    try {
        // le sticker cité arrive toujours sans son son : il est repris du message d'origine
        const original = mute ? {} : await antidelete.stickerSound(quoted.id);
        const sticker = await sign(await download(sock, chatId, found, quoted), { emoji: '🤖', pack: packname });
        await sendSticker(sock, chatId, message, sticker, original.sound);
        if (original.lost) await say('⚠️ Sticker repris sans son : WhatsApp ne donne plus le fichier du son.');
        else if (!mute && !original.known) await say('ℹ️ Je n’ai plus le message d’origine de ce sticker : s’il avait un son, il n’est pas repris.');
    } catch (error) {
        console.error('Erreur .take :', error);
        await say('❌ Je n\'ai pas pu reprendre ce sticker : le fichier n\'est plus disponible, ou il est abîmé.');
    }
}

module.exports = takeCommand;

module.exports.commands = [
    { name: 'take', aliases: ['steal'], run: (c) => takeCommand(c.sock, c.chatId, c.message, c.rawArgs) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        section: 'stickers', names: ['take'],
        phrases: ['mets ce sticker à mon nom', 'mets ce sticker au nom de Kofi', 'enlève le son de ce sticker'],
        text: 'Reprend un sticker sous ton propre nom de pack. Son son est gardé.',
        example: '.take MawuLabs',
        options: ['.take MawuLabs sans son : enlève le son'],
        tip: 'En réponse à un sticker.'
    }
];
