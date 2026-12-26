// Une fonction n'en casse pas une autre.
// Chaque fonction est essayée avec les réglages de TOUTES les autres coupés, puis après un arrêt net
// du bot suivi d'un redémarrage. En cas d'échec, le test cherche quel réglage est en cause.
//
//   node tests/reglages.test.js             toutes les fonctions (environ une minute)
//   node tests/reglages.test.js repost vv   seulement celles dont le nom contient un de ces mots
//
// Rien de réel n'est touché : le code est copié dans un dossier temporaire (sans session/, data/,
// accounts/ ni .env), WhatsApp est faux (faux-whatsapp.js) et Internet est coupé.
const fs = require('fs');
const os = require('os');
const path = require('path');

const A = '22890000000', B = '22890000099';
const pn = (number) => `${number}@s.whatsapp.net`;
const SELF = pn(A), GROUP = '1203630000001@g.us', STATUS = 'status@broadcast';
const GODWIN = pn('22890000001'), AWA = pn('22890000002'), PAUL = pn('22890000003');
const LIDS = { [SELF]: '900@lid', [pn(B)]: '999@lid', [GODWIN]: '901@lid', [AWA]: '902@lid', [PAUL]: '903@lid' };

// ---------------------------------------------------------------------------
// Les réglages : comment allumer et couper chacun, avec la vraie commande
// ---------------------------------------------------------------------------
const onOff = (command, chat = SELF) => ({ on: `${command} on`, off: `${command} off`, chat });
const SETTINGS = {
    'sup': onOff('.sup'),
    'statutsup': onOff('.statutsup'),
    'statutsave': onOff('.statutsave'),
    'vv': onOff('.vv'),
    'credit': onOff('.credit'),
    'autostatus': onOff('.autostatus'),
    'autostatus react': onOff('.autostatus react'),
    'autoread': onOff('.autoread'),
    'autotyping': onOff('.autotyping'),
    'areact': onOff('.areact'),
    'anticall': onOff('.anticall'),
    'pmblocker': onOff('.pmblocker'),
    'mention': onOff('.mention'),
    'mode': { on: '.mode public', off: '.mode private', chat: SELF },
    'antilink': onOff('.antilink', GROUP),
    'antibadword': onOff('.antibadword', GROUP),
    'antitag': onOff('.antitag', GROUP),
    'chatbot': onOff('.chatbot', GROUP),
    'welcome': onOff('.welcome', GROUP),
    'goodbye': onOff('.goodbye', GROUP)
};

// ---------------------------------------------------------------------------
// Les fonctions
//   needs  : les réglages dont la fonction a besoin, et eux seuls
//   start  : ce que le bot sait avant tout essai
//   before : ce qui se passe avant l'arrêt du bot
//   works  : la fonction, essayée avant puis après le redémarrage
//   after  : après le redémarrage, ce qui dépend de ce qui s'est passé avant
//   later  : minutes écoulées pendant l'arrêt
// works et after renvoient true si tout va bien
// ---------------------------------------------------------------------------
const image = (id, more) => ({ imageMessage: { mimetype: 'image/jpeg', directPath: id, mediaKey: 'KEY', ...more } });
const viewOnce = (id) => ({ viewOnceMessageV2: { message: image(id, { viewOnce: true }) } });
const tagging = (text, ...people) => ({ extendedTextMessage: { text, contextInfo: { mentionedJid: people } } });
const statusOf = (jid) => ({ chat: STATUS, participant: LIDS[jid], participantAlt: jid });
const inGroup = (jid) => ({ chat: GROUP, participant: jid });

const FEATURES = [
    {
        name: '.sup : messages supprimés', needs: ['sup'],
        before: (t) => t.receive(image('AVANT'), { chat: GODWIN, id: 'AVANT' }),
        works: async (t) => {
            const id = t.id();
            await t.receive(image(id), { chat: GODWIN, id });
            await t.revoke(id, { chat: GODWIN });
            return t.gets(SELF, id);
        },
        after: async (t) => {
            await t.revoke('AVANT', { chat: GODWIN });
            return t.gets(SELF, 'AVANT');
        }
    },
    {
        name: '.sup rallumé : message reçu pendant la coupure', needs: [],
        works: async (t) => {
            const id = t.id();
            await t.ask('.sup off');
            await t.receive(image(id), { chat: GODWIN, id });
            await t.ask('.sup on');
            await t.revoke(id, { chat: GODWIN });
            return t.gets(SELF, id);
        }
    },
    {
        name: '.statutsup : statuts supprimés', needs: ['statutsup'],
        before: (t) => t.receive(image('AVANT'), { ...statusOf(GODWIN), id: 'AVANT' }),
        works: async (t) => {
            const id = t.id();
            await t.receive(image(id), { ...statusOf(GODWIN), id });
            await t.revoke(id, statusOf(GODWIN));
            return t.gets(SELF, id);
        },
        after: async (t) => {
            await t.revoke('AVANT', statusOf(GODWIN));
            return t.gets(SELF, 'AVANT');
        }
    },
    {
        name: '.statutsave : enregistrement des statuts', needs: ['statutsave'],
        before: async (t) => {
            t.cut();
            await t.receive(image('AVANT'), { ...statusOf(GODWIN), id: 'AVANT' });
        },
        works: async (t) => {
            const id = t.id();
            await t.receive(image(id), { ...statusOf(GODWIN), id });
            return t.gets(SELF, id);
        },
        after: (t) => t.gets(SELF, 'AVANT')
    },
    {
        name: '.vv : vues uniques automatiques', needs: ['vv'],
        before: async (t) => {
            t.cut();
            await t.receive(viewOnce('AVANT'), { chat: GODWIN, id: 'AVANT' });
        },
        works: async (t) => {
            const id = t.id();
            await t.receive(viewOnce(id), { chat: GODWIN, id });
            return t.gets(SELF, id);
        },
        after: (t) => t.gets(SELF, 'AVANT')
    },
    {
        name: '.vv en réponse à une vue unique', needs: [],
        works: async (t) => {
            const id = t.id();
            await t.mine({ extendedTextMessage: { text: '.vv', contextInfo: { stanzaId: id, participant: GODWIN, quotedMessage: viewOnce(id) } } }, GODWIN);
            return t.gets(null, id);
        }
    },
    {
        name: '.repost', needs: [],
        start: (t) => t.knows(),
        before: async (t) => {
            await t.receive(image('AVANT', { caption: 'statut AVANT' }), { ...statusOf(AWA), id: 'AVANT' });
        },
        works: async (t) => {
            const id = t.id();
            await t.receive(image(id, { caption: `statut ${id}` }), { ...statusOf(GODWIN), id });
            await t.mine('.repost Godwin');
            return t.publishes(`statut ${id}`);
        },
        after: async (t) => {
            await t.mine('.repost Awa');
            return t.publishes('statut AVANT');
        }
    },
    {
        name: '.repost annuler', needs: [],
        start: (t) => t.knows(),
        before: async (t) => {
            await t.receive(image('AVANT', { caption: 'statut AVANT' }), { ...statusOf(AWA), id: 'AVANT' });
            await t.mine('.repost Awa');
            await t.publishes('statut AVANT');
            await t.until(() => t.said(SELF, /republié/));
        },
        after: async (t) => {
            await t.mine('.repost annuler');
            return t.until(() => t.sent.some((s) => s.to === STATUS && s.delete));
        }
    },
    {
        name: '.repost supprimé sur le téléphone', needs: [],
        start: (t) => t.knows(),
        before: async (t) => {
            await t.receive(image('AVANT', { caption: 'statut AVANT' }), { ...statusOf(AWA), id: 'AVANT' });
            await t.mine('.repost Awa');
            await t.publishes('statut AVANT');
            await t.until(() => t.said(SELF, /republié/));
            const [, , , options] = t.calls.findLast(([name]) => name === 'relayMessage');
            t.keep({ id: options.messageId });
        },
        after: async (t) => {
            await t.receive({ protocolMessage: { type: 0, key: { remoteJid: STATUS, fromMe: true, id: t.kept().id } } }, { chat: STATUS, participant: SELF, fromMe: true });
            return t.until(() => t.sent.some((s) => s.to === STATUS && s.delete?.id === t.kept().id));
        }
    },
    {
        name: '.credit : mention chez celui qui republie', needs: [], needsOfB: ['credit'],
        start: (t) => t.knows(),
        before: async (t) => {
            await t.receive(image('AVANT', { caption: 'statut AVANT' }), { ...statusOf(pn(B)), id: 'AVANT' });
        },
        works: async (t) => {
            const id = t.id();
            await t.receive(image(id, { caption: `statut ${id}` }), { ...statusOf(pn(B)), id });
            await t.mine('.repost Kofi');
            return t.publishes(new RegExp(`statut ${id}\\n.*repris chez`));
        }
    },
    {
        name: 'phrases .bot : statuts enregistrés', needs: [],
        start: (t) => t.knows(),
        before: async (t) => {
            await t.receive(image('AVANT'), { ...statusOf(AWA), id: 'AVANT' });
        },
        works: async (t) => {
            const id = t.id();
            await t.receive(image(id), { ...statusOf(GODWIN), id });
            await t.mine('.bot envoie-moi le dernier statut de Godwin');
            return t.gets(SELF, id);
        },
        after: async (t) => {
            await t.mine('.bot envoie-moi le dernier statut de Awa');
            return t.gets(SELF, 'AVANT');
        }
    },
    {
        name: 'phrases .bot : réponse à une question', needs: [],
        start: (t) => t.knows(),
        before: async (t) => {
            await t.receive(image('AVANT', { caption: 'statut AVANT' }), { ...statusOf(AWA), id: 'AVANT' });
            await t.mine('.bot republie les statuts de Awa');
            await t.until(() => t.said(SELF, /combien/i));
        },
        works: async (t) => {
            const id = t.id();
            await t.receive(image(id, { caption: `statut ${id}` }), { ...statusOf(GODWIN), id });
            const asked = t.sent.length;
            await t.mine('.bot republie les statuts de Godwin');
            await t.until(() => t.said(SELF, /combien/i, asked));
            await t.mine('1');
            return t.publishes(`statut ${id}`);
        },
        // la réponse tapée juste après le redémarrage, avant toute autre commande
        afterFirst: true,
        after: async (t) => {
            await t.mine('1');
            return t.publishes('statut AVANT');
        }
    },
    {
        name: '.autostatus : statuts vus', needs: ['autostatus'],
        works: async (t) => {
            const id = t.id();
            await t.receive({ conversation: 'mon statut' }, { ...statusOf(GODWIN), id });
            return t.did('readMessages', (keys) => keys.some((key) => key.id === id));
        }
    },
    {
        name: '.autostatus react : réaction aux statuts', needs: ['autostatus react'],
        works: async (t) => {
            const id = t.id();
            await t.receive({ conversation: 'mon statut' }, { ...statusOf(GODWIN), id });
            return t.did('relayMessage', (to, message) => message.reactionMessage?.key.id === id);
        }
    },
    {
        name: '.autoread : messages lus', needs: ['autoread'],
        works: async (t) => {
            const id = t.id();
            await t.receive({ conversation: 'coucou' }, { chat: GODWIN, id });
            return t.did('readMessages', (keys) => keys.some((key) => key.id === id));
        }
    },
    {
        name: '.autotyping : « écrit... »', needs: ['autotyping'],
        works: async (t) => {
            await t.receive({ conversation: 'coucou' }, { chat: PAUL });
            return t.did('sendPresenceUpdate', (state, chat) => state === 'composing' && chat === PAUL);
        }
    },
    {
        name: '.areact : réaction aux commandes', needs: ['areact'],
        works: async (t) => {
            const id = t.id();
            await t.mine('.ping', SELF, id);
            return t.until(() => t.sent.some((s) => s.react?.key.id === id));
        }
    },
    {
        name: '.anticall : appels refusés', needs: ['anticall'],
        works: async (t) => {
            const id = t.id();
            t.emit('call', [{ id, from: GODWIN, status: 'offer' }]);
            return await t.did('rejectCall', (call) => call === id) && t.did('updateBlockStatus', (who, what) => who === GODWIN && what === 'block');
        }
    },
    {
        name: '.pmblocker : messages privés bloqués', needs: ['pmblocker'],
        works: async (t) => {
            await t.receive({ conversation: 'coucou' }, { chat: AWA });
            return t.did('updateBlockStatus', (who, what) => who === AWA && what === 'block');
        }
    },
    {
        name: '.mode public : les autres peuvent utiliser le bot', needs: ['mode'],
        works: async (t) => {
            await t.receive({ conversation: '.ping' }, { chat: AWA });
            return t.until(() => t.said(AWA, /Pong/));
        }
    },
    {
        name: '.ban : une personne bannie est ignorée', needs: ['mode'],
        start: (t) => t.ask(tagging('.ban @22890000003', PAUL), GROUP),
        works: async (t) => {
            const from = t.sent.length;
            await t.receive({ conversation: '.ping' }, inGroup(PAUL));
            await t.receive({ conversation: '.ping' }, { chat: AWA });
            await t.until(() => t.said(AWA, /Pong/, from));
            return t.said(AWA, /Pong/, from) && !t.said(GROUP, /Pong/, from);
        }
    },
    {
        name: '.mention : réponse quand on me mentionne', needs: ['mention'],
        works: async (t) => {
            const from = t.sent.length;
            await t.receive(tagging(`@${A} salut`, SELF), inGroup(GODWIN));
            return t.until(() => t.said(GROUP, /^Hi$/, from));
        }
    },
    {
        name: '.antilink : liens supprimés', needs: ['antilink'],
        works: async (t) => {
            const id = t.id();
            await t.receive({ conversation: 'viens sur https://exemple.com' }, { ...inGroup(GODWIN), id });
            return t.deletes(id);
        }
    },
    {
        name: '.antibadword : gros mots supprimés', needs: ['antibadword'],
        works: async (t) => {
            const id = t.id();
            await t.receive({ conversation: 'you idiot' }, { ...inGroup(GODWIN), id });
            return t.deletes(id);
        }
    },
    {
        name: '.antitag : mention de tout le groupe supprimée', needs: ['antitag'],
        works: async (t) => {
            const id = t.id();
            await t.receive(tagging('tout le monde', SELF, GODWIN, AWA, PAUL), { ...inGroup(GODWIN), id });
            return t.deletes(id);
        }
    },
    {
        // .mode private réserve le bot au propriétaire : le chatbot s'y tait aussi, d'où « mode »
        name: '.chatbot : réponses dans le groupe', needs: ['chatbot', 'mode'],
        works: async (t) => {
            const from = t.sent.length;
            await t.receive(tagging(`@${A} ça va ?`, SELF), inGroup(GODWIN));
            return t.until(() => t.said(GROUP, /Réponse du robot/, from));
        }
    },
    {
        name: '.welcome : message d\'accueil', needs: ['welcome'],
        works: async (t) => {
            const from = t.sent.length;
            t.emit('group-participants.update', { id: GROUP, participants: [AWA], action: 'add' });
            return t.until(() => t.said(GROUP, /Welcome/, from));
        }
    },
    {
        name: '.goodbye : message de départ', needs: ['goodbye'],
        works: async (t) => {
            const from = t.sent.length;
            t.emit('group-participants.update', { id: GROUP, participants: [AWA], action: 'remove' });
            return t.until(() => t.said(GROUP, /Goodbye/, from));
        }
    },
    {
        name: '.warn : compte des avertissements', needs: [],
        before: (t) => t.ask(tagging('.warn @22890000003', PAUL), GROUP),
        after: async (t) => {
            await t.mine(tagging('.warn @22890000003', PAUL), GROUP);
            return t.until(() => t.said(GROUP, /Warning Count:\* 2\/3/));
        }
    },
    {
        name: '.topmembers : compte des messages', needs: [],
        before: async (t) => {
            for (let i = 0; i < 3; i++) await t.receive({ conversation: 'coucou' }, inGroup(PAUL));
        },
        after: async (t) => {
            await t.mine('.topmembers', GROUP);
            return t.until(() => t.said(GROUP, /@22890000003 - 3 messages/));
        }
    },
    {
        name: '.mute 5 : groupe rouvert à l\'heure', needs: [], later: 6,
        before: async (t) => {
            await t.mine('.mute 5', GROUP);
            await t.did('groupSettingUpdate', (chat, state) => state === 'announcement');
        },
        after: (t) => t.did('groupSettingUpdate', (chat, state) => state === 'not_announcement')
    },
    {
        name: '.ttt : partie de morpion en cours', needs: ['mode'],
        before: async (t) => {
            await t.receive({ conversation: '.ttt' }, inGroup(GODWIN));
            await t.until(() => t.said(GROUP, /Waiting for opponent/));
            await t.receive({ conversation: '.ttt' }, inGroup(AWA));
            await t.until(() => t.said(GROUP, /Game Started/));
        },
        after: async (t) => {
            await t.receive({ conversation: '5' }, inGroup(GODWIN));
            await t.receive({ conversation: '5' }, inGroup(AWA));
            return t.until(() => t.said(GROUP, /TicTacToe Game|Not your turn/));
        }
    },
    {
        name: '.hangman : partie de pendu en cours', needs: [],
        before: (t) => t.ask('.hangman', GROUP),
        after: async (t) => {
            await t.mine('.guess a', GROUP);
            return t.until(() => t.said(GROUP, /guess! /));
        }
    }
];

// Les autres commandes : chacune doit répondre pareil, quels que soient les réglages.
// Écartées : celles essayées plus haut, celles qui basculent un réglage quand on les tape seules,
// et .pair/.unpair (elles parlent au processus principal, absent ici).
const ELSEWHERE = ['autoread', 'autotyping', 'pair', 'unpair', 'vv', 'surrender', 'move'];
const answersOf = async (t) => {
    const names = t.commandNames().filter((name) => !ELSEWHERE.includes(name));
    const chatOf = (i) => `12036399${String(i).padStart(4, '0')}@g.us`; // un groupe par commande : on sait qui répond
    for (const [i, name] of names.entries()) await t.mine(`.${name}`, chatOf(i));
    const answered = () => names.filter((_, i) => t.sent.some((s) => s.to === chatOf(i)) ||
        t.calls.some((call) => call.includes(chatOf(i)) && !/presence/i.test(call[0])));
    let before = -1;
    for (let still = 0; still < 8;) { // jusqu'à 2 s sans nouvelle réponse
        await t.wait(250);
        const count = answered().length;
        still = count === before ? still + 1 : 0;
        before = count;
    }
    return { answered: answered(), silent: names.filter((name) => !answered().includes(name)) };
};

if (process.argv[2] === '--phase') runPhase(JSON.parse(process.argv[3]));
else main();

// ---------------------------------------------------------------------------
// Une vie du bot : démarrage, réglages, essais, arrêt net
// ---------------------------------------------------------------------------
async function runPhase({ index, step, settings }) {
    const { world, wait, real } = require(path.join(__dirname, 'faux-whatsapp.js'));
    const root = process.cwd();
    const feature = FEATURES[index]; // aucune : essai de toutes les autres commandes
    const logs = [];
    console.log = console.warn = console.info = (...args) => logs.push(args.map(String).join(' '));
    console.error = (...args) => logs.push(args.map((a) => a?.stack || String(a)).join(' '));
    process.on('unhandledRejection', (error) => logs.push(`Rejet non traité : ${error?.stack || error}`));
    process.on('uncaughtException', (error) => logs.push(`Erreur non traitée : ${error?.stack || error}`));
    if (step === 'after' && feature?.later) {
        const now = Date.now;
        Date.now = () => now() + feature.later * 60000;
    }

    world.lids = LIDS;
    world.group.participants = [
        { id: SELF, admin: 'superadmin' }, { id: GODWIN, admin: null }, { id: AWA, admin: null }, { id: PAUL, admin: null }
    ];
    const account = require(path.join(root, 'lib/account'));
    const { useSqliteAuth } = require(path.join(root, 'lib/sqliteAuth'));
    const { startAccount } = require(path.join(root, 'lib/connection'));

    async function open(number, main) {
        account.prepare(number, { main });
        const auth = await useSqliteAuth(path.join(account.dirOf(number), 'session.db'));
        Object.assign(auth.state.creds, { me: { id: `${number}:3@s.whatsapp.net`, lid: LIDS[pn(number)].replace('@', ':3@'), name: 'Kofi' }, account: {} });
        await auth.saveCreds();
        auth.close();
        await startAccount(number);
        const sock = world.sockets.get(number);
        sock.ev.emit('connection.update', { connection: 'open' });
        sock.ev.emit('connection.update', { receivedPendingNotifications: true });
        await wait(100);
        return tools(sock, number);
    }

    let count = 0;
    function tools(sock, number) {
        const self = pn(number);
        const { sent, calls } = sock;
        const until = async (test, ms = 4000) => {
            for (const end = performance.now() + ms; performance.now() < end; await wait(20)) if (test()) return true;
            return !!test();
        };
        const deliver = (content, { chat, id = `${step}${++count}`, ...key }) => {
            const raw = JSON.parse(JSON.stringify(content), (_, value) => (value === 'KEY' ? Buffer.alloc(32, 7).toString('base64') : value));
            const { message } = real.proto.WebMessageInfo.fromObject({ key: { id }, message: raw });
            sock.ev.emit('messages.upsert', {
                type: 'notify',
                messages: [{ key: { remoteJid: chat, fromMe: false, id, ...key }, message, messageTimestamp: Math.floor(Date.now() / 1000), pushName: 'Ami' }]
            });
            return wait(60);
        };
        const asText = (content) => (typeof content === 'string' ? { conversation: content } : content);
        const t = {
            sent, calls, until, wait,
            id: () => `${step}-${++count}-${process.pid}`,
            cut: () => { world.cut = true; },
            emit: (event, data) => sock.ev.emit(event, data),
            receive: deliver,
            mine: (content, chat = self, id) => deliver(asText(content),
                { chat, fromMe: true, ...(chat.endsWith('@g.us') ? { participant: self } : {}), ...(id ? { id } : {}) }),
            // écrit une commande et attend une réponse
            ask: async (content, chat = self) => {
                const from = sent.length;
                await t.mine(content, chat);
                await until(() => sent.length > from);
            },
            revoke: (id, { chat, ...key }) => deliver({ protocolMessage: { type: 0, key: { remoteJid: chat, id } } }, { chat, ...key }),
            said: (chat, pattern, from = 0) => sent.slice(from).some((s) => s.to === chat && pattern.test(s.text || s.caption || '')),
            gets: (chat, id) => until(() => sent.some((s) => (!chat || s.to === chat) && s.file.includes(`MEDIA-${id};`))),
            publishes: (words) => until(() => calls.some(([name, to, message]) => {
                const text = name === 'relayMessage' && to === STATUS && (message.imageMessage?.caption || message.extendedTextMessage?.text);
                return text && (words instanceof RegExp ? words.test(text) : text.includes(words));
            })),
            deletes: (id) => until(() => sent.some((s) => s.delete?.id === id)),
            did: (name, test) => until(() => calls.some(([called, ...args]) => called === name && test(...args))),
            // répertoire et confidentialité des statuts, donnés une seule fois par WhatsApp
            knows: async () => {
                sock.ev.emit('contacts.upsert', [{ id: GODWIN, name: 'Godwin' }, { id: AWA, name: 'Awa' }, { id: pn(B), name: 'Kofi' }]);
                sock.ev.emit('settings.update', { setting: 'statusPrivacy', value: { mode: 2, userJid: [] } });
                await wait(200);
            },
            keep: (data) => fs.writeFileSync(path.join(process.env.ACCOUNTS_DIR, 'note.json'), JSON.stringify(data)),
            kept: () => JSON.parse(fs.readFileSync(path.join(process.env.ACCOUNTS_DIR, 'note.json'), 'utf8')),
            commandNames: () => [...require(path.join(root, 'lib/commandLoader')).loadCommands().byName.keys()]
        };
        return t;
    }

    const result = {};
    try {
        const t = await open(A, true);
        const other = feature?.needsOfB && await open(B, false);
        if (step === 'before') {
            for (const [name, state] of Object.entries(settings.mine)) await t.ask(SETTINGS[name][state], SETTINGS[name].chat);
            for (const [name, state] of Object.entries(settings.ofB)) {
                if (SETTINGS[name].chat === SELF) await other.ask(SETTINGS[name][state]);
            }
            if (!feature) result.commands = await answersOf(t);
            else {
                await feature.start?.(t);
                if (feature.works) result.works = await feature.works(t);
                await feature.before?.(t);
            }
        } else if (!feature) {
            result.commands = await answersOf(t);
        } else {
            const parts = feature.afterFirst ? ['after', 'works'] : ['works', 'after'];
            for (const part of parts) if (feature[part]) result[part] = await feature[part](t);
        }
        result.sent = t.sent.slice(-6).map((s) => `${s.to} ${s.text || s.caption || (s.file ? '(média)' : JSON.stringify(s.delete || s.react || {}))}`.slice(0, 200));
    } catch (error) {
        result.crash = error.stack;
    }
    result.logs = logs.filter((line) => /rror|Erreur|échou|Rejet|❌/.test(line)).slice(-4).map((line) => line.slice(0, 300));
    await wait(100);
    fs.writeSync(1, `RESULTAT ${JSON.stringify(result)}\n`);
    process.kill(process.pid, 'SIGKILL'); // arrêt net, comme une coupure de courant
}

// ---------------------------------------------------------------------------
// Le test
// ---------------------------------------------------------------------------
async function main() {
    const { spawn } = require('child_process');
    const project = path.join(__dirname, '..');
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mawulabs-test-'));
    const code = path.join(temp, 'code');
    for (const item of ['commands', 'lib', 'assets', 'main.js', 'config.js', 'settings.js', 'package.json']) {
        fs.cpSync(path.join(project, item), path.join(code, item), { recursive: true });
    }
    fs.symlinkSync(path.join(project, 'node_modules'), path.join(code, 'node_modules'));
    process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));
    process.on('SIGINT', () => process.exit(130));

    const names = Object.keys(SETTINGS);
    let dirs = 0;

    // Pas plus de 5 bots à la fois
    let free = 5;
    const queue = [];
    const slot = async (task) => {
        if (!free) await new Promise((resolve) => queue.push(resolve));
        else free--;
        try {
            return await task();
        } finally {
            if (queue.length) queue.shift()();
            else free++;
        }
    };

    const life = (accounts, order) => new Promise((resolve) => {
        const child = spawn(process.execPath, [__filename, '--phase', JSON.stringify(order)], {
            cwd: code, timeout: 60000, killSignal: 'SIGKILL',
            env: {
                PATH: process.env.PATH, HOME: temp, ACCOUNTS_DIR: accounts, NODE_ENV: 'test',
                SYNC_OPEN_DELAY_MS: '600000', SYNC_SETTLE_MS: '10', REPOST_PAUSE_MS: '10'
            }
        });
        let out = '', err = '';
        child.stdout.on('data', (data) => { out += data; });
        child.stderr.on('data', (data) => { err += data; });
        child.on('close', () => {
            const line = out.split('\n').find((l) => l.startsWith('RESULTAT '));
            resolve(line ? JSON.parse(line.slice(9)) : { crash: `Le bot du test s'est arrêté : ${err.slice(-400) || out.slice(-400)}` });
        });
    });

    // Les deux vies d'une fonction. offFor(besoins) : les réglages à couper.
    const lives = (index, offFor, alsoOn = []) => slot(async () => {
        const feature = FEATURES[index] || { needs: [] };
        const accounts = path.join(temp, `comptes-${++dirs}`);
        const choose = (needs) => Object.fromEntries([
            ...offFor(needs).map((name) => [name, 'off']), ...[...needs, ...alsoOn].map((name) => [name, 'on'])
        ]);
        const settings = { mine: choose(feature.needs), ofB: feature.needsOfB ? choose(feature.needsOfB) : {} };
        const first = await life(accounts, { index, step: 'before', settings });
        const second = await life(accounts, { index, step: 'after', settings });
        fs.rmSync(accounts, { recursive: true, force: true });
        const crash = first.crash || second.crash;
        return {
            commands: [first.commands, second.commands], crash,
            now: crash ? false : first.works ?? true,
            restarted: crash ? false : (second.works ?? true) && (second.after ?? true),
            detail: { crash, avant: { works: first.works, sent: first.sent, logs: first.logs }, après: { works: second.works, after: second.after, sent: second.sent, logs: second.logs } }
        };
    });
    const allOff = (needs) => names.filter((name) => !needs.includes(name));
    const ok = (r) => r.now && r.restarted;

    const words = process.argv.slice(2).map((word) => word.toLowerCase());
    const wanted = (name) => !words.length || words.some((word) => name.toLowerCase().includes(word));
    let passed = 0;
    const failures = [];

    async function tryFeature(feature, index) {
        const cut = await lives(index, allOff);
        if (ok(cut)) {
            passed++;
            return console.log(`OK     ${feature.name}`);
        }
        // Le même essai sans toucher aux autres réglages, puis en n'en coupant qu'un à la fois
        const alone = await lives(index, () => []);
        let cause = 'aucun autre réglage en cause';
        const needs = [...feature.needs, ...(feature.needsOfB || [])];
        const others = names.filter((name) => !needs.includes(name));
        if (!ok(alone) && !alone.now && feature.needs.length) {
            // déjà coupé au départ, le réglage en cause ne se voit qu'en l'allumant
            const each = await Promise.all(others.map((name) => lives(index, () => [], [name])));
            const missing = others.filter((_, i) => ok(each[i]));
            if (missing.length) cause = `a besoin d'un autre réglage allumé : ${missing.join(', ')}`;
        }
        if (ok(alone)) {
            const each = await Promise.all(others.map((name) => lives(index, () => [name])));
            const guilty = others.filter((_, i) => !ok(each[i]));
            cause = guilty.length ? `coupée par le réglage : ${guilty.join(', ')}` : 'cassée seulement quand plusieurs réglages sont coupés ensemble';
        }
        const when = !cut.now ? 'réglages des autres coupés' : 'après un redémarrage';
        failures.push({ name: feature.name, when, cause, detail: cut.detail });
        console.log(`ÉCHEC  ${feature.name} : ${when} (${cause})`);
    }

    async function tryCommands() {
        const [normal, cut] = await Promise.all([lives(-1, () => []), lives(-1, allOff)]);
        const label = 'toutes les autres commandes répondent pareil';
        if (normal.crash || cut.crash) {
            failures.push({ name: label, when: 'essai impossible', detail: { crash: normal.crash || cut.crash } });
            return console.log(`ÉCHEC  ${label} : essai impossible`);
        }
        const reference = normal.commands[0].answered;
        const lost = (list) => reference.filter((name) => !list.answered.includes(name));
        const problems = [
            ['réglages des autres coupés', lost(cut.commands[0])],
            ['après un redémarrage', [...new Set([...lost(cut.commands[1]), ...lost(normal.commands[1])])]]
        ].filter(([, list]) => list.length);
        if (!problems.length) {
            passed++;
            console.log(`OK     ${label} (${reference.length} noms de commandes)`);
        }
        for (const [when, list] of problems) {
            failures.push({ name: label, when, detail: { sansRéponse: list } });
            console.log(`ÉCHEC  ${label} : ${when}, sans réponse : ${list.join(', ')}`);
        }
        const silent = normal.commands[0].silent;
        if (silent.length) console.log(`INFO   tapées seules et sans Internet, elles ne répondent rien : ${silent.map((n) => `.${n}`).join(' ')}`);
    }

    const jobs = FEATURES.map((feature, index) => (wanted(feature.name) ? tryFeature(feature, index) : null));
    if (wanted('commandes')) jobs.push(tryCommands());
    await Promise.all(jobs);

    if (process.env.DETAIL) for (const failure of failures) console.log(`\n${failure.name}\n${JSON.stringify(failure.detail, null, 1)}`);
    console.log(`\ntotal : ${passed} réussis, ${failures.length} échecs${failures.length && !process.env.DETAIL ? ' (DETAIL=1 pour voir ce que le bot a répondu)' : ''}`);
    process.exit(failures.length ? 1 : 0);
}
