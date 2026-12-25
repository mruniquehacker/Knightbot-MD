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
const PhoneNumber = require('awesome-phonenumber');
const settings = require('./settings');
const account = require('./lib/account');

const PER_PROCESS = Number(process.env.ACCOUNTS_PER_PROCESS) || 25;
const START_DELAY_MS = Number(process.env.START_DELAY_MS ?? 3000);
const lockFile = () => path.join(account.root(), '.lock');

function fail(message) {
    console.error(message);
    process.exit(1);
}

function parseNumber(text) {
    const number = String(text || '').replace(/[\s()+.-]/g, '');
    const wellFormed = /^\d{8,15}$/.test(number);
    // un compte déjà enregistré n'est pas revalidé
    if (!wellFormed || (!account.info(number) && !PhoneNumber('+' + number).isValid())) {
        fail(`Numéro invalide : « ${text} ». Donne l'indicatif puis le numéro, par exemple 22890123456.`);
    }
    return number;
}

const ask = (text) => new Promise((resolve) => {
    if (!process.stdin.isTTY) return resolve('');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(text, (answer) => { rl.close(); resolve(answer.trim()); });
});

// Deux bots sur les mêmes sessions se déconnecteraient l'un l'autre
function lock() {
    fs.mkdirSync(account.root(), { recursive: true });
    try {
        const pid = Number(fs.readFileSync(lockFile(), 'utf8'));
        if (pid && pid !== process.pid) {
            process.kill(pid, 0); // lève une erreur si ce processus n'existe plus
            fail(`Le bot tourne déjà (processus ${pid}). Arrête-le d'abord.`);
        }
    } catch (error) {
        if (!['ENOENT', 'ESRCH'].includes(error.code)) throw error;
    }
    fs.writeFileSync(lockFile(), String(process.pid));
    process.on('exit', () => { try { fs.rmSync(lockFile(), { force: true }); } catch (_) { } });
}

// Un compte déconnecté ou mal relié repart d'une session neuve ; l'ancienne est conservée
function setAside(number) {
    const suffix = `.ancienne-${Date.now()}`;
    for (const file of ['session.db', 'session.db-wal', 'session.db-shm']) {
        const full = path.join(account.dirOf(number), file);
        if (fs.existsSync(full)) fs.renameSync(full, full.replace('session.db', `session.db${suffix}`));
    }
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
        if (account.info(toAdd)?.disabled) {
            setAside(toAdd);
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

    const numbers = account.list().filter((number) => {
        const { disabled } = account.info(number);
        if (disabled) console.log(`[${number}] désactivé (${disabled}) : ignoré.`);
        return !disabled;
    });
    if (!numbers.length) fail('Aucun compte actif. Ajoute-en un : node index.js --add <numéro>');

    const workers = new Set();
    let stopping = false;

    function launch(shard, delayMs, failures = 0) {
        const options = JSON.stringify({ numbers: shard, linkNumber, pairingCode, delayMs });
        const child = fork(path.join(__dirname, 'worker.js'), [options], { cwd: __dirname });
        const startedAt = Date.now();
        workers.add(child);
        child.on('exit', (code, signal) => {
            workers.delete(child);
            if (stopping || code === 0) {
                if (!workers.size && !restarts) process.exit(0);
                return;
            }
            // plantage : ce processus seul est relancé, de plus en plus lentement
            const next = Date.now() - startedAt > 10 * 60 * 1000 ? 1 : failures + 1;
            const wait = Math.min(5 * 60 * 1000, 1000 * 2 ** next);
            console.error(`Processus arrêté (${signal || code}). Relance dans ${wait / 1000} s.`);
            restarts++;
            setTimeout(() => { restarts--; launch(shard, 0, next); }, wait);
        });
    }
    let restarts = 0;

    for (let i = 0; i < numbers.length; i += PER_PROCESS) {
        // les processus démarrent l'un après l'autre, pas tous ensemble
        launch(numbers.slice(i, i + PER_PROCESS), i * START_DELAY_MS);
    }

    const shutdown = (signal) => {
        stopping = true;
        for (const child of workers) child.kill(signal);
        setTimeout(() => process.exit(0), 5000).unref();
        if (!workers.size) process.exit(0);
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => fail(`Démarrage impossible : ${error.stack || error.message}`));
