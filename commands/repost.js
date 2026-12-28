// .repost : republie sur MON statut un statut déjà enregistré par le bot (24 h).
// Règle principale : sans certitude sur la confidentialité de mes statuts, on ne publie rien.
// Aucun message n'est envoyé à l'auteur ; toutes les réponses vont dans le self-chat.
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const fs = require('fs');
const nameSearch = require('../lib/nameSearch');
const live = require('../lib/live');
const { postStatus, revokeStatus, isOwnRevoke } = require('../lib/statusPost');
const { unwrap } = require('../lib/messageContent');
const appSync = require('../lib/appSync');
const { getOwnerJid, identitiesOf, resolveTarget, isPhoneJid, digitsOf } = require('./viewonce');
const { statusStore } = require('./antidelete');
const credit = require('./credit');

// Par compte : file de publication et liste de contacts en attente d'un numéro
const memory = account.local(() => ({ queue: Promise.resolve(), choice: null }));
const PAUSE_MS = Number(process.env.REPOST_PAUSE_MS ?? 3000);
const DEFAULT_BACKGROUND = '#1F2C34';
const CHOICE_MS = 5 * 60 * 1000;
const REPOSTABLE = ['text', 'image', 'video', 'audio', 'voice'];

// proto.SyncActionValue.StatusPrivacyAction.StatusDistributionMode
const ALLOW_LIST = 0;
const DENY_LIST = 1;
const CONTACTS = 2;

const HELP = [
    '🔁 *.repost*',
    'En réponse à un statut : .repost',
    '.repost Godwin : son dernier statut',
    '(aussi : 2 derniers, premier, tous)',
    '.repost annuler : supprimer le dernier republié',
    '.repost confidentialite : qui le verra'
].join('\n');

const NO_PRIVACY = 'je ne sais pas qui a le droit de voir tes statuts.\n' +
    'Sur ton téléphone, ouvre la confidentialité de tes statuts (onglet Actus > ⋮ > Confidentialité des statuts), ' +
    'choisis une autre option et valide, puis remets celle que tu veux et valide. Retape ensuite ta commande.';
const NOT_CHECKED = 'je n\'arrive pas à vérifier auprès de WhatsApp que ton réglage de confidentialité est à jour. ' +
    'Réessaie dans quelques minutes.';

class Refusal extends Error { }
const refuse = (reason) => { throw new Refusal(reason); };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const bare = (jid) => {
    const [user, server] = String(jid || '').split('@');
    return user && server ? `${user.split(':')[0]}@${server}` : null;
};
const isLid = (jid) => jid.endsWith('@lid');

// Un compte en @lid doit s'adresser à des @lid, sans mélange avec des numéros :
// sinon WhatsApp refuse le statut (Baileys #2794, corrigé après la 7.3.0).
const ownLid = (sock) => bare(sock.user?.lid);
const ownJid = (sock) => ownLid(sock) || getOwnerJid(sock);

// Calcule statusJidList. En cas de doute sur une personne exclue, on écarte.
// only, except : [{ ids, name }], pour un statut réservé à certains (commands/publier.js). Ils ne font que RETIRER du monde :
// qui est exclu dans les réglages du téléphone le reste, même demandé. absent : ceux de only qui ne le verront pas, et pourquoi.
async function audience(sock, { only = null, except = [] } = {}) {
    // Un changement fait sur le téléphone doit être pris en compte avant de publier
    if (!await appSync.upToDate(sock)) refuse(NOT_CHECKED);
    const privacy = appSync.loadPrivacy(sock);
    if (!privacy) refuse(NO_PRIVACY);
    if (![ALLOW_LIST, DENY_LIST, CONTACTS].includes(privacy.mode)) {
        refuse('tes statuts utilisent un réglage que je ne sais pas reproduire (amis proches ou liste personnalisée).');
    }

    let blocked;
    try {
        blocked = await sock.fetchBlocklist();
    } catch (_) {
        refuse('impossible de lire la liste des contacts bloqués. Réessaie dans un instant.');
    }

    // Seulement le répertoire du téléphone, pas tous les numéros que le bot a croisés
    const known = nameSearch.getContacts();
    const book = known.filter((c) => c.saved).map((c) => c.ids);
    const candidates = privacy.mode === ALLOW_LIST ? privacy.userJid.map((jid) => [jid]) : book;
    if (!candidates.length) {
        refuse(privacy.mode === ALLOW_LIST ? 'ta liste « Partager uniquement avec » est vide.'
            : 'je n\'ai pas encore reçu ton répertoire. Réessaie dans quelques minutes.');
    }
    const hidden = (privacy.mode === DENY_LIST ? privacy.userJid : []).map((jid) => [jid]);
    const banned = blocked.map((jid) => [jid]);
    const excluded = [...hidden, ...banned, ...except.map(({ ids }) => ids)];
    const owner = [getOwnerJid(sock), sock.user?.lid];

    // Regroupe les identifiants (numéro et @lid) d'une même personne
    const parent = new Map();
    const find = (id) => {
        if (!parent.has(id)) parent.set(id, id);
        while (parent.get(id) !== id) id = parent.get(id);
        return id;
    };
    const join = (ids) => {
        const clean = ids.map(bare).filter(Boolean);
        clean.forEach((id) => parent.set(find(id), find(clean[0])));
    };
    const everyone = [...known.map((c) => c.ids), ...candidates, ...excluded, ...(only || []).map(({ ids }) => ids), owner];
    everyone.forEach(join);
    const all = [...new Set(everyone.flat().map(bare).filter(Boolean))];
    const mapping = sock.signalRepository?.lidMapping;
    for (const [method, list] of [['getLIDsForPNs', all.filter(isPhoneJid)], ['getPNsForLIDs', all.filter(isLid)]]) {
        for (let i = 0; i < list.length; i += 500) { // par paquets : une demande géante échoue
            try {
                for (const pair of await mapping?.[method](list.slice(i, i + 500)) || []) join([pair.pn, pair.lid]);
            } catch (error) {
                console.error('Correspondances numéro / @lid indisponibles :', error.message);
            }
        }
    }

    const members = new Map();
    for (const id of parent.keys()) {
        const root = find(id);
        members.set(root, [...(members.get(root) || []), id]);
    }
    const rootsOf = (groups) => new Set(groups.map((ids) => ids.map(bare).find(Boolean)).filter(Boolean).map(find));
    const candidateRoots = rootsOf(candidates);
    const excludedRoots = rootsOf(excluded);
    const has = (root, test) => members.get(root).some(test);

    // Une personne exclue dont on ne connaît qu'un identifiant peut se cacher derrière
    // un contact dont on ne connaît que l'autre : ces contacts-là sont écartés.
    const unmatched = [...excludedRoots].filter((root) => !candidateRoots.has(root));
    const needLid = unmatched.some((root) => !has(root, isPhoneJid));
    const needPhone = unmatched.some((root) => !has(root, isLid));
    const ownerRoot = find(bare(owner[0]));

    const names = new Map(); // comme dans mon carnet
    for (const { ids, name } of [...(only || []), ...known]) for (const root of rootsOf([ids])) names.set(root, name);
    const wanted = only && rootsOf(only.map(({ ids }) => ids));
    const doubtful = new Set(), noAccount = new Set();
    const people = [];
    const jids = new Set();
    let skipped = 0;
    let unreachable = 0;
    for (const root of candidateRoots) {
        if (excludedRoots.has(root) || root === ownerRoot || (wanted && !wanted.has(root))) continue;
        if ((needLid && !has(root, isLid)) || (needPhone && !has(root, isPhoneJid))) { skipped++; doubtful.add(root); continue; }
        const jid = members.get(root).find(ownLid(sock) ? isLid : isPhoneJid);
        if (!jid) { unreachable++; noAccount.add(root); continue; }
        if (jid !== ownJid(sock) && !jids.has(jid)) people.push(names.get(root) || `+${digitsOf(members.get(root).find(isPhoneJid) || jid)}`);
        jids.add(jid);
    }
    jids.delete(ownJid(sock));
    const absent = whyAbsent(only || [], (person) => {
        const [root] = rootsOf([person.ids]);
        if (!root || root === ownerRoot) return null;
        if (rootsOf(except.map(({ ids }) => ids)).has(root)) return 'asked';
        if (rootsOf(banned).has(root)) return 'blocked';
        if (rootsOf(hidden).has(root)) return 'hidden';
        if (!candidateRoots.has(root)) return privacy.mode === ALLOW_LIST ? 'hidden' : 'unknown';
        return doubtful.has(root) ? 'doubt' : noAccount.has(root) ? 'account' : null;
    });
    if (!jids.size) refuse(only ? `personne de ta demande ne peut le voir.${absent.map((line) => `\n${line}`).join('')}` : 'aucun destinataire autorisé par ton réglage de confidentialité.');
    // moi en dernier, pour que le statut apparaisse sur mon téléphone
    return { jids: [...jids, ownJid(sock)], count: jids.size, skipped, unreachable, people, absent };
}

const WHY_ABSENT = {
    hidden: 'tes réglages de statut ne le permettent pas', blocked: 'tu as bloqué ce contact', unknown: 'pas dans les contacts de ton téléphone',
    doubt: 'numéro incomplet chez moi, écarté par prudence', account: 'pas de compte WhatsApp trouvé'
};
function whyAbsent(only, reasonOf) {
    const lines = [];
    for (const person of only) {
        const why = WHY_ABSENT[reasonOf(person)];
        const line = why && `⚠️ ${person.name} ne le verra pas : ${why}.`;
        if (line && !lines.includes(line)) lines.push(line);
    }
    return lines;
}

// Pour le diagnostic : moi et un seul numéro
async function testAudience(sock, digits) {
    let jid = `${digits}@s.whatsapp.net`;
    if (ownLid(sock)) {
        const pairs = await sock.signalRepository?.lidMapping?.getLIDsForPNs([jid]);
        jid = bare(pairs?.[0]?.lid);
        if (!jid) refuse(`je ne trouve pas le compte WhatsApp du ${digits}. Vérifie le numéro et l'indicatif.`);
    }
    if (digits === digitsOf(getOwnerJid(sock)) || jid === ownJid(sock)) refuse('donne un autre numéro que le tien.');
    return { jids: [jid, ownJid(sock)], count: 1, skipped: 0, unreachable: 0 };
}

// Pour le diagnostic : moi et les N premiers destinataires autorisés
async function sizedAudience(sock, size) {
    const list = await audience(sock);
    const others = list.jids.slice(0, -1).slice(0, size);
    return { ...list, jids: [...others, ownJid(sock)], count: others.length };
}

const notes = ({ skipped, unreachable }) => [
    skipped ? `\nℹ️ ${skipped} contact(s) écarté(s) par prudence (identifiant incomplet).` : '',
    unreachable ? `\nℹ️ ${unreachable} contact(s) sans compte WhatsApp trouvé.` : ''
].join('');

async function describePrivacy(sock) {
    await appSync.ensure(sock);
    const list = await audience(sock);
    const privacy = appSync.loadPrivacy(sock);
    const modes = {
        [CONTACTS]: 'Mes contacts',
        [DENY_LIST]: `Mes contacts sauf… (${privacy.userJid.length} exclus)`,
        [ALLOW_LIST]: `Partager uniquement avec… (${privacy.userJid.length})`
    };
    const saved = nameSearch.getContacts().filter((c) => c.saved).length;
    return `🔒 Réglage de tes statuts : *${modes[privacy.mode] || 'non géré'}*\n` +
        `Répertoire : ${saved} contact(s).\n.repost enverrait à ${list.count} contact(s).${notes(list)}`;
}

// Ancienne commande, gardée pour le dépannage (absente de l'aide)
async function sync(sock) {
    await appSync.fullSync(sock);
    const privacy = appSync.loadPrivacy(sock) ? 'réglage de confidentialité connu' : 'réglage de confidentialité inconnu';
    return `🔄 ${nameSearch.getContacts().length} contacts connus, ${privacy}.`;
}

// ---------------------------------------------------------------------------
// Choix des statuts
// ---------------------------------------------------------------------------

const NUMBERS = { un: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
const COUNT = `(?:\\d{1,3}|${Object.keys(NUMBERS).join('|')})`;
const numberOf = (word) => NUMBERS[word.toLowerCase()] || Number(word);

// "dernier", "2 derniers", "premier", "4", "tous" -> { kind, n }
function parseSelector(text) {
    const value = text.toLowerCase().trim();
    if (value === 'tous') return { kind: 'all' };
    if (value === 'premier') return { kind: 'index', n: 1 };
    if (value === 'dernier') return { kind: 'last', n: 1 };
    const last = value.match(new RegExp(`^(${COUNT})\\s+derniers?$`));
    if (last) return numberOf(last[1]) ? { kind: 'last', n: numberOf(last[1]) } : null;
    return /^\d{1,3}$/.test(value) && Number(value) ? { kind: 'index', n: Number(value) } : null;
}

// ".repost <contact> [sélection]" -> { target, selector (ou null) }
function splitArgs(args) {
    const saved = nameSearch.getContacts().map((c) => nameSearch.normalize(c.name));
    if (saved.includes(nameSearch.normalize(args)) && nameSearch.normalize(args)) return { target: args, selector: null };

    if (/^\+?[\d\s().-]+$/.test(args) && args.includes(' ')) { // numéro écrit avec des espaces
        const phone = args.match(/^(\+?\d{10,15})\s+(\d{1,3})$/);
        return phone ? { target: phone[1], selector: parseSelector(phone[2]) } : { target: args, selector: null };
    }
    const match = args.match(new RegExp(`(?:^|\\s+)(${COUNT}\\s+derniers?|dernier|premier|tous|\\d{1,3})$`, 'i'));
    const selector = match && parseSelector(match[1]);
    return selector ? { target: args.slice(0, match.index).trim(), selector } : { target: args, selector: null };
}

const COMMAND = /^\.\s*repost(?:\s+([\s\S]*))?$/i;

function parseCommand(text) {
    const command = text.match(COMMAND);
    return command ? { args: (command[1] || '').trim() } : null;
}

async function statusesOf(sock, ids) {
    const wanted = new Set(ids);
    const found = [];
    for (const status of statusStore.all()) {
        if (status.entry.revoked || !REPOSTABLE.includes(status.entry.type)) continue;
        if ((await identitiesOf(sock, status.entry.senderIds)).some((id) => wanted.has(id))) found.push(status);
    }
    return found.sort((a, b) => a.entry.time - b.entry.time || a.entry.received - b.entry.received);
}

function select(list, { kind, n }) {
    if (kind === 'all') return list;
    if (kind === 'last') return list.slice(-n);
    if (kind === 'first') return list.slice(0, n);
    if (kind === 'before_last') return list.slice(-2, -1);
    return list[n - 1] ? [list[n - 1]] : [];
}

// ---------------------------------------------------------------------------
// Ce qui a été republié (24 h), pour « .repost annuler »
// ---------------------------------------------------------------------------

const historyPath = () => account.dataPath('reposts.json');
const DAY_MS = 24 * 60 * 60 * 1000;

function loadHistory() {
    try {
        return jsonFile.read(historyPath(), []).filter((e) => Date.now() - e.at < DAY_MS);
    } catch (error) {
        console.error('Historique .repost illisible :', error.message);
        return [];
    }
}

function saveHistory(entries) {
    try {
        jsonFile.write(historyPath(), entries.slice(-100));
    } catch (error) {
        console.error('Historique .repost non enregistré :', error.message);
    }
}

// Pour lib/archive.js : ce statut a-t-il été publié par le bot ? Pour certaines personnes seulement ? Quand ?
function originOf(id) {
    const entry = loadHistory().find((e) => e.keys.some((key) => key.id === id));
    return { byBot: !!entry, limited: !!entry?.limited, at: entry?.at };
}

// Ce statut publié par le bot est-il encore en ligne ? Dans le doute (fichier illisible), oui.
function isPublished(id) {
    try {
        return jsonFile.read(historyPath(), []).some((e) => !e.deleteAsked && Date.now() - e.at < DAY_MS && e.keys.some((key) => key.id === id));
    } catch (_) {
        return true;
    }
}

// « de Godwin », « d'Awa »
const of = (name) => (!name ? '' : /^[aeiouyàâéèêëîïôûù]/i.test(name) ? ` d'${name}` : ` de ${name}`);

// ---------------------------------------------------------------------------
// Publication
// ---------------------------------------------------------------------------

// Nom enregistré, sinon pseudo de l'auteur. Jamais son numéro.
async function authorName(sock, entry) {
    const ids = await identitiesOf(sock, entry.senderIds);
    const saved = nameSearch.getContacts().find((c) => c.ids.some((id) => ids.includes(id)));
    return saved?.name || entry.pushName || 'un contact';
}

// Un statut neuf, jamais un transfert : le média téléchargé ou le texte, sans rien reprendre du
// contexte d'origine (contextInfo), qui ferait apparaître « reposté » ou « transféré »
// mention : nom à créditer en dernière ligne, si l'auteur l'a demandé (.credit)
async function publish(sock, { name, entry, bytes }, jids, track, mention) {
    // exactement le texte d'origine, puis deux lignes vides avant la mention
    const caption = [entry.text, mention && credit.lineFor(mention)].filter(Boolean).join('\n\n\n') || undefined;
    const extra = entry.extra || {};
    const background = extra.backgroundArgb || DEFAULT_BACKGROUND;
    const post = (content, options) => postStatus(sock, content, jids, options, track);

    if (entry.type === 'text') {
        return post({ text: caption }, {
            backgroundColor: background, textArgb: extra.textArgb, ...(extra.font ? { font: extra.font } : {})
        });
    }
    let media = bytes; // une publication à moi : le fichier est déjà là
    if (!media) {
        const file = statusStore.file(name);
        if (!fs.existsSync(file)) await statusStore.ensureMedia(name, entry); // retéléchargé si besoin
        if (!fs.existsSync(file)) throw new Error('le média n\'avait pas pu être téléchargé');
        media = { url: file };
    }
    // durée et dimensions d'origine ; Baileys les calcule si elles manquent
    const { seconds, width, height } = extra;
    const known = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value));
    const mimetype = extra.mimetype;
    if (entry.type === 'image') return post({ image: media, caption, ...known({ mimetype, width, height }) });
    if (entry.type === 'video') {
        return post({
            video: media, caption, mimetype: mimetype || 'video/mp4', gifPlayback: !!extra.gif, ...known({ seconds, width, height })
        });
    }
    return post({ audio: media, ptt: true, mimetype: mimetype || 'audio/ogg; codecs=opus', ...known({ seconds }) },
        { backgroundColor: background });
}

// deux commandes d'un même compte ne publient pas en même temps
// recipients : les destinataires, recalculés avant chaque publication
function publishAll(sock, statuses, recipients = () => audience(sock)) {
    const state = memory();
    const job = state.queue.then(async () => {
        await appSync.ensure(sock); // une seule synchronisation silencieuse s'il manque quelque chose
        let published = 0;
        let author = null;
        let credited = 0;
        let creditName = null;
        let last = null; // les destinataires du dernier statut publié
        const failures = [];
        let stopped = false;
        for (const [position, status] of statuses.entries()) {
            if (position) await pause(PAUSE_MS);
            const started = Date.now();
            const seconds = () => Math.round((Date.now() - started) / 1000);
            let list = null;
            try {
                const own = status.test || status.mine; // rien à relire, personne à mentionner
                const current = own ? status.entry : statusStore.get(status.name); // supprimé ou expiré entre-temps ?
                if (!current || current.revoked) throw new Error('supprimé ou expiré entre-temps');
                list = await recipients(); // réglage relu avant chaque publication
                console.log(`[repost] envoi vers ${list.count} contact(s) + moi, en ${ownLid(sock) ? '@lid' : 'numéros'}` +
                    ` (sans compte trouvé : ${list.unreachable}, écartés : ${list.skipped})...`);
                const name = own ? null : await authorName(sock, status.entry);
                // clé et destinataires sur disque dès l'envoi, pour « .repost annuler »
                const record = { at: Date.now(), name, keys: [], jids: list.jids, ...(status.limited && { limited: true }) };
                const remember = () => saveHistory([...loadHistory().filter((e) => e.at !== record.at),
                    ...(record.keys.length ? [record] : [])]);
                // réglage de l'auteur, relu à chaque fois ; un vocal n'a pas de légende
                const mention = own || ['audio', 'voice'].includes(status.entry.type) ? null
                    : credit.creditFor(await identitiesOf(sock, status.entry.senderIds), status.entry.pushName);
                await publish(sock, status, list.jids, {
                    sending: (key) => { status.track?.sending(key); record.keys.push(key); remember(); },
                    refused: (key) => { record.keys = record.keys.filter((k) => k.id !== key.id); remember(); status.track?.refused(key); }
                }, mention);
                console.log(`[repost] confirmé par WhatsApp en ${seconds()} s`);
                published++;
                last = list;
                if (mention) { credited++; creditName = mention; }
                author = name === 'un contact' ? null : name;
            } catch (error) {
                if (error instanceof Refusal && !published) throw error;
                console.error(`Publication .repost échouée après ${seconds()} s` +
                    `${list ? `, vers ${list.count} contact(s)` : ''} :`, error.message);
                // Pas de nouvel essai automatique, pour ne jamais publier deux fois
                stopped = error.stop || live.isCut(error);
                const left = statuses.length - position - 1;
                const reason = live.isCut(error)
                    ? 'connexion à WhatsApp coupée pendant l\'envoi. Vérifie tes statuts avant de réessayer'
                    : error.message;
                failures.push(reason + (stopped && left ? ` (${left} autre(s) non tenté(s))` : ''));
                if (stopped) break;
            }
        }
        const lines = [];
        const mentioned = credited && `avec la mention de ${creditName}`;
        if (published && statuses[0].said) lines.push(`✅ ${statuses[0].said(last)}${mentioned ? `, ${mentioned}` : ''}`);
        else if (published && statuses[0].mine) lines.push(`✅ Statut publié${statuses[0].note && `,${statuses[0].note}`}`);
        else if (published === 1) lines.push(mentioned ? `✅ Republié, ${mentioned}` : `✅ Statut${of(author)} republié`);
        else if (published && credited === published) lines.push(`✅ ${published} statuts republiés, ${mentioned}`);
        else if (published) lines.push(`✅ ${published} statuts${of(author)} republiés${mentioned ? `, dont ${credited} ${mentioned}` : ''}`);
        if (failures.length) lines.push(`❌ ${stopped ? 'Publication interrompue' : `${failures.length} non publié(s)`} : ${[...new Set(failures)].join(' ; ')}`);
        return lines.join('\n');
    });
    state.queue = job.catch(() => { });
    return job;
}

// Une publication à moi (commands/signature.js, commands/publier.js) : même file et même suppression qu'un repost.
// said(destinataires) : la réponse, à la place de « Statut publié ». track : prévenu avant l'envoi (sending), et d'un refus (refused).
// limited : pas pour tout le monde.
const publishOwn = (sock, entry, bytes, note = '') => publishAll(sock, [{ mine: true, entry, bytes, note }]);

const ofAuthor = ({ name }) => of(name === 'un contact' ? null : name);

// Supprime un repost chez tous ceux qui l'ont reçu. Renvoie l'erreur, ou null si tout est confirmé.
async function removeRepost(sock, entry) {
    const left = [];
    let failure = null;
    for (const key of entry.keys) {
        try {
            await revokeStatus(sock, key, entry.jids);
        } catch (error) {
            console.error('Suppression .repost échouée :', error.message);
            failure = error;
            left.push(key);
        }
    }
    saveHistory(loadHistory().flatMap((e) => (e.at !== entry.at ? [e] : left.length ? [{ ...e, keys: left }] : [])));
    return failure;
}

// Supprime les derniers reposts (un par défaut), éventuellement d'un seul auteur
function cancel(sock, { count = 1, match = () => true } = {}) {
    const state = memory();
    const job = state.queue.then(async () => { // après la publication en cours, s'il y en a une
        const chosen = loadHistory().filter(match).slice(-count).reverse();
        if (!chosen.length) return '❌ Aucun statut publié par le bot à supprimer (moins de 24 h).';
        let done = 0;
        for (const entry of chosen) {
            const error = await removeRepost(sock, entry);
            if (error) {
                return (done ? `🗑️ ${done} supprimé(s), puis ` : '') +
                    `❌ Suppression non confirmée : ${error.message}. Réessaie, ou supprime-le depuis ton téléphone.`;
            }
            done++;
        }
        if (done === 1) return `🗑️ Statut${ofAuthor(chosen[0])} supprimé`;
        return `🗑️ ${done} statuts supprimés`;
    });
    state.queue = job.catch(() => { });
    return job;
}

// ---------------------------------------------------------------------------
// Repost supprimé sur mon téléphone : le bot le supprime chez tout le monde
// ---------------------------------------------------------------------------

const MAX_TRIES = 3;

// Appelé par lib/connection.js pour chaque message et chaque suppression, en direct ou hors ligne.
// WhatsApp peut envoyer l'un ou l'autre signal, ou les deux : le premier déclenche la suppression.
function handlePhoneDeletion(sock, event, data) {
    if (event === 'messages.delete') {
        for (const key of data.keys || []) if (key.fromMe) deletedOnPhone(sock, key.id, 'messages.delete');
        return;
    }
    for (const message of data.messages || []) {
        const protocol = message?.key?.fromMe && unwrap(message.message).content?.protocolMessage;
        // type 0 : REVOKE. Celle que le bot vient d'envoyer ne se redéclenche pas elle-même.
        if (protocol?.type === 0 && protocol.key?.id && !isOwnRevoke(message.key.id)) deletedOnPhone(sock, protocol.key.id, 'REVOKE');
    }
}

function deletedOnPhone(sock, id, signal) {
    const history = loadHistory();
    const entry = history.find((e) => e.keys.some((key) => key.id === id));
    if (!entry) return; // pas un repost du bot, ou déjà supprimé partout
    console.log(`[repost] supprimé sur le téléphone, signal reçu : ${signal}`);
    if (entry.deleteAsked) return; // second signal pour le même statut
    // noté sur disque : si le bot n'est pas encore connecté, ou s'arrête, ce sera fait à la connexion
    entry.deleteAsked = true;
    saveHistory(history);
    if (live.socket() === sock) finishDeletions(sock);
}

// Appelé aussi à chaque connexion
function finishDeletions(sock) {
    if (!loadHistory().some((e) => e.deleteAsked)) return;
    const state = memory();
    state.queue = state.queue.then(async () => {
        for (const entry of loadHistory().filter((e) => e.deleteAsked)) {
            const error = await removeRepost(sock, entry);
            if (!error) {
                await answer(sock, `🗑️ Statut${ofAuthor(entry)} supprimé chez tout le monde`);
                continue;
            }
            if (live.isCut(error)) return; // repris à la prochaine connexion
            const tries = (entry.tries || 0) + 1;
            const again = tries < MAX_TRIES;
            saveHistory(loadHistory().map((e) => (e.at === entry.at ? { ...e, tries, deleteAsked: again } : e)));
            await answer(sock, `❌ Statut${ofAuthor(entry)} supprimé sur ton téléphone, mais pas encore chez tes contacts : ${error.message}. ` +
                (again ? 'Je réessaierai à la prochaine connexion.' : 'Essaie .repost annuler.'));
        }
    }).catch((error) => console.error('Suppression depuis le téléphone échouée :', error.message));
}

// « .repost test <numéro> [<contact> ...] » et « .repost taille <N> » : essais à petite échelle
async function probe(sock, message, digits, rest, size) {
    const sample = () => [{
        test: true,
        entry: { type: 'text', text: `Test MawuLabs ${new Date().toLocaleTimeString('fr-FR')}`, extra: {} }
    }];
    let statuses = sample();
    if (rest) {
        let { target, selector } = splitArgs(rest.trim());
        const found = await resolveTarget(sock, message, target, '', { command: '.repost', peopleOnly: true });
        if (found.error) return found.choices ? '❌ Plusieurs contacts correspondent : précise le nom.' : found.error;
        statuses = select(await statusesOf(sock, found.ids), selector || { kind: 'last', n: 1 });
        if (!statuses.length) return `❌ Aucun statut actif enregistré pour ${found.label}.`;
    }
    const reply = await publishAll(sock, statuses,
        digits ? () => testAudience(sock, digits) : () => sizedAudience(sock, size));
    return `${reply}\n🔎 Vérifie qu'il apparaît dans tes statuts${digits ? ' et sur le téléphone de test' : ''}.`;
}

// ---------------------------------------------------------------------------
// Commande
// ---------------------------------------------------------------------------

async function repostFrom(sock, target, selector) {
    const list = await statusesOf(sock, target.ids);
    if (!list.length) return `❌ Aucun statut actif enregistré pour ${target.label}.`;
    const chosen = select(list, selector);
    if (!chosen.length) return `❌ Il n'y a que ${list.length} statut(s) actif(s) pour ${target.label}.`;
    const reply = await publishAll(sock, chosen);
    return selector.kind === 'last' && selector.n > list.length
        ? `${reply}\nℹ️ Seulement ${list.length} statut(s) actif(s) disponible(s).`
        : reply;
}

// Le statut de quelqu'un, auquel mon message répond : { status }, { error }, ou {} si je réponds à autre chose
function quotedStatus(message) {
    const context = message.message?.extendedTextMessage?.contextInfo;
    const id = context?.stanzaId;
    const status = id && statusStore.all().find((s) => s.name === statusStore.nameOf(id) || s.entry.copies?.includes(id));
    if (status && !status.entry.revoked) return REPOSTABLE.includes(status.entry.type) ? { status } : { error: '❌ Ce type de statut ne peut pas être republié.' };
    if (status || context?.remoteJid === 'status@broadcast') return { error: '❌ Je n\'ai pas ce statut : plus de 24 h, supprimé par son auteur, ou non enregistré par le bot.' };
    return {};
}

async function run(sock, message, command) {
    const state = memory();
    state.choice = null; // une nouvelle commande annule la liste précédente

    if (command.args === '') {
        const { status, error } = quotedStatus(message);
        return status ? publishAll(sock, [status]) : error || HELP;
    }

    if (/^(confidentialit[eé]|priv[eé]|privacy)$/i.test(command.args)) return describePrivacy(sock);
    if (/^annuler?$/i.test(command.args)) return cancel(sock);
    if (/^sync$/i.test(command.args)) return sync(sock);
    const test = command.args.match(/^test\s+\+?(\d{8,15})(?:\s+([\s\S]+))?$/i);
    if (test) return probe(sock, message, test[1], test[2]);
    const size = command.args.match(/^taille\s+(\d{1,5})$/i);
    if (size && Number(size[1])) return probe(sock, message, null, null, Number(size[1]));
    let { target, selector } = splitArgs(command.args);
    if (!target) return HELP;
    selector ||= { kind: 'last', n: 1 };

    const found = await resolveTarget(sock, message, target, '', { command: '.repost', peopleOnly: true });
    if (found.choices) {
        state.choice = { targets: found.choices, selector, at: Date.now() };
        const lines = found.choices.map((t, i) => `${i + 1}. ${t.label}`);
        const more = found.total > found.choices.length ? `\n… et ${found.total - found.choices.length} autres : précise le nom.` : '';
        return `Plusieurs contacts pour « ${target} » :\n${lines.join('\n')}${more}\n\nRéponds juste avec le numéro (5 minutes).`;
    }
    if (found.error) return found.error;
    return repostFrom(sock, found, selector);
}

// Réponse dans le self-chat ; si la connexion est tombée, elle part après la reconnexion
async function answer(sock, text) {
    const owner = getOwnerJid(sock);
    try {
        await sock.sendMessage(owner, { text });
    } catch (error) {
        try {
            const next = live.isCut(error) && await live.replacement(sock);
            if (!next) throw error;
            await next.sendMessage(owner, { text });
        } catch (failure) {
            console.error('Réponse .repost non envoyée :', failure.message);
        }
    }
}

const inSelfChat = (sock, message) => [message.key.remoteJid, message.key.remoteJidAlt].map(bare)
    .some((jid) => jid && (jid === getOwnerJid(sock) || jid === ownLid(sock)));

// Un « 1 » seul répond à la liste : seulement de moi, dans ma discussion avec moi-même, pendant 5 minutes
function pickChoice(sock, message, text) {
    const state = memory();
    const { choice } = state;
    if (!choice || !/^\d{1,2}$/.test(text) || !inSelfChat(sock, message)) return null;
    if (Date.now() - choice.at >= CHOICE_MS) {
        state.choice = null;
        return null;
    }
    const target = choice.targets[Number(text) - 1];
    if (!target) return async () => '❌ Ce numéro n\'est pas dans la liste.';
    state.choice = null; // un second « 1 » ne publie pas deux fois
    return () => repostFrom(sock, target, choice.selector);
}

// Renvoie true si le message était pour .repost et envoyé par moi.
// Ne lève jamais d'erreur : sinon le bot répondrait dans la discussion, donc à l'auteur.
async function handleRepostCommand(sock, message) {
    if (!message.key.fromMe) return false;
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    const command = parseCommand(text);
    const task = command ? () => run(sock, message, command) : pickChoice(sock, message, text);
    if (!task) return false;

    await respond(sock, task);
    return true;
}

// Lance une tâche de republication et envoie son résultat, ou la raison du refus, dans le self-chat
async function respond(sock, task) {
    let reply;
    try {
        reply = await task();
    } catch (error) {
        if (!(error instanceof Refusal)) console.error('Commande .repost échouée :', error);
        reply = `❌ Rien publié : ${error instanceof Refusal ? error.message : 'erreur, regarde le terminal du bot.'}`;
    }
    await answer(sock, reply);
}

module.exports = {
    handleRepostCommand,
    // pour commands/langage.js
    respond,
    publishOwn, // pour commands/signature.js
    // pour commands/publier.js
    publishAll, audience, quotedStatus, isPublished, originOf, Refusal, ensure: (sock) => appSync.ensure(sock),
    repostFrom,
    repostQuoted: (sock, message) => run(sock, message, { args: '' }),
    cancel,
    // pour lib/connection.js
    handlePhoneDeletion,
    finishDeletions,
    select,
    clearChoice: () => { memory().choice = null; },
    hasChoice: () => { const { choice } = memory(); return !!choice && Date.now() - choice.at < CHOICE_MS; },
    _internal: { parseCommand, splitArgs }
};

module.exports.intercept = handleRepostCommand;

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "statuts",
        "names": [
            "repost"
        ],
        "phrases": ["republie ce statut", "republie le dernier statut de Godwin", "republie les 2 derniers statuts de Godwin", "supprime le dernier repost"],
        "text": "Republie sur ton statut un statut enregistré par le bot (moins de 24 h).",
        "example": ".repost Godwin 2 derniers",
        "options": [
            "En réponse à un statut : .repost",
            ".repost <contact> : son dernier statut",
            "dernier | 2 derniers | premier | 4 | tous",
            "Plusieurs contacts : réponds juste avec le numéro",
            ".repost annuler : supprimer le dernier republié",
            "Supprimé sur ton téléphone : il disparaît aussi chez tout le monde",
            ".repost confidentialite : voir qui recevra"
        ],
        "tip": "Un statut de groupe republié devient visible par tes contacts, pas seulement par le groupe.",
        "who": "owner"
    }
];
