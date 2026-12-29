// Comprend les phrases adressées au bot (".bot republie les 3 derniers statuts de Jonathan").
// Mots-clés uniquement : aucune IA, aucun réseau, aucun accès à WhatsApp. Ce module ne fait
// qu'analyser le texte ; l'exécution et la recherche du contact restent au code appelant.
//
// parse(texte, { isReply }) renvoie :
//   action    'repost' | 'repost_cancel' | 'status_save' | 'status_deleted' | 'message_deleted'
//             | 'view_once' | 'calls' | 'play' | 'download' | 'credit' | 'menu' | 'unknown'
//             (credit : mention de mon nom quand on reposte MES statuts ; calls : on = les refuser)
//             | 'message_edited' (réglage ; mode 'once' : la liste)
//             | 'archive_search' : recherche et détecteur de mytho
//             | 'archive_deleted' : ce qui a été supprimé ou modifié
//             | 'data_show' | 'data_erase' | 'data_keep' : la mémoire du bot, voir lib/langageMemoire.js
//             | 'missed_show' | 'choices_forget' : les phrases ratées, mes choix retenus (lib/phrases.js)
//             | 'status_send' : mes statuts, envoyés à quelqu'un, voir lib/langageStatuts.js
//             | 'promise_list' | 'promise_add' | 'promise_done' : ce qu'on me doit, voir lib/langagePromesses.js
//             | 'report_now' | 'report_set' | 'report_state' : le rapport du matin, voir lib/langageRapport.js
//             | 'seen_show' : qui a lu mon message sans répondre, voir lib/langageVu.js
//             | 'moves_show' : qui a quitté le groupe, voir lib/langageSorties.js
//             | 'recap_make' : mon bilan en image, voir lib/langageBilan.js
//             | 'wrap_make' : mon année en plusieurs images, mes 10 contacts, mes 10 groupes, mes statuts, voir lib/langageWrapped.js
//             | 'card_make' : ma carte de joueur, voir lib/langageCarte.js
//             | 'bond_show' : mon amitié avec quelqu'un, voir lib/langageAmitie.js
//             | 'flames_show' | 'flames_set' : mes flammes et leur rappel, voir lib/langageFlammes.js
//             | 'news_show' | 'news_set' | 'news_send' : les nouveautés du bot, voir lib/langageNouveautes.js
//             | 'close_show' : qui ne m'écrit plus, premier message, réactions, voir lib/langageProches.js
//             | 'radar_add' | 'radar_off' | 'radar_list' : ce que je surveille, voir lib/langageRadar.js
//             | 'command' : une commande (.imagine, .kick...), voir lib/langageCommandes.js ; .pair, .unpair, .comptes : lib/langageComptes.js
//   on        true / false pour les réglages
//   mode      'auto' (réglage permanent) | 'once' (une seule fois) | 'reply' (message cité)
//   selection { type: 'last'|'first', count } | { type: 'index', index } | { type: 'all' }
//   target    { type: 'all' } | { type: 'here' } | { type: 'name', name, names, kind }
//   except    noms à exclure ("sauf Paul")
//   missing   ce qu'il faut demander avant d'agir : 'target' | 'count' | 'action' | 'reply' | 'words'
//             (ask : la question, si elle est propre à cette phrase)
//   guessed   vrai : le verbe qui publie ou supprime était mal écrit. Deviné : à proposer, jamais à lancer
//   loose     vrai : « mets … », « lance … » : une chanson, faute de mieux
//   said      vrai : « joue … » : tout ce qui suit est un titre
//
// Une phrase non comprise ici est comparée aux exemples de data-langage/ par lib/langageProche.js.

const { parseMemory } = require('./langageMemoire');
const { parseCommand } = require('./langageCommandes');
const { parseSend, receiverOf } = require('./langageStatuts');
const { parsePromise } = require('./langagePromesses');
const { parseReport } = require('./langageRapport');
const { parseRadar } = require('./langageRadar');
const { parseSeen } = require('./langageVu');
const { parseMoves } = require('./langageSorties');
const { parseSurvey } = require('./langageQuestion');
const { parseVault } = require('./langageCoffre');
const { parseFans } = require('./langageFans');
const { parsePlan } = require('./langageProgramme');
const { parsePublish } = require('./langagePublier');
const { parseRecap } = require('./langageBilan');
const { parseCard } = require('./langageCarte');
const { parseWrapped } = require('./langageWrapped');
const { parseBond } = require('./langageAmitie');
const { parseFlames } = require('./langageFlammes');
const { parseClose } = require('./langageProches');
const { parseNews } = require('./langageNouveautes');
const { parseAccounts } = require('./langageComptes');

const VERBS = {
    repost: 'repost reposte reposter repostes reposte republie republier republies republi repartage repartager riposte ripostes publie publier partage partager',
    save: 'enregistre enregistrer enregistres sauvegarde sauvegarder sauvegardes sauve sauver garde garder save saving',
    fetch: 'recupere recuperer recuperes recup telecharge telecharger envoie envoyer donne donner montre montrer',
    on: 'active activer actives reactive reactiver allume enable remets remettre',
    off: 'desactive desactiver desactives coupe couper arrete arreter arretes stop stoppe disable enleve enlever retire retirer',
    cancel: 'annule annuler supprime supprimer supprimes efface effacer delete cancel',
    play: 'joue jouer joues jouez play ecouter ecoute',
    softplay: 'mets mettre lance lancer balance balancer',
    help: 'menu aide help commandes'
};
const VERB_OF = new Map();
for (const [kind, words] of Object.entries(VERBS)) for (const w of words.split(' ')) VERB_OF.set(w, kind);

const set = (s) => new Set(s.split(' '));
const STATUS = set('statut statuts status statue statues statu story stories storys storie');
const STATUS_PLURAL = set('statuts status statues stories storys');
const MESSAGE = set('message messages msg msgs sms');
const DELETED = set('supprime supprimes supprimee supprimees supprimer efface effaces effacee effacees deleted');
const EDITED = set('modifie modifies modifiee modifiees edite edites editee editees');
const REPOSTED = set('repost reposts reposte repostes repostee republie republies republiee republiees repartage repartages');
const SAVING_NOUN = set('sauvegarde sauvegardes enregistrement enregistrements');
const LAST = set('dernier derniers derniere dernieres last latest recent recents');
const FIRST = set('premier premiers premiere premieres first');
const ALL = set('tous toutes tout toute all');
const CURRENT = set('actuel actuels actuelle actuelles');
const LINK = set('de du des d chez pour of from');
const NEGATION = set('plus pas jamais');
const CUT = set('quand lorsque parce car puis ensuite');
const FILLER = set('le la les l un une des de du d a au aux chez pour dans sur avec moi me m nous toi te t stp svp please merci faut il elle que qu qui je j veux voudrais aimerais peux peut pourrais tu vous ne n pas plus jamais ceux celui celle celles tel contact groupe group mon ma mes ton ta tes son maintenant automatiquement automatique automatiques auto toujours the of from for my s est es as ai c ce cet cette ces on va vas bot bro frere et alors donc bien juste aussi ete vient viens dernierement stories tout de suite');
const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, one: 1, two: 2, three: 3, four: 4, five: 5 };
const ORDINALS = { deuxieme: 2, second: 2, seconde: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, sixieme: 6, septieme: 7, huitieme: 8, neuvieme: 9, dixieme: 10 };

const normalize = (text) => String(text || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function tokenize(text) {
    return String(text || '')
        .replace(/[’‘`´]/g, "'")
        .replace(/(^|[\s,;])(qu|[ldnjmstc])'(?=\p{L})/giu, "$1$2' ")
        .replace(/-(moi|nous|toi|le|la|les|lui)(?=$|[\s,;.!?])/giu, ' $1')
        .replace(/avant[\s-]dernier/giu, 'avantdernier')
        .split(/\s+/)
        .filter(Boolean)
        .map((raw) => ({ raw, n: normalize(raw), used: false }));
}

// Distance de Damerau-Levenshtein (lettre oubliée, ajoutée, changée ou inversée).
function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
    }
    return d[a.length][b.length];
}

// Verbe mal orthographié. En cas d'égalité entre deux sens différents, on ne devine pas.
function fuzzyVerb(word) {
    if (word.length < 5 || FILLER.has(word)) return null;
    const limit = word.length >= 8 ? 2 : 1;
    let best = limit + 1;
    let kinds = new Set();
    for (const [verb, kind] of VERB_OF) {
        if (verb.length < 4 || verb[0] !== word[0]) continue;
        const score = distance(word, verb);
        if (score < best) { best = score; kinds = new Set([kind]); } else if (score === best) kinds.add(kind);
    }
    return best <= limit && kinds.size === 1 ? [...kinds][0] : null;
}

const isStatus = (t) => STATUS.has(t.n) || (t.n.length >= 5 && t.n[0] === 's' && distance(t.n, 'statuts') <= 1) || t.n === 'satut' || t.n === 'satuts';
const use = (...tokens) => tokens.forEach((t) => { if (t) t.used = true; });

function findObject(tokens) {
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        const next = tokens[i + 1];
        const after = tokens[i + 2];
        if (t.n === 'vv' || t.n === 'viewonce') { use(t); return { type: 'view_once', index: i, plural: true }; }
        if ((/^vues?$/.test(t.n) && /^uniques?$/.test(next?.n)) || (t.n === 'view' && next?.n === 'once')) {
            use(t, next);
            return { type: 'view_once', index: i, plural: /s$/.test(t.n) };
        }
        if (isStatus(t) || MESSAGE.has(t.n)) {
            const status = isStatus(t);
            const deleted = [next, after].find((x, k) => x && DELETED.has(x.n) && (k === 0 || FILLER.has(next.n) || /^ete$/.test(next.n)));
            const edited = !status && [next, after].find((x, k) => x && EDITED.has(x.n) && (k === 0 || FILLER.has(next.n)));
            if (edited) { use(t, edited); return { type: 'message_edited', index: i, plural: true }; }
            const plural = status ? STATUS_PLURAL.has(t.n) || /s$/.test(t.n) : /s$/.test(t.n);
            if (deleted) { use(t, deleted); return { type: status ? 'status_deleted' : 'message_deleted', index: i, plural }; }
            const before = tokens[i - 1];
            if (before?.n === 'deleted') { use(t, before); return { type: status ? 'status_deleted' : 'message_deleted', index: i, plural }; }
            if (status) { use(t); return { type: 'status', index: i, plural }; }
        }
        if (/^(supprimes|effaces|supprimees)$/.test(t.n) && tokens[i - 1]?.n === 'les') { use(t); return { type: 'message_deleted', index: i, plural: true }; }
    }
    return null;
}

const numberOf = (t) => (t && !t.used ? (/^\d{1,2}$/.test(t.n) ? Number(t.n) : NUMBERS[t.n]) : undefined);

function findSelection(tokens, object) {
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.used) continue;
        if (t.n === 'avantdernier') { use(t); return { type: 'before_last' }; }
        if (LAST.has(t.n) || FIRST.has(t.n)) {
            // "les statuts de Premier Amour" : ici "Premier" fait partie du nom.
            if (object && i > object.index && LINK.has(tokens[i - 1]?.n) && tokens[i + 1] && !FILLER.has(tokens[i + 1].n)) continue;
            const type = LAST.has(t.n) ? 'last' : 'first';
            const near = [tokens[i - 1], tokens[i + 1]].find((x) => numberOf(x) !== undefined);
            use(t);
            if (near) { const count = numberOf(near); use(near); return { type, count }; }
            if (/s$/.test(t.n) || (object?.plural && t.n === 'last')) return { type, count: null };
            return { type, count: 1 };
        }
        const ordinal = ORDINALS[t.n] || Number((/^(\d{1,2})(e|eme|ieme|er|nd|rd|th)$/.exec(t.n) || [])[1]);
        if (ordinal) { use(t); return { type: 'index', index: ordinal }; }
        const n = numberOf(t);
        if (n !== undefined && /^\d+$/.test(t.n) && /^(le|numero|no|n)$/.test(tokens[i - 1]?.n)) { use(t, tokens[i - 1]); return { type: 'index', index: n }; }
        const nextIsObject = object && (i + 1 === object.index);
        if (n !== undefined && nextIsObject && !(n === 1 && /^une?$/.test(t.n))) { use(t); return { type: 'last', count: n }; }
    }
    return null;
}

function cleanName(tokens, afterObject = false) {
    let list = tokens.slice();
    // « le statut de mon frère » : une personne. Ailleurs, « mon frère » est une politesse.
    const kin = list.findIndex((t, i) => /^(frere|bro)$/.test(t.n) && /^(mon|ton|son|notre|my)$/.test(list[i - 1]?.n) && LINK.has(list[i - 2]?.n));
    if (kin >= 0) return [list[kin], ...list.slice(kin + 1).filter((t) => !FILLER.has(t.n))].map((t) => t.raw).join(' ').replace(/[\s,;:.!?"«»]+$/g, '');
    // "statut public de Jonathan" : ce qui précède "de" qualifie le statut, pas la personne.
    const of = list.findIndex((t) => /^(de|du|d|of|from)$/.test(t.n));
    if (afterObject && of > 0 && of < list.length - 1 && !FILLER.has(list[0].n)) list = list.slice(of + 1);
    const link = list.map((t) => /^(pour|chez)$/.test(t.n)).lastIndexOf(true);
    if (link >= 0 && link < list.length - 1) list = list.slice(link + 1);
    const cut = list.findIndex((t) => CUT.has(t.n));
    if (cut >= 0) list = list.slice(0, cut);
    while (list.length && FILLER.has(list[0].n)) list.shift();
    while (list.length && FILLER.has(list[list.length - 1].n)) list.pop();
    return list.map((t) => t.raw).join(' ').replace(/^[\s,;:"«»]+|[\s,;:.!?"«»]+$/g, '').trim();
}

// "Paul, Jonathan et Awa" -> 3 noms. Le nom entier est gardé à part : "Awa et Fils" peut être un contact.
const splitNames = (name) => name.split(/\s*,\s*|\s+(?:et|and|&)\s+/i).map((s) => s.replace(/^(de|du|des|chez|pour)\s+/i, '').trim()).filter(Boolean);

function findTarget(tokens, hasObject = false) {
    const at = (i) => tokens[i]?.n;
    for (let i = 0; i < tokens.length; i++) {
        if (at(i) === 'tout' && at(i + 1) === 'le' && at(i + 2) === 'monde') { use(tokens[i], tokens[i + 1], tokens[i + 2]); return { type: 'all' }; }
        if (/^(everyone|everybody)$/.test(at(i))) { use(tokens[i]); return { type: 'all' }; }
        if (/^contacts$/.test(at(i))) {
            use(tokens[i]);
            for (let k = 1; k <= 2; k++) if (tokens[i - k] && (ALL.has(at(i - k)) || FILLER.has(at(i - k)))) use(tokens[i - k]);
            return { type: 'all' };
        }
        if (at(i) === 'ici' || at(i) === 'here') { use(tokens[i]); return { type: 'here' }; }
        if (/^(ce|cette|cet|this)$/.test(at(i)) && /^(groupe|group|chat|discussion|conversation|contact)$/.test(at(i + 1))) {
            use(tokens[i], tokens[i + 1]);
            return { type: 'here' };
        }
    }
    const kind = tokens.some((t) => /^groupe?$/.test(t.n)) ? 'group' : tokens.some((t) => t.n === 'contact') ? 'contact' : undefined;
    const runs = [];
    let run = null;
    tokens.forEach((t, i) => {
        if (t.used) { run = null; return; }
        if (!run) { run = { tokens: [], start: i }; runs.push(run); }
        run.tokens.push(t);
    });
    const found = runs.map((r) => ({ name: cleanName(r.tokens, hasObject && r.start > 0), linked: r.tokens.some((t) => LINK.has(t.n)) })).filter((r) => r.name);
    if (!found.length) return null;
    // Le nom suit normalement "de", "chez" ou "pour" ; à défaut, on prend le dernier morceau.
    const pick = found.filter((r) => r.linked).pop() || found[found.length - 1];
    return { type: 'name', name: pick.name, names: splitNames(pick.name), ...(kind && { kind }) };
}

function playQuery(tokens, index) {
    let rest = tokens.slice(index + 1);
    while (rest.length && /^(moi|nous|stp|svp)$/.test(rest[0].n)) rest.shift();
    const noun = rest.slice(0, 3).findIndex((t) => /^(son|sons|musique|chanson|titre|morceau|song|music)$/.test(t.n));
    if (noun >= 0 && rest.slice(0, noun).every((t) => /^(le|la|un|une|l|du|de|the)$/.test(t.n))) {
        const cut = rest.slice(noun + 1);
        while (cut.length && /^(de|du|d)$/.test(cut[0].n)) cut.shift();
        if (cut.length) rest = cut;
    }
    while (rest.length && /^(stp|svp|please|merci)$/.test(rest[rest.length - 1].n)) rest.pop();
    return rest.map((t) => t.raw).join(' ').replace(/(\b(?:qu|[ldnjmstc])') /giu, '$1').replace(/^[\s,:]+/, '').trim();
}

// "active la mention quand on reposte mes statuts". Le verbe doit porter sur la mention :
// "republie les statuts de Crédit Agricole" parle d'un contact.
function findCredit(tokens) {
    const at = tokens.findIndex((t) => /^(mentions?|credits?)$/.test(t.n));
    const verb = tokens.findIndex((t) => ['on', 'off', 'cancel', 'softplay'].includes(VERB_OF.get(t.n)) || /^(ajoute|ajouter)$/.test(t.n));
    if (at < 0 || verb < 0 || verb > at || !tokens.slice(verb + 1, at).every((t) => FILLER.has(t.n))) return null;
    const rest = tokens.slice(at + 1);
    const about = rest.some((t) => isStatus(t) || VERB_OF.get(t.n) === 'repost' || REPOSTED.has(t.n));
    const kind = VERB_OF.get(tokens[verb].n);
    if (kind === 'softplay' && !about) return null; // "mets Mention" : un titre
    // "quand je reposte Paul" : ce réglage appartient à Paul, pas à moi
    if (rest.some((t, i) => t.n === 'je' && VERB_OF.get(rest[i + 1]?.n) === 'repost')) return { action: 'unknown' };
    const negated = tokens.slice(0, verb).some((t) => /^(ne|n)$/.test(t.n)) || NEGATION.has(tokens[verb + 1]?.n);
    return { action: 'credit', on: !negated && kind !== 'off' && kind !== 'cancel' };
}

// "refuse les appels sauf ceux de maman", "accepte de nouveau les appels". on : les refuser.
const REFUSE = set('refuse refuser refuses rejette rejeter rejettes bloque bloquer decline decliner');
const ACCEPT = set('accepte accepter acceptes autorise autoriser laisse laisser');
function findCalls(tokens, except, badExcept) {
    const at = tokens.findIndex((t) => /^appels?$/.test(t.n));
    let verb = tokens.findIndex((t) => REFUSE.has(t.n) || ACCEPT.has(t.n));
    if (verb < 0) verb = tokens.findIndex((t) => ['on', 'off'].includes(VERB_OF.get(t.n)));
    if (verb < 0 || verb > at) return null;
    const between = tokens.slice(verb + 1, at);
    if (!between.every((t) => FILLER.has(t.n) || ALL.has(t.n) || /^(nouveau|encore|refus)$/.test(t.n))) return null;

    const { n } = tokens[verb];
    const refusal = between.some((t) => t.n === 'refus'); // "active le refus des appels"
    let on = REFUSE.has(n) || (!ACCEPT.has(n) && (VERB_OF.get(n) === 'on') === refusal);
    const before = tokens.slice(0, verb);
    if (before.some((t) => /^(ne|n)$/.test(t.n) || VERB_OF.get(t.n) === 'off') || NEGATION.has(tokens[verb + 1]?.n)) on = !on;

    const rest = tokens.slice(at + 1);
    // "quand je dors" : je ne sais pas le faire, et tout refuser serait autre chose
    if (badExcept || rest.some((t) => CUT.has(t.n))) return { action: 'unknown' };
    return { action: 'calls', mode: 'auto', on, target: findTarget(rest) || { type: 'all' }, ...(except.length && { except }) };
}

function parse(text, { isReply = false, hasMedia = false, quotedText = '', contacts = [], vault = [], survey = false, now = Date.now() } = {}) {
    const input = String(text || '').replace(/^\s*\.\s*bot\b[\s,:]*/i, '').trim();
    if (!input) return { action: 'menu' };
    const plain = input.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s-]+/g, ' ').replace(/[ ?!.]+$/, '');
    if (/^(?:(?:montre|donne|affiche|liste|envoie|voir)(?: moi)? )?(?:les |mes )?phrases? (?:ratees?|(?:non|pas) comprises?)$/.test(plain)) return { action: 'missed_show' };
    if (/^(?:oublie|efface|supprime) (?:tous )?mes choix$/.test(plain)) return { action: 'choices_forget' };
    const watched = parseNews(input) || parseAccounts(input) || parseWrapped(input, { now }) || parseVault(input, { vault, isReply, hasMedia }) || parseSurvey(input, { survey, isReply, hasMedia, quotedText, now }) || parsePromise(input, { now }) || parseReport(input, { now }) || parseFans(input) || parseBond(input) || parseRecap(input, { now }) || parseCard(input, { now }) || parseFlames(input) || parseClose(input) || parseSeen(input) || parseMoves(input, { now }) || parseRadar(input) || parsePlan(input, { now, isReply, hasMedia }) || parsePublish(input, { now, isReply, hasMedia });
    if (watched) return { ...watched, sure: true };
    const command = parseCommand(input, { isReply, hasMedia, quotedText });
    if (command) return command;
    const url = (/https?:\/\/\S+/i.exec(input) || [])[0];
    if (url && !/chat\.whatsapp\.com/i.test(url)) return { action: 'download', url };

    // "n'oublie pas de ..." est une demande, pas une négation.
    let tokens = tokenize(input.replace(/^(n[’']\s*)?oublie[sz]?\s+pas\s+(de\s+|d[’']\s*)?/i, ''));

    // "joue ..." en premier : tout ce qui suit est un titre, même s'il contient "statut" ou "dernier".
    const lead = tokens.findIndex((t) => !FILLER.has(t.n));
    const leadKind = lead >= 0 ? VERB_OF.get(tokens[lead].n) || fuzzyVerb(tokens[lead].n) : null;
    if (leadKind === 'play') {
        const query = playQuery(tokens, lead);
        return query ? { action: 'play', query, said: true } : { action: 'play', missing: 'query' };
    }

    // « mon statut » et « à Josias », avant tout ce qui prend un nom pour l'auteur du statut
    const send = parseSend(tokens, { isReply, contacts, now, isStatus, verbOf: (word) => VERB_OF.get(word) });
    if (send) return send.refused || send.missing ? { ...send, text: input } : send;

    const memory = parseMemory(tokens, { distance, now });
    if (memory) return memory.action === 'unknown' ? { ...memory, text: input } : memory;

    const credit = findCredit(tokens);
    if (credit) return credit.action === 'unknown' ? { ...credit, text: input } : credit;

    // "sauf Paul et Awa"
    let except = [];
    const exceptAt = tokens.findIndex((t, i) => /^(sauf|excepte|except|hormis)$/.test(t.n) || (t.n === 'part' && tokens[i - 1]?.n === 'a'));
    if (exceptAt > 0) {
        except = splitNames(cleanName(tokens.slice(exceptAt + 1)));
        tokens = tokens.slice(0, tokens[exceptAt].n === 'part' ? exceptAt - 1 : exceptAt);
    }

    const calls = findCalls(tokens, except, exceptAt > 0 && !except.length);
    if (calls) return calls.action === 'unknown' ? { ...calls, text: input } : calls;

    const object = findObject(tokens);
    const verbs = [];
    tokens.forEach((t, index) => { if (!t.used && VERB_OF.has(t.n)) verbs.push({ kind: VERB_OF.get(t.n), index, t }); });
    let guessed = false;
    // « supprine le dernier repost » : le verbe est mal écrit, et « repost » n'est pas un ordre de publier
    if (verbs.length && lead >= 0 && !verbs.some((v) => v.index <= lead) && ['cancel', 'off'].includes(leadKind) && tokens[lead]) {
        verbs.unshift({ kind: leadKind, index: lead, t: tokens[lead] });
        guessed = true;
    }
    if (!verbs.length) {
        const limit = object ? tokens.length : 3;
        for (let i = 0; i < Math.min(limit, tokens.length); i++) {
            const kind = tokens[i].used ? null : fuzzyVerb(tokens[i].n);
            if (kind) { verbs.push({ kind, index: i, t: tokens[i] }); guessed = true; break; }
        }
    }
    const has = (kind) => verbs.find((v) => v.kind === kind);

    if (!object && has('help') && tokens.length <= 3) return { action: 'menu' };
    if (!object && verbs[0]?.kind === 'softplay') {
        const query = playQuery(tokens, verbs[0].index);
        if (query) return { action: 'play', query, loose: true };
    }

    const reposted = tokens.some((t, i) => REPOSTED.has(t.n) && i > (has('cancel') || has('off') || { index: Infinity }).index);
    const savingNoun = tokens.some((t, i) => SAVING_NOUN.has(t.n) && i > (has('off') || has('on') || { index: Infinity }).index);

    // Négation : "n'enregistre plus", "enregistre plus", "arrête d'enregistrer", "désactive".
    const main = verbs.find((v) => v.kind !== 'help');
    const negated = Boolean(main) && (tokens.some((t, i) => i < main.index && /^(ne|n)$/.test(t.n)) || NEGATION.has(tokens[main.index + 1]?.n));
    const off = Boolean(has('off')) || negated;

    const thisOne = isReply || tokens.some((t, i) => (/^(ce|cette|this|cet)$/.test(t.n) && object && i === object.index - 1) || /^(ca|celuici|cellela|celuila)$/.test(t.n));

    // Deux ordres dans la même phrase : on n'en exécute pas la moitié en silence.
    if (verbs.some((v, k) => k > 0 && v.kind !== verbs[0].kind && /^(et|puis|ensuite)$/.test(tokens[v.index - 1]?.n))) return { action: 'unknown', missing: 'single', text: input };

    verbs.forEach((v) => use(v.t));
    tokens.forEach((t) => {
        if ((savingNoun && SAVING_NOUN.has(t.n)) || (reposted && REPOSTED.has(t.n)) || CURRENT.has(t.n)) use(t);
    });
    const current = tokens.some((t) => CURRENT.has(t.n));

    // Une phrase sur la signature qui n'a pas été comprise plus haut (lib/langageCommandes.js) : ne rien publier, ne rien supprimer.
    if (tokens.some((t) => /^(signe|signes|signer|signature|signatures)$/.test(t.n)) && (object?.type === 'status' || has('repost'))) return { action: 'unknown', text: input };

    // Suppression d'un repost. "supprime le statut" ne vise que ce que le bot a republié.
    if ((has('cancel') && !negated && (reposted || object?.type === 'status')) || (has('off') && reposted)) {
        const selection = findSelection(tokens, object);
        const all = tokens.find((t) => ALL.has(t.n));
        use(all);
        tokens.forEach((t) => { if (/^(as|avais|avait|a)$/.test(t.n)) use(t); });
        const target = findTarget(tokens, Boolean(object));
        const result = { action: 'repost_cancel', selection: selection || (all ? { type: 'all' } : { type: 'last', count: 1 }) };
        if (target?.type === 'name') result.target = target;
        return guessed ? { ...result, guessed } : result;
    }

    // Republication. Jamais devinée : il faut un verbe clair, sans négation. « supprime ce que tu viens de publier » : pas un ordre de publier.
    if (has('repost')) {
        if (off || has('cancel')) return { action: 'unknown', text: input };
        if (object && object.type !== 'status') return { action: 'unknown', text: input };
        const selection = findSelection(tokens, object);
        const all = tokens.find((t) => ALL.has(t.n));
        use(all);
        const target = findTarget(tokens, Boolean(object));
        const doubt = guessed ? { guessed } : {};
        if (!target && thisOne) return isReply ? { action: 'repost', mode: 'reply', ...doubt } : { action: 'repost', missing: 'reply', ...doubt };
        const result = { action: 'repost', mode: 'once', selection: selection || (all ? { type: 'all' } : object?.plural ? { type: 'last', count: null } : { type: 'last', count: 1 }), ...doubt };
        if (target?.type === 'name') result.target = target;
        else return { ...result, missing: 'target' };
        if (result.selection.count === null) result.missing = 'count';
        return result;
    }

    if (!object) return { action: 'unknown', text: input };

    // Réglages et récupérations.
    const action = object.type === 'status' ? 'status_save' : object.type;
    const saving = has('save') || has('fetch');
    if (!saving && !has('on') && !off) return { action, missing: 'action', ...(findTarget(tokens, true) && { target: findTarget(tokens, true) }) };

    let selection = findSelection(tokens, object);
    let target = findTarget(tokens, Boolean(object));
    const all = tokens.find((t) => ALL.has(t.n) && !t.used);
    if (all) {
        use(all);
        if (target?.type !== 'all' && target?.type !== 'here') target = findTarget(tokens, Boolean(object));
    }

    if (!off && saving && !has('on')) {
        if (!target && !selection && thisOne) return isReply ? { action, mode: 'reply' } : { action, missing: 'reply' };
        // "envoie-moi les statuts de X" : ceux du moment, sans activer de réglage permanent.
        if (!selection && (current || (action === 'status_save' && has('fetch') && (object.plural || all)))) selection = { type: 'all' };
        if (!selection && !object.plural && !all && target?.type === 'name') selection = { type: 'last', count: 1 };
        if (selection) {
            const result = { action, mode: 'once', selection, ...(target && { target }) };
            if (!target || target.type === 'here') result.missing = 'target';
            else if (selection.count === null) result.missing = 'count';
            return result;
        }
    }

    // Sans cible, le réglage vaut pour tout le monde.
    const result = { action, mode: 'auto', on: !off, target: target || { type: 'all' } };
    if (action === 'status_save' && result.on && saving && !has('on')) result.includeCurrent = true;
    if (except.length) result.except = except;
    return result;
}

// Complète une demande en attente avec la réponse de l'utilisateur ("Jonathan", "3", "tous").
function complete(intent, answer) {
    const tokens = tokenize(answer);
    const next = { ...intent };
    if (intent.missing === 'target') {
        const target = findTarget(tokens, false);
        if (!target) return intent;
        next.target = target;
        delete next.missing;
        if (next.selection?.count === null) next.missing = 'count';
        if (next.mytho && !next.topic) next.missing = 'topic';
    } else if (intent.missing === 'to') {
        const to = receiverOf(tokens);
        if (!to) return intent;
        delete next.missing;
        if (to.type === 'many' || to.type === 'group') return { ...next, refused: to.type };
        next.to = to;
        if (next.selection.count === null) next.missing = 'count';
    } else if (intent.missing === 'words') {
        next.args = String(answer).trim();
        delete next.missing;
    } else if (intent.missing === 'link') {
        const [link] = /https?:\/\/\S+/i.exec(answer) || [];
        if (!link) return intent;
        next[intent.action === 'command' ? 'args' : 'url'] = link;
        delete next.missing;
    } else if (intent.missing === 'topic') {
        const topic = String(answer).trim();
        if (!topic) return intent;
        next.topic = topic;
        delete next.missing;
    } else if (intent.missing === 'count') {
        if (tokens.some((t) => ALL.has(t.n))) next.selection = { type: 'all' };
        else {
            const n = tokens.map(numberOf).find((x) => x > 0);
            if (!n) return intent;
            next.selection = { type: intent.selection.type, count: n };
        }
        delete next.missing;
    }
    return next;
}

const QUESTIONS = {
    target: 'De qui ? Écris le nom du contact.',
    to: 'À qui ? Écris le nom du contact.',
    count: 'Combien ? Réponds par un nombre, ou « tous ».',
    action: 'Tu veux que je les enregistre, les republie, ou que j\'arrête ?',
    reply: 'Réponds directement au statut ou au message concerné.',
    single: 'Une seule demande à la fois, s\'il te plaît.',
    query: 'Quel titre ou quel artiste ?',
    topic: 'Sur quel sujet ? Écris un ou deux mots.'
};

// Phrase courte qui dit ce que le bot a compris.
function describe(intent) {
    if (intent.missing) return intent.ask || QUESTIONS[intent.missing];
    const t = intent.target;
    const who = !t ? '' : t.type === 'all' ? 'de tout le monde' : t.type === 'here' ? 'de cette discussion' : `de ${t.name}`;
    const s = intent.selection;
    const count = !s ? '' : s.type === 'all' ? 'tous les' : s.type === 'index' ? `le n°${s.index} des` : s.type === 'before_last' ? "l'avant-dernier des"
        : `${s.count > 1 ? `les ${s.count} ` : 'le '}${s.type === 'last' ? 'dernier' : 'premier'}${s.count > 1 ? 's' : ''}`;
    const one = s && (s.type === 'last' || s.type === 'first') && s.count === 1;
    const things = { status_save: ['statut', 'statuts'], repost: ['statut', 'statuts'], status_deleted: ['statut supprimé', 'statuts supprimés'], message_deleted: ['message supprimé', 'messages supprimés'], message_edited: ['message modifié', 'messages modifiés'], view_once: ['vue unique', 'vues uniques'] }[intent.action];
    if (intent.action === 'credit') return `${intent.on ? 'J\'active' : 'Je coupe'} la mention quand on reposte tes statuts.`;
    if (intent.action === 'calls') {
        const but = intent.except ? `, sauf ceux de ${intent.except.join(', ')}` : '';
        return `${intent.on ? 'Je refuse' : 'J\'accepte'} les appels${t.type === 'all' ? '' : ` ${who}`}${but}.`;
    }
    if (intent.action === 'play') return `Je cherche « ${intent.query} ».`;
    if (intent.action === 'repost') return intent.mode === 'reply' ? 'Je republie ce statut.' : `Je republie ${count} ${things[one ? 0 : 1]} ${who}.`;
    if (intent.action === 'repost_cancel') return `Je supprime ${one ? 'le dernier repost' : `${count} reposts`}${who ? ` ${who}` : ''}.`;
    if (!things) return '';
    if (intent.mode === 'reply') return `Je récupère : ${things[0]}.`;
    if (intent.mode === 'once') return `Je récupère ${count} ${things[one ? 0 : 1]} ${who}.`;
    const except = intent.except ? `, sauf ${intent.except.join(', ')}` : '';
    return `${intent.on ? 'Activé' : 'Désactivé'} : ${things[1]} ${who}${except}.`;
}

module.exports = { parse, complete, describe, QUESTIONS };
