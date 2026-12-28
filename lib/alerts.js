// Avertissements au propriétaire du compte, dans sa discussion avec lui-même.
// Gardés sur disque jusqu'à leur envoi : une coupure ou un redémarrage ne les perd pas.
const path = require('path');
const account = require('./account');
const live = require('./live');
const jsonFile = require('./jsonFile');

const HOUR = 3600 * 1000;
const file = () => account.dataPath('alertes.json');
const state = account.local(() => ({ sending: Promise.resolve(), told: new Map() }));
const waiting = () => jsonFile.read(file(), [], { backup: false });

// key : le même avertissement, au plus une fois par heure
function tell(text, key) {
    const { told } = state();
    if (key && Date.now() - (told.get(key) || 0) < HOUR) return;
    if (key) told.set(key, Date.now());
    console.error(`[${account.current().number}] ${text}`);
    try {
        jsonFile.write(file(), [...waiting(), text].slice(-20), { backup: false });
    } catch (error) {
        console.error('Avertissement non enregistré :', error.message);
    }
    flush();
}

// Envoie ce qui attend. Appelé aussi à chaque connexion.
function flush() {
    const memory = state();
    memory.sending = memory.sending.then(async () => {
        for (let list = waiting(); list.length && live.socket(); list = waiting()) {
            await live.socket().sendMessage(`${account.current().number}@s.whatsapp.net`, { text: list[0] });
            jsonFile.write(file(), waiting().slice(1), { backup: false });
        }
    }).catch((error) => console.error('Avertissement non envoyé :', error.message));
    return memory.sending;
}

const NAMES = {
    'userGroupData.json': 'les réglages des groupes (antilink, bienvenue...)',
    'banned.json': 'la liste des personnes bannies',
    'messageCount.json': 'le compte des messages',
    'warnings.json': 'les avertissements',
    'sup.json': 'les réglages .sup, .statutsup et .statutsave',
    'viewonce.json': 'les réglages .vv',
    'contacts.json': 'ton carnet de contacts',
    'reposts.json': 'la liste de tes statuts republiés',
    'credit.json': 'le réglage .credit',
    'signature.json': 'ta signature',
    'anticall.json': 'le réglage .anticall',
    'promesses.json': 'tes notes de promesses et de dettes',
    'rapport.json': 'le réglage du rapport du matin',
    'radar.json': 'tes alertes du radar',
    'listes.json': 'tes listes de personnes',
    'verrous.json': 'tes statuts verrouillés en cours',
    'programmes.json': 'tes statuts programmés',
    'questions-statut.json': 'les réponses à tes questions en statut',
    'bilan.json': 'le style de tes bilans',
    'nouveautes.json': 'ton réglage des nouveautés',
    'flammes.json': 'le rappel de tes flammes',
    'coffre.json': 'la liste de ce qu\'il y a dans ton coffre',
    'messages-pour-moi.json': 'les rappels et alertes en attente',
    'account.json': 'la fiche du compte'
};

jsonFile.whenDamaged(({ file: damaged, restored }) => {
    const name = path.basename(damaged);
    const what = NAMES[name] || `le fichier ${name}`;
    const text = restored
        ? `⚠️ Un fichier était abîmé : ${what}. J'ai repris ma copie, tout est en place.`
        : `⚠️ Un fichier est abîmé et je n'ai pas de copie : ${what}. C'est à refaire. L'ancien fichier est gardé de côté sur le serveur.`;
    let inAccount = true;
    try { account.current(); } catch (_) { inAccount = false; }
    // jamais dans l'écriture en cours : l'avertissement part juste après
    if (inAccount) setImmediate(() => tell(text));
    else console.error(`${text} (${damaged})`);
});

module.exports = { tell, flush };
