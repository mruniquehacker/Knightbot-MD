const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const { normalizeJid, identitiesOf } = require('../lib/identity');
const fs = require('fs');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { unwrap } = require('../lib/messageContent');
const nameSearch = require('../lib/nameSearch');
const appSync = require('../lib/appSync');
const store = require('../lib/messageStore');
const live = require('../lib/live');

// ---------------------------------------------------------------------------
// Envoi automatique des vues uniques
// Chaque vue unique reçue (photo, vidéo, vocal) est renvoyée dans la discussion
// du bot avec lui-même, accompagnée d'un message indiquant :
//   - le contact (nom + numéro)
//   - le groupe (si le message vient d'un groupe)
//   - la date et l'heure (GMT+0)
// ---------------------------------------------------------------------------

// Mémoire de chaque compte : deux comptes d'un même groupe reçoivent les mêmes identifiants
const memory = account.local(() => ({
    unavailableNoticeSent: new Set(),
    inFlightIds: new Set(),
    groupNameCache: new Map(),
    resendRequested: new Set(), // vues uniques pour lesquelles on a demandé un renvoi au téléphone
    recoveredIds: new Set(),    // vues uniques dont le média a bien été reçu
    pendingChoices: new Map()   // par commande : liste proposée quand un nom correspond à plusieurs cibles
}));
const GROUP_CACHE_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;               // envois d'une même vue unique, au fil des connexions
const RESEND_WAIT_MS = 15000;      // attente de la réponse du téléphone avant d'avertir

const TYPE_LABELS = { image: 'photo', video: 'vidéo', audio: 'vocal', sticker: 'sticker' };

const configPath = () => account.dataPath('viewonce.json');

// Ajoute à un Set en limitant sa taille (les plus anciens sont oubliés)
function remember(set, value, max = 500) {
    if (!value) return;
    set.add(value);
    if (set.size > max) set.delete(set.values().next().value);
}

function getOwnerJid(sock) {
    const accountId = String(sock.user?.id || '').split(':')[0].split('@')[0];
    return accountId ? `${accountId}@s.whatsapp.net` : null;
}

async function notifyOwnerOnce(sock, messageId, text) {
    const { unavailableNoticeSent } = memory();
    if (!messageId || unavailableNoticeSent.has(messageId)) return;
    const ownerJid = getOwnerJid(sock);
    if (!ownerJid) return console.error('Impossible de prévenir le propriétaire : JID du bot introuvable.');

    unavailableNoticeSent.add(messageId);
    if (unavailableNoticeSent.size > 300) {
        unavailableNoticeSent.delete(unavailableNoticeSent.values().next().value);
    }
    await sock.sendMessage(ownerJid, { text });
}

// --- Outils ----------------------------------------------------------------

function toNumber(value) {
    if (value && typeof value.toNumber === 'function') return value.toNumber(); // objet Long
    return Number(value) || 0;
}

// 21/12/2026 à 08:27:15 (GMT+0)
function formatGmt(timestampSeconds) {
    const seconds = toNumber(timestampSeconds) || Math.floor(Date.now() / 1000);
    const d = new Date(seconds * 1000);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} à ` +
        `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} (GMT+0)`;
}

function digitsOf(jid) {
    return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

function isPhoneJid(jid) {
    return typeof jid === 'string' && jid.endsWith('@s.whatsapp.net');
}

function isLidJid(jid) {
    return typeof jid === 'string' && jid.endsWith('@lid');
}

// Avec Baileys 7, l'expéditeur peut être un identifiant masqué (@lid) qui n'est
// PAS un numéro de téléphone. On cherche le vrai numéro, sinon on renvoie null.
async function resolvePhone(sock, key, isGroup) {
    const candidates = isGroup
        ? [key.participant, key.participantAlt]
        : [key.remoteJid, key.remoteJidAlt];

    for (const jid of candidates) {
        if (isPhoneJid(jid)) return `+${digitsOf(jid)}`;
    }

    const lid = candidates.find(isLidJid);
    if (lid) {
        try {
            const pn = await sock.signalRepository?.lidMapping?.getPNForLID(lid);
            if (pn) return `+${digitsOf(pn)}`;
        } catch (_) { /* on affichera "numéro masqué" */ }
    }
    return null;
}

async function getGroupName(sock, groupJid) {
    const { groupNameCache } = memory();
    const cached = groupNameCache.get(groupJid);
    if (cached && Date.now() - cached.at < GROUP_CACHE_MS) return cached.name;
    try {
        const metadata = await sock.groupMetadata(groupJid);
        const name = metadata?.subject || 'Groupe sans nom';
        groupNameCache.set(groupJid, { name, at: Date.now() });
        return name;
    } catch (_) {
        return cached?.name || 'Groupe inconnu';
    }
}

// Lignes "Contact / Groupe / Date" communes à la légende et aux avis d'erreur
async function describeOrigin(sock, message) {
    const key = message.key || {};
    const chatJid = key.remoteJid || '';
    const isGroup = chatJid.endsWith('@g.us');

    const phone = await resolvePhone(sock, key, isGroup);
    const name = (message.pushName || '').trim();
    const phoneText = phone || 'numéro masqué par WhatsApp';
    const contact = name ? `${name} (${phoneText})` : phoneText;

    const lines = [`👤 *Contact :* ${contact}`];
    if (isGroup) lines.push(`👥 *Groupe :* ${await getGroupName(sock, chatJid)}`);
    else lines.push('💬 *Discussion privée*');
    lines.push(`🕒 *Date :* ${formatGmt(message.messageTimestamp)}`);
    return lines.join('\n');
}

// Retrouve la photo / vidéo / vocal / sticker en vue unique, qu'il soit emballé dans
// un viewOnceMessage* (ancien format) ou marqué viewOnce: true (format récent).
// Tous les emballages sont traversés (lib/messageContent.js).
function extractViewOnceMedia(rawMessage) {
    const { content, wrappers } = unwrap(rawMessage);
    if (!content) return null;
    const viaWrapper = wrappers.some((wrapper) => wrapper.startsWith('viewOnceMessage'));

    const sticker = content.stickerMessage;
    if (sticker && (viaWrapper || sticker.audioMessage?.viewOnce)) return { type: 'sticker', message: sticker };
    for (const [type, prop] of [['image', 'imageMessage'], ['video', 'videoMessage'], ['audio', 'audioMessage'],
        ['image', 'instantImageMessage'], ['video', 'instantVideoMessage']]) {
        const msg = content[prop];
        if (msg && (viaWrapper || msg.viewOnce)) return { type, message: msg };
    }
    return null;
}

async function downloadBuffer(media, type) {
    const stream = await downloadContentFromMessage(media, type);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
}

// Sticker (déjà téléchargé), puis son dans un second message s'il en a un
async function sendSticker(sock, jid, sticker, buffer, options) {
    await sock.sendMessage(jid, { sticker: buffer }, options);
    const sound = sticker.audioMessage;
    if (!sound) return;
    let audio;
    try {
        audio = await downloadBuffer(sound, 'audio');
    } catch (error) {
        console.error('Son du sticker non récupéré :', error.message);
        return sock.sendMessage(jid, { text: '⚠️ Son du sticker non récupéré' }, options);
    }
    await sock.sendMessage(jid, { audio, mimetype: sound.mimetype || 'audio/ogg; codecs=opus', ptt: !!sound.ptt }, options);
}

// --- Réglages (.vv on / off) -------------------------------------------------
// viewonce.json du compte : { enabled: true, rules: [{ scope, ids, on, label }] }
//   scope 'contact' = un numéro (coupé ou activé partout)
//   scope 'chat'    = une discussion ou un groupe (commande "ici")
// Priorité : règle du contact, puis règle de la discussion, puis réglage général.

function loadConfig() {
    try {
        const data = jsonFile.read(configPath(), {});
        return { enabled: data.enabled !== false, rules: Array.isArray(data.rules) ? data.rules : [] };
    } catch (error) {
        console.error('Réglages vue unique illisibles :', error.message);
        return { enabled: true, rules: [] };
    }
}

function saveConfig(config) {
    jsonFile.write(configPath(), config);
}

function findRule(config, scope, ids) {
    return config.rules.find((rule) => rule.scope === scope && rule.ids.some((id) => ids.includes(id)));
}

async function isAutoEnabled(sock, message) {
    const config = loadConfig();
    if (!config.rules.length) return config.enabled;

    const key = message.key;
    const isGroup = String(key.remoteJid || '').endsWith('@g.us');
    const sender = isGroup ? [key.participant, key.participantAlt] : [key.remoteJid, key.remoteJidAlt];
    const chat = isGroup ? [key.remoteJid] : [key.remoteJid, key.remoteJidAlt];

    const contactRule = findRule(config, 'contact', await identitiesOf(sock, sender));
    if (contactRule) return contactRule.on;
    const chatRule = findRule(config, 'chat', await identitiesOf(sock, chat));
    if (chatRule) return chatRule.on;
    return config.enabled;
}

const HELP_TEXT = [
    '⚙️ *Vues uniques : commandes*',
    '.vv on  /  .vv off : tout activer ou couper',
    '.vv off godwin : par nom de contact ou de groupe (même approximatif)',
    '.vv off 22890123456 : par numéro',
    '.vv off https://chat.whatsapp.com/... : par lien de groupe',
    '.vv off ici : la discussion ou le groupe actuel',
    '.vv reset <cible> : retirer l\'exception',
    '.vv liste : voir les réglages',
    '.vv seul, en réponse à une vue unique : la récupérer'
].join('\n');

function describeSettings(config) {
    const state = (on) => (on ? '✅ activé' : '❌ coupé');
    const lines = ['⚙️ *Vues uniques : réglages*', `Envoi automatique général : ${state(config.enabled)}`];
    if (!config.rules.length) lines.push('Aucune exception.');
    else {
        lines.push('', '*Exceptions :*');
        for (const rule of config.rules) lines.push(`• ${rule.label} : ${state(rule.on)}`);
    }
    return lines.join('\n');
}

const CHOICE_MS = 5 * 60 * 1000;

const contactPhone = (ids) => {
    const pn = ids.find(isPhoneJid);
    return pn ? `+${digitsOf(pn)}` : 'numéro masqué';
};

async function contactTarget(sock, entry) {
    const ids = await identitiesOf(sock, entry.ids);
    return { scope: 'contact', ids, label: `👤 ${entry.name} (${contactPhone(ids)})` };
}

function groupTarget(jid, subject) {
    return { scope: 'chat', ids: [jid], label: `👥 ${subject || 'Groupe sans nom'}` };
}

// Cherche un nom parmi les contacts enregistrés ET les groupes du compte
async function findByName(sock, query, peopleOnly = false) {
    // Carnet vide : synchronisation silencieuse, puis la recherche continue
    const empty = !nameSearch.getContacts().length;
    if (empty) await appSync.fullSync(sock);
    let found = await matchName(sock, query, peopleOnly);
    // Introuvable : peut-être un contact ajouté depuis peu. Un seul rafraîchissement.
    if (!found.targets.length && !empty && await appSync.upToDate(sock, ['critical_unblock_low'])) {
        found = await matchName(sock, query, peopleOnly);
    }
    return found;
}

async function matchName(sock, query, peopleOnly) {
    const items = nameSearch.getContacts().map((entry) => ({ name: entry.name, contact: entry }));
    let groupsFailed = false;
    try {
        const groups = peopleOnly ? {} : await sock.groupFetchAllParticipating();
        for (const group of Object.values(groups || {})) {
            items.push({ name: group.subject || '', group });
        }
    } catch (error) {
        groupsFailed = true;
        console.error('Liste des groupes indisponible :', error.message);
    }

    const targets = [];
    for (const item of nameSearch.search(query, items)) {
        if (item.contact) targets.push(await contactTarget(sock, item.contact));
        else {
            const target = groupTarget(item.group.id, item.group.subject);
            const count = item.group.participants?.length;
            targets.push(count ? { ...target, detail: ` (${count} membres)` } : target);
        }
    }
    return { targets, groupsFailed };
}

// Transforme ce que l'utilisateur a tapé en une cible, ou en un message d'explication
// command : nom affiché dans les réponses ; peopleOnly : les groupes sont refusés (what : ce qui se règle)
async function resolveTarget(sock, message, target, action, { command = '.vv', peopleOnly = false, what = 'Les statuts' } = {}) {
    if (['ici', 'here'].includes(target.toLowerCase())) {
        const chatJid = message.key.remoteJid;
        const isGroup = String(chatJid).endsWith('@g.us');
        const ids = await identitiesOf(sock, isGroup ? [chatJid] : [chatJid, message.key.remoteJidAlt]);
        const own = await identitiesOf(sock, [getOwnerJid(sock), sock.user?.lid]);
        if (ids.some((id) => own.includes(id))) {
            return { error: '"ici" ne sert à rien dans ta discussion avec toi-même. Donne un nom ou un numéro, ou tape la commande dans le groupe ou la discussion visée.' };
        }
        if (isGroup && peopleOnly) return { error: `${what} se règlent par contact, pas par groupe.` };
        if (isGroup) return groupTarget(chatJid, await getGroupName(sock, chatJid));
        if (chatJid === 'status@broadcast') return { error: 'Donne un nom ou un numéro.' };
        const pn = ids.find(isPhoneJid);
        return { scope: peopleOnly ? 'contact' : 'chat', ids, label: `💬 Discussion avec ${pn ? '+' + digitsOf(pn) : 'un contact (numéro masqué)'}` };
    }

    const link = target.match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9_-]{10,})/i);
    if (link && peopleOnly) return { error: `${what} se règlent par contact, pas par groupe.` };
    if (link) {
        try {
            const info = await sock.groupGetInviteInfo(link[1]);
            return groupTarget(info.id, info.subject);
        } catch (_) {
            return { error: 'Lien de groupe invalide ou expiré.' };
        }
    }

    // ".vv off 2" : choix dans la dernière liste proposée
    const { pendingChoices } = memory();
    const choices = pendingChoices.get(command);
    if (/^\d{1,2}$/.test(target) && choices && Date.now() - choices.at < CHOICE_MS) {
        return choices.targets[Number(target) - 1] || { error: 'Ce numéro n\'est pas dans la liste.' };
    }

    if (/^[\d\s+().-]+$/.test(target)) {
        const digits = target.replace(/\D/g, '');
        if (digits.length >= 10 && digits.length <= 15) {
            const ids = await identitiesOf(sock, [`${digits}@s.whatsapp.net`]);
            const saved = nameSearch.getContacts().find((c) => c.ids.some((id) => ids.includes(id)));
            return { scope: 'contact', ids, label: `👤 ${saved ? `${saved.name} (+${digits})` : '+' + digits}` };
        }
        // un nom de groupe peut n'être fait que de chiffres : on continue avec la recherche par nom
    }

    const { targets, groupsFailed } = await findByName(sock, target, peopleOnly);
    if (targets.length === 1) return targets[0];
    if (!targets.length) {
        const hints = [`Aucun contact${peopleOnly ? '' : ' ni groupe'} trouvé pour « ${target} ».`];
        if (/^[\d\s+().-]+$/.test(target)) hints.push('Pour un numéro, ajoute l\'indicatif, par exemple 22890123456.');
        if (!nameSearch.getContacts().length) {
            hints.push('Je n\'ai reçu aucun de tes contacts pour l\'instant. Utilise le numéro avec l\'indicatif, ou réessaie dans quelques minutes.');
        }
        if (groupsFailed) hints.push('La liste des groupes est indisponible, réessaie dans un instant.');
        return { error: hints.join('\n') };
    }

    const shown = targets.slice(0, 15);
    pendingChoices.set(command, { targets: shown, at: Date.now() });
    const lines = shown.map((t, i) => `${i + 1}. ${t.label}${t.detail || ''}`);
    const more = targets.length > shown.length ? `\n… et ${targets.length - shown.length} autres : précise le nom.` : '';
    const error = `Plusieurs résultats pour « ${target} » :\n${lines.join('\n')}${more}\n\nChoisis avec : ${[command, action, 1].filter(Boolean).join(' ')}`;
    return { error, choices: shown, total: targets.length };
}

// Ancienne commande, gardée pour le dépannage (absente de l'aide)
async function syncContacts(sock) {
    await appSync.fullSync(sock);
    const total = nameSearch.getContacts().length;
    return total ? `🔄 ${total} contacts enregistrés connus.` : '⚠️ Aucun nom de contact reçu pour l\'instant.';
}

// Exécute ".vv <arguments>" et renvoie le texte de la réponse
async function applySettingsCommand(sock, message, args) {
    const tokens = args.split(/\s+/).filter(Boolean);
    const first = tokens[0].toLowerCase();
    if (tokens.length === 1 && ['liste', 'list', 'statut', 'status'].includes(first)) {
        return describeSettings(loadConfig());
    }
    if (tokens.length === 1 && first === 'sync') return syncContacts(sock);

    // L'action est le premier mot (".vv off godwin") ou le dernier (".vv godwin off")
    const actions = ['on', 'off', 'reset'];
    let action, rest;
    if (actions.includes(first)) [action, rest] = [first, tokens.slice(1)];
    else if (actions.includes(tokens[tokens.length - 1].toLowerCase())) {
        [action, rest] = [tokens[tokens.length - 1].toLowerCase(), tokens.slice(0, -1)];
    } else return HELP_TEXT;
    const target = rest.join(' ');

    if (!target) return action === 'reset' ? HELP_TEXT : setGeneral(action === 'on');

    const found = await resolveTarget(sock, message, target, action);
    return found.error || applyRule(found, action);
}

function setGeneral(on) {
    const config = loadConfig();
    config.enabled = on;
    saveConfig(config);
    return `${config.enabled ? '✅ Envoi automatique activé.' : '❌ Envoi automatique coupé. Les vues uniques restent gardées 14 jours : réponds .vv à celle que tu veux.'}` +
        (config.rules.length ? '\nLes exceptions restent valables (.vv liste).' : '');
}

// Exception pour une cible déjà trouvée
function applyRule({ scope, ids, label }, action) {

    // La dernière commande remplace toute règle précédente sur la même cible
    const config = loadConfig();
    config.rules = config.rules.filter((rule) => !rule.ids.some((id) => ids.includes(id)));
    if (action !== 'reset') config.rules.push({ scope, ids, on: action === 'on', label });
    saveConfig(config);

    if (action === 'reset') return `↩️ Exception retirée pour ${label}. Le réglage général s'applique (${config.enabled ? 'activé' : 'coupé'}).`;
    return `${action === 'on' ? '✅ Activé' : '❌ Coupé'} pour ${label}.`;
}

// --- Gestionnaire automatique ----------------------------------------------

// Appelé par lib/connection.js dès la réception, en direct ou hors ligne. N'écrit que dans le self-chat.
async function handleAutoViewOnce(sock, message) {
    // On ignore les messages envoyés par le propriétaire lui-même
    if (!message?.key || message.key.fromMe) return;

    const media = extractViewOnceMedia(message.message);
    if (!media && !message.key.isViewOnce) return;
    const raw = media && store.encode(message.message); // tout de suite : Baileys vide un message supprimé
    const { resendRequested, recoveredIds, inFlightIds } = memory();

    // Coupé par .vv off (général, numéro ou discussion) : gardée sur disque pour .vv en réponse, jamais envoyée
    if (!(await isAutoEnabled(sock, message))) {
        const name = store.nameOf(`${message.key.remoteJid}:${message.key.id}`);
        if (!media || store.isGone('viewonce', name) || store.readEntry('viewonce', name)) return;
        keepOnDisk(name, message, raw, { held: true });
        await store.download('viewonce', name, 'bin', media.message, media.type)
            .catch((error) => console.error('Vue unique non téléchargée :', error.message));
        return;
    }

    if (!media) {
        // WhatsApp a signalé une vue unique mais n'a pas transmis le média à cet appareil.
        // 1) On demande au téléphone de renvoyer le contenu (comme le fait .vv, où c'est
        //    le téléphone qui fournit le média). S'il répond, le message revient ici avec
        //    le média et part par le chemin normal ci-dessous.
        // 2) Si rien n'arrive au bout de RESEND_WAIT_MS, on prévient dans le self-chat.
        if (message.key.isViewOnce) {
            const id = message.key.id;
            if (!id || resendRequested.has(id)) return; // déjà demandé : pas de boucle
            remember(resendRequested, id);

            const k = message.key;
            if (typeof sock.requestPlaceholderResend === 'function') {
                sock.requestPlaceholderResend(
                    { remoteJid: k.remoteJid, fromMe: k.fromMe, id: k.id, participant: k.participant },
                    message
                ).catch((err) => console.error('Demande de renvoi de la vue unique échouée :', err?.message || err));
            }

            const timer = setTimeout(async () => {
                if (recoveredIds.has(id)) return; // le téléphone a répondu : tout va bien
                try {
                    const origin = await describeOrigin(sock, message);
                    await notifyOwnerOnce(sock, id,
                        '⚠️ *Vue unique non récupérable*\n' +
                        'WhatsApp n\'a pas transmis le média à ce bot, et le téléphone ne l\'a pas renvoyé non plus.\n\n' +
                        origin + '\n\n' +
                        'Si cela arrive à chaque fois : supprime le dossier session, relance le bot, relie-le de nouveau, puis teste avec une nouvelle vue unique.');
                } catch (err) {
                    console.error('Avis de vue unique non récupérable échoué :', err);
                }
            }, RESEND_WAIT_MS);
            if (timer.unref) timer.unref();
        }
        return;
    }

    remember(recoveredIds, message.key.id);

    // Anti-doublon (WhatsApp peut livrer deux fois le même message)
    const dedupId = `${message.key.remoteJid}:${message.key.id}`;
    if (inFlightIds.has(dedupId)) return;
    inFlightIds.add(dedupId);
    if (inFlightIds.size > 500) inFlightIds.delete(inFlightIds.values().next().value);

    // Gardée sur disque jusqu'à son envoi : si le bot s'arrête ou perd la connexion, elle part ensuite
    const name = store.nameOf(dedupId);
    if (store.isGone('viewonce', name)) return; // déjà envoyée avant un redémarrage
    const kept = store.readEntry('viewonce', name);
    if (kept?.held) return; // reçue pendant .vv off, et reçue une seconde fois
    if (!kept) keepOnDisk(name, message, raw);

    try {
        const ownerJid = getOwnerJid(sock);
        if (!ownerJid) throw new Error('JID du compte du bot indisponible.');

        const file = store.fileOf('viewonce', name, 'bin');
        const buffer = fs.existsSync(file) ? fs.readFileSync(file) : await downloadBuffer(media.message, media.type);
        if (store.readEntry('viewonce', name)) store.save(file, buffer);

        const origin = await describeOrigin(sock, message);
        const originalCaption = (media.message.caption || '').trim();
        const info = `📩 *Vue unique reçue* (${TYPE_LABELS[media.type]})\n${origin}` +
            (originalCaption ? `\n📝 *Légende :* ${originalCaption}` : '');

        if (media.type === 'sticker') {
            await sock.sendMessage(ownerJid, { text: info });
            await sendSticker(sock, ownerJid, media.message, buffer);
        } else if (media.type === 'audio') {
            // Un vocal n'a pas de légende : on envoie l'info puis le vocal
            await sock.sendMessage(ownerJid, { text: info });
            await sock.sendMessage(ownerJid, {
                audio: buffer,
                mimetype: media.message.mimetype || 'audio/ogg; codecs=opus',
                ptt: !!media.message.ptt
            });
        } else if (media.type === 'video') {
            await sock.sendMessage(ownerJid, {
                video: buffer,
                mimetype: media.message.mimetype || 'video/mp4',
                caption: info
            });
        } else {
            await sock.sendMessage(ownerJid, { image: buffer, caption: info });
        }
        store.forget('viewonce', name);
    } catch (error) {
        inFlightIds.delete(dedupId); // permet une nouvelle tentative : renvoi par WhatsApp, ou prochaine connexion
        console.error('Envoi automatique de la vue unique échoué :', error);
        const entry = store.readEntry('viewonce', name);
        const tries = (entry?.tries || 0) + 1;
        if (tries >= MAX_TRIES) store.forget('viewonce', name);
        else store.update('viewonce', name, { tries });
        // connexion coupée : l'envoi reprendra à la prochaine, inutile d'alerter. Un seul avis par vue unique.
        if (live.isCut(error) || tries > 1) return;
        try {
            const origin = await describeOrigin(sock, message);
            await notifyOwnerOnce(sock, message.key?.id,
                '⚠️ *Vue unique reçue mais téléchargement impossible*\n\n' + origin + '\n\n' +
                'Teste avec une nouvelle vue unique. Si ça persiste, supprime le dossier session et relie le bot.');
        } catch (_) { /* rien de plus à faire */ }
    }
}

// Fiche et message brut. held : reçue pendant .vv off, donc jamais envoyée d'elle-même.
function keepOnDisk(name, message, raw, more = {}) {
    const { remoteJid, remoteJidAlt, participant, participantAlt, id } = message.key;
    store.writeRaw('viewonce', name, raw);
    store.writeEntry('viewonce', name, {
        time: toNumber(message.messageTimestamp) * 1000 || Date.now(), pushName: message.pushName,
        key: { remoteJid, remoteJidAlt, participant, participantAlt, id, fromMe: false }, ...more
    });
}

// Média d'une vue unique gardée pendant .vv off, ou null
function keptMedia(message) {
    const id = message.message?.extendedTextMessage?.contextInfo?.stanzaId;
    for (const chat of [message.key.remoteJid, message.key.remoteJidAlt]) {
        const name = id && chat && store.nameOf(`${chat}:${id}`);
        if (name && store.readEntry('viewonce', name) && store.hasFile('viewonce', name, 'bin')) {
            return fs.readFileSync(store.fileOf('viewonce', name, 'bin'));
        }
    }
    return null;
}

// À chaque connexion : les vues uniques reçues mais pas encore envoyées
async function resumeViewOnce(sock) {
    for (const [name, info] of [...store.indexOf('viewonce')]) {
        const entry = !info.gone && store.readEntry('viewonce', name);
        const message = entry && store.readRaw('viewonce', name);
        if (message && entry.held) { // jamais envoyée ; seul un téléchargement interrompu est repris
            const media = !store.hasFile('viewonce', name, 'bin') && extractViewOnceMedia(message);
            if (media) store.download('viewonce', name, 'bin', media.message, media.type).catch((error) => console.error('Vue unique non téléchargée :', error.message));
        } else if (message) {
            await handleAutoViewOnce(sock, {
                key: entry.key, message, pushName: entry.pushName, messageTimestamp: Math.floor(entry.time / 1000)
            });
        }
    }
}

// --- Commande .vv ----------------------------------------------------------
// ".vv" seul : récupération manuelle (inchangée). ".vv ..." : réglages.

async function viewonceCommand(sock, chatId, message, userMessage = '.vv') {
    let args = userMessage.slice(3).trim();
    if (args) {
        // main.js met le texte en minuscules : on relit l'original (les liens y sont sensibles)
        const original = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').trim();
        const match = original.match(/^\.\s*vv\s+([\s\S]+)$/i);
        if (match) args = match[1].trim();
        // Réglages réservés au propriétaire (compte lié au bot). La réponse part dans
        // le self-chat pour ne rien afficher dans la discussion visée.
        if (!message.key.fromMe) return;
        const ownerJid = getOwnerJid(sock);
        if (!ownerJid) return console.error('JID du compte du bot indisponible.');
        let reply;
        try {
            reply = await applySettingsCommand(sock, message, args);
        } catch (error) {
            console.error('Commande .vv échouée :', error);
            reply = '⚠️ Réglage non enregistré. Regarde le terminal du bot.';
        }
        return sock.sendMessage(ownerJid, { text: reply });
    }

    const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    const quotedContent = unwrap(quoted).content;
    const media = quotedContent?.imageMessage
        ? { type: 'image', message: quotedContent.imageMessage }
        : quotedContent?.videoMessage
            ? { type: 'video', message: quotedContent.videoMessage }
            : quotedContent?.stickerMessage?.audioMessage
                ? { type: 'sticker', message: quotedContent.stickerMessage }
                : null;

    if (!media) {
        return sock.sendMessage(chatId, { text: 'Please reply to a view-once image or video.' }, { quoted: message });
    }

    try {
        const buffer = keptMedia(message) || await downloadBuffer(media.message, media.type);
        if (media.type === 'sticker') {
            await sendSticker(sock, chatId, media.message, buffer, { quoted: message });
            return true;
        }
        await sock.sendMessage(chatId, {
            [media.type]: buffer,
            fileName: media.type === 'image' ? 'media.jpg' : 'media.mp4',
            caption: media.message.caption || ''
        }, { quoted: message });
        return true;
    } catch (error) {
        console.error('View-once command failed:', error);
        await sock.sendMessage(chatId, {
            text: 'WhatsApp did not provide a valid download path for that media.'
        }, { quoted: message });
    }
}

module.exports = viewonceCommand;
module.exports.handleAutoViewOnce = handleAutoViewOnce;
module.exports.resumeViewOnce = resumeViewOnce;
// Réutilisés par commands/antidelete.js
Object.assign(module.exports, {
    getOwnerJid, getGroupName, resolvePhone, formatGmt, toNumber,
    identitiesOf, findRule, resolveTarget, isPhoneJid, digitsOf,
    // pour commands/langage.js
    setGeneral, applyRule, isOn: () => loadConfig().enabled, ruleCount: () => loadConfig().rules.length
});

module.exports.commands = [{
    name: 'vv',
    run: (c) => viewonceCommand(c.sock, c.chatId, c.message, c.userMessage)
}];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "vuesuniques",
        "names": [
            "vv"
        ],
        "phrases": ["récupère cette vue unique", "active les vues uniques", "désactive les vues uniques de Godwin", "désactive les vues uniques ici"],
        "text": "Les vues uniques reçues arrivent dans ta discussion avec toi-même. En réponse à une vue unique, .vv la renvoie.",
        "example": ".vv",
        "options": [
            ".vv on / .vv off : tout activer ou couper",
            ".vv off <nom ou numéro> : pour une personne",
            ".vv off <nom ou lien de groupe> : pour un groupe",
            ".vv off ici : la discussion actuelle",
            ".vv reset <cible> : retirer l’exception",
            ".vv liste : voir les réglages"
        ],
        "tip": "Les réglages sont réservés au propriétaire du compte."
    }
];
