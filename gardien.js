// Le gardien : lancé par PM2 (ecosystem.config.js), il lance le bot (index.js) et veille sur lui.
//   - Le bot tourne depuis une copie du code (versions/), jamais depuis ce dossier.
//   - « .restart » : le code du dossier est copié et vérifié. Une faute : rien ne s'arrête. Sinon le bot finit ce qu'il
//     fait, s'arrête, et la nouvelle version part « à l'essai » pendant 2 minutes.
//   - Elle plante ou ne se connecte pas : la dernière version qui marchait revient, le nouveau code est gardé sur une branche.
//   - 5 plantages d'affilée : le gardien s'arrête avec le code 78, et PM2 ne relance plus. PM2 compte aussi de son côté, mais
//     seulement dans les minutes qui suivent son premier lancement (God.js, « created_at »).
// Après un plantage ou une coupure de courant : la même version repart. Après « pm2 stop » : le code du dossier, à l'essai.
//
// Messages avec index.js, à garder tels quels : une ancienne version doit pouvoir revenir.
//   reçus   : { type: 'accounts', numbers }  'opened' | 'gone' { number }  'worker' { pid, alive }  'crash' { reason }
//             'giveUp' { reason }  'told' { key }  'restart' { id, messageId }
//   envoyés : { type: 'event', id, event, reason, wait }   la réponse à 'restart'
//             { type: 'tell', key, text }                  à écrire au propriétaire, dans sa discussion avec lui-même
const path = require('path');
const { fork } = require('child_process');
const jsonFile = require('./lib/jsonFile');
const { holder } = require('./lib/unSeulBot');
const { copies } = require('./lib/gardien/copies');
const { check } = require('./lib/gardien/verification');
const { inOneLine } = require('./lib/gardien/raison');

const TRIAL_MS = Number(process.env.ESSAI_MS) || 2 * 60 * 1000;     // le temps qu'a une nouvelle version pour se connecter
const BETWEEN_MS = Number(process.env.ENTRE_MS) || 2 * 60 * 1000;   // entre deux redémarrages demandés
const STOP_MS = 80 * 1000;        // le bot finit ses envois (60 s au plus, lib/encours.js) ; ensuite il est arrêté de force
const STOP_FAILED_MS = 20 * 1000; // une version qui a planté
const STEADY_MS = 10 * 60 * 1000; // a tenu aussi longtemps : ses plantages d'avant ne comptent plus
const MAX_CRASHES = 5;
const GIVE_UP = 78;               // stop_exit_codes dans ecosystem.config.js

const project = __dirname;
const versions = copies(project);
const accounts = path.resolve(project, process.env.ACCOUNTS_DIR || 'accounts');
const stateFile = path.join(project, 'versions', 'etat.json');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (text) => console.log(`[gardien] ${text}`);

// good : la dernière version qui a marché. run : celle qui tourne. trial : à l'essai { id, commit }. clean : arrêtée exprès.
// after : ce qu'il faut me dire au retour. crashes : plantages d'affilée. askedAt, messageId : le dernier .restart fait.
const state = { good: null, run: null, trial: null, clean: true, after: null, crashes: 0, askedAt: 0, messageId: null, ...jsonFile.read(stateFile, {}) };
const save = (changes) => jsonFile.write(stateFile, Object.assign(state, changes));

let current = null;  // le bot lancé
let busy = false;    // redémarrage ou retour en arrière en cours
let leaving = false; // arrêt demandé (pm2 stop, Ctrl+C)

const canReturn = () => !!state.trial && state.good !== state.trial.id && versions.exists(state.good);
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } };

// ---------------------------------------------------------------------------
// Lancer et arrêter
// ---------------------------------------------------------------------------

function launch(id) {
    if (leaving) return;
    const child = fork(path.join(versions.dirOf(id), 'index.js'), [], {
        cwd: project, // pour lire .env
        env: { ...process.env, ACCOUNTS_DIR: accounts, GARDIEN: '1' },
        stdio: ['ignore', 'inherit', 'pipe', 'ipc']
    });
    const run = { id, child, startedAt: Date.now(), numbers: null, open: new Set(), gone: new Set(), workers: new Set(), judged: false, expected: false, reason: null, tail: '' };
    current = run;
    log(`version ${id} lancée${state.trial ? ', à l\'essai' : ''}.`);
    child.stderr.on('data', (data) => {
        process.stderr.write(data);
        run.tail = (run.tail + data).slice(-8000);
    });
    child.on('message', (message) => onMessage(run, message));
    child.on('error', (error) => console.error('[gardien] Bot injoignable :', error.message));
    run.ended = new Promise((resolve) => child.on('exit', (code, signal) => {
        // le temps de lire ses dernières lignes d'erreur
        setTimeout(() => { resolve(); onExit(run, signal || code).catch(fatal); }, 200);
    }));
    run.timer = setTimeout(() => judge(run).catch(fatal), TRIAL_MS);
}

// Arrête le bot et attend qu'il n'en reste rien : deux bots sur les mêmes sessions se déconnecteraient l'un l'autre
async function stop(run, limitMs) {
    run.expected = true;
    clearTimeout(run.timer);
    const late = setTimeout(() => {
        console.error('[gardien] Le bot ne s\'arrête pas : arrêt forcé.');
        run.child.kill('SIGKILL');
    }, limitMs);
    run.child.kill('SIGTERM');
    await run.ended;
    clearTimeout(late);
    await clearWorkers(run);
}

async function clearWorkers(run) {
    const left = () => [...run.workers].filter(isAlive);
    for (const end = Date.now() + 5000; left().length && Date.now() < end;) await sleep(100);
    for (const pid of left()) try { process.kill(pid, 'SIGKILL'); } catch (_) { /* vient de s'arrêter */ }
    while (left().length) await sleep(50);
}

// ---------------------------------------------------------------------------
// Ce que dit le bot
// ---------------------------------------------------------------------------

function onMessage(run, message) {
    if (run !== current || run.expected) return;
    const { type, number } = message || {};
    if (type === 'accounts') run.numbers = message.numbers;
    if (type === 'opened') { run.open.add(number); run.gone.delete(number); report(run); }
    if (type === 'gone') { run.gone.add(number); report(run); }
    if (type === 'worker') run.workers[message.alive ? 'add' : 'delete'](message.pid);
    if (type === 'giveUp') run.gaveUp = true;
    if (type === 'told' && state.after && message.key === keyOf(state.after)) save({ after: null });
    if (type === 'restart') onRestart(run, message).catch(fatal);
    if (type === 'crash') {
        // la raison est peut-être encore en route dans ses lignes d'erreur
        setTimeout(() => {
            run.reason = inOneLine(run.tail) || message.reason;
            if (run === current && !run.expected && canReturn()) goBack(run, `a planté : ${run.reason}`).catch(fatal);
        }, 200);
    }
}

const settled = (run) => !!run.numbers?.length && run.numbers.every((number) => run.open.has(number) || run.gone.has(number));
const keyOf = (after) => `gardien:${after.at}`;
const some = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

// Au retour : dès que tous les comptes ont répondu, ou au bout de 2 minutes avec ceux qui sont là
function report(run) {
    const { after } = state;
    if (!after || !run.open.size || !(settled(run) || run.judged)) return;
    const total = run.numbers.length, open = run.numbers.filter((number) => run.open.has(number)).length;
    const missing = run.numbers.filter((number) => !run.open.has(number)).map((number) => `+${number}`);
    const count = `${some(open, 'compte')} ${open > 1 ? 'reconnectés' : 'reconnecté'} sur ${total}.${missing.length ? ` Pas reconnecté : ${missing.join(', ')}.` : ''}`;
    const text = {
        restart: `✅ Redémarré. ${count}`,
        back: `⚠️ La nouvelle version ${after.reason}.\nJe suis revenu à celle d'avant. ${count}\nTon nouveau code n'est pas perdu : il est toujours dans le dossier du bot${after.branch ? `, et sur la branche ${after.branch}` : ''}.`,
        refused: `⚠️ Je n'ai pas lancé le nouveau code : ${after.reason}.\nJe tourne avec la version d'avant. ${count}`,
        gaveUp: `❌ Je m'étais arrêté après ${MAX_CRASHES} plantages d'affilée : ${after.reason}.\nC'est reparti. ${count}`
    }[after.kind];
    if (run.child.connected) run.child.send({ type: 'tell', key: keyOf(after), text });
}

// Fin de l'essai
async function judge(run) {
    if (run !== current || run.expected) return;
    run.judged = true;
    if (state.trial) {
        if (run.open.size) {
            save({ good: run.id, trial: null });
            versions.prune([run.id]);
            log(`version ${run.id} gardée : elle marche.`);
        } else if (canReturn()) return goBack(run, `ne s'est pas connectée en ${TRIAL_MS >= 60000 ? some(Math.round(TRIAL_MS / 60000), 'minute') : some(Math.round(TRIAL_MS / 1000), 'seconde')}`);
    }
    report(run);
}

async function goBack(run, reason) {
    if (busy || leaving) return;
    busy = true;
    log(`la version ${run.id} ${reason}. Retour à la version ${state.good}.`);
    const branch = versions.branch(state.trial.commit);
    // écrit avant l'arrêt : une coupure ici ne relance pas la version ratée
    save({ trial: null, run: state.good, crashes: 0, after: { kind: 'back', at: Date.now(), reason, branch } });
    await stop(run, STOP_FAILED_MS);
    launch(state.good);
    busy = false;
}

// Le bot s'est arrêté tout seul : PM2 relance le gardien, qui relance la même version
async function onExit(run, how) {
    if (run.expected || run !== current) return;
    clearTimeout(run.timer);
    const reason = run.reason || inOneLine(run.tail) || `arrêt sans explication (${how})`;
    if (how === GIVE_UP && !run.gaveUp) { // un autre bot tient les sessions
        await clearWorkers(run);
        process.exit(GIVE_UP);
    }
    if (canReturn()) return goBack(run, `a planté : ${reason}`);
    run.expected = true;
    await clearWorkers(run);
    if (leaving) return;
    const crashes = Date.now() - run.startedAt > STEADY_MS ? 1 : state.crashes + 1;
    if (run.gaveUp || crashes >= MAX_CRASHES) {
        save({ crashes: 0, clean: true, after: { kind: 'gaveUp', at: Date.now(), reason } });
        console.error(`[gardien] ${MAX_CRASHES} plantages d'affilée : j'arrête. Dernière raison : ${reason}`);
        process.exit(GIVE_UP);
    }
    save({ crashes });
    console.error(`[gardien] Plantage ${crashes} sur ${MAX_CRASHES} : ${reason}`);
    process.exit(1);
}

// ---------------------------------------------------------------------------
// .restart
// ---------------------------------------------------------------------------

async function onRestart(run, { id, messageId }) {
    const answer = (event, more) => { if (run.child.connected) run.child.send({ type: 'event', id, event, ...more }); };
    if (messageId && messageId === state.messageId) return answer('ignored'); // déjà fait
    if (busy || leaving) return answer('busy');
    const wait = Math.max(state.askedAt + BETWEEN_MS, state.trial ? run.startedAt + TRIAL_MS : 0) - Date.now();
    if (wait > 0) return answer('tooSoon', { wait });
    busy = true;
    let fresh, commit, problem;
    try {
        fresh = versions.take();
        commit = versions.commit();
        problem = await check(versions.dirOf(fresh));
    } catch (error) {
        console.error('[gardien] Vérification impossible :', error);
        problem = `la vérification n'a pas pu se faire (${error.message})`;
    }
    if (run !== current || run.expected || leaving) return; // le bot s'est arrêté pendant la vérification
    if (problem) {
        busy = false;
        log(`redémarrage refusé : ${problem}`);
        return answer('failed', { reason: problem });
    }
    // écrit avant l'arrêt : cette demande ne sera jamais refaite, même après une coupure
    save({
        askedAt: Date.now(), messageId, run: fresh, crashes: 0,
        trial: fresh === state.good ? null : { id: fresh, commit },
        after: { kind: 'restart', at: Date.now() }
    });
    answer('going');
    await stop(run, STOP_MS);
    launch(fresh);
    busy = false;
}

// ---------------------------------------------------------------------------
// Le démarrage du gardien
// ---------------------------------------------------------------------------

// Quelle version lancer ?
async function choose() {
    if (!state.clean && canReturn()) {
        const branch = versions.branch(state.trial.commit);
        save({ trial: null, run: state.good, after: { kind: 'back', at: Date.now(), reason: 'a été coupée pendant son essai', branch } });
        return state.good;
    }
    if (!state.clean && versions.exists(state.run)) return state.run; // plantage ou coupure de courant
    log('vérification du code...');
    const fresh = versions.take();
    const commit = versions.commit();
    const problem = await check(versions.dirOf(fresh));
    if (!problem) {
        save({ run: fresh, trial: fresh === state.good ? null : { id: fresh, commit } });
        return fresh;
    }
    console.error(`[gardien] Code refusé : ${problem}`);
    if (!versions.exists(state.good)) process.exit(GIVE_UP);
    save({ run: state.good, trial: null, after: { kind: 'refused', at: Date.now(), reason: problem } });
    return state.good;
}

async function leave() {
    if (leaving) return;
    leaving = true;
    save({ clean: true });
    if (current) await stop(current, STOP_MS);
    process.exit(0);
}

function fatal(error) {
    console.error('[gardien] Erreur :', error);
    current?.child.kill('SIGTERM');
    setTimeout(() => process.exit(1), 5000);
}

async function main() {
    process.on('SIGINT', () => leave().catch(fatal));
    process.on('SIGTERM', () => leave().catch(fatal));
    const lock = path.join(accounts, '.lock');
    for (let told = null, pid; (pid = holder(lock)); await sleep(1000)) {
        if (pid !== told) log(`le bot tourne déjà (processus ${pid}). J'attends qu'il s'arrête avant de le lancer.`);
        told = pid;
    }
    const id = await choose();
    if (leaving) return;
    save({ clean: false });
    versions.prune([id, state.good, state.trial?.id].filter(Boolean));
    launch(id);
}

main().catch(fatal);
