// Comptes WhatsApp : un dossier par numéro, rien de partagé entre eux.
//   accounts/<numéro>/account.json   fiche du compte
//   accounts/<numéro>/session.db     session WhatsApp (SQLite)
//   accounts/<numéro>/data/          réglages et fichiers du compte
//   accounts/<numéro>/store.json     derniers messages reçus
//
// Chaque événement d'un compte est traité « dans » ce compte (run) : les modules
// trouvent ainsi leur dossier et leur mémoire sans les recevoir en paramètre.
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const PhoneNumber = require('awesome-phonenumber');
const jsonFile = require('./jsonFile');
const settings = require('../settings');

const storage = new AsyncLocalStorage();
const loaded = new Map(); // dossier -> compte

// Réglages d'un nouveau compte
const DEFAULTS = {
    'messageCount.json': {},
    'banned.json': [],
    'userGroupData.json': { antibadword: {}, antilink: {}, welcome: {}, goodbye: {}, warnings: {} },
    'warnings.json': {}
};

// Réglages de commandes supprimées le 26/12/2026 (.autostatus, .autoread, .autotyping, .areact, .pmblocker,
// .mode et les jeux) :
// effacés au démarrage, copies comprises
const RETIRED = /^(autoStatus|autoread|autotyping|pmblocker|mode|morpion|pendu|trivia)\.json(\.|$)/;
function forgetRetired(dataDir) {
    try {
        for (const name of fs.readdirSync(dataDir)) if (RETIRED.test(name)) fs.rmSync(path.join(dataDir, name), { force: true });
        const groups = path.join(dataDir, 'userGroupData.json');
        if ([groups, `${groups}.bak`].some((file) => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('"autoReaction"')))
            jsonFile.update(groups, {}, (data) => { delete data.autoReaction; }); // réécrit aussi la copie
    } catch (error) {
        console.error(`Anciens réglages non effacés (sans effet) dans ${dataDir} :`, error.message);
    }
}

const root = () => process.env.ACCOUNTS_DIR || path.join(__dirname, '..', 'accounts');

function dirOf(number) {
    // le numéro devient un nom de dossier : des chiffres, rien d'autre
    if (!/^\d{8,15}$/.test(String(number))) throw new Error(`Numéro de compte invalide : ${number}`);
    return path.join(root(), String(number));
}

function info(number) {
    const file = path.join(dirOf(number), 'account.json');
    // Fiche abîmée, sans copie : le compte reste connu, mais ne redémarre pas seul (il était peut-être
    // coupé par .unpair). Un .pair le relance sans code. Le compte du propriétaire, lui, repart.
    const lost = () => {
        const main = String(number) === settings.ownerNumber;
        const sheet = { main, disabled: main ? null : 'damaged' };
        jsonFile.write(file, sheet);
        return sheet;
    };
    try {
        return jsonFile.read(file, null, { lost });
    } catch (error) {
        console.error(`[${number}] Fiche du compte illisible :`, error.message);
        return null;
    }
}

function saveInfo(number, changes) {
    const dir = dirOf(number);
    fs.mkdirSync(dir, { recursive: true });
    const next = { main: false, disabled: null, ...info(number), ...changes };
    jsonFile.write(path.join(dir, 'account.json'), next);
    return next;
}

// Crée ce qui manque, sans jamais remplacer un fichier existant
function prepare(number, changes = {}) {
    const dataDir = path.join(dirOf(number), 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    for (const [file, content] of Object.entries(DEFAULTS)) {
        const target = path.join(dataDir, file);
        if (!fs.existsSync(target)) jsonFile.write(target, content);
    }
    forgetRetired(dataDir);
    return saveInfo(number, changes);
}

function list() {
    if (!fs.existsSync(root())) return [];
    return fs.readdirSync(root()).filter((name) => /^\d{8,15}$/.test(name) && info(name)).sort();
}

// "+228 90 00 00 00" -> "22890000000" ; null si ce n'est pas un numéro complet avec son indicatif
function readNumber(text) {
    const number = String(text || '').replace(/[\s()+.-]/g, '');
    if (!/^\d{8,15}$/.test(number)) return null;
    // un compte déjà enregistré n'est pas revalidé
    return info(number) || PhoneNumber('+' + number).isValid() ? number : null;
}

// Un compte déconnecté ou mal relié repart d'une session neuve ; l'ancienne est conservée
function setAside(number) {
    const suffix = `.ancienne-${Date.now()}`;
    for (const file of ['session.db', 'session.db-wal', 'session.db-shm']) {
        const full = path.join(dirOf(number), file);
        if (fs.existsSync(full)) fs.renameSync(full, full.replace('session.db', `session.db${suffix}`));
    }
}

// Déconnecté, refusé ou mauvais téléphone : la session ne sert plus. Un compte seulement coupé la garde.
const isSessionDead = (disabled) => ['loggedOut', 'forbidden', 'wrongNumber'].includes(disabled);

function get(number) {
    const dir = dirOf(number);
    if (!loaded.has(dir)) {
        const sheet = prepare(number);
        loaded.set(dir, {
            number: String(number), dir, dataDir: path.join(dir, 'data'),
            main: sheet.main === true, // le compte du propriétaire du serveur
            memory: new Map()
        });
    }
    return loaded.get(dir);
}

const isLoaded = (number) => loaded.has(dirOf(number));

// Efface tout le compte. Seulement pour un compte jamais lié (lib/neverLinked.js).
function erase(number) {
    const dir = dirOf(number);
    loaded.delete(dir);
    fs.rmSync(dir, { recursive: true, force: true });
}

const run = (account, task) => storage.run(account, task);

function current() {
    const account = storage.getStore();
    // Mieux vaut échouer que lire ou écrire chez un autre compte
    if (!account) throw new Error('Aucun compte en cours');
    return account;
}

const dataPath = (...parts) => path.join(current().dataDir, ...parts);

// Mémoire propre à chaque compte : const games = local(() => ({})); puis games()[id]
function local(init) {
    const key = Symbol();
    return () => {
        const { memory } = current();
        if (!memory.has(key)) memory.set(key, init());
        return memory.get(key);
    };
}

// Pour les minuteries : exécute la tâche dans chaque compte chargé
function forEach(task) {
    for (const account of loaded.values()) run(account, () => task(account));
}

module.exports = {
    root, dirOf, info, saveInfo, prepare, list, readNumber, setAside, isSessionDead,
    isLoaded, erase, get, run, current, dataPath, local, forEach
};
