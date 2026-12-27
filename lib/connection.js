// La connexion WhatsApp d'un compte : ouverture, événements, reconnexion.
// Une panne reste dans son compte : chaque événement est traité à part.
const path = require('path');
const chalk = require('chalk');
const pino = require('pino');
const NodeCache = require('node-cache');
const {
    default: makeWASocket,
    DisconnectReason,
    fetchLatestBaileysVersion,
    makeCacheableSignalKeyStore,
    jidDecode,
    jidNormalizedUser,
    Browsers
} = require('@whiskeysockets/baileys');

const settings = require('../settings');
const account = require('./account');
const live = require('./live');
const appSync = require('./appSync');
const stores = require('./lightweight_store');
const nameSearch = require('./nameSearch');
const { useSqliteAuth } = require('./sqliteAuth');
const { handleMessages, handleGroupParticipantUpdate } = require('../main');
const antidelete = require('../commands/antidelete');
const { handleAutoViewOnce, resumeViewOnce } = require('../commands/viewonce');
const modifies = require('../commands/modifies');
const repost = require('../commands/repost');
const monStatut = require('../commands/monstatut');
const mute = require('../commands/mute');
const alerts = require('./alerts');
const installation = require('./installation');
const musique = require('./youtubeSend');
const ytdlp = require('./ytdlp');
const archive = require('./archive');
const { handleCalls } = require('../commands/anticall');

const MAX_DELAY_MS = 5 * 60 * 1000;
const STABLE_MS = 60 * 1000;   // une connexion qui a tenu aussi longtemps remet le délai à zéro
const CATCH_UP_MS = 30 * 1000; // sans signal de fin de WhatsApp, le bilan du démarrage est donné quand même
const QR_ATTEMPTS = 3;         // essais de liaison avant d'abandonner

// 2 s, 4 s, 8 s... jusqu'à 5 minutes, avec un peu de hasard pour ne pas reconnecter tout le monde d'un coup
const retryDelay = (failures) => Math.min(MAX_DELAY_MS, 1000 * 2 ** Math.min(failures, 9)) * (0.8 + Math.random() * 0.4);

let cachedVersion = null;
async function whatsappVersion() {
    if (!cachedVersion || Date.now() - cachedVersion.at > 6 * 3600 * 1000) {
        const { version } = await fetchLatestBaileysVersion();
        cachedVersion = { version, at: Date.now() };
    }
    return cachedVersion.version;
}

const numberOf = (jid) => String(jid || '').split('@')[0].split(':')[0];

// Une session est liée quand WhatsApp a signé le compte de l'appareil
const isLinked = (creds) => !!(creds.account || creds.registered);

/**
 * link : ce compte a le droit d'être relié (QR ou code).
 * singleCode : un seul code de liaison ; s'il n'est pas saisi à temps, on abandonne.
 * onCode(code), onOpen() : suivi de la liaison (.pair).
 * onStopped(pourquoi, texte, fermeture) : ne se reconnectera plus.
 * Renvoie { stop, isOpen } ou null si le compte n'est pas relié.
 */
async function startAccount(number, {
    link = false, pairingCode = false, singleCode = false, onCode, onOpen, onStopped = () => {}
} = {}) {
    const me = account.get(number);
    const say = (text) => console.log(`${chalk.cyan(`[${number}]`)} ${text}`);
    const auth = await useSqliteAuth(path.join(me.dir, 'session.db'));
    const { state, saveCreds } = auth;

    if (!isLinked(state.creds) && !link) {
        say(chalk.yellow(`Pas encore relié. Lance : node index.js --add ${number}`));
        auth.close();
        return null;
    }

    let sock = null;
    let timer = null;
    let stopped = false;
    let failures = 0;
    let announced = false;
    let isOpen = false;
    let codeSent = false;
    let closing = null;

    const store = account.run(me, () => stores.current());
    let reloaded = account.run(me, () => antidelete.reload()); // null une fois annoncé
    account.run(me, () => archive.start());
    const seen = new Set(); // messages déjà reçus : jamais deux fois la même commande
    const saveStore = setInterval(() => store.saveIfDirty(), settings.storeWriteInterval || 60000);

    // La promesse aboutit quand la base de la session est refermée
    function stop(reason, { disable = null, why = null } = {}) {
        if (stopped) return closing;
        stopped = true;
        isOpen = false;
        clearTimeout(timer);
        clearInterval(saveStore);
        try { sock?.end(undefined); } catch (_) { /* déjà fermée */ }
        store.saveIfDirty();
        // les dernières écritures de Baileys passent avant la fermeture de la base
        closing = new Promise((resolve) => {
            setTimeout(() => { try { auth.close(); } catch (_) { } resolve(); }, 2000).unref();
        });
        if (disable) account.saveInfo(number, { disabled: disable });
        if (reason) say(chalk.red(reason));
        onStopped(disable || why || 'stopped', reason, closing);
        return closing;
    }

    function schedule(delayMs) {
        if (stopped) return;
        timer = setTimeout(connect, delayMs);
    }

    async function connect() {
        try {
            const linked = isLinked(state.creds);
            // une liaison abandonnée laisse un identifiant qui ferait échouer la suivante
            if (!linked) { delete state.creds.me; delete state.creds.pairingCode; }
            const withCode = pairingCode && !linked;
            const version = await whatsappVersion();
            if (stopped) return;

            sock = makeWASocket({
                version,
                logger: pino({ level: 'silent' }),
                // WhatsApp ne transmet pas les vues uniques aux appareils « navigateur ».
                // Le profil Ubuntu/Chrome ne sert qu'à la première liaison par code (refusé
                // avec le profil Android) ; ensuite, toujours Android.
                browser: withCode ? Browsers.ubuntu('Chrome') : Browsers.android('17'),
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'fatal' }))
                },
                markOnlineOnConnect: false, // ne pas afficher « en ligne » tout seul
                generateHighQualityLinkPreview: true,
                syncFullHistory: false,
                getMessage: (key) => account.run(me, async () =>
                    (await store.loadMessage(jidNormalizedUser(key.remoteJid), key.id))?.message),
                msgRetryCounterCache: new NodeCache(),
                defaultQueryTimeoutMs: 60000,
                connectTimeoutMs: 60000,
                keepAliveIntervalMs: 10000
            });
            record(sock);
            listen(sock);
            if (withCode) requestCode(sock);
        } catch (error) {
            say(`Connexion impossible : ${error.message}`);
            schedule(retryDelay(++failures));
        }
    }

    function requestCode(socket) {
        setTimeout(async () => {
            if (stopped || socket !== sock) return;
            try {
                let code = await socket.requestPairingCode(number);
                code = code?.match(/.{1,4}/g)?.join('-') || code;
                say(chalk.black.bgGreen(` Code de liaison : ${code} `));
                say('Sur le téléphone : WhatsApp > Appareils connectés > Associer un appareil > Associer avec un numéro');
                codeSent = true;
                onCode?.(code);
            } catch (error) {
                const reason = `Code de liaison refusé : ${error.message}`;
                if (singleCode) return stop(reason, { why: 'codeRefused' });
                say(reason);
            }
        }, 3000);
    }

    // Enregistre chaque message AVANT le tampon de Baileys. Au démarrage, Baileys accuse réception des
    // messages reçus hors ligne puis les retient : un arrêt à ce moment les perdrait, et un message
    // supprimé dans le même lot nous arriverait vide.
    function record(socket) {
        const { emit } = socket.ev;
        socket.ev.emit = function (event, data) {
            if (event === 'messages.upsert' && socket === sock) {
                account.run(me, () => {
                    try {
                        const jobs = [antidelete.handleUpsert(socket, data), ...data.messages.map((m) => handleAutoViewOnce(socket, m))];
                        for (const job of jobs) job.catch((error) => console.error(`[${number}] Enregistrement :`, error));
                    } catch (error) {
                        console.error(`[${number}] Enregistrement :`, error);
                    }
                });
            }
            // l'archive a son propre essai : une panne n'arrête ni .sup, ni .vv, ni l'inverse
            if ((event === 'messages.upsert' || event === 'messages.update') && socket === sock) {
                account.run(me, () => {
                    const job = event === 'messages.upsert' ? archive.handleUpsert(socket, data)
                        : archive.handleUpdate(socket, data).then((versions) => versions.length && modifies.announce(socket));
                    job.catch((error) => console.error(`[${number}] Archive :`, error.message));
                });
            }
            if (event === 'messages.delete' && socket === sock) {
                account.run(me, () => antidelete.handleDelete(data).catch((error) => console.error(`[${number}] Mon statut supprimé :`, error)));
            }
            // un repost supprimé sur le téléphone doit l'être chez tout le monde
            if ((event === 'messages.upsert' || event === 'messages.delete') && socket === sock) {
                account.run(me, () => {
                    try {
                        repost.handlePhoneDeletion(socket, event, data);
                    } catch (error) {
                        console.error(`[${number}] Suppression depuis le téléphone :`, error);
                    }
                });
            }
            return emit.apply(this, arguments);
        };
    }

    // Bilan des messages reçus hors ligne : au démarrage, puis à chaque reconnexion s'il y en a
    async function reportCaughtUp() {
        const { caught, unreadable } = await antidelete.caughtUp();
        const waiting = unreadable ? ` (${unreadable} en attente : WhatsApp doit les renvoyer)` : '';
        if (reloaded !== null) say(`${reloaded} statuts rechargés, ${caught} rattrapés${waiting}`);
        else if (caught) say(`${caught} statuts rattrapés${waiting}`);
        reloaded = null;
    }

    function listen(socket) {
        // Chaque événement s'exécute dans le compte ; une erreur n'en sort pas
        const on = (event, handler) => socket.ev.on(event, (...args) => account.run(me, async () => {
            if (socket !== sock) return; // ancienne connexion
            try {
                await handler(...args);
            } catch (error) {
                console.error(`[${number}] Erreur (${event}) :`, error);
            }
        }));
        const ev = { on };
        let openedAt = 0;
        let caughtUp = false;
        const catchUpDone = () => {
            if (caughtUp || socket !== sock) return;
            caughtUp = true;
            return reportCaughtUp();
        };

        on('creds.update', () => saveCreds());
        store.bind(ev);
        nameSearch.bind(ev); // noms des contacts enregistrés, pour ".vv off <nom>"

        // Confidentialité de mes statuts, nécessaire à .repost
        on('settings.update', (update) => appSync.handleSettingsUpdate(socket, update));

        on('messages.upsert', ({ messages, type }) => Promise.all(messages.map((mek) => handleOne(socket, mek, type))));

        on('contacts.update', (update) => {
            for (const contact of update) {
                if (!contact.id) continue;
                const decoded = jidDecode(contact.id);
                const id = decoded?.user && decoded.server ? `${decoded.user}@${decoded.server}` : contact.id;
                store.contacts[id] = { id, name: contact.notify };
            }
        });

        on('call', (calls) => handleCalls(socket, calls));

        on('group-participants.update', (update) => handleGroupParticipantUpdate(socket, update));

        on('connection.update', async ({ connection, lastDisconnect, qr, receivedPendingNotifications }) => {
            if (receivedPendingNotifications) catchUpDone();
            if (qr && !pairingCode && !isLinked(state.creds)) {
                say(chalk.yellow('Scanne ce QR code : WhatsApp > Appareils connectés > Associer un appareil'));
                require('qrcode-terminal').generate(qr, { small: true });
            }
            if (connection === 'open') {
                openedAt = Date.now();
                const linkedNumber = numberOf(socket.user?.id);
                if (linkedNumber !== number) {
                    return stop(`Ce téléphone est le ${linkedNumber}, pas le ${number}. Retire l'appareil dans WhatsApp > Appareils connectés.`,
                        { disable: 'wrongNumber' });
                }
                say(chalk.green('Connecté'));
                // l'autre identifiant du compte, pour reconnaître son statut quand il arrive en @lid (.credit)
                const lid = socket.user?.lid && jidNormalizedUser(socket.user.lid);
                if (lid && account.info(number)?.lid !== lid) account.saveInfo(number, { lid });
                isOpen = true;
                onOpen?.();
                live.opened(socket);
                appSync.opened(socket);
                setTimeout(() => account.run(me, catchUpDone), CATCH_UP_MS).unref();
                // ce qu'un arrêt ou une coupure a laissé en attente
                antidelete.resume(socket);
                modifies.announce(socket);
                mute.resume();
                alerts.flush();
                if (me.main) reportDamaged();
                repost.finishDeletions(socket);
                monStatut.resume(socket).catch((error) => console.error(`[${number}] Envoi de statuts interrompu :`, error));
                resumeViewOnce(socket).catch((error) => console.error(`[${number}] Vues uniques en attente :`, error));
                musique.resume(socket).catch((error) => console.error(`[${number}] Chansons en attente :`, error));
                if (announced) return; // pas de nouveau message à chaque reconnexion
                announced = true;
                ytdlp.isAvailable();
                if (me.main) installation.report().catch((error) => console.error('Installation non vérifiée :', error.message));
                try {
                    await socket.sendMessage(`${number}@s.whatsapp.net`, {
                        text: `🤖 Bot Connected Successfully!\n\n⏰ Time: ${new Date().toLocaleString()}\n✅ Status: Online and Ready!\n\n👥 Groupe : ${settings.groupLink}`
                    });
                } catch (error) {
                    say(`Message de connexion non envoyé : ${error.message}`);
                }
            }
            if (connection === 'close') {
                isOpen = false;
                live.closed();
                onClose(lastDisconnect?.error, openedAt);
            }
        });
    }

    function onClose(error, openedAt) {
        if (stopped) return;
        const code = error?.output?.statusCode;
        const linked = isLinked(state.creds);
        if (openedAt && Date.now() - openedAt >= STABLE_MS) failures = 0;

        // La session n'est jamais effacée : le compte est seulement mis de côté
        if (code === DisconnectReason.loggedOut && linked) {
            return stop(`Déconnecté depuis le téléphone. Pour le relier de nouveau : node index.js --add ${number}`, { disable: 'loggedOut' });
        }
        if (code === DisconnectReason.forbidden) return stop('Compte refusé par WhatsApp (403).', { disable: 'forbidden' });
        if (code === DisconnectReason.connectionReplaced) {
            return stop('Session ouverte ailleurs : un autre bot utilise ce compte. Arrêté jusqu\'au prochain démarrage.', { why: 'replaced' });
        }
        // WhatsApp demande de redémarrer juste après la liaison
        if (code === DisconnectReason.restartRequired) return schedule(1000);

        if (!linked && singleCode && codeSent) return stop('Code de liaison non saisi à temps.', { why: 'expired' });

        failures++;
        if (!linked && failures >= QR_ATTEMPTS) {
            return stop('Liaison non faite. Relance la commande quand le téléphone est prêt.', { why: 'notLinked' });
        }
        const delayMs = retryDelay(failures);
        say(chalk.yellow(`Connexion fermée (${error?.message || 'sans message'}, code ${code ?? '?'}). Nouvel essai dans ${Math.round(delayMs / 1000)} s.`));
        schedule(delayMs);
    }

    // Comptes laissés de côté parce que leur fiche était abîmée (lib/account.js)
    function reportDamaged() {
        for (const other of account.list()) {
            if (account.info(other)?.disabled !== 'damaged') continue;
            alerts.tell(`⚠️ La fiche du compte ${other} était abîmée : il n'a pas redémarré. Sa session est gardée. Pour le relancer : .pair ${other}`, `fiche:${other}`);
        }
    }

    async function handleOne(socket, mek, type) {
        const id = mek.key?.id;
        // Déjà reçu, ou reçu hors ligne puis renvoyé par WhatsApp : traité comme un message hors ligne
        const direct = type === 'notify' && !seen.has(id);
        if (id && (mek.message || type !== 'notify')) {
            seen.add(id);
            if (seen.size > 5000) seen.delete(seen.values().next().value);
        }
        if (!direct || !mek.message) return; // enregistré par record() ; ni commande, ni réponse
        if (Object.keys(mek.message)[0] === 'ephemeralMessage') mek.message = mek.message.ephemeralMessage.message;
        const update = { type, messages: [mek] };
        if (mek.key?.remoteJid === 'status@broadcast') return; // un statut est seulement enregistré, par record()
        if (mek.key.id.startsWith('BAE5') && mek.key.id.length === 16) return;
        try {
            await handleMessages(socket, update);
        } catch (error) {
            console.error(`[${number}] Erreur sur un message :`, error); // rien n'est écrit au contact
        }
    }

    await account.run(me, connect);
    return { number, stop, isOpen: () => isOpen };
}

module.exports = { startAccount, retryDelay, isLinked };
