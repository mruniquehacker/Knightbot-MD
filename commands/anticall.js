// .anticall : refuse les appels, et me prévient en privé. Rien n'est envoyé à la personne, personne n'est bloqué.
// anticall.json du compte : { enabled: false, rules: [{ ids, on, label }] }, « on » = appels refusés.
// La règle d'une personne passe avant le réglage général. Phrases « .bot … » : commands/langage.js.
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const alerts = require('../lib/alerts');
const nameSearch = require('../lib/nameSearch');
const { identitiesOf, normalizeJid, ownIds } = require('../lib/identity');
const { resolveTarget, getOwnerJid } = require('./viewonce');

const file = () => account.dataPath('anticall.json');
const memory = account.local(() => ({ seen: new Set() })); // appels déjà traités

function load() {
    const data = jsonFile.read(file(), {});
    return { enabled: data.enabled === true, rules: Array.isArray(data.rules) ? data.rules : [] };
}
const sameAs = (ids) => (rule) => rule.ids.some((id) => ids.includes(id));

// --- Réglages ----------------------------------------------------------------

const namesOf = (rules) => rules.map((rule) => nameSearch.nameOfLabel(rule.label)).join(', ');

function describe({ enabled, rules }) {
    const others = rules.filter((rule) => rule.on !== enabled);
    return (enabled ? '📵 Je refuse les appels.' : '✅ J\'accepte les appels.') +
        (others.length ? `\nToujours ${enabled ? 'acceptés' : 'refusés'} : ${namesOf(others)}.` : '');
}

function setGeneral(on) {
    const config = load();
    config.enabled = on;
    jsonFile.write(file(), config);
    return describe(config).replace('J\'accepte les', 'J\'accepte de nouveau les');
}

// action : 'on' refuse ses appels, 'off' les accepte, 'reset' retire l'exception
function applyRule({ ids, label }, action) {
    const config = load();
    config.rules = config.rules.filter((rule) => !sameAs(ids)(rule));
    if (action !== 'reset') config.rules.push({ ids, on: action === 'on', label });
    jsonFile.write(file(), config);
    const name = nameSearch.nameOfLabel(label);
    if (action === 'reset') return `↩️ Plus d'exception pour ${name}.\n${describe(config)}`;
    return action === 'on' ? `📵 Je refuse les appels de ${name}.` : `✅ J'accepte les appels de ${name}.`;
}

const HELP = [
    '*.anticall*',
    '.anticall on  /  .anticall off : refuser ou accepter les appels',
    '.anticall off maman : toujours accepter ses appels',
    '.anticall on Paul : toujours refuser ses appels',
    '.anticall reset Paul : retirer l\'exception',
    'Personne n\'est bloqué, et rien n\'est envoyé à la personne.'
].join('\n');

// La réponse va dans ma discussion avec moi-même : elle peut contenir des noms de contacts
async function anticallCommand({ sock, message, rawArgs }) {
    const [action = '', ...rest] = rawArgs.split(/\s+/);
    const target = rest.join(' ');
    let reply;
    if (!['on', 'off', 'reset'].includes(action.toLowerCase()) || (action.toLowerCase() === 'reset' && !target)) {
        reply = `${describe(load())}\n\n${HELP}`;
    } else if (!target) reply = setGeneral(action.toLowerCase() === 'on');
    else {
        const found = await resolveTarget(sock, message, target, action, { command: '.anticall', peopleOnly: true, what: 'Les appels' });
        reply = found.error || applyRule(found, action.toLowerCase());
    }
    await sock.sendMessage(getOwnerJid(sock), { text: reply });
}

// --- Appels reçus --------------------------------------------------------------

// Heure du Togo (GMT+0), comme partout dans le bot : « 14h32 »
const hour = (date) => new Date(date || Date.now()).toISOString().slice(11, 16).replace(':', 'h');

function callerName(ids) {
    const saved = nameSearch.getContacts().find((contact) => contact.ids.some((id) => ids.includes(id)));
    const phone = ids.find((id) => id.endsWith('@s.whatsapp.net'));
    return saved?.name || (phone ? `+${phone.split('@')[0]}` : 'un numéro masqué');
}

async function handleCalls(sock, calls) {
    for (const call of calls) {
        // un appel envoie plusieurs signaux ; seul « offer » le fait sonner. offline : il est déjà fini.
        if (call.status !== 'offer' || call.offline || !call.id || !call.from) continue;
        const { seen } = memory();
        if (seen.has(call.id)) continue;
        seen.add(call.id);
        if (seen.size > 200) seen.delete(seen.values().next().value);

        const ids = await identitiesOf(sock, [call.from, call.callerPn]);
        if (ids.some((id) => ownIds(sock).includes(id))) continue;
        const { enabled, rules } = load();
        if (!(rules.find(sameAs(ids))?.on ?? enabled)) continue;

        const who = callerName(ids);
        const group = call.isGroup ? ' (appel de groupe)' : '';
        try {
            await sock.rejectCall(call.id, normalizeJid(call.from));
            alerts.tell(`📵 Appel refusé de ${who} à ${hour(call.date)}${group}`);
        } catch (error) {
            console.error('Appel non refusé :', error.message);
            alerts.tell(`⚠️ Appel de ${who} à ${hour(call.date)}${group} : WhatsApp n'a pas confirmé mon refus. Il a peut-être sonné.`);
        }
    }
}

module.exports = { handleCalls, setGeneral, applyRule, ruleCount: () => load().rules.length };

module.exports.commands = [{ name: 'anticall', access: 'owner', run: anticallCommand }];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        section: 'reglages', names: ['anticall'], phrases: ['refuse les appels sauf ceux de maman', 'refuse les appels de Paul', 'accepte de nouveau les appels'], who: 'owner',
        text: 'Refuse les appels et te prévient en privé. Ne bloque personne.',
        example: '.anticall on',
        options: ['on / off', 'off <nom> : toujours accepter cette personne', 'on <nom> : toujours refuser cette personne', 'reset <nom> : retirer l’exception'],
        tip: 'En phrase : « .bot refuse les appels sauf ceux de maman ».'
    }
];
