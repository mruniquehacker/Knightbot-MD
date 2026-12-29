// Aucune action automatique visible par les autres (règle de CLAUDE.md) : statut vu, message lu, réaction,
// « écrit… », « en ligne ». Le compte essayé a tous les anciens réglages allumés.
// Et l'enregistrement silencieux des statuts (.repost, .statutsup, .statutsave) marche toujours.
//
//   node tests/discret.test.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { A, SELF, GROUP, STATUS, GODWIN, AWA, PAUL, image, viewOnce, tagging, statusOf, inGroup, live, bench } = require('./banc');

const VISIBLE = ['readMessages', 'sendReceipt', 'sendReceipts', 'chatModify', 'sendPresenceUpdate', 'presenceSubscribe'];
const OLD_FILES = {
    'autoStatus.json': { enabled: true, reactOn: true }, 'autoread.json': { enabled: true }, 'autotyping.json': { enabled: true },
    'pmblocker.json': { enabled: true, message: 'bloqué' },
    'userGroupData.json': { autoReaction: true, antilink: { [GROUP]: { enabled: true, action: 'warn' } }, antibadword: {}, welcome: {}, goodbye: {}, warnings: {} }
};

// Ce que les autres ont pu voir : actions interdites, et réactions ailleurs que sur ma commande
function seen(t, mine = []) {
    const actions = t.calls.filter(([name, , message]) => VISIBLE.includes(name) || (name === 'relayMessage' && message.reactionMessage));
    const reacted = t.sent.filter((s) => s.react?.text).map((s) => s.react.key.id); // texte vide : la réaction est enlevée
    const wrong = reacted.filter((id, i) => !mine.includes(id) || reacted.indexOf(id) !== i);
    return [...actions.map(([name, what]) => `${name} ${typeof what === 'string' ? what : ''}`.trim()), ...wrong.map((id) => `réaction ${id}`)];
}
const nothing = (t, mine) => { const list = [...new Set(seen(t, mine))]; return !list.length || `vu par les autres : ${list.join(', ')}`; };

const TESTS = [
    {
        name: 'messages et statuts reçus : rien de visible',
        lives: [async (t) => {
            for (const content of [{ conversation: 'mon statut' }, image('S1')]) await t.receive(content, statusOf(GODWIN));
            await t.receive({ conversation: 'coucou' }, { chat: AWA });
            await t.receive(viewOnce('V1'), { chat: AWA });
            await t.receive({ conversation: 'coucou' }, inGroup(PAUL));
            await t.receive({ reactionMessage: { key: { remoteJid: SELF, id: 'x' }, text: '👍' } }, { chat: AWA });
            await t.wait(1500);
            // ni message ni blocage : personne n'écrit à ma place
            if (t.sent.some((s) => s.to !== SELF) || t.calls.some(([name]) => name === 'updateBlockStatus')) return 'a écrit à quelqu\'un ou l\'a bloqué';
            return nothing(t);
        }]
    },
    {
        name: 'connexion et reconnexion : pas « en ligne »',
        lives: [async (t) => {
            if (t.fakeSocket().config.markOnlineOnConnect !== false) return 'le compte s\'affiche en ligne';
            await t.reconnect();
            return t.fakeSocket().config.markOnlineOnConnect === false && nothing(t);
        }]
    },
    {
        name: 'toutes les commandes : au plus une réaction, sur la commande tapée ; ⏳ est toujours enlevé',
        lives: [async (t) => {
            const mine = [];
            const names = t.commandNames().filter((name) => !['comptes', 'pair', 'unpair'].includes(name));
            for (const name of names) for (const rest of ['', ' https://www.facebook.com/watch?v=1', ' https://www.instagram.com/reel/abc/', ' https://vm.tiktok.com/abc/']) {
                if (rest && !/^(facebook|fb|igsc?|instagram|ig|insta|tiktok|tt|ss)$/.test(name)) continue;
                const id = t.id();
                mine.push(id);
                await t.mine(`.${name}${rest}`, SELF, id);
            }
            const marks = (text) => new Set(t.sent.filter((s) => s.react?.text === text).map((s) => s.react.key.id));
            await t.until(() => marks('⏳').size && [...marks('⏳')].every((id) => marks('').has(id)), 8000);
            await t.wait(300);
            if (!t.sent.some((s) => s.react)) return 'plus aucune réaction « je m\'en occupe »';
            const waiting = t.sent.filter((s) => s.react?.text === '⏳').map((s) => s.react.key.id), done = t.sent.filter((s) => s.react?.text === '').map((s) => s.react.key.id);
            if (!waiting.length || waiting.some((id) => !done.includes(id))) return `⏳ resté : ${waiting.length} posés, ${done.length} enlevés`;
            return nothing(t, mine);
        }]
    },
    {
        name: 'phrases « .bot » écrites pendant une coupure : menu et chanson faits au retour ; réglage et phrase incomplète, non',
        lives: [async (t) => {
            const late = async (words, seconds = 20) => {
                const from = t.sent.length;
                t.emit('messages.upsert', { type: 'append', messages: [{ key: { remoteJid: SELF, fromMe: true, id: t.id() }, message: { conversation: words }, messageTimestamp: Math.floor(Date.now() / 1000) - seconds }] });
                await t.until(() => t.sent.length > from, 1500);
                return t.sent.length > from;
            };
            for (const words of ['.bot montre le menu', '.bot joue Cœur de pirate']) if (!await late(words)) return `pas fait : ${words}`;
            await t.until(() => t.said(SELF, /Je n'ai pas trouvé/), 8000); // Internet est coupé ici : la chanson a bien été cherchée
            await t.wait(300);
            for (const words of ['.bot refuse mes appels', '.bot joue', '.bot envoie mon dernier statut à Awa', '.bot redémarre', '.sup off']) if (await late(words)) return `fait en retard : ${words}`;
            return !await late('.bot montre le menu', 90) || 'menu demandé il y a plus d\'une minute';
        }]
    },
    {
        name: 'admin nommé ou retiré par quelqu\'un : aucune annonce ; .promote et .demote répondent toujours',
        lives: [async (t) => {
            const from = t.sent.length;
            for (const action of ['promote', 'demote']) t.emit('group-participants.update', { id: GROUP, participants: [AWA], action, author: GODWIN });
            await t.wait(1000);
            if (t.sent.length > from) return `annonce envoyée : ${t.sent[from].text}`;
            for (const [command, action] of [['.promote', 'promote'], ['.demote', 'demote']]) {
                const start = t.sent.length;
                await t.mine(tagging(`${command} @22890000002`, AWA), GROUP);
                if (!await t.did('groupParticipantsUpdate', (chat, people, what) => what === action)) return `${command} n'a rien fait`;
                // WhatsApp signale ensuite le changement : une seule réponse, pas d'annonce en plus
                t.emit('group-participants.update', { id: GROUP, participants: [AWA], action, author: SELF });
                await t.wait(1000);
                const said = t.sent.slice(start).filter((s) => s.to === GROUP);
                if (said.length !== 1) return `${command} : ${said.length} messages`;
            }
            return true;
        }]
    },
    {
        name: 'anciens réglages : effacés au démarrage, les autres gardés',
        lives: [async (t) => {
            const dir = path.dirname(t.file('x'));
            const left = fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()).filter((f) => /^(auto(status|read|typing)|pmblocker)\.json/i.test(f) || fs.readFileSync(path.join(dir, f), 'utf8').includes('autoReaction'));
            if (left.length) return `restent : ${left.join(', ')}`;
            return t.json('userGroupData.json').antilink[GROUP]?.action === 'warn' || 'réglage de l\'antilink perdu';
        }]
    },
    {
        name: '.autostatus, .areact, .autoread, .autotyping, .pmblocker : n\'existent plus',
        lives: [async (t) => {
            const gone = ['autostatus', 'areact', 'autoreact', 'autoreaction', 'autoread', 'autotyping', 'pmblocker'];
            const back = gone.filter((name) => t.commandNames().includes(name));
            if (back.length) return back.join(', ');
            await t.ask('.menu texte');
            await t.ask('.settings');
            const said = t.sent.map((s) => s.text || s.caption || '').join('\n');
            return !/auto ?(status|react|read|typing)|areact|pm ?blocker/i.test(said) || 'encore dans .menu ou .settings';
        }]
    },
    {
        name: 'statuts : enregistrés sans que l\'auteur le voie, puis .statutsup, .statutsave et .repost, même après un redémarrage',
        lives: [async (t) => {
            await t.knows();
            await t.ask('.statutsup on');
            await t.ask('.statutsave off');
            await t.receive(image('SUP', { caption: 'statut SUP' }), { ...statusOf(GODWIN), id: 'SUP' });
            await t.receive(image('REP', { caption: 'statut REP' }), { ...statusOf(AWA), id: 'REP' });
            await t.wait(500);
            const early = t.sent.some((s) => /MEDIA-/.test(s.file));
            return !early && nothing(t) === true || (early ? 'envoyé trop tôt' : nothing(t));
        }, async (t) => {
            await t.revoke('SUP', statusOf(GODWIN));
            if (!await t.gets(SELF, 'SUP')) return '.statutsup n\'a rien envoyé';
            await t.ask('.statutsave on');
            await t.receive(image('SAVE'), { ...statusOf(GODWIN), id: 'SAVE' });
            if (!await t.gets(SELF, 'SAVE')) return '.statutsave n\'a rien envoyé';
            await t.mine('.repost Awa');
            if (!await t.publishes('statut REP')) return '.repost n\'a rien publié';
            if (t.sent.some((s) => [GODWIN, AWA, STATUS].includes(s.to))) return 'message envoyé à un contact';
            return nothing(t);
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const dir = path.join(process.env.ACCOUNTS_DIR, A, 'data');
    if (!step) {
        fs.mkdirSync(dir, { recursive: true });
        for (const [name, data] of Object.entries(OLD_FILES)) for (const end of ['', '.bak']) fs.writeFileSync(path.join(dir, name + end), JSON.stringify(data));
    }
    live({ step: `v${step}` }, async ({ open, result }) => { result.verdict = await TESTS[index].lives[step](await open(A, true)); });
} else main();

async function main() {
    const { slot, life } = bench(__filename);
    let failed = 0;
    const say = (name, verdict) => {
        if (verdict !== true) failed++;
        console.log(verdict === true ? `OK     ${name}` : `ÉCHEC  ${name} : ${verdict}`);
    };

    // Dans le code : ces actions ne doivent être écrites nulle part
    const project = path.join(__dirname, '..');
    const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.js'], { cwd: project, encoding: 'utf8' }).split('\n')
        .filter((f) => f && !f.startsWith('tests/') && fs.existsSync(path.join(project, f)));
    const found = files.flatMap((f) => fs.readFileSync(path.join(project, f), 'utf8').split('\n').flatMap((line, i) =>
        (/\b(readMessages|sendReceipts?|sendPresenceUpdate|presenceSubscribe|chatModify)\s*\(|reactionMessage\s*:|markOnlineOnConnect:\s*true/.test(line.replace(/\/\/.*/, '')) ? [`${f}:${i + 1}`] : [])));
    say('le code n\'appelle aucune de ces actions', !found.length || found.join(' '));

    await Promise.all(TESTS.map(({ name, lives }, index) => slot(async (accounts) => {
        for (let step = 0; step < lives.length; step++) {
            const { verdict, crash, logs } = await life(accounts, { index, step });
            if (verdict !== true) return say(name, crash || `${verdict}${logs?.length ? ` (${logs.at(-1)})` : ''}`);
        }
        say(name, true);
    })));
    console.log(`\ntotal : ${TESTS.length + 1 - failed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
