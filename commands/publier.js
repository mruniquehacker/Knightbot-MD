// « .bot publie ça en statut seulement pour Awa et Paul », « … pour tout le monde sauf ma famille », et les listes de
// personnes (« crée la liste famille avec maman, Kofi et Esi »). La phrase est comprise par lib/langagePublier.js,
// les personnes sont trouvées par commands/langage.js ; publication, confidentialité du téléphone et suppression :
// celles de commands/repost.js. Rien ne part sans un « oui » donné après avoir vu qui le recevra.
// Toutes les réponses vont dans ma discussion avec moi-même.
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const nameSearch = require('../lib/nameSearch');
const { REFUSALS } = require('../lib/langagePublier');
const { HINT } = require('../lib/langageQuestion');
const { prepare } = require('./signature');
const verrouille = require('./verrouille');
const sondage = require('./question');
const repost = require('./repost');

const SHOWN = 10; // au-delà, un nombre au lieu des noms
const { normalize } = nameSearch;
const andList = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`);
const persons = (n) => `${n} personne${n > 1 ? 's' : ''}`;
const namesOf = (people) => (people.length <= SHOWN ? andList(people.map(({ name }) => name)) : persons(people.length));

// ---------------------------------------------------------------------------
// Mes listes : { "famille": { name, people: [{ name, ids }] } }, une par nom, sans majuscules ni accents
// ---------------------------------------------------------------------------

const file = () => account.dataPath('listes.json');
const lists = () => jsonFile.read(file(), {});
const save = (all) => jsonFile.write(file(), all);

// « famile » pour « famille » : la question dit toujours quelle liste a été comprise
function findList(name) {
    const all = lists();
    const key = normalize(name);
    if (all[key]) return { key, ...all[key] };
    const near = key.length >= 5 ? Object.keys(all).filter((other) => other.length >= 5 && nameSearch.distance(other, key) <= 1) : [];
    return near.length === 1 ? { key: near[0], ...all[near[0]] } : null;
}

const same = (a, b) => a.ids.some((id) => b.ids.includes(id));
const unique = (people) => people.filter((person, i) => people.findIndex((other) => same(other, person)) === i);
const show = ({ name, people }) => `📋 *${name}* (${persons(people.length)}) : ${andList(people.map((person) => person.name))}`;
const HOW = 'Pour en créer une : « .bot crée la liste famille avec maman, Kofi et Esi ».';
const unknownList = (name) => {
    const all = Object.values(lists());
    return `Tu n'as pas de liste « ${name} ».${all.length ? ` Tes listes : ${andList(all.map((list) => list.name))}.` : ''} ${HOW}`;
};

// people : les personnes trouvées dans mes contacts. Renvoie la réponse.
function runList({ action, list: name, people: asked, refused }, people = []) {
    if (refused) return REFUSALS[refused];
    const all = lists();
    if (!name) return Object.keys(all).length ? Object.values(all).map(show).join('\n') : `Tu n'as pas encore de liste. ${HOW}`;
    const found = findList(name);
    if (action === 'lists_create') {
        if (found) return `La liste « ${found.name} » existe déjà : ${andList(found.people.map((one) => one.name))}.\nPour la changer : « .bot ajoute Awa à la liste ${found.name} » ou « .bot enlève Awa de la liste ${found.name} ».`;
        const list = { name, people: unique(people) };
        save({ ...all, [normalize(name)]: list });
        return `✅ Liste créée.\n${show(list)}\nPour t'en servir : « .bot publie ça en statut seulement pour la liste ${name} ».`;
    }
    if (!found) return unknownList(name);
    const { key, ...list } = found;
    if (action === 'lists_show') return show(list);
    if (action === 'lists_erase') {
        delete all[key];
        save(all);
        return `🗑️ Liste « ${list.name} » supprimée. Elle contenait : ${andList(list.people.map((one) => one.name))}.`;
    }
    if (action === 'lists_add') {
        const added = unique(people).filter((person) => !list.people.some((one) => same(one, person)));
        if (!added.length) return `${andList(people.map((one) => one.name))} : déjà dans la liste « ${list.name} ».`;
        const next = { ...list, people: [...list.people, ...added] };
        save({ ...all, [key]: next });
        return `✅ Ajouté : ${andList(added.map((one) => one.name))}.\n${show(next)}`;
    }
    const gone = [];
    for (const { name: who } of asked) {
        const exact = list.people.filter((person) => normalize(person.name) === normalize(who));
        const near = exact.length ? exact : nameSearch.search(who, list.people);
        if (near.length !== 1) return `${near.length ? `Plusieurs personnes pour « ${who} » : ${andList(near.map((one) => one.name))}` : `« ${who} » n'est pas dans la liste « ${list.name} »`}. Rien n'est changé.`;
        gone.push(near[0]);
    }
    const next = { ...list, people: list.people.filter((person) => !gone.includes(person)) };
    if (!next.people.length) return `La liste « ${list.name} » serait vide. Pour l'effacer : « .bot supprime la liste ${list.name} ».`;
    save({ ...all, [key]: next });
    return `✅ Enlevé : ${andList(gone.map((one) => one.name))}.\n${show(next)}`;
}

// ---------------------------------------------------------------------------
// Pour qui ?
// ---------------------------------------------------------------------------

// Ces mots parlent de plusieurs personnes : sans liste, un seul contact qui leur ressemble serait un piège
const SEVERAL = /^(?:familles?|amie?s|potes|copains|copines|collegues|clients?|clientes|proches|voisins|voisines|freres|soeurs|cousins|cousines|parents|enfants|eleves|etudiants|abonnes|fans|gens|filles|garcons|hommes|femmes|mecs|meufs|admins|vip|equipe|team|bureau|boulot|travail|eglise|classe)$/;

// Les noms de la phrase : { people } déjà connus (mes listes), { queries } à chercher dans mes contacts, ou { error }
function spread(intent) {
    const people = [], queries = [];
    for (const [role, names, whole] of [['only', intent.only, intent.onlyWhole], ['except', intent.except, intent.exceptWhole], ['people', intent.people, intent.whole]]) {
        if (!names) continue;
        const contacts = nameSearch.getContacts().map(({ name }) => normalize(name));
        // « Awa et Fils » peut être un seul contact
        if (names.length > 1 && contacts.includes(normalize(whole))) { queries.push({ name: whole, role }); continue; }
        for (const { name, kind } of names) {
            const list = kind !== 'contact' && role !== 'people' && findList(name);
            const contact = kind !== 'list' && contacts.includes(normalize(name));
            if (list && contact) return { error: `« ${name} » est une de tes listes et aussi un contact. Écris « la liste ${name} » ou « le contact ${name} ».` };
            if (list) people.push(...list.people.map((person) => ({ ...person, role })));
            else if (kind === 'list' || (!contact && SEVERAL.test(normalize(name)))) return { error: unknownList(name) };
            else queries.push({ name, role });
        }
    }
    return { people, queries };
}

const ofRole = (people, role) => {
    const list = unique(people.filter((person) => person.role === role));
    return list.map(({ name, ids }) => ({ name, ids }));
};
// people : tout le monde, trouvé. only vide : tout le monde sauf except.
function audienceOf(intent, people) {
    const only = intent.only && ofRole(people, 'only'), except = ofRole(people, 'except');
    return { ...(only && { only }), except };
}

const forWhom = ({ people }, { only, except }) => `pour ${persons(people.length)}${people.length <= SHOWN ? ` : ${andList(people)}` : ''}${except.length && !only ? `, sauf ${namesOf(except)}` : ''}`;
const said = (audience, note = '') => (list) => `Statut publié${note} ${forWhom(list, audience)}.`;

const lockLine = (what, { code, limit }) => `🔒 Le statut montrera ${what === 'ce texte' ? 'seulement' : 'une image floue et'} « Réponds ${code} pour voir la suite ». ` +
    `J'enverrai le vrai contenu en privé, une seule fois, ${!limit ? 'à chaque personne qui répond' : limit === 1 ? 'à la première personne qui répond' : `aux ${limit} premières personnes qui répondent`} ${code} à ce statut.`;

// Ce qui sera publié, et pour qui : { text } de la question, ou { refused }. Rien n'est encore publié.
// when : « demain 28/12 à 7 h », pour un statut programmé (commands/programme.js) ; none : le début d'un refus.
async function question(sock, message, intent, audience, { when, none = 'publié' } = {}) {
    const status = await prepare(sock, message, { ...intent, check: true });
    if (status.refused) return { refused: status.refused.replace('Rien publié', `Rien ${none}`) };
    if (status.other && when) return { refused: '❌ Rien programmé : c\'est le statut de quelqu\'un d\'autre. Il peut être supprimé avant l\'heure : republie-le tout de suite avec « .bot republie ce statut ».' };
    if (status.other && intent.lock) return { refused: '❌ Rien publié : c\'est le statut de quelqu\'un d\'autre. Je verrouille seulement tes photos, tes vidéos et tes textes.' };
    if (status.other) {
        const { error } = repost.quotedStatus(message);
        if (error) return { refused: error };
        if (intent.words) return { refused: '❌ Rien publié : c\'est le statut de quelqu\'un d\'autre, je le republie sans changer son texte. Enlève ce que tu as écrit après les deux-points.' };
    }
    await repost.ensure(sock);
    const list = await repost.audience(sock, audience);
    return {
        text: [
            `Publier ${intent.survey ? `${status.what === 'ce texte' ? '' : `${status.what} avec `}cette question` : status.what || 'ce statut'}${status.note || ''}${intent.lock ? ', caché,' : ''}${when ? ` ${when},` : ''} ${forWhom(list, audience)} ?`,
            ...(intent.lock ? [lockLine(status.what, intent.lock)] : []),
            ...(intent.survey ? [`❓ ${intent.survey}\n${HINT}`, 'Les réponses n\'arrivent que chez toi.'] : []),
            ...list.absent,
            ...(list.skipped && !audience.only ? [`ℹ️ ${persons(list.skipped)} ne le ${list.skipped > 1 ? 'verront' : 'verra'} pas, par prudence : numéro incomplet chez moi.`] : []),
            '', 'Réponds *oui* (5 minutes).'
        ].join('\n')
    };
}

const isLimited = ({ only, except }) => !!only || except.length > 0;

// Après mon « oui ». Les destinataires sont recalculés : le réglage du téléphone a pu changer.
async function publish(sock, message, intent) {
    const { audience } = intent;
    const recipients = () => repost.audience(sock, audience);
    const status = await prepare(sock, message, intent);
    if (status.refused) return status.refused;
    if (status.other) {
        const { status: quoted, error } = repost.quotedStatus(message);
        return error || repost.publishAll(sock, [{ ...quoted, limited: isLimited(audience), said: said(audience) }], recipients);
    }
    return send(sock, status, intent);
}

// Mon statut, prêt : { entry, bytes, thumbnail, note }. track : prévenu de l'envoi et d'un refus ; done : une fois confirmé par WhatsApp.
async function send(sock, status, { audience, lock, survey }, { track, done } = {}) {
    const shown = lock ? await verrouille.disguise(status, lock) : { entry: status.entry, bytes: status.bytes, ...(survey && { track: sondage.track(survey) }) };
    const tell = said(audience, `${survey ? ' avec ta question' : ''}${lock ? ` verrouillé (${lock.code})` : ''}${status.note}`);
    return repost.publishAll(sock, [{
        mine: true, ...shown, limited: isLimited(audience), said: (list) => { done?.(); return tell(list); },
        track: { sending: (key) => { shown.track?.sending(key); track?.sending(key); }, refused: (key) => { shown.track?.refused(key); track?.refused(key); } }
    }], () => repost.audience(sock, audience));
}

module.exports = { REFUSALS, runList, spread, audienceOf, question, publish, send };

// Description pour .menu (lib/menu.js)
module.exports.help = [{
    section: 'statuts', names: ['bot'], title: 'Statut pour certaines personnes',
    phrases: ['publie ça en statut seulement pour Awa et Paul', 'publie ça pour tout le monde sauf ma famille', 'crée la liste famille avec maman, Kofi et Esi', 'ajoute Paul à la liste famille', 'mes listes'],
    text: 'Publie un statut que seules les personnes choisies peuvent voir. Je te montre toujours qui le verra, et j’attends ton « oui ».',
    options: ['« supprime le dernier repost » : le supprimer partout', '« enlève Paul de la liste famille »', '« supprime la liste famille »'],
    tip: 'Réponds à une photo, une vidéo ou un texte, ou écris la phrase en légende. Les réglages de ton téléphone ne changent pas : une personne qui y est exclue le reste. Un nom introuvable : rien ne part.'
}];
