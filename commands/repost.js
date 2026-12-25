// .repost : republie sur MON statut un statut déjà enregistré par le bot (24 h).
// Règle principale : sans certitude sur la confidentialité de mes statuts, on ne publie rien.
// Aucun message n'est envoyé à l'auteur ; toutes les réponses vont dans le self-chat.
const account = require('../lib/account');
const fs = require('fs');
const path = require('path');
const { ALL_WA_PATCH_NAMES } = require('@whiskeysockets/baileys');
const nameSearch = require('../lib/nameSearch');
const live = require('../lib/live');
const { getOwnerJid, identitiesOf, resolveTarget, isPhoneJid, digitsOf } = require('./viewonce');
const { statusStore } = require('./antidelete');

const privacyPath = () => account.dataPath('status-privacy.json');
// Par compte : file de publication et choix en attente
const memory = account.local(() => ({ queue: Promise.resolve(), pendingSelector: null }));
const PAUSE_MS = Number(process.env.REPOST_PAUSE_MS ?? 3000);
const DEFAULT_BACKGROUND = '#1F2C34';
const CHOICE_MS = 5 * 60 * 1000;
const REPOSTABLE = ['text', 'image', 'video', 'audio', 'voice'];

// proto.SyncActionValue.StatusPrivacyAction.StatusDistributionMode
const ALLOW_LIST = 0;
const DENY_LIST = 1;
const CONTACTS = 2;

const HELP = [
    '🔁 *.repost* (publie sur ton statut)',
    'En réponse à un statut : .repost',
    '.repost <contact> : son dernier statut',
    '.repost <contact> 2 derniers  |  premier  |  4  |  tous',
    '.bot reposte moi les deux derniers de <contact>',
    '.repost confidentialite : voir qui recevra',
    '.repost sync : recharger contacts et confidentialité',
    'Le 1 est le plus ancien statut encore actif.'
].join('\n');

const NO_PRIVACY = 'je n\'ai pas le réglage de confidentialité de tes statuts. Envoie .repost sync. Si ça ne suffit pas, ' +
    'change le réglage sur ton téléphone (Statut > Confidentialité), remets-le comme tu veux, puis réessaie.';

class Refusal extends Error { }
const refuse = (reason) => { throw new Refusal(reason); };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Confidentialité des statuts (événement settings.update de Baileys)
// ---------------------------------------------------------------------------

function handleSettingsUpdate(sock, update) {
    if (update?.setting !== 'statusPrivacy') return;
    const own = digitsOf(getOwnerJid(sock));
    const mode = typeof update.value?.mode === 'number' ? update.value.mode : null;
    try {
        fs.mkdirSync(account.current().dataDir, { recursive: true });
        fs.writeFileSync(privacyPath(), JSON.stringify({ account: own, mode, userJid: [...(update.value?.userJid || [])] }));
    } catch (error) {
        console.error('Confidentialité des statuts non enregistrée :', error.message);
        fs.rmSync(privacyPath(), { force: true }); // surtout ne pas garder un ancien réglage
    }
}

function loadPrivacy(sock) {
    try {
        const data = JSON.parse(fs.readFileSync(privacyPath(), 'utf8'));
        const sameAccount = data.account && data.account === digitsOf(getOwnerJid(sock));
        return sameAccount && Array.isArray(data.userJid) ? data : null;
    } catch (_) {
        return null;
    }
}

const bare = (jid) => {
    const [user, server] = String(jid || '').split('@');
    return user && server ? `${user.split(':')[0]}@${server}` : null;
};
const isLid = (jid) => jid.endsWith('@lid');

// Calcule statusJidList. En cas de doute sur une personne exclue, on écarte.
async function audience(sock) {
    const privacy = loadPrivacy(sock);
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

    const book = nameSearch.getContacts().map((c) => c.ids);
    const candidates = privacy.mode === ALLOW_LIST ? privacy.userJid.map((jid) => [jid]) : book;
    if (!candidates.length) {
        refuse(privacy.mode === ALLOW_LIST ? 'ta liste « Partager uniquement avec » est vide.'
            : 'je ne connais aucun de tes contacts. Envoie .repost sync.');
    }
    const excluded = [...(privacy.mode === DENY_LIST ? privacy.userJid : []), ...blocked].map((jid) => [jid]);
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
    const everyone = [...book, ...candidates, ...excluded, owner];
    everyone.forEach(join);
    const all = [...new Set(everyone.flat().map(bare).filter(Boolean))];
    const mapping = sock.signalRepository?.lidMapping;
    for (const [method, list] of [['getLIDsForPNs', all.filter(isPhoneJid)], ['getPNsForLIDs', all.filter(isLid)]]) {
        try {
            for (const pair of (list.length && await mapping?.[method](list)) || []) join([pair.pn, pair.lid]);
        } catch (error) {
            console.error('Correspondances numéro / @lid indisponibles :', error.message);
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

    const jids = [];
    let skipped = 0;
    for (const root of candidateRoots) {
        if (excludedRoots.has(root) || root === ownerRoot) continue;
        if ((needLid && !has(root, isLid)) || (needPhone && !has(root, isPhoneJid))) { skipped++; continue; }
        jids.push(members.get(root).find(isPhoneJid) || members.get(root)[0]);
    }
    if (!jids.length) refuse('aucun destinataire autorisé par ton réglage de confidentialité.');
    return { jids: [...jids, getOwnerJid(sock)], count: jids.length, skipped };
}

async function describePrivacy(sock) {
    const privacy = loadPrivacy(sock);
    if (!privacy) return `⚠️ ${NO_PRIVACY[0].toUpperCase()}${NO_PRIVACY.slice(1)}`;
    const modes = {
        [CONTACTS]: 'Mes contacts',
        [DENY_LIST]: `Mes contacts sauf… (${privacy.userJid.length} exclus)`,
        [ALLOW_LIST]: `Partager uniquement avec… (${privacy.userJid.length})`
    };
    const { count } = await audience(sock);
    return `🔒 Réglage de tes statuts : *${modes[privacy.mode] || 'non géré'}*\n.repost enverrait à ${count} contact(s).`;
}

async function sync(sock) {
    // On repart de zéro : les contacts supprimés du téléphone sortent aussi du carnet
    await sock.authState.keys.set({ 'app-state-sync-version': Object.fromEntries(ALL_WA_PATCH_NAMES.map((n) => [n, null])) });
    const book = nameSearch.getContacts();
    const before = book.splice(0);
    try {
        await sock.resyncAppState([...ALL_WA_PATCH_NAMES], true);
        await pause(2000);
    } finally {
        if (!book.length) book.push(...before);
    }
    const privacy = loadPrivacy(sock) ? 'réglage de confidentialité connu' : 'réglage de confidentialité toujours inconnu';
    return `🔄 ${book.length} contacts connus, ${privacy}.`;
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

const PHRASE = /^\.\s*bot\s+reposte(?:[\s-]*moi)?\s+(.+?)\s+(?:de\s+|d\s*['’]\s*)(.+?)[\s.!]*$/i;
const COMMAND = /^\.\s*repost(?:\s+([\s\S]*))?$/i;

function parseCommand(text) {
    const phrase = text.match(PHRASE);
    if (phrase) {
        const words = phrase[1].split(/\s+/).filter((w) => !/^(le|la|les|statuts?|actuels?)$/i.test(w)).join(' ');
        return { target: phrase[2].trim(), selector: parseSelector(words), invalid: !parseSelector(words) };
    }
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
    return list[n - 1] ? [list[n - 1]] : [];
}

// ---------------------------------------------------------------------------
// Publication
// ---------------------------------------------------------------------------

// Nom enregistré, sinon pseudo de l'auteur. Jamais son numéro.
async function authorName(sock, entry) {
    const ids = await identitiesOf(sock, entry.senderIds);
    const saved = nameSearch.getContacts().find((c) => c.ids.some((id) => ids.includes(id)));
    return saved?.name || entry.pushName || 'un contact';
}

async function publish(sock, { name, entry }, jids) {
    const credit = `repris chez ${await authorName(sock, entry)}`;
    const caption = [entry.text, credit].filter(Boolean).join('\n\n');
    const extra = entry.extra || {};
    const background = extra.backgroundArgb || DEFAULT_BACKGROUND;
    const post = (content, options = {}) => sock.sendMessage('status@broadcast', content, { statusJidList: jids, ...options });

    if (entry.type === 'text') {
        return post({ text: caption }, { backgroundColor: background, ...(extra.font ? { font: extra.font } : {}) });
    }
    const file = statusStore.file(name);
    if (!fs.existsSync(file)) throw new Error('le média n\'avait pas pu être téléchargé');
    const media = { url: file };
    if (entry.type === 'image') return post({ image: media, caption });
    if (entry.type === 'video') {
        return post({ video: media, caption, mimetype: extra.mimetype || 'video/mp4', gifPlayback: !!extra.gif });
    }
    // Un statut audio n'a pas de légende : la mention part dans un statut texte juste après
    await post({ audio: media, ptt: true, mimetype: extra.mimetype || 'audio/ogg; codecs=opus' }, { backgroundColor: background });
    await post({ text: `🎵 ${credit}` }, { backgroundColor: background });
}

// deux commandes d'un même compte ne publient pas en même temps
function publishAll(sock, statuses) {
    const state = memory();
    const job = state.queue.then(async () => {
        let published = 0;
        let count = 0;
        let skipped = 0;
        const failures = [];
        let cut = false;
        for (const [position, status] of statuses.entries()) {
            if (position) await pause(PAUSE_MS);
            const started = Date.now();
            let recipients = null;
            try {
                const current = statusStore.get(status.name); // supprimé ou expiré entre-temps ?
                if (!current || current.revoked) throw new Error('supprimé ou expiré entre-temps');
                const list = await audience(sock); // réglage relu avant chaque publication
                recipients = list.count;
                console.log(`[repost] publication vers ${recipients} contact(s)...`);
                await publish(sock, status, list.jids);
                console.log(`[repost] publié en ${Math.round((Date.now() - started) / 1000)} s`);
                published++;
                ({ count, skipped } = list);
            } catch (error) {
                if (error instanceof Refusal && !published) throw error;
                console.error(`Publication .repost échouée après ${Math.round((Date.now() - started) / 1000)} s` +
                    `${recipients ? `, vers ${recipients} contact(s)` : ''} :`, error.message);
                if (live.isCut(error)) {
                    // la connexion est perdue : les statuts suivants échoueraient aussi.
                    // Pas de nouvel essai automatique, pour ne jamais publier deux fois.
                    cut = true;
                    const left = statuses.length - position - 1;
                    failures.push('connexion à WhatsApp coupée pendant l\'envoi. Vérifie tes statuts avant de réessayer' +
                        (left ? ` (${left} autre(s) non tenté(s))` : ''));
                    break;
                }
                failures.push(error.message);
            }
        }
        const lines = [];
        if (published) lines.push(`✅ ${published} statut(s) republié(s), pour ${count} contact(s).`);
        if (skipped) lines.push(`ℹ️ ${skipped} contact(s) écarté(s) par prudence (identifiant incomplet).`);
        if (failures.length) lines.push(`❌ ${cut ? 'Publication interrompue' : `${failures.length} non publié(s)`} : ${[...new Set(failures)].join(' ; ')}`);
        return lines.join('\n');
    });
    state.queue = job.catch(() => { });
    return job;
}

// ---------------------------------------------------------------------------
// Commande
// ---------------------------------------------------------------------------

async function run(sock, message, command) {
    const state = memory();
    const quotedId = message.message?.extendedTextMessage?.contextInfo?.stanzaId;

    if (command.args === '') {
        if (!quotedId) return HELP;
        const status = statusStore.all().find((s) => s.name === statusStore.nameOf(quotedId) || s.entry.copies?.includes(quotedId));
        if (!status || status.entry.revoked) {
            return '❌ Je n\'ai pas ce statut : plus de 24 h, supprimé par son auteur, ou non enregistré par le bot.';
        }
        if (!REPOSTABLE.includes(status.entry.type)) return '❌ Ce type de statut ne peut pas être republié.';
        return publishAll(sock, [status]);
    }

    let { target, selector } = command;
    if (command.invalid) return HELP;
    if (command.args !== undefined) {
        if (/^(confidentialit[eé]|priv[eé]|privacy)$/i.test(command.args)) return describePrivacy(sock);
        if (/^sync$/i.test(command.args)) return sync(sock);
        ({ target, selector } = splitArgs(command.args));

        // ".repost 2" après une liste de plusieurs contacts
        // sélection demandée quand plusieurs contacts correspondent
        const waiting = state.pendingSelector && Date.now() - state.pendingSelector.at < CHOICE_MS;
        if (!target && selector?.kind === 'index' && waiting) [target, selector] = [String(selector.n), state.pendingSelector.selector];
        else if (waiting && /^\d{1,2}$/.test(target)) selector ||= state.pendingSelector.selector;
    }
    if (!target) return HELP;
    selector ||= { kind: 'last', n: 1 };

    const found = await resolveTarget(sock, message, target, '', { command: '.repost', peopleOnly: true });
    if (found.error) {
        state.pendingSelector = { selector, at: Date.now() };
        return found.error;
    }
    state.pendingSelector = null;

    const list = await statusesOf(sock, found.ids);
    if (!list.length) return `❌ Aucun statut actif enregistré pour ${found.label}.`;
    const chosen = select(list, selector);
    if (!chosen.length) return `❌ Il n'y a que ${list.length} statut(s) actif(s) pour ${found.label}.`;

    const reply = await publishAll(sock, chosen);
    return selector.kind === 'last' && selector.n > list.length
        ? `${reply}\nℹ️ Seulement ${list.length} statut(s) actif(s) disponible(s).`
        : reply;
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

// Renvoie true si le message était une commande .repost envoyée par moi.
// Ne lève jamais d'erreur : sinon le bot répondrait dans la discussion, donc à l'auteur.
async function handleRepostCommand(sock, message) {
    if (!message.key.fromMe) return false;
    const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
    const command = parseCommand(text);
    if (!command) return false;

    let reply;
    try {
        reply = await run(sock, message, command);
    } catch (error) {
        if (!(error instanceof Refusal)) console.error('Commande .repost échouée :', error);
        reply = `❌ Rien publié : ${error instanceof Refusal ? error.message : 'erreur, regarde le terminal du bot.'}`;
    }
    await answer(sock, reply);
    return true;
}

module.exports = { handleRepostCommand, handleSettingsUpdate, _internal: { parseCommand, splitArgs } };

module.exports.intercept = handleRepostCommand;

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "statuts",
        "names": [
            "repost"
        ],
        "text": "Republie sur ton statut un statut enregistré par le bot (moins de 24 h).",
        "example": ".repost Godwin 2 derniers",
        "options": [
            "En réponse à un statut : .repost",
            ".repost <contact> : son dernier statut",
            "dernier | 2 derniers | premier | 4 | tous",
            ".repost confidentialite : voir qui recevra",
            ".repost sync : recharger contacts et confidentialité"
        ],
        "tip": "Un statut de groupe republié devient visible par tes contacts, pas seulement par le groupe.",
        "who": "owner"
    }
];
