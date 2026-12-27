// Une session jamais liée ne sert à rien : elle est effacée après un .pair raté, et au démarrage.
// Un compte qui a été lié un jour n'est jamais effacé : dans le doute, on garde tout.
const fs = require('fs');
const path = require('path');
const account = require('./account');
const { useSqliteAuth } = require('./sqliteAuth');

// Liée : WhatsApp a signé le compte de l'appareil. « registered » ne suffit pas : Baileys le met
// dès qu'un code est tapé sur le téléphone, même faux. Même règle que Baileys (validateConnection).
const isLinked = (creds) => !!(creds.account || creds.signalIdentities?.length);

// Étape d'une liaison dans les logs, avec l'heure
const log = (number, text) => console.log(`[${number}] [liaison] ${new Date().toLocaleString('fr-FR')} : ${text}`);

// Fichiers écrits seulement par un compte connecté
const TRACES = ['contacts.json', 'sync.json', 'status-privacy.json'];
function wasLinked(number) {
    const sheet = account.info(number);
    const dir = account.dirOf(number);
    return !!(sheet?.main || sheet?.linked || sheet?.lid) || account.isSessionDead(sheet?.disabled) || sheet?.disabled === 'damaged'
        || fs.readdirSync(dir).some((name) => name.startsWith('session.db.ancienne'))
        || TRACES.some((name) => fs.existsSync(path.join(dir, 'data', name)));
}

// À appeler quand la base de la session est fermée. Renvoie 'erased', 'kept' (déjà lié un jour) ou null (rien à faire).
async function clean(number) {
    const sheet = account.info(number);
    if (!sheet || sheet.main) return null;
    const file = path.join(account.dirOf(number), 'session.db');
    const exists = fs.existsSync(file);
    if (exists) {
        const auth = await useSqliteAuth(file); // illisible : lève une erreur, et rien n'est effacé
        auth.close();
        if (isLinked(auth.state.creds)) return null;
    }
    if (wasLinked(number)) {
        if (exists) account.setAside(number);
        if (!sheet.disabled) account.saveInfo(number, { disabled: 'notLinked' });
        if (exists) log(number, 'Session jamais liée mise de côté. Les réglages de cet ancien compte sont gardés.');
        return 'kept';
    }
    if (account.isLoaded(number)) account.run(account.get(number), () => require('./archive').close());
    account.erase(number);
    log(number, 'Session jamais liée : dossier effacé.');
    return 'erased';
}

const safely = (number) => clean(number).catch((error) =>
    console.error(`[${number}] Session non vérifiée, rien n'est effacé :`, error.message));

module.exports = { isLinked, log, clean: safely };
