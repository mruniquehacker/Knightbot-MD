// Le passage vers YouTube, commun à tous les comptes et à tous les processus du bot :
//   - une demande entière (recherche + téléchargement) attend son tour dans la file (lib/file.js) : 3 chansons et 1 vidéo à la fois ;
//   - après un blocage (« Sign in to confirm you're not a bot »), une seule demande à la fois et 2 secondes entre deux appels, pendant
//     5 minutes ; puis de nouveau 3, tout seul.
// L'état est sur disque (accounts/.youtube.json) : un redémarrage ne fait pas oublier un blocage. L'effacer rend les 3 places tout de suite.
//
//   visit(voie, tâche, { ready })   une demande entière
//   run(appel)                      un appel à YouTube ; hors d'une visite, il attend son tour comme une demande
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const account = require('./account');
const jsonFile = require('./jsonFile');
const { inLine } = require('./file');

const PLACES = { son: 3, video: 1 };
const SLOW_MS = 5 * 60 * 1000;
const GAP_MS = Number(process.env.YOUTUBE_GAP_MS ?? 2000); // entre deux appels, seulement après un blocage

const BLOCKED = /confirm (?:you.?re not a bot|it.?s you)|HTTP Error 429|Too Many Requests|rate.?limited/i;

// yt-dlp n'a pas su résoudre la protection de YouTube : c'est l'installation du serveur, pas YouTube
const SOLVER = /(?:challenge|signature) solving failed|No supported JavaScript runtime/i;
const rawText = (error) => `${error?.stderr || ''}\n${error?.message || ''}`;
// Les lignes ERROR seules : un simple avertissement ne dit pas pourquoi ça a échoué
const errorText = (error) => String(error?.stderr || '').split('\n').filter((line) => /^ERROR/.test(line)).join('\n') || String(error?.stderr?.trim() || error?.message || error || '');

const file = () => path.join(account.root(), '.youtube.json');
const read = () => jsonFile.read(file(), {}, { backup: false });
const write = (changes) => {
    try {
        jsonFile.write(file(), { ...read(), ...changes }, { backup: false, durable: false });
    } catch (error) {
        console.error('État de YouTube non enregistré :', error.message);
    }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isSlow = () => { const left = (read().slowUntil || 0) - Date.now(); return left > 0 && left <= SLOW_MS; };
// Combien de demandes de cette voie peuvent encore commencer
const places = (lane, running) => (isSlow() ? 1 - running.length : PLACES[lane] - running.filter((other) => other.lane === lane).length);

const inside = new AsyncLocalStorage();
const person = () => { try { return account.current().number; } catch { return 'bot'; } };
const visit = (lane, task, { ready } = {}) => (inside.getStore() ? task() : inLine(lane, person(), () => inside.run(true, task), { places, ready }));

async function call(task) {
    if (isSlow()) {
        const rest = (read().last || 0) + GAP_MS - Date.now();
        if (rest > 0) await sleep(Math.min(rest, GAP_MS));
    }
    try {
        return await task();
    } catch (error) {
        if (BLOCKED.test(errorText(error))) {
            error.closed = 'blocked';
            if (!isSlow()) console.error(`YouTube : ${SOLVER.test(rawText(error)) ? 'yt-dlp ne sait pas résoudre sa protection (installation à vérifier)' : 'le bot est bloqué'}. Une demande à la fois pendant 5 minutes.`);
            write({ slowUntil: Date.now() + SLOW_MS });
        }
        throw error;
    } finally {
        if (isSlow()) write({ last: Date.now() });
    }
}
const run = (task, { lane = 'son' } = {}) => visit(lane, () => call(task));

module.exports = { visit, run, isSlow, errorText, rawText, SOLVER, BLOCKED };
