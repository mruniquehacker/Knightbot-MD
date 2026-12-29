/**
 * MawuLabs Bot
 * Copyright (c) 2024 Professor
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the MIT License.
 *
 * Credits:
 * - Baileys Library by @adiwajshing
 * - Pair Code implementation inspired by TechGod143 & DGXEON
 */
// Superviseur : répartit les comptes entre des processus et les relance s'ils tombent.
//   node index.js                        démarre tous les comptes
//   node index.js --add 22890000000      ajoute un compte et le relie (QR code)
//   node index.js --pairing-code         liaison par code à 8 caractères au lieu du QR code
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { fork } = require('child_process');
const settings = require('./settings');
const account = require('./lib/account');
const neverLinked = require('./lib/neverLinked');
const { holder } = require('./lib/unSeulBot');
const coupures = require('./lib/coupures');

const PER_PROCESS = Number(process.env.ACCOUNTS_PER_PROCESS) || 25;
const START_DELAY_MS = Number(process.env.START_DELAY_MS ?? 3000);
const RETRY_MS = Number(process.env.RELANCE_MS) || 1000;
const MAX_CRASHES = 5;
const STOP_MS = 70 * 1000; // le temps de finir les envois (60 s au plus, lib/encours.js)
const ALREADY = 78; // un autre bot tourne : PM2 ne doit pas insister
// Lancé par gardien.js, qui redémarre et revient en arrière. Les messages échangés sont décrits là-bas.
const managed = process.env.GARDIEN === '1' && !!process.send;
const tellKeeper = (message) => { if (managed && process.connected) process.send(message); };
const lockFile = () => path.join(account.root(), '.lock');

function fail(message, code = 1) {
    console.error(message);
    process.exit(code);
}

function parseNumber(text) {
    return account.readNumber(text)
        || fail(`Numéro invalide : « ${text} ». Donne l'indicatif puis le numéro, par exemple 22890123456.`);
}

const ask = (text) => new Promise((resolve) => {
    if (!process.stdin.isTTY) return resolve('');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(text, (answer) => { rl.close(); resolve(answer.trim()); });
});

// Deux bots sur les mêmes sessions se déconnecteraient l'un l'autre
function lock() {
    fs.mkdirSync(account.root(), { recursive: true });
    const pid = holder(lockFile());
    if (pid) fail(`Le bot tourne déjà (processus ${pid}). Arrête-le d'abord.`, ALREADY);
    fs.writeFileSync(lockFile(), String(process.pid));
    process.on('exit', () => { try { fs.rmSync(lockFile(), { force: true }); } catch (_) { } });
}

async function prepareAccounts() {
    const args = process.argv.slice(2);
    const addAt = args.indexOf('--add');
    const toAdd = addAt >= 0 ? parseNumber(args[addAt + 1]) : null;

    if (!account.list().length) {
        if (fs.existsSync(path.join(__dirname, 'session', 'creds.json')) && !process.env.ACCOUNTS_DIR) {
            fail('Une session existe déjà dans session/. Copie-la d\'abord dans accounts/ : node migrer.js');
        }
        const number = toAdd || parseNumber(await ask(`Numéro WhatsApp du bot [${settings.ownerNumber}] : `) || settings.ownerNumber);
        account.prepare(number, { main: true });
    } else if (toAdd) {
        const disabled = account.info(toAdd)?.disabled;
        if (disabled) {
            if (account.isSessionDead(disabled)) account.setAside(toAdd);
            account.saveInfo(toAdd, { disabled: null });
        }
        account.prepare(toAdd);
    }
    return { linkNumber: toAdd, pairingCode: args.includes('--pairing-code') };
}

async function main() {
    process.chdir(__dirname);
    lock();
    const { linkNumber, pairingCode } = await prepareAccounts();

    // avant tout processus : personne d'autre n'a ouvert ces sessions
    for (const number of account.list()) if (number !== linkNumber) await neverLinked.clean(number);

    const numbers = account.list().filter((number) => {
        const { disabled } = account.info(number);
        if (disabled) console.log(`[${number}] désactivé (${disabled}) : ignoré.`);
        return !disabled;
    });
    if (!numbers.length) fail('Aucun compte actif. Ajoute-en un : node index.js --add <numéro>');

    tellKeeper({ type: 'accounts', numbers });

    const shards = new Set(); // un processus et ses comptes
    const requests = new Map(); // demandes .pair et .unpair en cours : qui a demandé, qui s'en occupe
    const online = new Set(); // les comptes connectés en ce moment (.comptes)
    let stopping = false;
    let restarts = 0;
    let nextRequest = 0;

    const send = (child, message) => {
        try {
            if (child?.connected) child.send(message);
        } catch (error) {
            console.error('Message à un processus non envoyé :', error.message);
        }
    };

    const tellOwner = (message) => {
        const holder = [...shards].find((shard) => shard.child && shard.numbers.includes(settings.ownerNumber));
        send(holder?.child, message);
    };
    const outages = coupures.watch({
        numbers, startMs: numbers.length * (START_DELAY_MS + 1000),
        tell: (key, text) => tellOwner({ type: 'tell', key, text })
    });

    function launch(shard, delayMs, failures = 0) {
        // un compte coupé (.unpair) ou effacé (jamais lié) entre-temps ne redémarre pas
        shard.numbers = shard.numbers.filter((number) => { const sheet = account.info(number); return sheet && !sheet.disabled; });
        const options = JSON.stringify({ numbers: shard.numbers, linkNumber, pairingCode, delayMs });
        const child = fork(path.join(__dirname, 'worker.js'), [options], { cwd: __dirname });
        const startedAt = Date.now();
        shard.child = child;
        shards.add(shard);
        tellKeeper({ type: 'worker', pid: child.pid, alive: true });
        child.on('message', (message) => control(shard, message));
        child.on('error', (error) => console.error('Processus injoignable :', error.message));
        child.on('exit', (code, signal) => {
            shard.child = null;
            for (const number of shard.numbers) online.delete(number);
            tellKeeper({ type: 'worker', pid: child.pid, alive: false });
            for (const [id, request] of requests) {
                if (request.to !== shard) continue;
                requests.delete(id);
                if (request.cut) { send(request.from, { type: 'event', id: request.id, event: 'stopped' }); continue; } // arrêté avec son processus : bien coupé
                send(request.from, { type: 'event', id: request.id, event: 'failed', reason: 'le processus du compte s\'est arrêté' });
            }
            if (stopping || code === 0) {
                shards.delete(shard);
                if (stopping ? ![...shards].some((other) => other.child) : !shards.size && !restarts) process.exit(0);
                return;
            }
            for (const number of shard.numbers) outages.closed(number);
            // plantage : ce processus seul est relancé, de plus en plus lentement
            const next = Date.now() - startedAt > 10 * 60 * 1000 ? 1 : failures + 1;
            tellKeeper({ type: 'crash', reason: `processus arrêté (${signal || code})` });
            // lancé par le gardien : jamais de boucle. Les autres processus, eux, continuent.
            if (managed && next >= MAX_CRASHES) {
                console.error(`${MAX_CRASHES} plantages d'affilée : abandon des comptes ${shard.numbers.join(', ')}.`);
                shards.delete(shard);
                if (shards.size || restarts) {
                    for (const number of shard.numbers) outages.gone(number, 'crashed');
                    return;
                }
                tellKeeper({ type: 'giveUp' });
                return setTimeout(() => process.exit(ALREADY), 200);
            }
            const wait = Math.min(5 * 60 * 1000, RETRY_MS * 2 ** next);
            console.error(`Processus arrêté (${signal || code}). Relance dans ${wait / 1000} s.`);
            restarts++;
            setTimeout(() => { restarts--; if (!stopping) launch(shard, 0, next); }, wait);
        });
    }

    // .pair et .unpair : demandes d'un processus, et réponses de celui qui s'en occupe
    function control(shard, message) {
        if (stopping) return;
        if (message.type === 'opened') online.add(message.number);
        if (['closed', 'gone'].includes(message.type)) online.delete(message.number);
        if (message.type === 'closed') return outages.closed(message.number);
        if (message.type === 'opened') outages.opened(message.number);
        if (message.type === 'gone') outages.gone(message.number, message.why);
        if (message.type === 'told') outages.told(message.key);
        if (['opened', 'gone', 'told'].includes(message.type)) return tellKeeper(message);
        if (message.type === 'event') {
            const request = requests.get(message.id);
            if (!request) return;
            if (message.event !== 'code') requests.delete(message.id);
            return send(request.from, { ...message, id: request.id });
        }
        if (message.type !== 'request') return;

        if (message.action === 'restart') {
            if (!managed) return send(shard.child, { type: 'event', id: message.id, event: 'alone' });
            const id = ++nextRequest;
            requests.set(id, { from: shard.child, id: message.id, to: null });
            return tellKeeper({ type: 'restart', id, messageId: message.number });
        }

        if (message.action === 'online') return send(shard.child, { type: 'event', id: message.id, event: 'online', numbers: [...online] });

        const number = account.readNumber(message.number);
        const answer = (event, reason) => send(shard.child, { type: 'event', id: message.id, event, reason });
        if (!number) return answer('failed', 'numéro invalide');
        const holder = [...shards].find((other) => other.numbers.includes(number));

        if (message.action === 'unpair') {
            const sheet = account.info(number);
            if (!sheet) return answer('failed', 'ce numéro n\'a pas de compte');
            if (sheet.main) return answer('failed', 'c\'est le compte principal');
            if (sheet.disabled === 'unpaired' && !holder) return answer('already');
            account.saveInfo(number, { disabled: 'unpaired' }); // reste coupé après un redémarrage
            outages.gone(number);
            if (holder) {
                holder.numbers = holder.numbers.filter((other) => other !== number);
            }
            console.log(`[${number}] coupé (.unpair). Sa session est gardée.`);
            if (!holder?.child) return answer('stopped');
            // « coupé » seulement quand son processus l'a vraiment arrêté
            const id = ++nextRequest;
            requests.set(id, { from: shard.child, id: message.id, to: holder, cut: true });
            return send(holder.child, { type: 'stop', id, number });
        }

        if (message.action === 'pair') {
            if (holder && !holder.child) return answer('failed', 'son processus redémarre, réessaie dans une minute');
            let target = holder || [...shards].find((other) => other.child && other.numbers.length < PER_PROCESS);
            if (!target) launch(target = { numbers: [] }, 0);
            if (!target.numbers.includes(number)) target.numbers.push(number);
            const id = ++nextRequest;
            requests.set(id, { from: shard.child, id: message.id, to: target });
            send(target.child, { type: 'pair', id, number });
        }
    }

    for (let i = 0; i < numbers.length; i += PER_PROCESS) {
        // les processus démarrent l'un après l'autre, pas tous ensemble
        launch({ numbers: numbers.slice(i, i + PER_PROCESS) }, i * START_DELAY_MS);
    }

    // les réponses du gardien à .restart, et ce qu'il me fait dire
    if (managed) {
        process.on('message', (message) => {
            if (message?.type === 'tell') return tellOwner(message);
            if (message?.type !== 'event') return;
            const request = requests.get(message.id);
            requests.delete(message.id);
            send(request?.from, { ...message, id: request?.id });
        });
        process.on('disconnect', () => shutdown('SIGTERM')); // plus de gardien : PM2 en relance un, qui relancera le bot
    }

    const shutdown = (signal) => {
        if (stopping) return;
        stopping = true;
        const children = () => [...shards].filter((shard) => shard.child);
        for (const shard of children()) shard.child.kill(signal);
        setTimeout(() => {
            for (const shard of children()) shard.child.kill('SIGKILL');
            process.exit(0);
        }, STOP_MS).unref();
        if (!children().length) process.exit(0);
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => fail(`Démarrage impossible : ${error.stack || error.message}`));
