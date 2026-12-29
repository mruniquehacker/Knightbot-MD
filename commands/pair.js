// .pair relie ou reconnecte des utilisateurs, .unpair les coupe, .comptes les montre. Propriétaire du serveur seul.
// Un numéro, plusieurs, des noms, les numéros de la liste, ou « all » : lib/comptes.js comprend de qui on parle, lib/langageComptes.js les phrases.
// Tout le monde d'un coup : une question d'abord, avec les noms ; « oui » ne touche que ces comptes-là.
const account = require('../lib/account');
const comptes = require('../lib/comptes');
const live = require('../lib/live');
const supervisor = require('../lib/supervisor');
const { pending, pack } = require('../lib/questions');

const ALONE = '❌ Impossible : le bot doit être lancé avec « npm start ».';
const MAX_NEW = 5;      // codes de liaison à la fois : chacun ne vit que 2 minutes
const TOGETHER = 3;     // comptes reconnectés en même temps
const CUT_MS = 60 * 1000;
const STATE_MS = 2000;

const tutorial = (number) => [
    `📱 *Relier le +${number}*`,
    'Sur ce téléphone :',
    '1. Ouvre WhatsApp › Appareils connectés',
    '2. Touche « Associer un appareil »',
    '3. Choisis « Associer avec un numéro de téléphone »',
    '4. Tape le code du message suivant',
    '',
    '⏳ Valable environ 2 minutes.'
].join('\n');

const self = () => `${account.current().number}@s.whatsapp.net`;
const label = ({ name, number }) => (name ? `${name} (+${number})` : `+${number}`);
const labels = (people) => people.map(label).join(', ');
const count = (n, word = 'compte') => `${n} ${word}${n > 1 ? 's' : ''}`;
const shown = account.local(() => ({ numbers: null })); // la dernière liste montrée : ce que « .unpair 1 3 » veut dire

// Envoie dans la discussion, même après une reconnexion ; les réponses partent dans l'ordre
function replier(c, to) {
    const me = account.current();
    let queue = Promise.resolve();
    return (...texts) => {
        queue = queue.then(() => account.run(me, async () => {
            for (const text of texts) await (live.socket() || c.sock).sendMessage(to, { text });
        })).catch((error) => console.error('Réponse .pair non envoyée :', error.message));
        return queue;
    };
}

// Une demande au processus principal, et sa réponse finale. onCode(code) : le code de liaison, en attendant ; sans lui, le code finit la demande
function request(action, number, { onCode, ms } = {}) {
    return new Promise((resolve) => {
        if (ms) setTimeout(resolve, ms, { event: 'silent' }).unref();
        const sent = supervisor.request(action, number, (answer) => {
            if (answer.event === 'code' && onCode) return onCode(answer.code);
            resolve(answer);
        });
        if (!sent) resolve({ event: 'alone' });
    });
}

// ---------------------------------------------------------------------------
// De qui on parle
// ---------------------------------------------------------------------------

function whoIn(c, adding) {
    const mentions = c.message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    return comptes.resolve(c.rawArgs, { adding, shown: shown().numbers, mentions: mentions.filter((jid) => String(c.args).includes(`@${jid.split(/[:@]/)[0]}`)) });
}

// Ce qui n'a pas été compris, une ligne chacun. Rien n'est fait pour ceux-là.
function doubts({ unclear, unknown }, command) {
    return [
        ...unclear.map(({ said, among }) => `❓ « ${said} » : plusieurs personnes. Choisis le numéro :\n${among.map((person) => `   .${command} ${person.number}   ${person.name}`).join('\n')}`),
        ...unknown.map((said) => (/^[\d\s().+-]+$/.test(said)
            ? `❌ « ${said} » : ni un numéro entier avec l'indicatif (22890000000), ni un numéro de la liste.`
            : `❌ « ${said} » : ${command === 'pair' ? 'je ne trouve pas son numéro' : 'aucun compte relié à ce nom'}.`))
    ];
}

function askAll(c, name, people, text) {
    pending.set('moi', { kind: 'confirm', message: pack(c.message), intent: { action: 'command', name, args: people.map(({ number }) => number).join(' ') } });
    return replier(c, self())(text);
}

// ---------------------------------------------------------------------------
// .comptes
// ---------------------------------------------------------------------------

function stateOf({ number, disabled, linked }, online) {
    if (disabled === 'unpaired') return '⏸️ coupé';
    if (account.isSessionDead(disabled)) return '🔌 retiré de son téléphone : il faut un nouveau code';
    if (disabled) return '⚠️ arrêté';
    if (!linked) return '⌛ code pas encore tapé';
    if (!online) return 'relié';
    return online.includes(number) ? '✅ connecté' : '🔄 se reconnecte';
}

async function listCommand(c, before = '') {
    const reply = replier(c, self());
    const { numbers: online = null } = await request('online', null, { ms: STATE_MS });
    const others = comptes.everyone().filter(({ main }) => !main);
    if (!others.length) return reply(`${before}👥 Personne d'autre que toi n'est relié au bot.\nPour relier quelqu'un : .pair 22890000000`);
    shown().numbers = others.map(({ number }) => number);
    const on = online && others.filter(({ number }) => online.includes(number)).length;
    const lines = others.map((person, i) => `${i + 1}. ${label(person)} : ${stateOf(person, online)}`);
    return reply(`${before}👥 *Comptes du bot* : ${online ? `${on} connecté${on > 1 ? 's' : ''} sur ${others.length}` : others.length}, sans compter le tien\n${lines.join('\n')}\n\n` +
        'Couper : .unpair 1 3, ou « .bot déconnecte Awa et Paul »\nReconnecter : .pair 1 3\nTout le monde : .unpair all');
}

// ---------------------------------------------------------------------------
// .pair
// ---------------------------------------------------------------------------

// Un numéro : le guide et le code, là où la commande est écrite
function pairOne(c, person, to) {
    const { number } = person;
    const reply = replier(c, to);
    const who = person.said ? label(person) : `Le +${number}`;
    return request('pair', number, { onCode: (code) => { person.coded = true; reply(tutorial(number), code); } }).then(({ event, coded, reason }) => {
        if (event === 'alone') return reply(ALONE);
        if (event === 'open') return reply(coded ? `✅ ${who} est relié.` : `✅ ${who} est reconnecté, sans code.`);
        if (event === 'already') return reply(`✅ ${who} est déjà connecté.`);
        if (event === 'expired') return reply(`⌛ Le code a expiré, personne ne l'a entré à temps. Refais .pair ${number} quand la personne est prête.`);
        if (event === 'failed') return reply(`❌ Liaison du +${number} impossible : ${reason || 'erreur inconnue'}.`);
    });
}

const needsCode = ({ linked, disabled }) => !linked || account.isSessionDead(disabled);

// Plusieurs : ceux dont la session est gardée d'abord, avec un seul bilan ; puis les codes des autres
async function pairMany(c, people, notes) {
    const reply = replier(c, self());
    const back = people.filter((person) => !needsCode(person)), fresh = people.filter(needsCode);
    const done = [], already = [], lines = [];
    const waiting = [...back];
    const worker = async () => {
        for (let person = waiting.shift(); person; person = waiting.shift()) {
            const { event, reason } = await request('pair', person.number);
            if (event === 'open') done.push(person);
            else if (event === 'already') already.push(person);
            else if (event === 'code') lines.push(`🔌 ${label(person)} a retiré le bot de son téléphone : il faut un nouveau code, .pair ${person.number}`);
            else lines.push(`❌ ${label(person)} : ${event === 'alone' ? 'le bot doit être lancé avec « npm start »' : reason || 'pas reconnecté'}.`);
        }
    };
    await Promise.all(Array.from({ length: TOGETHER }, worker));
    if (done.length) lines.unshift(`✅ ${count(done.length)} reconnecté${done.length > 1 ? 's' : ''}, sans code : ${labels(done)}.`);
    if (already.length) lines.push(`Déjà connecté${already.length > 1 ? 's' : ''} : ${labels(already)}.`);
    const now = fresh.slice(0, MAX_NEW), later = fresh.slice(MAX_NEW);
    if (now.length) lines.push(`📱 Un code arrive pour : ${labels(now)}.`);
    if (later.length) lines.push(`${MAX_NEW} codes à la fois au plus, car ils expirent vite. Ensuite : .pair ${later.map(({ number }) => number).join(' ')}`);
    await reply([...lines, ...notes].join('\n'));
    await Promise.all(now.map((person) => pairOne(c, { ...person, said: true }, self())));
}

async function pairCommand(c) {
    if (!String(c.args).trim()) return listCommand(c, 'Pour relier quelqu\'un : .pair 22890000000 (plusieurs : avec des espaces).\n\n');
    const found = whoIn(c, true);
    if (found.noList) return listCommand(c, 'Voici la liste. Refais ta demande avec ces numéros.\n\n');
    const notes = doubts(found, 'pair');
    const reply = replier(c, self());

    if (found.all) {
        if (notes.length) return reply(['Je n\'ai reconnecté personne :', ...notes].join('\n'));
        const cut = found.people.filter((person) => person.disabled && !needsCode(person));
        if (!cut.length) return reply('Aucun compte coupé à reconnecter. La liste : .comptes');
        return askAll(c, 'pair', cut, `🔄 *Reconnecter* ${count(cut.length)} coupé${cut.length > 1 ? 's' : ''} ?\n${cut.map(label).join('\n')}\n\nRéponds *oui* (5 minutes). Pour les couper, c'est .unpair all.`);
    }

    const people = found.people.filter(({ main }) => !main);
    if (people.length < found.people.length) notes.push('Ton compte est déjà connecté.');
    if (!people.length) return reply(notes.join('\n'));
    if (people.length > 1 || notes.length) return pairMany(c, people, notes);

    // un code de liaison ne s'affiche jamais dans un groupe
    if (c.isGroup) await c.sock.sendMessage(c.chatId, { text: '📩 Je t\'envoie la suite en privé.' }, { quoted: c.message });
    // un nom de mon carnet ne se montre que chez moi
    const inMine = c.isGroup || c.chatId === self();
    return pairOne(c, { ...people[0], said: inMine && !account.readNumber(c.args) }, c.isGroup ? self() : c.chatId);
}

// ---------------------------------------------------------------------------
// .unpair : les réponses vont toujours dans ma discussion
// ---------------------------------------------------------------------------

async function unpairCommand(c) {
    if (!String(c.args).trim()) return listCommand(c);
    const found = whoIn(c, false);
    if (found.noList) return listCommand(c, 'Voici la liste. Refais ta demande avec ces numéros.\n\n');
    const notes = doubts(found, 'unpair');
    const reply = replier(c, self());

    if (found.all) {
        // « sauf » quelqu'un que je n'ai pas trouvé : ne couper personne
        if (notes.length) return reply(['Je n\'ai coupé personne :', ...notes].join('\n'));
        const on = found.people.filter(({ disabled }) => !disabled);
        if (!on.length) return reply('Personne à couper : aucun autre compte n\'est relié en ce moment. La liste : .comptes');
        const spared = found.spared.filter(({ main }) => !main);
        return askAll(c, 'unpair', on, `⚠️ *Couper* ${count(on.length)} ?\n${on.map(label).join('\n')}\n\n${spared.length ? `Pas touché : ${labels(spared)}, et toi` : 'Ton compte reste connecté'}.\nRéponds *oui* (5 minutes).`);
    }

    const lines = [], cut = [], already = [];
    for (const person of found.people) {
        if (person.main) notes.push('Ton compte est le principal : je ne le coupe jamais.');
        else if (person.stranger) notes.push(`❌ +${person.number} n'est pas relié au bot.`);
        else if (person.disabled) already.push(person);
        else cut.push(person);
    }
    const answers = await Promise.all(cut.map((person) => request('unpair', person.number, { ms: CUT_MS })));
    if (answers.some(({ event }) => event === 'alone')) return reply(ALONE);
    const done = cut.filter((_, i) => answers[i].event === 'stopped');
    if (done.length === 1) lines.push(`✅ ${done[0].name ? label(done[0]) : `Le +${done[0].number}`} est coupé. Sa session est gardée : .pair ${done[0].number} le reconnecte sans code.`);
    if (done.length > 1) lines.push(`✅ ${count(done.length)} coupés : ${labels(done)}.\nLeurs sessions sont gardées. Pour les reconnecter sans code : .pair ${done.map(({ number }) => number).join(' ')}`);
    cut.forEach((person, i) => {
        const { event, reason } = answers[i];
        if (event === 'already') already.push(person);
        if (event === 'failed') lines.push(`❌ Impossible de couper ${label(person)} : ${reason}.`);
        if (event === 'silent') lines.push(`⚠️ ${label(person)} : l'arrêt n'est pas confirmé. Vérifie avec .comptes.`);
    });
    if (already.length) lines.push(`Déjà arrêté${already.length > 1 ? 's' : ''} : ${labels(already)}.`);
    return reply([...lines, ...notes].join('\n') || 'Dis-moi qui couper : .unpair 22890000000, ou .comptes pour la liste.');
}

module.exports = pairCommand;
module.exports.commands = [
    { name: 'pair', access: 'server', run: pairCommand },
    { name: 'unpair', access: 'server', run: unpairCommand },
    { name: 'comptes', noArgs: true, access: 'server', run: (c) => listCommand(c) }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        section: 'owner',
        names: ['comptes'], phrases: ['montre les comptes', 'qui est connecté au bot'],
        text: 'Montre qui est relié au bot : connecté, coupé, ou retiré de son téléphone.',
        example: '.comptes',
        tip: 'Les numéros de la liste servent ensuite : .unpair 1 3'
    },
    {
        section: 'owner',
        names: ['pair'], phrases: ['relie le numéro 22890000000', 'reconnecte Awa et Paul', 'reconnecte tout le monde'],
        text: 'Relie un numéro : petit guide, puis le code seul. Un compte coupé repart sans code.',
        options: ['.pair 22890000000 22891000000 : plusieurs, avec des espaces', '.pair all : tous ceux que tu as coupés, après ton « oui »'],
        example: '.pair 22890000000',
        tip: 'Tape-la dans ta discussion avec la personne : elle reçoit directement le guide et le code.'
    },
    {
        section: 'owner',
        names: ['unpair'], phrases: ['coupe le numéro 22890000000', 'déconnecte Awa et Paul', 'déconnecte tout le monde sauf Awa'],
        text: 'Coupe des comptes par leur nom, leur pseudo ou leur numéro. Leur session est gardée, et ils restent coupés après un redémarrage.',
        options: ['.unpair 22890000000 22891000000 : plusieurs, avec des espaces', '.unpair 1 3 : les numéros de .comptes', '.unpair all : tout le monde sauf toi, après ton « oui »'],
        example: '.unpair 22890000000'
    }
];
