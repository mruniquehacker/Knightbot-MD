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
const { isLinked, log } = require('./neverLinked');
const { handleMessages, handleGroupParticipantUpdate, mayRunLate } = require('../main');
const { withDot } = require('../commands/langage');
const antidelete = require('../commands/antidelete');
const { handleAutoViewOnce, resumeViewOnce } = require('../commands/viewonce');
const modifies = require('../commands/modifies');
const radar = require('../commands/radar');
const verrouille = require('../commands/verrouille');
const question = require('../commands/question');
const repost = require('../commands/repost');
const menu = require('../commands/help');
const monStatut = require('../commands/monstatut');
const mute = require('../commands/mute');
const alerts = require('./alerts');
const installation = require('./installation');
const musique = require('./youtubeSend');
const ytdlp = require('./ytdlp');
const archive = require('./archive');
const horloge = require('./horloge');
const marque = require('./marque');
const encours = require('./encours');
const envois = require('./envois');
const retard = require('./retard');
const { handleCalls } = require('../commands/anticall');

horloge.every(() => archive.countHistory());

const MAX_DELAY_MS = 5 * 60 * 1000;
const STABLE_MS = 60 * 1000;   // une connexion qui a tenu aussi longtemps remet le délai à zéro
const CATCH_UP_MS = 30 * 1000; // sans signal de fin de WhatsApp, le bilan du démarrage est donné quand même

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

const SENT_BY_BOT = 1; // « status » d'un message que le bot vient d'envoyer lui-même

// À la toute première liaison, une seule fois. Ensuite, plus aucun message de connexion.
const WELCOME = `👋 Bienvenue ! Ton bot est relié et prêt.\n\nÉcris *.menu* ici, dans ta discussion avec toi-même, pour voir tout ce qu'il sait faire.\n\n👥 Groupe : ${settings.groupLink}`;

const numberOf = (jid) => String(jid || '').split('@')[0].split(':')[0];

/**
 * link : ce compte a le droit d'être relié (QR ou code).
 * Une session jamais liée ne se reconnecte pas : un seul code, puis on abandonne.
 * onCode(code), onStep(étape), onOpen() : suivi de la liaison (.pair). onClosed() : coupé, il se reconnecte tout seul.
 * onStopped(pourquoi, texte, fermeture) : ne se reconnectera plus.
 * Renvoie { stop, isOpen } ou null si le compte n'est pas relié.
 */
async function startAccount(number, {
    link = false, pairingCode = false, onCode, onStep, onOpen, onClosed, onStopped = () => {}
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
    let checked = false;
    let isOpen = false;
    let stage = null; // où en est la liaison : 'connecting', 'qr', 'asked', 'code', 'typed', 'linked'
    let closing = null;

    const store = account.run(me, () => stores.current());
    let reloaded = account.run(me, () => antidelete.reload()); // null une fois annoncé
    account.run(me, () => archive.start());
    const seen = new Set(); // messages déjà reçus : jamais deux fois la même commande
    const saveStore = setInterval(() => store.saveIfDirty(), settings.storeWriteInterval || 60000);

    // La promesse aboutit quand la base de la session est refermée
    function stop(reason, { disable = null, why = null, text = reason } = {}) {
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
        onStopped(disable || why || 'stopped', text, closing);
        return closing;
    }

    function step(name, text) {
        stage = name;
        log(number, text);
        onStep?.(name);
    }

    function schedule(delayMs) {
        if (stopped) return;
        timer = setTimeout(connect, delayMs);
    }

    async function connect() {
        try {
            const linked = isLinked(state.creds);
            // une liaison abandonnée laisse un identifiant qui ferait échouer la suivante
            if (!linked) {
                delete state.creds.me;
                delete state.creds.pairingCode;
                state.creds.registered = false;
                step('connecting', 'Connexion à WhatsApp.');
            }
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
                    menu.pollOf(key.id) || (await store.loadMessage(jidNormalizedUser(key.remoteJid), key.id))?.message),
                msgRetryCounterCache: new NodeCache(),
                defaultQueryTimeoutMs: 60000,
                connectTimeoutMs: 60000,
                keepAliveIntervalMs: 10000
            });
            follow(sock);
            record(sock);
            listen(sock);
        } catch (error) {
            if (!isLinked(state.creds)) return giveUp(error);
            say(`Connexion impossible : ${error.message}`);
            schedule(retryDelay(++failures));
        }
    }

    // Le code se demande au premier « qr » : WhatsApp est alors prêt. Pas à l'ouverture (« open »), qui ne
    // vient qu'après la liaison. Une seule fois : un deuxième code annulerait le premier.
    async function requestCode(socket) {
        step('asked', 'Code demandé à WhatsApp.');
        try {
            const raw = await socket.requestPairingCode(number);
            if (stopped || socket !== sock) return;
            const code = raw?.match(/.{1,4}/g)?.join('-') || raw;
            step('code', 'Code donné par WhatsApp, valable environ 2 minutes.');
            if (onCode) return onCode(code);
            say(chalk.black.bgGreen(` Code de liaison : ${code} `));
            say('Sur le téléphone : WhatsApp > Appareils connectés > Associer un appareil > Associer avec un numéro');
        } catch (error) {
            const many = /rate-overlimit|429/.test(error.message);
            abandon(`WhatsApp a refusé de donner un code (${many ? 'trop de codes demandés, attends avant de recommencer' : error.message})`, 'codeRefused');
        }
    }

    // reason part chez la personne qui a fait .pair ; detail, plus technique, reste dans les logs
    function abandon(reason, why, detail) {
        if (stopped) return;
        log(number, `Abandon : ${reason}${detail ? ` (${detail})` : ''}.`);
        stop(null, { why, text: reason });
    }

    // La connexion s'est fermée sans liaison : la vraie raison, selon l'étape atteinte
    function giveUp(error) {
        const code = error?.output?.statusCode;
        const detail = `${error?.message || 'sans message'}, code ${code ?? '?'}`;
        const late = code === DisconnectReason.timedOut;
        if (stage === 'typed') return abandon('un code a été tapé sur le téléphone, mais WhatsApp n\'a pas terminé la liaison. Le plus souvent, le code était mal tapé. Refais .pair', 'unfinished', detail);
        if (stage === 'code' && late) return abandon('le code a expiré, personne ne l\'a entré à temps', 'expired', detail);
        if (stage === 'code') return abandon('la connexion s\'est coupée avant que le code soit entré. Refais .pair', 'unfinished', detail);
        if (stage === 'qr' && late) return abandon('le QR code n\'a pas été scanné à temps', 'unfinished', detail);
        return abandon(`WhatsApp a fermé la connexion avant de donner un code (code ${code ?? error?.message ?? 'inconnu'})`, 'unfinished', detail);
    }

    // Un arrêt demandé attend la fin de chaque envoi commencé ; chaque message porte la marque du bot
    function follow(socket) {
        for (const name of ['sendMessage', 'relayMessage']) {
            const real = socket[name];
            socket[name] = (to, content, options = {}) => encours.during(account.run(me, () => real.call(socket, to, content, options.messageId ? options : { ...options, messageId: marque.newId() })));
        }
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
                        for (const job of jobs) encours.during(job.catch((error) => console.error(`[${number}] Enregistrement :`, error)), { soft: true });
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
                    encours.during(job.catch((error) => console.error(`[${number}] Archive :`, error.message)), { soft: true });
                });
            }
            // l'historique donné à la liaison : compté, jamais gardé
            if (event === 'messaging-history.set' && socket === sock) {
                account.run(me, () => encours.during(archive.handleHistory(socket, data).catch((error) => console.error(`[${number}] Historique :`, error.message)), { soft: true }));
            }
            if (event === 'message-receipt.update' && socket === sock) {
                account.run(me, () => archive.handleReceipts(socket, data).catch((error) => console.error(`[${number}] Lectures :`, error.message)));
            }
            // les réponses à un statut verrouillé, même reçues pendant que le bot était éteint
            if (event === 'messages.upsert' && socket === sock) {
                account.run(me, () => {
                    try {
                        verrouille.handleUpsert(socket, data).catch((error) => console.error(`[${number}] Statut verrouillé :`, error.message));
                    } catch (error) {
                        console.error(`[${number}] Statut verrouillé :`, error.message);
                    }
                });
            }
            // les réponses à ma question en statut
            if (event === 'messages.upsert' && socket === sock) {
                account.run(me, () => {
                    try {
                        question.handleUpsert(socket, data).catch((error) => console.error(`[${number}] Question en statut :`, error.message));
                    } catch (error) {
                        console.error(`[${number}] Question en statut :`, error.message);
                    }
                });
            }
            // le radar aussi
            if ((event === 'messages.upsert' || event === 'messages.update') && socket === sock) {
                account.run(me, () => {
                    try {
                        const job = event === 'messages.upsert' ? radar.handleUpsert(socket, data) : radar.handleUpdate(socket, data);
                        job.catch((error) => console.error(`[${number}] Radar :`, error.message));
                    } catch (error) {
                        console.error(`[${number}] Radar :`, error.message);
                    }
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

        on('creds.update', () => {
            if (!stopped && stage && stage !== 'linked') {
                if (isLinked(state.creds)) {
                    step('linked', 'Liaison acceptée par WhatsApp.');
                    const { linked, welcome } = account.info(number) || {};
                    if (!linked && !welcome) account.saveInfo(number, { welcome: 'due' });
                }
                else if (state.creds.registered && stage !== 'typed') step('typed', 'Un code a été tapé sur le téléphone.');
            }
            return saveCreds();
        });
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

        on('messages.update', (updates) => menu.handleVotes(socket, updates)); // le menu en sondage

        on('call', (calls) => handleCalls(socket, calls));

        on('group-participants.update', (update) => handleGroupParticipantUpdate(socket, update));

        on('connection.update', async ({ connection, lastDisconnect, qr, receivedPendingNotifications }) => {
            if (receivedPendingNotifications) catchUpDone();
            if (qr && !stopped && !isLinked(state.creds)) {
                if (stage === 'connecting') {
                    step('qr', 'Premier QR reçu : WhatsApp est prêt.');
                    if (pairingCode) requestCode(socket);
                }
                if (pairingCode) return;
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
                const sheet = account.info(number);
                if (!sheet?.linked || (lid && sheet.lid !== lid)) account.saveInfo(number, { linked: true, ...(lid && { lid }) });
                if (stage === 'linked') { log(number, 'Connecté : liaison terminée.'); stage = null; }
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
                horloge.tick(); // les rappels dont l'heure est passée pendant l'arrêt
                repost.finishDeletions(socket);
                monStatut.resume(socket).catch((error) => console.error(`[${number}] Envoi de statuts interrompu :`, error));
                resumeViewOnce(socket).catch((error) => console.error(`[${number}] Vues uniques en attente :`, error));
                musique.resume(socket).catch((error) => console.error(`[${number}] Chansons en attente :`, error));
                // les demandes reçues pendant que le bot s'arrêtait
                for (const mek of retard.takeKept()) handleOne(socket, mek, 'append').catch((error) => console.error(`[${number}] Demande gardée :`, error));
                // jamais de message de connexion : seulement la bienvenue, à la toute première liaison
                if (account.info(number)?.welcome === 'due') {
                    envois.add('bienvenue', WELCOME);
                    account.saveInfo(number, { welcome: 'sent' });
                }
                if (checked) return;
                checked = true;
                ytdlp.isAvailable();
                if (me.main) installation.report().catch((error) => console.error('Installation non vérifiée :', error.message));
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
        // jamais liée : pas de reconnexion automatique
        if (!isLinked(state.creds)) return giveUp(error);
        if (openedAt && Date.now() - openedAt >= STABLE_MS) failures = 0;

        // La session n'est jamais effacée : le compte est seulement mis de côté
        if (code === DisconnectReason.loggedOut) {
            return stop(`Déconnecté depuis le téléphone. Pour le relier de nouveau : node index.js --add ${number}`, { disable: 'loggedOut' });
        }
        if (code === DisconnectReason.forbidden) return stop('Compte refusé par WhatsApp (403).', { disable: 'forbidden' });
        if (code === DisconnectReason.connectionReplaced) {
            return stop('Session ouverte ailleurs : un autre bot utilise ce compte. Arrêté jusqu\'au prochain démarrage.', { why: 'replaced' });
        }
        onClosed?.();
        // WhatsApp demande de redémarrer juste après la liaison
        if (code === DisconnectReason.restartRequired) return schedule(1000);

        failures++;
        const delayMs = retryDelay(failures);
        say(chalk.yellow(`Connexion fermée (${error?.message || 'sans message'}, code ${code ?? '?'}). Nouvel essai dans ${Math.round(delayMs / 1000)} s.`));
        schedule(delayMs);
    }

    async function handleOne(socket, mek, type) {
        const id = mek.key?.id;
        // Déjà reçu, ou reçu hors ligne puis renvoyé par WhatsApp : traité comme un message hors ligne
        const direct = type === 'notify' && !seen.has(id);
        if (id && (mek.message || type !== 'notify')) {
            seen.add(id);
            if (seen.size > 5000) seen.delete(seen.values().next().value);
        }
        if (!mek.message) return;
        if (Object.keys(mek.message)[0] === 'ephemeralMessage') mek.message = mek.message.ephemeralMessage.message;
        const update = { type: 'notify', messages: [mek] };
        if (mek.key?.remoteJid === 'status@broadcast') return; // un statut est seulement enregistré, par record()
        if (mek.key.id.startsWith('BAE5') && mek.key.id.length === 16) return;
        // ses propres messages, jamais ; « bot … » sans le point, seulement si c'est clairement une demande de moi
        if (mek.key.fromMe && mek.status !== SENT_BY_BOT && !marque.isBots(id)) update.messages = [mek = withDot(socket, mek)];
        const written = mek.message.conversation || mek.message.extendedTextMessage?.text || '';
        const asked = !!mek.key.fromMe && /^\.\s*\p{L}/u.test(written);
        // reçu hors ligne : enregistré par record(), ni commande, ni réponse ; sauf ma demande toute récente et sans risque (lib/retard.js)
        if (!direct && !(asked && mek.status !== SENT_BY_BOT && retard.isRecent(mek))) return;
        if (encours.isClosing()) { // le bot s'arrête : rien de nouveau ; au retour, même règle que ci-dessus
            if (asked) retard.keep(mek);
            return;
        }
        if (!direct && !mayRunLate(socket, mek)) return;
        if (asked && !retard.claim(id) && !direct) return; // déjà faite
        try {
            await encours.during(handleMessages(socket, update));
        } catch (error) {
            console.error(`[${number}] Erreur sur un message :`, error); // rien n'est écrit au contact
        }
    }

    await account.run(me, connect);
    return { number, stop, isOpen: () => isOpen, abandon };
}

module.exports = { startAccount, retryDelay };
