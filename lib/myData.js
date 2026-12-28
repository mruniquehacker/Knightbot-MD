// « Qu'est-ce que tu gardes sur moi ? » et « efface toutes mes données » : tout ce que le bot a retenu
// des conversations de ce compte, où que ce soit sur le disque.
const account = require('./account');
const archive = require('./archive');
const messageStore = require('./messageStore');
const jsonFile = require('./jsonFile');
const nameSearch = require('./nameSearch');
const stores = require('./lightweight_store');
const phrases = require('./phrases');
const choix = require('./choix');
const envois = require('./envois');
const sondage = () => require('../commands/question');
const coffre = () => require('../commands/coffre');
const promesses = () => require('../commands/promesses'); // chargé au besoin : il dépend lui-même des autres commandes

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('fr-FR').replace(/\s/g, ' ')} ${n > 1 ? many : one}`;
const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10).split('-').reverse().join('/');
const size = (bytes) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} Ko` : `${Math.round(bytes / 1024 / 1024)} Mo`);

const KEPT = 'ton coffre (pour le vider : « .bot vide mon coffre »), tes listes de personnes, tes statuts programmés ou verrouillés, tes réglages, tes alertes, ton carnet de contacts, tes reposts des dernières 24 h et la liaison avec WhatsApp';

function describe() {
    const { messages, edited, deleted, since, days } = archive.stats();
    const media = messageStore.usage();
    const { learned, missed } = phrases.counts();
    return [
        '🗄️ *Ce que je garde sur toi*',
        '',
        `💬 Le texte de tes discussions : ${plural(messages, 'message')}, dont ${plural(edited, 'modifié')} et ${plural(deleted, 'supprimé')}. ` +
        `Je les garde ${days} jours, depuis le ${dateOf(since)}.`,
        `📎 Pour les récupérer s'ils sont supprimés : ${plural(media.messages.count + media.deleted.count, 'message')} avec leurs médias (3 jours), ` +
        `${plural(media.statuses.count, 'statut')} et ${plural(media.mine.count, 'statut')} à toi (24 h), ${plural(media.viewonce.count, 'vue unique', 'vues uniques')} (14 jours). En tout : ${size(media.bytes)}.`,
        `🗣️ Tes phrases « .bot » : ${plural(missed, 'phrase ratée', 'phrases ratées')} (30 jours, sans les noms) et ${plural(learned, 'choix retenu', 'choix retenus')}.`,
        `🎵 Les chansons et vidéos envoyées (24 h) ou refusées par toi (30 jours) : ${choix.count().sent + choix.count().refused}.`,
        `💰 ${plural(promesses().count(), 'promesse ou dette notée', 'promesses ou dettes notées')}, jusqu'à ce que tu dises que c'est réglé.`,
        '📊 Des compteurs, sans limite de durée : combien de messages, avec qui, à quelle heure ; combien de réponses, de rires et de réactions ; combien de fois chaque emoji ; combien de statuts tes contacts publient. Jamais ce qui est écrit. Les départs et changements de tes groupes, et qui a lu tes messages. Qui a vu tes statuts : 30 jours.',
        `📬 ${plural(sondage().count(), 'réponse')} à tes questions en statut (30 jours).`,
        `🔐 Ton coffre : ${plural(coffre().usage().count, 'chose')} (${coffre().usage().room}), jusqu'à ce que tu l'effaces.`,
        `📇 ${plural(nameSearch.getContacts().length, 'contact')} et tes réglages.`,
        '',
        'Tout est sur le serveur du bot, dans ton dossier à toi. Aucun autre utilisateur du bot n\'y a accès.',
        '',
        'Changer la durée : « .bot garde mes messages 7 jours » (7, 30 ou 90).',
        'Tout effacer : « .bot efface toutes mes données ».'
    ].join('\n');
}

const question = () => '⚠️ *Effacer toutes tes données ?*\n\n' +
    'J\'efface pour toujours : le texte gardé de tes discussions, les messages modifiés ou supprimés, les médias, statuts et vues uniques en réserve, tes phrases ratées et tes choix retenus, tes chansons envoyées ou refusées, les réponses à tes questions en statut, tes notes de promesses et de dettes avec leurs rappels, et tous tes compteurs (bilan, carte, amitié, flammes, .topmembers).\n' +
    'Un message reçu avant maintenant ne pourra donc plus être récupéré s\'il est supprimé.\n\n' +
    `Je garde : ${KEPT}. Rien ne change sur ton téléphone.\n\nRéponds *oui* pour effacer (5 minutes).`;

// Chaque partie est effacée même si une autre échoue ; la réponse ne dit « fait » que si tout est vide
function erase() {
    const parts = {
        'l\'archive des textes': () => archive.erase(),
        'les médias, statuts et vues uniques': () => messageStore.clear(),
        'les derniers messages reçus': () => stores.current().clear(),
        'les phrases ratées et les choix retenus': () => phrases.erase(),
        'les chansons envoyées ou refusées': () => choix.erase(),
        'les promesses et les dettes notées': () => promesses().erase(),
        'les réponses à tes questions': () => sondage().erase(),
        'les rappels en attente': () => envois.erase(),
        'les compteurs': () => jsonFile.write(account.dataPath('messageCount.json'), {})
    };
    const failed = [];
    for (const [what, task] of Object.entries(parts)) {
        try {
            task();
        } catch (error) {
            console.error(`Effacement impossible (${what}) :`, error.message);
            failed.push(`${what} (${archive.reasonOf(error)})`);
        }
    }
    if (failed.length) return `❌ Tout n'est pas effacé. Il reste : ${failed.join(', ')}. Réessaie, ou regarde le terminal du bot.`;
    return `✅ C'est effacé, j'ai vérifié : il ne reste rien de tes discussions.\nJ'ai gardé ${KEPT}.\nJe recommence à zéro avec les prochains messages.`;
}

module.exports = { describe, question, erase, plural, dateOf };
