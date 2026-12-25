// Contacts et confidentialité des statuts : synchronisés sans que l'utilisateur le demande,
// et gardés sur disque pour chaque numéro (data/contacts.json, data/status-privacy.json).
const account = require('./account');
const fs = require('fs');
const path = require('path');
const {
    ALL_WA_PATCH_NAMES, S_WHATSAPP_NET, getBinaryNodeChild, getBinaryNodeChildren
} = require('@whiskeysockets/baileys');
const nameSearch = require('./nameSearch');
const live = require('./live');

const LIMIT_MS = Number(process.env.SYNC_LIMIT_MS ?? 30000);             // synchronisation complète
const CHECK_LIMIT_MS = Number(process.env.SYNC_CHECK_LIMIT_MS ?? 20000); // vérification
const OPEN_DELAY_MS = Number(process.env.SYNC_OPEN_DELAY_MS ?? 30000);   // laisse Baileys finir la sienne
const SETTLE_MS = Number(process.env.SYNC_SETTLE_MS ?? 1500);            // les événements arrivent après coup
const AUTO_EVERY_MS = 60 * 60 * 1000; // au plus une synchronisation automatique par heure

const memory = account.local(() => ({ running: null, lastAuto: 0, timer: null }));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const privacyPath = () => account.dataPath('status-privacy.json');
const markerPath = () => account.dataPath('sync.json'); // présent : une synchronisation complète a réussi
const say = (text) => console.log(`[${account.current().number}] [sync] ${text}`);
const ownNumber = (sock) => String(sock.user?.id || '').split('@')[0].split(':')[0];

// Attend la tâche, mais pas plus longtemps que la limite
function within(task, ms) {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('délai dépassé')), ms); });
    return Promise.race([task, limit]).finally(() => clearTimeout(timer));
}

function write(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data));
}

// ---------------------------------------------------------------------------
// Confidentialité des statuts (événement settings.update de Baileys)
// ---------------------------------------------------------------------------

function handleSettingsUpdate(sock, update) {
    if (update?.setting !== 'statusPrivacy') return;
    const mode = typeof update.value?.mode === 'number' ? update.value.mode : null;
    try {
        write(privacyPath(), { account: ownNumber(sock), mode, userJid: [...(update.value?.userJid || [])] });
    } catch (error) {
        console.error('Confidentialité des statuts non enregistrée :', error.message);
        fs.rmSync(privacyPath(), { force: true }); // surtout ne pas garder un ancien réglage
    }
}

function loadPrivacy(sock) {
    try {
        const data = JSON.parse(fs.readFileSync(privacyPath(), 'utf8'));
        const sameAccount = data.account && data.account === ownNumber(sock);
        return sameAccount && Array.isArray(data.userJid) ? data : null;
    } catch (_) {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Y a-t-il chez WhatsApp des changements que nous n'avons pas ?
// ---------------------------------------------------------------------------

// Demande à WhatsApp ce qui est plus récent que nos versions. Baileys cache les erreurs
// de synchronisation : c'est la seule façon de savoir qu'elle a vraiment abouti.
async function pending(sock, names) {
    const saved = await sock.authState.keys.get('app-state-sync-version', [...names]);
    const reply = await sock.query({
        tag: 'iq',
        attrs: { to: S_WHATSAPP_NET, xmlns: 'w:sync:app:state', type: 'set' },
        content: [{
            tag: 'sync',
            attrs: {},
            content: names.map((name) => {
                const version = Number(saved?.[name]?.version || 0);
                return { tag: 'collection', attrs: { name, version: String(version), return_snapshot: String(!version) } };
            })
        }]
    }, CHECK_LIMIT_MS);
    const nodes = getBinaryNodeChildren(getBinaryNodeChild(reply, 'sync'), 'collection');
    return names.filter((name) => {
        const node = nodes.find((n) => n.attrs.name === name);
        if (!node || node.attrs.type === 'error') throw new Error(`collection ${name} illisible`);
        const patches = getBinaryNodeChildren(getBinaryNodeChild(node, 'patches') || node, 'patch');
        return patches.length > 0 || !!getBinaryNodeChild(node, 'snapshot')?.content ||
            node.attrs.has_more_patches === 'true';
    });
}

/**
 * Récupère ce qui manque et renvoie true seulement si l'on a la preuve que plus rien
 * de récent n'attend. Un seul essai, avec un délai limite.
 */
async function upToDate(sock, names = ALL_WA_PATCH_NAMES) {
    try {
        return await within((async () => {
            const late = await pending(sock, names);
            if (!late.length) return true;
            await sock.resyncAppState(late, false);
            await pause(SETTLE_MS);
            const still = await pending(sock, late);
            if (still.length) say(`vérification incomplète : ${still.join(', ')}`);
            return !still.length;
        })(), CHECK_LIMIT_MS);
    } catch (error) {
        say(`vérification impossible : ${error.message}`);
        return false;
    }
}

// ---------------------------------------------------------------------------
// Synchronisation complète
// ---------------------------------------------------------------------------

async function rebuild(sock) {
    const started = Date.now();
    // On oublie les versions connues : WhatsApp renvoie tout
    await sock.authState.keys.set({ 'app-state-sync-version': Object.fromEntries(ALL_WA_PATCH_NAMES.map((n) => [n, null])) });
    const finish = nameSearch.beginRebuild();
    let late = [...ALL_WA_PATCH_NAMES];
    try {
        await sock.resyncAppState([...ALL_WA_PATCH_NAMES], true);
        await pause(SETTLE_MS);
        late = await pending(sock, ALL_WA_PATCH_NAMES);
    } finally {
        // les contacts supprimés du téléphone ne sortent du carnet que si la liste reçue est complète
        finish(!late.includes('critical_unblock_low'));
    }
    if (!late.length) write(markerPath(), { at: Date.now() });
    say(`${late.length ? `incomplète (${late.join(', ')})` : 'terminée'} : ${nameSearch.getContacts().length} contacts, ` +
        `confidentialité ${loadPrivacy(sock) ? 'connue' : 'inconnue'} (${Math.round((Date.now() - started) / 1000)} s)`);
}

// Une seule à la fois par compte : les demandes simultanées attendent la même. Ne lève jamais d'erreur.
async function fullSync(sock) {
    const state = memory();
    if (!state.running) {
        state.running = rebuild(sock)
            .catch((error) => say(`échouée : ${error.message}`))
            .finally(() => { state.running = null; });
    }
    await within(state.running, LIMIT_MS).catch((error) => say(`abandonnée : ${error.message}`));
}

const missing = (sock) => !nameSearch.getContacts().some((c) => c.saved) || !loadPrivacy(sock);

// Avant une commande : une synchronisation silencieuse s'il manque quelque chose
async function ensure(sock) {
    if (missing(sock)) await fullSync(sock);
}

// À chaque connexion : première synchronisation, ou rattrapage s'il manque quelque chose
function opened(sock) {
    const state = memory();
    clearTimeout(state.timer);
    state.timer = setTimeout(async () => {
        if (live.socket() !== sock) return; // connexion déjà remplacée
        if (fs.existsSync(markerPath()) && !missing(sock)) return;
        if (Date.now() - state.lastAuto < AUTO_EVERY_MS) return;
        state.lastAuto = Date.now();
        await fullSync(sock);
    }, OPEN_DELAY_MS);
    if (state.timer.unref) state.timer.unref();
}

module.exports = { handleSettingsUpdate, loadPrivacy, upToDate, fullSync, ensure, opened };
