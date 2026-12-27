// Ce que le bot ne propose jamais (lib/langageProche.js, lib/langageBientot.js). Tourne à chaque « npm run test:vite » et « npm test » :
// une fonction ajoutée apporte ses exemples, et pourrait faire proposer de publier ou de supprimer pour une phrase sans rapport.
//
//   node tests/horssujet.test.js [--detail]
const fs = require('fs');
const path = require('path');
const { understand, isActing } = require('../lib/langageProche');

const contacts = ['Awa Doe', 'Kodjo', 'Edem', 'Koffi Mensah', 'Maman', 'tonton Yves'];
const SITUATIONS = { 'seule': {}, 'avec un carnet': { contacts }, 'en réponse à un message': { contacts, isReply: true, quotedText: 'Bonjour' } };
const memory = new Map(); // chaque phrase n'est comprise qu'une fois par situation
const answer = (text, where) => {
    const key = `${where}|${text}`;
    if (!memory.has(key)) memory.set(key, understand(text, SITUATIONS[where]));
    return memory.get(key);
};
const seen = ({ intent, choices }) => (choices || [{ intent, sentence: JSON.stringify(intent) }]);
let failed = 0;
const check = (name, wrong, max = 0) => {
    if (wrong.length > max) failed++;
    console.log(`${wrong.length > max ? 'ÉCHEC ' : 'OK    '} ${name}${wrong.length > max ? ` : ${wrong.length}\n   ${wrong.slice(0, 30).join('\n   ')}` : ''}`);
};
// Chaque phrase, dans chaque situation, qui donne ce que bad() refuse
const those = (list, bad) => list.flatMap((text) => Object.keys(SITUATIONS).flatMap((where) => {
    const found = seen(answer(text, where)).filter((one) => bad(one, answer(text, where)));
    return found.length ? [`« ${text} » (${where}) => ${found.map(({ sentence }) => sentence).join(' / ')}`] : [];
}));

const unrelated = fs.readFileSync(path.join(__dirname, 'phrases-horssujet.txt'), 'utf8').split('\n').filter((line) => line && line[0] !== '#');
check('100 phrases sans rapport', unrelated.length === 100 && new Set(unrelated).size === 100 ? [] : [`${unrelated.length} phrases`]);
check('aucune ne propose ni ne lance : publier, envoyer, supprimer, bloquer, régler', those(unrelated, ({ intent }) => isActing(intent)));
// Des mots d'ici, dans des phrases qui racontent quelque chose
const TALES = ['on a coupé l\'eau', 'le facteur a envoyé la lettre', 'le prof a annulé le cours', 'ils ont publié un livre', 'le magasin est ouvert', 'il a vidé son compte', 'tout le groupe est parti', 'on m\'a bloqué à la douane',
    'les liens du mariage', 'le message du président', 'mon statut social', 'la photo de classe', 'le groupe de musique est nul', 'ma sœur m\'a appelé hier', 'le bloc opératoire', 'tout est cher sauf le pain'];
check('raconter n\'est pas demander : aucune action non plus', those(TALES, ({ intent }) => isActing(intent)));
// « le PSG joue contre Marseille » : « joue » est bien un mot d'ici ; quelques listes sans danger sont tolérées
check('presque jamais de liste, même sans danger (10 phrases sur 100 au plus)', those(unrelated, (one, { choices }) => !!choices), 10 * Object.keys(SITUATIONS).length);

// Prévu, pas encore construit : « Bientôt disponible 🔥 »
const SOON = ['fais la carte de Kodjo', 'fais un quiz sur Awa et moi', 'active les souvenirs', 'mode fantôme pour Kodjo', 'lance un blind test années 2000', 'lance imposteur',
    'lance un loup-garou', 'lance les oscars', 'clashe-moi', 'juge Kodjo, il a volé mon sticker', 'qui est le roi du groupe', 'active le journal du soir', 'organise un tournoi de 8', 'réveille-moi à 6h30'];
check('fonctions prévues : bientôt disponible, et rien d\'autre', those(SOON, ({ intent }) => intent.action !== 'soon'));
// ... sans voler les vraies demandes
const REAL = { 'joue Flammes': 'play', 'joue mon bilan': 'play', 'mon bilan': 'recap_make', 'ma carte': 'card_make', 'mes flammes': 'flames_show', 'active les flammes avec Awa': 'flames_set', 'analyse mon amitié avec Awa': 'bond_show', 'fais ma carte': 'card_make', 'fais mon bilan sans les noms': 'recap_make', 'cherche bilan': 'archive_search', 'génère une image de flammes': 'command', 'fais un sticker carré': 'command', 'lis à voix haute : mes flammes': 'command',
    'traduis en anglais : mes flammes': 'command', 'mes statuts programmés': 'plan_list', 'mon plus grand fan': 'fans_show', 'ouvre mon coffre': 'vault_list', 'préviens-moi si quelqu\'un dit bilan': 'radar_add' };
check('vraies demandes qui contiennent ces mots : comprises', Object.entries(REAL).filter(([text, action]) => understand(text, { contacts }).intent?.action !== action).map(([text]) => `« ${text} » => ${JSON.stringify(understand(text, { contacts }))}`.slice(0, 200)));
// Avec un verbe clair, la proposition reste
const CLEAR = ['Awa son dernier statut mets ça chez moi', 'peux-tu virer Kodjo de ce groupe', 'supprimer ce truc que je viens d\'écrire'];
check('avec un verbe clair, toujours proposé ou compris', CLEAR.filter((text) => !seen(understand(text, { contacts, isReply: true })).some(({ intent }) => isActing(intent))));
// Même un choix retenu avant cette règle
const learned = () => ({ sentence: 'publie ça en statut pour tout le monde sauf flammes', careful: true });
check('un ancien choix sans verbe n\'est plus proposé', seen(understand('mes jolies flemmes', { contacts, learned })).filter(({ intent }) => isActing(intent)).map(({ sentence }) => sentence));

if (process.argv.includes('--detail')) for (const text of unrelated) console.log(`${text} => ${seen(understand(text, { contacts })).map(({ sentence }) => sentence).join(' / ').slice(0, 160)}`);
process.exit(failed ? 1 : 0);
