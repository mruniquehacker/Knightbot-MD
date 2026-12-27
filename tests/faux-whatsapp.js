// Faux WhatsApp pour les tests : le vrai code du bot et le vrai tampon de Baileys, sans aucune connexion.
// À charger dans un processus à part, lancé depuis une COPIE du code (voir reglages.test.js).
const Module = require('module');
const fs = require('fs');
const net = require('net');
const dns = require('dns');
const path = require('path');
const childProcess = require('child_process');
const { EventEmitter } = require('events');
const { Readable } = require('stream');

// --- Rien ne sort : ni Internet, ni programme extérieur
net.Socket.prototype.connect = function () {
    process.nextTick(() => this.destroy(new Error('Internet coupé pour le test')));
    return this;
};
dns.lookup = (host, options, done) => (done || options)(new Error('Internet coupé pour le test'));
for (const name of ['spawn', 'exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) {
    childProcess[name] = () => { throw new Error('Programme extérieur interdit pendant le test'); };
}

// --- Le temps passe plus vite : les pauses de 0,3 à 20 s du bot durent 20 fois moins
const realTimeout = global.setTimeout;
global.setTimeout = (task, ms, ...args) => realTimeout(task, ms >= 300 && ms <= 20000 ? ms / 20 : ms, ...args);
const wait = (ms) => new Promise((resolve) => realTimeout(resolve, ms));

const root = process.env.FAUX_RACINE || process.cwd();
const real = require(path.join(root, 'node_modules/@whiskeysockets/baileys'));
const picture = fs.readFileSync(path.join(root, 'assets/bot_image.jpg'));
const numberOf = (jid) => String(jid || '').split(/[:@]/)[0];

const world = {
    sockets: new Map(), // numéro -> connexion
    made: [],           // toutes les connexions, dans l'ordre
    codeAnswer: async () => 'ABCD1234', // réponse de WhatsApp à une demande de code de liaison
    cut: false,         // connexion coupée : plus rien ne part
    group: { subject: 'Groupe', participants: [] },
    refused: {},        // jid -> code d'erreur de WhatsApp pour une exclusion, une promotion...
    nack: {},           // jid -> code d'erreur de WhatsApp pour un message, ou 'silence'
    noMembers: false,   // WhatsApp ne donne pas la liste des membres
    noMedia: false,     // médias introuvables
    noGroupSetting: false, // ouverture et fermeture du groupe refusées
    lids: {}            // numéro@s.whatsapp.net -> @lid
};

function bytesOf(content) {
    const media = content.image || content.video || content.audio || content.sticker || content.document;
    if (!media) return '';
    return String(Buffer.isBuffer(media) ? media : media.url && fs.existsSync(media.url) ? fs.readFileSync(media.url) : '');
}

function makeSocket(config) {
    const me = config.auth.creds.me;
    const ws = new EventEmitter();
    const sent = [];  // messages envoyés
    const calls = []; // autres actions : [nom, ...paramètres]
    const act = (name, result) => async (...args) => {
        if (world.cut) throw closed();
        calls.push([name, ...args]);
        return result;
    };
    const closed = () => Object.assign(new Error('Connection Closed'), { output: { statusCode: 428 } });
    const pnOf = (lid) => Object.keys(world.lids).find((pn) => world.lids[pn] === lid) || null;
    const sock = {
        config, ws, sent, calls, user: { ...me }, authState: config.auth,
        ev: real.makeEventBuffer(require(path.join(root, 'node_modules/pino'))({ level: 'silent' })),
        signalRepository: {
            lidMapping: {
                getPNForLID: async (lid) => pnOf(lid),
                getLIDForPN: async (pn) => world.lids[pn] || null,
                getLIDsForPNs: async (list) => list.filter((pn) => world.lids[pn]).map((pn) => ({ pn, lid: world.lids[pn] })),
                getPNsForLIDs: async (list) => list.map((lid) => ({ lid, pn: pnOf(lid) })).filter((x) => x.pn)
            }
        },
        sendMessage: async (to, content, options = {}) => {
            if (world.cut) throw closed();
            sent.push({ to, ...content, file: bytesOf(content), options });
            // WhatsApp accuse réception
            const error = world.nack[to]; // refusé, ou 'silence' : jamais de réponse
            if (options.messageId && error !== 'silence') realTimeout(() => ws.emit('CB:ack,class:message', { attrs: { id: options.messageId, ...(error && { error }) } }), 5);
            return { key: { id: options.messageId || `S${sent.length}`, remoteJid: to, fromMe: true } };
        },
        relayMessage: async (to, message, options = {}) => {
            if (world.cut) throw closed();
            calls.push(['relayMessage', to, message, options]);
            return options.messageId;
        },
        waUploadToServer: async (file, { mediaType }) => ({ mediaUrl: `https://mmg.whatsapp.net/${mediaType}`, directPath: `/v/${mediaType}` }),
        groupMetadata: async (id) => {
            if (world.noMembers) throw Object.assign(new Error('rate-overlimit'), { data: 429 });
            return { id, ...world.group };
        },
        groupParticipantsUpdate: async (chat, people, action) => {
            await act('groupParticipantsUpdate')(chat, people, action);
            return people.map((jid) => ({ jid, status: world.refused[jid] || '200' }));
        },
        groupSettingUpdate: async (chat, state) => {
            if (world.noGroupSetting) throw Object.assign(new Error('forbidden'), { data: 403 });
            return act('groupSettingUpdate')(chat, state);
        },
        groupRevokeInvite: async () => 'NOUVEAULIEN',
        groupFetchAllParticipating: async () => ({}),
        fetchBlocklist: async () => [],
        onWhatsApp: async (number) => [{ jid: `${number}@s.whatsapp.net`, exists: !world.unknown?.includes(number) }],
        query: async (node) => ({
            tag: 'iq', attrs: {},
            content: [{
                tag: 'sync', attrs: {},
                content: (node.content?.[0]?.content || []).map((c) => ({ tag: 'collection', attrs: { name: c.attrs?.name } }))
            }]
        }),
        // comme Baileys : l'identité est posée dès la demande
        requestPairingCode: async (number) => {
            calls.push(['requestPairingCode', number]);
            config.auth.creds.me = { id: `${number}@s.whatsapp.net`, name: '~' };
            return config.auth.creds.pairingCode = await world.codeAnswer();
        },
        resyncAppState: async () => { },
        upsertMessage: async (message, type) => { sock.ev.emit('messages.upsert', { messages: [message], type }); },
        end: () => { }
    };
    for (const name of ['readMessages', 'sendReceipt', 'sendReceipts', 'chatModify', 'rejectCall', 'updateBlockStatus', 'sendPresenceUpdate', 'presenceSubscribe']) sock[name] = act(name);
    world.sockets.set(numberOf(me?.id), sock);
    world.made.push(sock);
    return sock;
}

// Lourds et rarement utiles à un essai : lus au premier usage (lib/aBlanc.js, lui, charge toujours les vrais)
const LATER = new Set(['cheerio', 'gtts', 'sharp']);
const kept = new Map();
const later = (get) => new Proxy(function () { }, {
    get: (_, name) => get()[name], has: (_, name) => name in get(), apply: (_, self, args) => get().apply(self, args), construct: (_, args) => new (get())(...args)
});

const load = Module._load;
Module._load = function (request, ...rest) {
    if (LATER.has(request)) {
        if (!kept.has(request)) kept.set(request, later(() => load.call(this, request, ...rest)));
        return kept.get(request);
    }
    const loaded = load.call(this, request, ...rest);
    if (request !== '@whiskeysockets/baileys') return loaded;
    return {
        ...loaded, default: makeSocket,
        fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 0] }),
        makeCacheableSignalKeyStore: (keys) => keys,
        downloadMediaMessage: async ({ message }) => {
            if (world.noMedia) throw new Error('média expiré');
            return Buffer.concat([picture, Buffer.from(`MEDIA-${Object.values(message).find((part) => part?.directPath)?.directPath};`)]);
        },
        // une vraie photo, suivie de son nom pour la reconnaître à l'arrivée
        downloadContentFromMessage: async (media) => {
            if (world.noMedia) throw new Error('média expiré');
            return Readable.from([Buffer.concat([picture, Buffer.from(`MEDIA-${media.directPath};`)])]);
        }
    };
};

module.exports = { world, wait, real };
