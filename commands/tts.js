// .tts <texte> : lit un texte à voix haute, en français. .tts /en <texte> : dans une autre langue.
const gTTS = require('gtts');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX = 1000;

async function speak(text, language) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));
    try {
        const file = path.join(dir, 'voix.mp3');
        const voice = new gTTS(text, language);
        // connexion coupée : la bibliothèque ne rappelle jamais
        const late = new Promise((_, reject) => setTimeout(() => reject(new Error('pas de réponse en 20 s')), 20000).unref());
        await Promise.race([late, new Promise((resolve, reject) => voice.save(file, (error) => (error ? reject(new Error(String(error))) : resolve())))]);
        const audio = fs.readFileSync(file);
        // Google peut répondre par une page d'erreur au lieu du son
        if (!(audio[0] === 0xFF && (audio[1] & 0xE0) === 0xE0) && audio.toString('latin1', 0, 3) !== 'ID3') throw new Error('réponse sans son');
        return audio;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

async function ttsCommand(sock, chatId, text, message) {
    const say = (words) => sock.sendMessage(chatId, { text: words }, { quoted: message });
    const [, code, words] = text.match(/^(?:\/([a-z]{2})(?:\s+|$))?([\s\S]*)$/i);
    if (!words.trim()) return say('Écris le texte à lire. Exemple : .tts Bonjour à tous\nAutre langue : .tts /en Hello everyone');
    if (words.length > MAX) return say(`❌ Ce texte est trop long. Le maximum est ${MAX} signes.`);
    try {
        await sock.sendMessage(chatId, { audio: await speak(words, code || 'fr'), mimetype: 'audio/mpeg' }, { quoted: message });
    } catch (error) {
        console.error('Erreur .tts :', error);
        await say(/not supported/i.test(error.message) ? `❌ Je n’ai pas de voix pour la langue « ${code} ».` : '❌ Le service de voix ne répond pas pour le moment. Réessaie plus tard.');
    }
}

module.exports = ttsCommand;

module.exports.commands = [{ name: 'tts', run: (c) => ttsCommand(c.sock, c.chatId, c.rawArgs, c.message) }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'outils', part: 'Utile', names: ['tts'], phrases: ['lis à voix haute : bonjour à tous', 'lis ce message'], text: 'Lit un texte à voix haute, en français.', example: '.tts Bonjour à tous', options: ['Autre langue : .tts /en Hello everyone'] }
];
