// Avant de lancer un code : est-il bien écrit (node --check sur chaque fichier), et toutes les commandes se chargent-elles ?
// Le chargement à blanc (lib/aBlanc.js) se fait dans la copie à vérifier : sans compte, sans Internet, rien n'est lancé.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { filesIn } = require('./copies');
const { inOneLine } = require('./raison');

const TOGETHER = 4; // le bot tourne pendant la vérification : ne pas prendre tout l'ordinateur

const node = (args, options) => new Promise((resolve) => {
    execFile(process.execPath, args, { timeout: 60000, killSignal: 'SIGKILL', maxBuffer: 4e6, ...options },
        (error, stdout, stderr) => resolve({ error, stdout, stderr }));
});

// null si tout va bien, sinon le problème en une ligne
async function check(dir) {
    const files = filesIn(dir).filter((name) => name.endsWith('.js')).sort();
    let problem = null;
    await Promise.all(Array.from({ length: TOGETHER }, async () => {
        while (files.length && !problem) {
            const name = files.shift();
            const { error, stderr } = await node(['--check', path.join(dir, name)]);
            if (error) problem ||= error.killed ? `${name} : la vérification ne finit pas` : inOneLine(stderr) || `${name} : fichier refusé par Node`;
        }
    }));
    if (problem) return problem;

    const accounts = fs.mkdtempSync(path.join(os.tmpdir(), 'mawubot-a-blanc-'));
    try {
        const { GARDIEN, NODE_CHANNEL_FD, ...env } = process.env;
        const { error, stdout, stderr } = await node([path.join(dir, 'lib', 'aBlanc.js')], { cwd: dir, env: { ...env, ACCOUNTS_DIR: accounts } });
        const answer = /^A-BLANC (.*)$/m.exec(stdout);
        if (answer) return JSON.parse(answer[1]);
        if (error?.killed) return 'les commandes ne finissent pas de se charger (plus d\'une minute)';
        return inOneLine(stderr) || 'les commandes ne se chargent pas';
    } finally {
        fs.rmSync(accounts, { recursive: true, force: true });
    }
}

module.exports = { check };
