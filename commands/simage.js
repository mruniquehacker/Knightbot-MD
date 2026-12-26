const sharp = require('sharp');
const fs = require('fs');
const fsPromises = require('fs/promises');
const fse = require('fs-extra');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

const tempDir = './temp';
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir);

const scheduleFileDeletion = (filePath) => {
    setTimeout(async () => {
        try {
            await fse.remove(filePath);
            console.log(`File deleted: ${filePath}`);
        } catch (error) {
            console.error(`Failed to delete file:`, error);
        }
    }, 10000); // 5 minutes
};

const convertStickerToImage = async (sock, quotedMessage, chatId) => {
    try {
        const stickerMessage = quotedMessage.stickerMessage;
        if (!stickerMessage) {
            await sock.sendMessage(chatId, { text: 'Reply to a sticker with .simage to convert it.' });
            return;
        }

        const stickerFilePath = path.join(tempDir, `sticker_${crypto.randomUUID()}.webp`);
        const outputImagePath = path.join(tempDir, `converted_image_${crypto.randomUUID()}.png`);

        const stream = await downloadContentFromMessage(stickerMessage, 'sticker');
        let buffer = Buffer.from([]);
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);

        await fsPromises.writeFile(stickerFilePath, buffer);
        await sharp(stickerFilePath).toFormat('png').toFile(outputImagePath);

        const imageBuffer = await fsPromises.readFile(outputImagePath);
        await sock.sendMessage(chatId, { image: imageBuffer, caption: 'Here is the converted image!' });

        scheduleFileDeletion(stickerFilePath);
        scheduleFileDeletion(outputImagePath);
    } catch (error) {
        console.error('Error converting sticker to image:', error);
        await sock.sendMessage(chatId, { text: 'An error occurred while converting the sticker.' });
    }
};

module.exports = convertStickerToImage;

module.exports.commands = [{
    name: 'simage', noArgs: true,
    run: async (c) => {
        if (c.quoted?.stickerMessage) return convertStickerToImage(c.sock, c.quoted, c.chatId);
        await c.sock.sendMessage(c.chatId, { text: 'Please reply to a sticker with the .simage command to convert it.' }, { quoted: c.message });
    }
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "stickers",
        "names": [
            "simage"
        ],
        "phrases": ["transforme ce sticker en image"],
        "text": "Transforme un sticker en image.",
        "example": ".simage",
        "tip": "En réponse à un sticker."
    }
];
