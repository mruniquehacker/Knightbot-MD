// Le radar : me prévenir quand un mot est écrit, ou quand quelqu'un publie un statut. Phrases : lib/langageRadar.js.
// radar.json du compte : { rules: [{ word, words, name, who: { ids, name }, place: { ids, name }, status, reply, moves, at }] }
//   reply : la prochaine réponse de who, une seule fois ; la règle disparaît avec l'alerte
//   moves : ce qui change dans un groupe (lib/mouvements.js), parmi left, admin, name, photo
//   word : ce que j'ai demandé ; words : ce qui est cherché, en mots entiers, sans accents ni majuscules
// Vide au départ. L'alerte arrive seulement dans ma discussion ; lib/envois.js garantit une seule alerte par message.
const account = require('../lib/account');
const alerts = require('../lib/alerts');
const envois = require('../lib/envois');
const jsonFile = require('../lib/jsonFile');
const nameSearch = require('../lib/nameSearch');
const { unwrap } = require('../lib/messageContent');
const { normalizeJid, identitiesOf, ownIds, nameMe, senderOf } = require('../lib/identity');
const { wordOf, REFUSALS } = require('../lib/langageRadar');
const { words } = require('../lib/mots');
const { getGroupName, toNumber } = require('./viewonce');
const { describeContent, isOtherVersion, albumOf, GROUP_STATUS, LABELS } = require('./antidelete');
const { personName, when } = require('./memoire');
const { read: readMove } = require('../lib/mouvements');
const { ICONS, sentence, describeMoves } = require('./sorties');

const MAX_RULES = 30;
const STATUS = 'status@broadcast';
const file = () => account.dataPath('radar.json');
// lu une fois : chaque message reçu passe ici
const memory = account.local(() => ({ rules: null }));
const rules = () => (memory().rules ||= jsonFile.read(file(), {}).rules || []);
function save(list) {
    jsonFile.write(file(), { rules: list });
    memory().rules = list;
}

// --- Le réglage ------------------------------------------------------------------

// Mon nom WhatsApp, en mots : « Kofi Mensah » -> kofi, mensah
const COMMON = /^(?:les|des|the|and|officiel|official|monsieur|madame|mister|mme|groupe|togo|whatsapp)$/;
function myNames(sock) {
    const name = String(sock.user?.name || '');
    const parts = nameSearch.normalize(name).split(' ').filter((word) => word.length >= 3 && /\p{L}/u.test(word) && !COMMON.test(word));
    return [...new Set(parts)].slice(0, 4);
}

const quoted = (list) => list.map((word) => `« ${word} »`).join(' ou ');
const scope = ({ who, place }) => `${who ? `, écrit par ${who.name}` : ''}${place ? `, dans ${place.name}` : ''}`;
const describe = (rule) => (rule.moves ? describeMoves(rule) : rule.reply ? `la prochaine réponse de ${rule.who.name}${rule.place ? `, dans ${rule.place.name}` : ''}` : rule.status ? `les statuts de ${rule.who.name}` : rule.name ? `ton nom (${quoted(rule.words)}) dans ${rule.place ? rule.place.name : 'les groupes'}${rule.who ? `, écrit par ${rule.who.name}` : ''}`
    : `« ${rule.word} »${scope(rule)}`);
const keyOf = (rule) => JSON.stringify([rule.words, !!rule.name, !!rule.status, !!rule.reply, rule.moves, rule.who?.ids[0], rule.place?.ids[0]]);
const same = (a, b) => keyOf(a) === keyOf(b);

// who, place : déjà trouvés, { ids, name }. Renvoie { text }, ou { ask } s'il manque le mot.
function add(sock, intent, { who, place, hidden } = {}) {
    // la réponse à « Quel mot je surveille ? »
    const wish = intent.args ? { ...intent, ...wordOf(words(intent.args)) } : intent;
    if (wish.refused) return { text: REFUSALS[wish.refused] };
    const rule = { at: Date.now(), ...(who && { who }), ...(place && { place }) };
    if (wish.moves) rule.moves = wish.moves;
    else if (wish.status) rule.status = true;
    else if (wish.reply) rule.reply = true;
    else if (wish.name) {
        rule.name = true;
        rule.words = myNames(sock);
        if (!rule.words.length) return { ask: 'Je ne vois pas ton nom sur WhatsApp. Quel nom je surveille ?' };
    } else Object.assign(rule, { word: wish.word, words: [nameSearch.normalize(wish.word)] });

    const list = rules();
    const how = rule.moves ? `pour ${describe(rule)}` : rule.reply ? `dès que ${who.name} ${place ? `écrit dans ${place.name}` : 'te répond'}, une seule fois` : rule.status ? `dès que ${who.name} publie un statut` : `si quelqu'un écrit ${describe(rule)}`.replace(/quelqu'un écrit (.+), écrit par (.+?)(?=, dans|$)/, '$2 écrit $1');
    if (list.some((one) => same(one, rule))) return { text: `C'est déjà fait : je te préviens ${how}.` };
    if (list.length >= MAX_RULES) return { text: `Tu as déjà ${MAX_RULES} alertes. Enlèves-en une : « .bot mes alertes ».` };
    save([...list, rule]);
    const other = rule.moves?.includes('left') && hidden ? ` ${hidden}` : rule.name ? ' Un autre nom ? « .bot préviens-moi si quelqu\'un dit … ».' : '';
    return { text: `✅ Je te préviens ici ${how}.${other}` };
}

// « Arrête de me prévenir des départs » : seulement ceux-là, l'alerte sur les admins reste
function offMoves({ moves }, { who, place } = {}) {
    const list = rules();
    const shares = (a, b) => (a ? !!b && a.ids.some((id) => b.ids.includes(id)) : true);
    const hit = list.filter((rule) => rule.moves?.some((kind) => moves.includes(kind)) && shares(who, rule.who) && shares(place, rule.place));
    if (!hit.length) return unknown(list);
    save(list.flatMap((rule) => {
        if (!hit.includes(rule)) return [rule];
        const left = rule.moves.filter((kind) => !moves.includes(kind));
        return left.length ? [{ ...rule, moves: left }] : [];
    }));
    return gone(hit.map((rule) => describe({ ...rule, moves: rule.moves.filter((kind) => moves.includes(kind)) })));
}

const unknown = (list) => ({ text: list.length ? `Je ne surveillais pas ça. Voici tes alertes :\n${list.map((rule) => `• ${describe(rule)}`).join('\n')}` : 'Tu n\'as aucune alerte.' });
function gone(names, all) {
    const left = rules().length;
    return { text: `✅ Je ne surveille plus ${names.length > 3 ? `ces ${names.length} choses` : names.join(', ni ')}.${left && !all ? ` Il te reste ${left} alerte${left > 1 ? 's' : ''}.` : ''}` };
}

function off(intent, found) {
    if (intent.refused) return { text: REFUSALS[intent.refused] };
    if (intent.moves) return offMoves(intent, found);
    const list = rules();
    const wanted = intent.word && nameSearch.normalize(intent.word);
    const about = (rule, name) => rule.who && nameSearch.search(name, [rule.who]).length;
    const hit = list.filter((rule) => (intent.all ? true : intent.name ? rule.name
        : intent.reply ? rule.reply && (found?.who ? found.who.ids.some((id) => rule.who.ids.includes(id)) : about(rule, intent.target.name))
        : intent.status ? rule.status && about(rule, intent.target.name)
            : (rule.words?.includes(wanted) && (!intent.target || about(rule, intent.target.name))) || about(rule, intent.word)));
    if (!hit.length) return unknown(list);
    save(list.filter((rule) => !hit.includes(rule)));
    return gone(hit.map(describe), intent.all);
}

function show() {
    const list = rules();
    if (!list.length) return { text: '📡 Je ne surveille rien. Exemple : « .bot préviens-moi si quelqu\'un dit mon nom ».' };
    return { text: `📡 *Ce que je surveille*\n${list.map((rule) => `• ${describe(rule)}`).join('\n')}\n\nPour arrêter : « .bot arrête de me prévenir pour … ».` };
}

// --- Les messages reçus ------------------------------------------------------------

const says = (text, word) => ` ${text} `.includes(` ${word} `);
const cut = (text, max = 200) => (text.length > max ? `${text.slice(0, max)}…` : text);

// Appelé par lib/connection.js dès la réception, en direct ou hors ligne ; aussi pour un message modifié
async function check(sock, { key, described, association, pushName, time, toMe, edited }) {
    const isStatus = key.remoteJid === STATUS, isGroup = key.remoteJid.endsWith('@g.us');
    const text = nameSearch.normalize(described.text);
    const tagged = isGroup && ownIds(sock).some((id) => new RegExp(`@${id.split('@')[0]}(?!\\d)`).test(described.text || ''));
    const written = !isStatus && !edited && (described.type !== 'unknown' || described.text);
    const concerns = (rule) => {
        if (rule.moves) return false;
        if (rule.reply) return written && (!isGroup || rule.place || toMe || tagged); // dans un groupe : à moi, ou là où je l'ai demandé
        if (rule.status) return isStatus;
        return !isStatus && (!rule.name || isGroup) && (rule.words.some((word) => says(text, word)) || (rule.name && tagged));
    };
    // le plus rapide d'abord : la plupart des messages ne concernent aucune règle
    const possible = rules().filter((rule) => time + 1000 > rule.at && concerns(rule));
    if (!possible.length) return;

    const sender = await identitiesOf(sock, senderOf(key));
    const chat = isGroup ? [key.remoteJid] : await identitiesOf(sock, [key.remoteJid, key.remoteJidAlt]);
    const has = (list, wanted) => !wanted || wanted.ids.some((id) => list.includes(id));
    if (!possible.some((one) => has(sender, one.who) && has(chat, one.place))) return;

    const name = personName({ author: sender.find((id) => !id.endsWith('@lid')) || sender[0], author_alt: sender[1], from_me: 0, name: (pushName || '').trim() || null }, sender);
    const kind = LABELS[described.type] && described.type !== 'text' ? ` (${LABELS[described.type].toLowerCase()})` : '';
    const id = isOtherVersion(association) ? association.parentId : (isStatus && albumOf(association)) || key.id;
    const place = isGroup ? `dans ${await getGroupName(sock, key.remoteJid)}` : 'en privé';
    const words = described.text ? ` :\n« ${cut(nameMe(sock, described.text))} »` : '.';

    // d'ici à la fin, rien n'attend : deux messages reçus ensemble ne donnent qu'une alerte « réponse »
    const hit = possible.filter((one) => rules().includes(one) && has(sender, one.who) && has(chat, one.place));
    if (!hit.length) return;
    const replies = hit.filter((rule) => rule.reply), [rule] = hit;
    if (replies.length) {
        const added = envois.add(`radar:${id}`, `🔔 ${name} ${replies.every((one) => one.place) ? 'a écrit' : 't\'a répondu'} ${place}, le ${when(time)}${kind}${words}\n\nL'alerte est terminée.`);
        if (added) save(rules().filter((one) => !replies.includes(one)));
        return;
    }
    envois.add(`radar:${id}`, isStatus ? `🟢 ${name} a publié un statut${kind}, le ${when(time)}.`
        : `📡 ${name} a écrit ${rule.name ? 'ton nom' : `« ${rule.word} »`} ${place}, le ${when(time)}${kind}${words}`);
}

// Un départ, un nouvel admin, un nouveau nom ou une nouvelle photo. Ce que j'ai fait moi-même ne m'est pas annoncé.
async function checkMove(sock, move) {
    const possible = rules().filter((rule) => rule.moves?.includes(move.kind) && move.time + 1000 > rule.at && (!rule.place || rule.place.ids.includes(move.chat)));
    if (!possible.length) return;
    const mine = ownIds(sock);
    const actor = await identitiesOf(sock, move.actor);
    if (actor.some((id) => mine.includes(id))) return;
    const people = [];
    for (const person of move.people) people.push(await identitiesOf(sock, person));
    if (!possible.some(({ who }) => !who || people.some((ids) => ids.some((id) => who.ids.includes(id))))) return;
    envois.add(`radar:${move.id}`, `${ICONS[move.kind]} ${sentence({ ...move, people, actor }, await getGroupName(sock, move.chat))}, le ${when(move.time)}.`);
}

const guarded = (task) => task.catch((error) => {
    console.error(`[${account.current().number}] Radar :`, error.message);
    alerts.tell('⚠️ Une alerte du radar n\'a pas pu être gardée. Le reste du bot marche.', 'radar');
});

function handleUpsert(sock, { messages }) {
    if (!rules().length) return Promise.resolve();
    const jobs = [];
    for (const message of messages || []) {
        const key = message?.key;
        const move = readMove(message);
        if (move) jobs.push(guarded(checkMove(sock, move)));
        if (!message?.message || !key?.id || key.fromMe || !/@(?:s\.whatsapp\.net|lid|g\.us|broadcast)$/.test(String(key.remoteJid))) continue;
        if (key.remoteJid.endsWith('@broadcast') && key.remoteJid !== STATUS) continue;
        // lu tout de suite : le message est modifié ensuite par Baileys
        const { content, association, wrappers } = unwrap(message.message);
        if (content?.protocolMessage || wrappers.some((wrapper) => GROUP_STATUS.includes(wrapper))) continue;
        const described = describeContent(message.message);
        if (!described || described.type === 'album') continue;
        const time = Math.min(toNumber(message.messageTimestamp) * 1000 || Date.now(), Date.now());
        // une réponse à l'un de mes messages, ou une mention
        const context = Object.values(content || {}).find((value) => value?.contextInfo)?.contextInfo;
        const toMe = [context?.participant, ...(context?.mentionedJid || [])].map(normalizeJid).some((id) => id && ownIds(sock).includes(id));
        jobs.push(guarded(check(sock, { key, described, association, pushName: message.pushName, time, toMe })));
    }
    return Promise.all(jobs);
}

// Un message modifié pour y ajouter le mot compte aussi ; déjà signalé, il ne l'est pas deux fois
function handleUpdate(sock, updates) {
    if (!rules().length) return Promise.resolve();
    return Promise.all((updates || []).map(({ key, update }) => {
        const content = update?.message?.editedMessage?.message;
        const described = content && !key?.fromMe && key?.remoteJid !== STATUS && describeContent(content);
        return described && guarded(check(sock, { key, described, time: Date.now(), edited: true }));
    }));
}

function run(sock, intent, found) {
    if (intent.refused) return { text: REFUSALS[intent.refused] };
    if (intent.action === 'radar_list') return show();
    return intent.action === 'radar_off' ? off(intent, found) : add(sock, intent, found);
}

module.exports = { run, handleUpsert, handleUpdate };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'echappe', names: ['bot'], title: 'Radar',
    phrases: ['préviens-moi si quelqu\'un dit mon nom', 'préviens-moi si quelqu\'un dit mawulabs', 'préviens-moi dès que Awa publie un statut', 'arrête de me prévenir pour mawulabs', 'mes alertes'],
    text: 'Une alerte dans ta discussion, même si le groupe est en sourdine. Mots entiers seulement, une seule alerte par message.',
    options: ['Une seule personne : « préviens-moi si Awa dit argent »', 'Un seul groupe : « préviens-moi si quelqu\'un dit promo dans ce groupe »', 'Ton nom est surveillé dans les groupes, pas en privé']
}, {
    section: 'echappe', names: ['bot'], title: 'Dès qu\'il répond',
    phrases: ['préviens-moi dès que Awa me répond', 'arrête de me prévenir quand Awa me répond'],
    text: 'Une seule alerte, au premier message de cette personne : en privé, ou dans un groupe si elle te répond ou te cite. Puis l\'alerte s\'éteint.',
    options: ['Écris la phrase dans ta discussion avec toi-même : ailleurs, les autres la voient', 'Je ne surveille jamais si la personne est en ligne']
}];
