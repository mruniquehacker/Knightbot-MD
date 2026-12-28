// Messages modifiés : AVANT et APRÈS dans ma discussion avec moi-même. Phrases : commands/langage.js.
// modifies.json du compte : { enabled: true, rules: [{ scope, ids, on, label }] }, à part de .sup.
// Le réglage ne coupe que l'annonce : les versions sont toujours gardées par lib/archive.js.
const account = require('../lib/account');
const archive = require('../lib/archive');
const jsonFile = require('../lib/jsonFile');
const { identitiesOf } = require('../lib/identity');
const { getOwnerJid, formatGmt, findRule } = require('./viewonce');
const { header, LABELS } = require('./antidelete');

const file = () => account.dataPath('modifies.json');
const memory = account.local(() => ({ sending: Promise.resolve() }));
const TITLE = 'Messages modifiés';
const UNKNOWN = '_je ne l\'ai pas : ce message est arrivé avant que je garde les textes_';

// --- Réglage -------------------------------------------------------------------

function load() {
    const data = jsonFile.read(file(), {});
    return { enabled: data.enabled !== false, rules: Array.isArray(data.rules) ? data.rules : [] };
}
const state = (on) => (on ? '✅ activé' : '❌ coupé');

function setGeneral(on) {
    const config = load();
    config.enabled = on;
    jsonFile.write(file(), config);
    return `${TITLE} : ${state(on)} (réglage général).` +
        (on ? '' : '\nJe garde quand même les versions : « .bot montre-moi les messages modifiés de … ».') +
        (config.rules.length ? '\nLes exceptions restent valables.' : '');
}

function applyRule({ scope, ids, label }, action) {
    const config = load();
    config.rules = config.rules.filter((rule) => !rule.ids.some((id) => ids.includes(id)));
    if (action !== 'reset') config.rules.push({ scope, ids, on: action === 'on', label });
    jsonFile.write(file(), config);
    return `${TITLE} : ${state(action === 'on')} pour ${label}.`;
}

// Comme .sup : la règle de la personne, puis celle de la discussion, puis le réglage général
async function isEnabled(sock, row) {
    const config = load();
    if (!config.rules.length) return config.enabled;
    const idsOf = (...ids) => identitiesOf(sock, ids.filter(Boolean));
    const rule = findRule(config, 'contact', await idsOf(row.author, row.author_alt)) || findRule(config, 'chat', await idsOf(row.chat, row.chat_alt));
    return rule ? rule.on : config.enabled;
}

// --- Annonce -------------------------------------------------------------------

const shown = (text) => (text === null ? UNKNOWN : text || '_(sans texte)_');

// versions : de la première à la dernière
function describeVersions(versions) {
    const [before, after] = versions.slice(-2);
    const lines = [`*AVANT :*\n${shown(before.text)}`, `*APRÈS :*\n${shown(after.text)}`];
    if (versions.length > 2) {
        lines.push(`*Toutes les versions :*\n${versions.map((v, i) => `${i + 1}. ${formatGmt(v.at / 1000).slice(13, 18)} : ${shown(v.text)}`).join('\n')}`);
    }
    return lines.join('\n\n');
}

// Envoie ce qui attend, une version après l'autre. Appelé aussi à chaque connexion : une coupure ne perd rien.
function announce(sock) {
    const queue = memory();
    queue.sending = queue.sending.then(async () => {
        for (const { id, message, at } of archive.all('SELECT id, message, at FROM versions WHERE waiting = 1 ORDER BY id')) {
            const row = archive.one('SELECT * FROM messages WHERE id = ?', message);
            if (row && await isEnabled(sock, row)) {
                const versions = archive.versionsOf(message);
                const kind = row.type !== 'text' && LABELS[row.type] ? ` (${LABELS[row.type]})` : '';
                const entry = {
                    senderIds: [row.author, row.author_alt].filter(Boolean), pushName: row.name, time: row.time,
                    group: row.chat.endsWith('@g.us') ? row.chat : null
                };
                const head = await header(sock, `✏️ *Message modifié*${kind}`, entry);
                const text = `${head}\n✏️ *Modifié le :* ${formatGmt(at / 1000)}\n\n${describeVersions(versions.slice(0, versions.findIndex((v) => v.id === id) + 1))}`;
                await sock.sendMessage(getOwnerJid(sock), { text });
            }
            archive.run('UPDATE versions SET waiting = 0 WHERE id = ?', id);
        }
    }).catch((error) => console.error('Message modifié non envoyé, nouvel essai à la prochaine connexion :', error.message));
    return queue.sending;
}

module.exports = { setGeneral, isOn: () => load().enabled, applyRule, ruleCount: () => load().rules.length, announce, describeVersions };
