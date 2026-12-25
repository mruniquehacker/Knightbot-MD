// Copie ta session (session/) et tes données (data/) vers accounts/<numéro>/.
// Les originaux ne sont ni modifiés ni supprimés.
//   Arrête le bot, puis : node migrer.js
const fs = require('fs');
const path = require('path');
const { useMultiFileAuthState, migrateAuthState } = require('@whiskeysockets/baileys');
const account = require('./lib/account');
const { useSqliteAuth } = require('./lib/sqliteAuth');

const GROUP = 500; // fichiers lus en même temps

function fail(message) {
    console.error(message);
    process.exit(1);
}

// Lit la source par groupes ; un fichier illisible est compté et laissé de côté
function reader(keys, unreadable) {
    return async function* (type) {
        const ids = [];
        for await (const id of keys.listIds(type)) ids.push(id);
        for (let i = 0; i < ids.length; i += GROUP) {
            const group = ids.slice(i, i + GROUP);
            let found;
            try {
                found = await keys.get(type, group);
            } catch (_) {
                found = {};
                for (const id of group) {
                    try { Object.assign(found, await keys.get(type, [id])); }
                    catch (error) { unreadable.push(`${type} ${id} : ${error.message}`); }
                }
            }
            for (const id of group) if (found[id] !== undefined) yield [id, found[id]];
        }
    };
}

async function main({ from = __dirname } = {}) {
    const sessionDir = path.join(from, 'session');
    if (!fs.existsSync(path.join(sessionDir, 'creds.json'))) fail('Rien à copier : session/creds.json est absent.');
    try {
        process.kill(Number(fs.readFileSync(path.join(account.root(), '.lock'), 'utf8')), 0);
        fail('Le bot tourne. Arrête-le d\'abord.');
    } catch (error) {
        if (!['ENOENT', 'ESRCH'].includes(error.code)) throw error;
    }

    const source = await useMultiFileAuthState(sessionDir);
    const number = String(source.state.creds.me?.id || '').split('@')[0].split(':')[0];
    if (!source.state.creds.account || !number) fail('Cette session n\'est pas reliée à WhatsApp : rien à copier.');

    const dir = account.dirOf(number);
    const target = path.join(dir, 'session.db');
    if (fs.existsSync(target)) fail(`Déjà fait : ${target} existe. Rien n'est remplacé.`);

    // on travaille dans session.db.part : une copie interrompue ne sera jamais prise pour un compte
    const part = `${target}.part`;
    fs.mkdirSync(dir, { recursive: true });
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(part + suffix, { force: true });
    console.log(`Compte ${number} : copie de la session (plusieurs minutes si elle est grosse)...`);

    const copy = await useSqliteAuth(part);
    const unreadable = [];
    let done = 0;
    let shown = 0;
    const write = copy.state.keys.set;
    copy.state.keys.set = async (data) => {
        await write(data);
        for (const bucket of Object.values(data)) done += Object.keys(bucket).length;
        if (done - shown >= 20000) console.log(`  ${shown = done} clés copiées...`);
    };
    source.state.keys.list = reader({ ...source.state.keys }, unreadable);

    const result = await migrateAuthState({ from: source.state, to: copy.state, batchSize: GROUP, skipExisting: false });
    await copy.saveCreds();
    copy.close();
    console.log(`  ${done} clés copiées.`);

    // Une clé manquante qu'on n'explique pas par un fichier illisible : on n'installe rien
    if (result.warnings.length > unreadable.length) {
        fail(`Copie incomplète, rien n'est installé :\n${result.warnings.slice(0, 10).join('\n')}`);
    }
    if (unreadable.length) {
        console.warn(`⚠️ ${unreadable.length} fichier(s) illisible(s) ignoré(s) :\n${unreadable.slice(0, 10).join('\n')}`);
    }

    console.log('Copie des données...');
    const dataDir = path.join(dir, 'data');
    const oldData = path.join(from, 'data');
    if (fs.existsSync(oldData)) fs.cpSync(oldData, dataDir, { recursive: true });
    const oldStore = path.join(from, 'baileys_store.json');
    if (fs.existsSync(oldStore)) fs.copyFileSync(oldStore, path.join(dir, 'store.json'));

    // Le mode actuel est conservé : avant, sans réglage, le bot était public
    const modeFile = path.join(dataDir, 'messageCount.json');
    let mode = {};
    try { mode = JSON.parse(fs.readFileSync(modeFile, 'utf8')); } catch (_) { /* absent */ }
    if (typeof mode.isPublic !== 'boolean') mode.isPublic = true;
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(modeFile, JSON.stringify(mode, null, 2));

    // Média choisi avec .setmention
    try {
        const file = path.join(dataDir, 'mention.json');
        const mention = JSON.parse(fs.readFileSync(file, 'utf8'));
        const name = path.basename(mention.assetPath || '');
        if (name.startsWith('mention_custom.')) {
            fs.copyFileSync(path.join(from, 'assets', name), path.join(dataDir, name));
            fs.writeFileSync(file, JSON.stringify({ ...mention, assetPath: name }, null, 2));
        }
    } catch (error) {
        if (error.code !== 'ENOENT') console.warn('Média de .setmention non copié :', error.message);
    }

    account.prepare(number, { main: true, disabled: null });
    fs.renameSync(part, target);
    console.log(`✅ Compte ${number} prêt (mode ${mode.isPublic ? 'public' : 'privé'}). Lance : node index.js`);
    console.log('session/ et data/ sont intacts : garde-les tant que tu n\'as pas tout vérifié.');
}

if (require.main === module) {
    main().catch((error) => fail(`Copie impossible, rien n'est installé : ${error.stack || error.message}`));
}

module.exports = { main };
