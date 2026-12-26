const assert = require('assert');
const { parse, complete, describe } = require('../lib/langage');
const last = (count) => ({ type: 'last', count });
const J = 'Jonathan';
// [phrase, résultat attendu (partiel ; target = nom, 'ALL' ou 'HERE'), options]
const cases = [
    // Republier
    ['.bot republie les 3 derniers statuts de Jonathan', { action: 'repost', selection: last(3), target: J }],
    ['.bot republie le dernier statut de Jonathan', { action: 'repost', selection: last(1), target: J }],
    ['.bot reposte moi le dernier de 2pac', { action: 'repost', selection: last(1), target: '2pac' }],
    ['.bot reposte-moi les deux derniers de 2pac', { action: 'repost', selection: last(2), target: '2pac' }],
    ['.bot reposte moi tous les statuts actuels de 2pac', { action: 'repost', selection: { type: 'all' }, target: '2pac' }],
    ['.bot reposte moi le 4 de 2pac', { action: 'repost', selection: { type: 'index', index: 4 }, target: '2pac' }],
    ['.bot reposte le premier statut de Conseiller Financier', { action: 'repost', selection: { type: 'first', count: 1 }, target: 'Conseiller Financier' }],
    ['.bot republie le troisième statut de Zita la prankeuse', { action: 'repost', selection: { type: 'index', index: 3 }, target: 'Zita la prankeuse' }],
    ['.bot il faut republier le statut de Jonathan stp', { action: 'repost', selection: last(1), target: J }],
    ['.bot tu peux republier les 2 derniers statuts de Jonathan ?', { action: 'repost', selection: last(2), target: J }],
    ['.bot repost the last 3 status of Jonathan', { action: 'repost', selection: last(3), target: J }],
    ['.bot republi le dernié statu de Jonathan', { action: 'repost', target: J }],
    ['.bot reublie le dernier statut de Jonathan', { action: 'repost', selection: last(1), target: J }],
    ['.bot riposte le dernier statut de Jonathan', { action: 'repost', target: J }],
    ['.bot republie les statuts de Jonathan', { action: 'repost', target: J, missing: 'count' }],
    ['.bot republie tous les statuts', { action: 'repost', missing: 'target' }],
    ['.bot republie ce statut', { action: 'repost', mode: 'reply' }, { isReply: true }],
    ['.bot republie', { action: 'repost', mode: 'reply' }, { isReply: true }],
    ['.bot republie ce statut', { action: 'repost', missing: 'reply' }],
    ['.bot ne republie pas les statuts de Jonathan', { action: 'unknown' }],
    ['.bot arrête de republier les statuts de Jonathan', { action: 'unknown' }],
    // Annuler un repost
    ['.bot supprime le dernier statut republié', { action: 'repost_cancel', selection: last(1) }],
    ['.bot annule le repost', { action: 'repost_cancel', selection: last(1) }],
    ['.bot supprime le statut que tu as reposté', { action: 'repost_cancel', selection: last(1), target: undefined }],
    ['.bot enlève tous les statuts que tu as republiés', { action: 'repost_cancel', selection: { type: 'all' } }],
    ['.bot supprime les 2 derniers reposts', { action: 'repost_cancel', selection: last(2) }],
    // Enregistrer les statuts
    ['.bot enregistre tous les statuts de Jonathan', { action: 'status_save', mode: 'auto', on: true, includeCurrent: true, target: J }],
    ['.bot enregistre-moi les statuts de ce contact', { action: 'status_save', mode: 'auto', on: true, target: 'HERE' }],
    ['.bot sauvegarde tous les statuts', { action: 'status_save', mode: 'auto', on: true, target: 'ALL' }],
    ['.bot enregistre les statuts de tout le monde', { action: 'status_save', on: true, target: 'ALL' }],
    ['.bot enregistre les statuts de tous mes contacts', { action: 'status_save', on: true, target: 'ALL' }],
    ['.bot enregistre tous les statuts sauf ceux de Paul et Awa', { action: 'status_save', on: true, target: 'ALL', except: ['Paul', 'Awa'] }],
    ['.bot enregistre le dernier statut de Jonathan', { action: 'status_save', mode: 'once', selection: last(1), target: J }],
    ['.bot récupère les 3 derniers statuts de Jonathan', { action: 'status_save', mode: 'once', selection: last(3), target: J }],
    ['.bot enregistre le statut de Jonathan', { action: 'status_save', mode: 'once', selection: last(1), target: J }],
    ['.bot enregistre tous les statuts actuels de Jonathan', { action: 'status_save', mode: 'once', selection: { type: 'all' }, target: J }],
    ['.bot enregistre ce statut', { action: 'status_save', mode: 'reply' }, { isReply: true }],
    [".bot n'enregistre plus les statuts de Jonathan", { action: 'status_save', on: false, target: J }],
    ['.bot n’enregistre plus les statuts de Jonathan', { action: 'status_save', on: false, target: J }],
    ['.bot enregistre plus les statuts de Jonathan', { action: 'status_save', on: false, target: J }],
    [".bot arrête d'enregistrer les statuts de Jonathan", { action: 'status_save', on: false, target: J }],
    ['.bot désactive la sauvegarde des statuts pour Jonathan', { action: 'status_save', on: false, target: J }],
    ['.bot désactive la sauvegarde des statuts', { action: 'status_save', on: false, target: 'ALL' }],
    ['.bot réactive les statuts de Jonathan', { action: 'status_save', on: true, target: J }],
    ['.bot enregitre tous les satuts de Jonathan', { action: 'status_save', on: true, target: J }],
    ['.bot enregistre les statuts de Godwin 🔥💯🚀', { action: 'status_save', target: 'Godwin 🔥💯🚀' }],
    ['.bot enregistre les statuts du contact Jean-Paul', { action: 'status_save', target: 'Jean-Paul' }],
    ['.bot enregistre les statuts de +228 98 32 46 34', { action: 'status_save', target: '+228 98 32 46 34' }],
    ['.bot statuts de Jonathan', { action: 'status_save', missing: 'action' }],
    // Supprimés et vues uniques
    ['.bot récupère les statuts supprimés de Jonathan', { action: 'status_deleted', on: true, target: J }],
    ['.bot coupe les messages supprimés pour ce groupe', { action: 'message_deleted', on: false, target: 'HERE' }],
    ['.bot désactive les messages supprimés du groupe Désordre', { action: 'message_deleted', on: false, target: 'Désordre' }],
    ['.bot active les messages supprimés', { action: 'message_deleted', on: true, target: 'ALL' }],
    ['.bot désactive les statuts supprimés', { action: 'status_deleted', on: false, target: 'ALL' }],
    ['.bot récupère les vues uniques de Jonathan', { action: 'view_once', on: true, target: J }],
    ['.bot active les vues uniques automatiques pour Jonathan', { action: 'view_once', on: true, target: J }],
    ['.bot désactive les vues uniques ici', { action: 'view_once', on: false, target: 'HERE' }],
    ['.bot récupère cette vue unique', { action: 'view_once', mode: 'reply' }, { isReply: true }],
    // Pièges trouvés en essayant des phrases imprévues
    [".bot n'oublie pas d'enregistrer les statuts de Paul", { action: 'status_save', mode: 'auto', on: true, target: 'Paul' }],
    ['.bot envoie moi les statuts de Jonathan', { action: 'status_save', mode: 'once', selection: { type: 'all' }, target: J }],
    ['.bot télécharge les statuts de Jonathan', { action: 'status_save', mode: 'once', selection: { type: 'all' }, target: J }],
    ['.bot enregistre les statuts de Premier Amour', { action: 'status_save', mode: 'auto', target: 'Premier Amour' }],
    ['.bot republie le dernier statut public de Jonathan', { action: 'repost', selection: last(1), target: J }],
    ['.bot reposte Ange de Lomé', { action: 'repost', target: 'Ange de Lomé' }],
    ['.bot republie les 2 derniers statuts de Ange de Lomé', { action: 'repost', selection: last(2), target: 'Ange de Lomé' }],
    ['.bot reposte le dernier de Jonathan et enregistre les prochains', { action: 'unknown', missing: 'single' }],
    ['.bot stop saving status of Awa', { action: 'status_save', on: false, target: 'Awa' }],
    ['.bot récupère le dernier message supprimé de Paul', { action: 'message_deleted', mode: 'once', selection: last(1), target: 'Paul' }],
    ['.bot désactive tout', { action: 'unknown' }],
    ['.bot balance le son de Himra', { action: 'play', query: 'Himra' }],
    // Mention quand on reposte mes statuts
    ['.bot active la mention quand on reposte mes statuts', { action: 'credit', on: true }],
    ['.bot désactive la mention quand on reposte mes statuts', { action: 'credit', on: false }],
    ['.bot ne mets plus la mention sur mes statuts', { action: 'credit', on: false }],
    ['.bot enlève le crédit sur mes statuts', { action: 'credit', on: false }],
    ['.bot supprime la mention quand on republie mes statuts', { action: 'credit', on: false }],
    ['.bot ajoute la mention quand on republie mes statuts', { action: 'credit', on: true }],
    ['.bot active la mention quand je reposte Paul', { action: 'unknown' }],
    ['.bot republie le dernier statut de Crédit Agricole', { action: 'repost', target: 'Crédit Agricole', selection: last(1) }],
    ['.bot désactive les statuts de Crédit Agricole', { action: 'status_save', on: false, target: 'Crédit Agricole' }],
    ['.bot joue la mention', { action: 'play', query: 'la mention' }],
    // Appels : on = refuser
    ['.bot refuse mes appels', { action: 'calls', on: true, target: 'ALL', except: undefined }],
    ['.bot refuse tous les appels stp', { action: 'calls', on: true, target: 'ALL' }],
    ['.bot refuse les appels sauf ceux de maman', { action: 'calls', on: true, target: 'ALL', except: ['maman'] }],
    ['.bot refuse les appels sauf ceux de maman et de Paul', { action: 'calls', on: true, target: 'ALL', except: ['maman', 'Paul'] }],
    ['.bot refuse les appels de Paul', { action: 'calls', on: true, target: 'Paul' }],
    ['.bot n’accepte plus les appels', { action: 'calls', on: true, target: 'ALL' }],
    ['.bot accepte de nouveau les appels', { action: 'calls', on: false, target: 'ALL' }],
    ['.bot accepte à nouveau mes appels', { action: 'calls', on: false, target: 'ALL' }],
    ['.bot accepte les appels de maman', { action: 'calls', on: false, target: 'maman' }],
    ['.bot ne refuse plus les appels', { action: 'calls', on: false, target: 'ALL' }],
    ['.bot arrête de refuser les appels', { action: 'calls', on: false, target: 'ALL' }],
    ['.bot refuse les appels quand je dors', { action: 'unknown' }],
    ['.bot joue refuse mes appels', { action: 'play', query: 'refuse mes appels' }],
    ['.bot republie le dernier statut de Appels Gratuits', { action: 'repost', target: 'Appels Gratuits' }],
    // Musique, liens, reste
    ['.bot joue moi Tiakola cœur de pirate', { action: 'play', query: 'Tiakola cœur de pirate' }],
    ['.bot il faut jouer Tiakola', { action: 'play', query: 'Tiakola' }],
    ['.bot play Tiakola', { action: 'play', query: 'Tiakola' }],
    ['.bot jooue Tiakola', { action: 'play', query: 'Tiakola' }],
    ['.bot mets le son de Tiakola', { action: 'play', query: 'Tiakola' }],
    ['.bot joue La vie est belle', { action: 'play', query: 'La vie est belle' }],
    [".bot joue l'enfer du dernier statut", { action: 'play', query: "l'enfer du dernier statut" }],
    ['.bot télécharge https://vm.tiktok.com/abc/', { action: 'download', url: 'https://vm.tiktok.com/abc/' }],
    ['.bot', { action: 'menu' }],
    ['.bot aide', { action: 'menu' }],
    ['.bot prépare-moi une sauce gombo', { action: 'unknown' }],
    ['.bot supprime Jonathan', { action: 'unknown' }]
];
let failed = 0;
for (const [text, want, options] of cases) {
    const got = parse(text, options);
    const flat = { ...got, target: got.target && (got.target.type === 'name' ? got.target.name : got.target.type.toUpperCase()) };
    try { for (const key of Object.keys(want)) assert.deepStrictEqual(flat[key], want[key], key); if (!('missing' in want)) assert.strictEqual(got.missing, undefined, 'missing'); }
    catch (e) { failed++; console.log('ÉCHEC', text, '\n   ', JSON.stringify(got)); }
    if (process.argv.includes('-v')) console.log(text, '=>', describe(got));
}
const step = complete(complete(parse('.bot republie les statuts'), 'Jonathan'), 'les 2');
try { assert.strictEqual(step.missing, undefined); assert.strictEqual(step.target.name, J); assert.deepStrictEqual(step.selection, last(2)); } catch (e) { failed++; console.log('ÉCHEC dialogue', step); }
console.log(`${cases.length + 1 - failed}/${cases.length + 1} réussis`);
process.exit(failed ? 1 : 0);
