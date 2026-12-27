// .testenvoi [numéro] (« .bot test envoi ») : envoie à mon second téléphone un texte, un audio, une vidéo, un sticker et le menu,
// faits comme les vrais, puis me dit ce que WhatsApp a livré. Propriétaire du serveur seul.
//
// WhatsApp accepte parfois un message sans jamais le livrer (une seule coche) : l'envoi « réussit », et personne ne reçoit rien.
// Le bot attend donc la deuxième coche. Elle ne dit pas que le message s'affiche : seul le téléphone le montre.
const fs = require('fs');
const path = require('path');
const { proto } = require('@whiskeysockets/baileys');
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const { contentOf } = require('../lib/youtubeSend');
const { toSticker } = require('../lib/stickerMedia');
const { hourglass } = require('../lib/attente');
const { tellMe } = require('../lib/choix');

const { DELIVERY_ACK, ERROR } = proto.WebMessageInfo.Status;
const WAIT_MS = 60 * 1000;  // pour la deuxième coche
const PAUSE_MS = 1500;      // entre deux envois
const EXAMPLE = '.bot test envoi 228 90 00 00 00';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const asset = (name) => path.join(__dirname, '..', 'assets', name);
const running = account.local(() => ({ now: false }));

// Mon second numéro, retenu d'une fois sur l'autre
const file = () => account.dataPath('test-envoi.json');
const savedNumber = () => jsonFile.read(file(), {}).number;

// first : le texte déjà envoyé. L'audio y répond, comme une chanson répond à la demande.
const STEPS = [
    ['Texte', (sock, to) => sock.sendMessage(to, { text: '🧪 Test du bot. Tu dois recevoir 5 messages : ce texte, un audio, une vidéo, un sticker et le menu.' })],
    ['Audio', (sock, to, first) => sock.sendMessage(to, contentOf({ file: asset('essai.m4a'), mimetype: 'audio/mp4', seconds: 6, title: 'Essai du bot', artist: 'MawuLabs' }, false), first?.message ? { quoted: first } : {})],
    ['Vidéo', (sock, to) => sock.sendMessage(to, contentOf({ file: asset('essai.mp4'), mimetype: 'video/mp4', title: 'Essai du bot', artist: 'MawuLabs' }, true))],
    ['Sticker', async (sock, to) => sock.sendMessage(to, { sticker: await toSticker(fs.readFileSync(asset('bot_image.jpg'))) })],
    ['Menu', (sock, to) => require('./help').sendMenu(sock, to)]
];

// Le numéro à qui envoyer, ou null après avoir dit pourquoi
async function readTarget(sock, args) {
    const me = account.current().number;
    const number = args ? account.readNumber(args) : savedNumber();
    if (!number) await tellMe(sock, args ? `❌ Ce numéro n'est pas bon. Exemple, avec l'indicatif : ${EXAMPLE}` : `Quel est ton second numéro ? Écris-le une fois, avec l'indicatif, je le retiendrai : ${EXAMPLE}`);
    else if (number === me) await tellMe(sock, `❌ C'est ce numéro-ci. Il faut un AUTRE téléphone. Exemple : ${EXAMPLE}`);
    else {
        const [found] = await sock.onWhatsApp(number) || [];
        if (found?.exists) return number;
        await tellMe(sock, `❌ Le +${number} n'est pas sur WhatsApp.`);
    }
    return null;
}

const lineOf = ({ name, id, error }, seen) => {
    if (error) return `❌ ${name} : pas parti (${error})`;
    const { status, code } = seen.get(id) || {};
    if (status >= DELIVERY_ACK) return `✅ ${name} : livré (2 coches)`;
    if (status === ERROR) return `❌ ${name} : refusé par WhatsApp${code ? ` (code ${code})` : ''}`;
    return `⚠️ ${name} : une seule coche, pas livré`;
};

async function runTest(sock, number) {
    const to = `${number}@s.whatsapp.net`;
    const seen = new Map(); // identifiant du message -> { status, code }
    const watch = (updates) => {
        for (const { key, update } of updates) {
            if (!key?.fromMe || typeof update?.status !== 'number') continue;
            const before = seen.get(key.id)?.status ?? -1;
            if (update.status > before) seen.set(key.id, { status: update.status, code: update.messageStubParameters?.[0] });
        }
    };
    sock.ev.on('messages.update', watch);
    const sent = [];
    try {
        let first = null;
        for (const [name, send] of STEPS) {
            try {
                const message = await send(sock, to, first);
                first ||= message;
                sent.push({ name, id: message?.key?.id });
            } catch (error) {
                console.error(`Test d'envoi, ${name} :`, error);
                sent.push({ name, error: 'le détail est dans le terminal' });
            }
            await sleep(PAUSE_MS);
        }
        const settled = ({ id, error }) => { const status = seen.get(id)?.status; return error || status >= DELIVERY_ACK || status === ERROR; };
        for (const end = Date.now() + WAIT_MS; Date.now() < end && !sent.every(settled);) await sleep(500);
    } finally {
        sock.ev.off('messages.update', watch);
    }

    const lines = sent.map((item) => lineOf(item, seen));
    const arrived = sent.filter(({ id }) => seen.get(id)?.status >= DELIVERY_ACK).length;
    const now = live.socket() || sock;
    const notes = [];
    if (now !== sock) notes.push('⚠️ La connexion a été coupée pendant le test : le résultat n\'est pas sûr. Recommence.');
    else if (!arrived) notes.push('Rien n\'est livré, pas même le texte ? Le second téléphone est peut-être éteint ou sans Internet. Vérifie, puis recommence.');
    if (account.info(number)) notes.push('Ce numéro est relié au bot : les coches peuvent venir du bot et non du téléphone.');
    notes.push('👀 Regarde le second téléphone : les 5 messages doivent s\'AFFICHER, l\'audio et la vidéo se lire. Une coche ne le prouve pas.');
    await tellMe(now, `🧪 Test d'envoi vers le +${number}\n\n${lines.join('\n')}\n\n${notes.join('\n')}`);
}

async function testCommand({ sock, message, args }) {
    if (running().now) return tellMe(sock, 'Un test est déjà en cours. Attends son résultat.');
    running().now = true;
    try {
        const number = await readTarget(sock, String(args || '').trim());
        if (!number) return;
        if (number !== savedNumber()) jsonFile.write(file(), { number });
        await hourglass(sock, message, () => runTest(sock, number));
    } finally {
        running().now = false;
    }
}

module.exports.commands = [{ name: 'testenvoi', access: 'server', run: testCommand }];
module.exports.help = [{
    section: 'owner', names: ['testenvoi'], phrases: ['test envoi', 'test envoi 22890000000'],
    text: 'Envoie à ton second téléphone un texte, un audio, une vidéo, un sticker et le menu. Puis te dit, dans ta discussion avec toi-même, ce qui est livré.',
    example: '.testenvoi 22890000000', options: ['Le numéro est retenu : la fois suivante, .bot test envoi suffit.'], tip: 'Les coches ne suffisent pas : regarde que tout s’affiche sur l’autre téléphone.'
}];
