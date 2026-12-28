// « bot » sans le point (lib/langageBot.js) : comme « .bot » au tout début du message, si la suite est clairement une demande. Sinon, rien.
//
//   node tests/bot.test.js            tout
//   node tests/bot.test.js silence    les essais dont le nom contient ce mot
const fs = require('fs');
const path = require('path');
const { A, B, pn, SELF, GROUP, AWA, GODWIN, inGroup, text } = { ...require('./banc'), ...require('./lot2') };
const { says, run } = require('./lot2');
const { people, posts } = require('./statuts');

const SILENT = fs.readFileSync(path.join(__dirname, 'phrases-bot.txt'), 'utf8').split('\n').filter((line) => line && line[0] !== '#');
// Une demande est lancée : sa première réponse, où que ce soit
async function answer(t, words, chat = SELF) {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.length > from, 5000);
    await t.wait(150);
    return t.sent.slice(from).map(({ text: said, caption }) => said || caption || '…').join(' // ');
}

// Des demandes : toutes doivent être entendues
const DEMANDS = `
joue Calm Down de Rema
joue trop beau
joue la chanson de Josey
mets Essence de Wizkid
envoie-moi la chanson Peru de Fireboy
télécharge https://www.tiktok.com/@x/video/123
envoie mon dernier statut à Josias
fais mon bilan 2026
fais mon bilan en noir
mon bilan
ma carte
fais ma carte
mes flammes
analyse mon amitié avec Awa
menu
montre le menu
fais un sticker
fait un sticker stp
traduis bonjour en anglais
quel temps fait-il à Lomé
la météo à Lomé
qui a vu mon dernier statut ?
qui a lu mon message sans répondre ?
cherche les messages où on parlait du visa
récupère les statuts de Awa
débloque Awa
supprime le statut
préviens-moi si quelqu'un dit argent
rappelle-moi mes promesses
c'est quoi la météo à Lomé
tu peux jouer Calm Down stp
tu peux faire mon bilan
je veux mon bilan
genere une image de chat
joue moi du Burna Boy
stp joue Calm Down
active l'antilien
qui ne m'écrit plus ?
redémarre`.trim().split('\n');

const TESTS = [
    {
        name: `${DEMANDS.length} vraies demandes, toutes entendues`,
        lives: [async () => {
            const { restOf, isDemand } = require(path.join(process.cwd(), 'lib/langageBot'));
            const contacts = ['Awa', 'Josias', 'Paul'], missed = DEMANDS.filter((words) => !isDemand(restOf(`Bot, ${words}`), { contacts, knows: (name) => contacts.includes(name) }));
            if (missed.length) return missed.join(' / ');
            // un message énorme, écrit par n'importe qui : aucun calcul long
            const start = performance.now();
            for (const huge of ['a '.repeat(20000), '!'.repeat(40000), `joue ${'x'.repeat(40000)}`, '. '.repeat(20000), `${'é!'.repeat(140)}a`]) if (restOf(`bot ${huge}`) && isDemand(restOf(`bot ${huge}`), { contacts })) return `demande : ${huge.slice(0, 20)}`;
            const ms = performance.now() - start;
            return ms < 1500 || `${Math.round(ms)} ms`;
        }]
    },
    ...[['une discussion', AWA], ['un groupe', GROUP], ['ma discussion', SELF]].flatMap((place) => [0, 1, 2].map((part) => [...place, part])).map(([where, chat, part]) => ({
        name: `silence dans ${where} (${part + 1} sur 3) : phrases normales, 0 réponse, 0 action`,
        lives: [async (t) => {
            await people(t);
            const calls = t.fakeSocket().calls.length, wrong = [];
            for (const words of SILENT.filter((_, i) => i % 3 === part)) {
                const from = t.sent.length;
                await t.mine(words, chat);
                if (t.sent.length > from) wrong.push(`${words} => ${t.sent.at(-1).text || Object.keys(t.sent.at(-1))}`);
            }
            await t.wait(600);
            if (wrong.length) return wrong.join('\n');
            const done = t.fakeSocket().calls.slice(calls).filter(([name]) => !/^(?:readMessages|sendReceipts?|sendPresenceUpdate|presenceSubscribe)$/.test(name));
            return !t.sent.length && !done.length || JSON.stringify([t.sent.map((s) => s.text), done]);
        }]
    })),
    {
        name: 'bot, Bot, BOT, « bot, » : comme « .bot », dans toutes mes discussions ; « .bot » et les commandes courtes ne changent pas',
        lives: [async (t) => {
            await people(t);
            const want = await answer(t, '.bot mes flammes');
            if (!/^Aucune flamme/.test(want)) return want;
            for (const [words, chat] of [['bot mes flammes', SELF], ['Bot mes flammes', AWA], ['BOT mes flammes', GROUP], ['bot, mes flammes', GODWIN], ['Bot : mes flammes ?', SELF]]) {
                const got = await answer(t, words, chat);
                if (got !== want) return `${words} : ${got}`;
            }
            const quoted = await answer(t, { extendedTextMessage: { text: 'bot traduis en anglais', contextInfo: { stanzaId: 'X', participant: AWA, quotedMessage: { conversation: 'bonjour' } } } }, AWA);
            if (!quoted) return 'en réponse à un message : rien';
            return !!await answer(t, '.ping') && !!await answer(t, '.menu') || 'commandes courtes';
        }]
    },
    {
        name: 'les autres ne déclenchent rien ; le bot ignore ses propres messages ; non compté comme une conversation',
        lives: [async (t) => {
            await people(t);
            await says(t, 'bot mes flammes', AWA);
            await says(t, 'Bot menu', inGroup(GODWIN));
            const own = { key: { remoteJid: AWA, fromMe: true, id: require(path.join(process.cwd(), 'lib/marque')).newId() }, message: text('bot mes flammes') };
            t.emit('messages.upsert', { type: 'notify', messages: [{ ...own, messageTimestamp: Math.floor(Date.now() / 1000) }] });
            t.emit('messages.upsert', { type: 'append', messages: [{ ...own, key: { ...own.key, id: 'P1' }, status: 1, messageTimestamp: Math.floor(Date.now() / 1000) }] });
            await t.wait(500);
            if (t.sent.length) return `réponse : ${t.sent[0].text}`;
            await answer(t, 'bot mes flammes', AWA);
            await t.mine('bot c\'est nul', AWA); // une vraie phrase : comptée
            const n = await t.account.run(t.account.get(A), async () => require(path.join(process.cwd(), 'lib/compteurs')).totals(await require(path.join(process.cwd(), 'lib/archive')).numbers(t.fakeSocket()), '2000-01-01', '2100-01-01'));
            return n.mine === 1 && n.theirs === 0 || `comptés : ${n.mine}, ${n.theirs}`;
        }]
    },
    {
        name: 'publier, envoyer : la cible doit être connue, et la question reste ; le redémarrage reste au propriétaire',
        lives: [async (t) => {
            await people(t);
            for (const words of ['bot envoie mon dernier statut à Zorobabel', 'bot publie ça en statut', 'bot supprime ça', 'bot redémarre', 'bot annonce la mise à jour']) await t.mine(words, AWA);
            await t.wait(400);
            if (t.sent.length || posts(t).length) return JSON.stringify(t.sent.map((s) => s.text));
            const got = await answer(t, 'bot envoie mon dernier statut à Awa', GODWIN);
            return /statut/.test(got) && !t.sent.some(({ to }) => to === GODWIN) || got;
        }]
    },
    {
        name: 'deux utilisateurs : chacun depuis son compte', both: true,
        lives: [async (t, u) => {
            await people(t);
            const got = await answer(u, 'Bot mes flammes', pn(B));
            return /^Aucune flamme/.test(got) && !t.sent.length && u.sent.every(({ to }) => to === pn(B)) || got;
        }]
    }
];

run(__filename, TESTS, []);
