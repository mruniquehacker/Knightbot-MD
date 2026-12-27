// « envoie mon dernier statut à Josias » : MES statuts, envoyés à quelqu'un. La partie de lib/langage.js qui
// décide à qui est le statut, et qui le reçoit :
//   « mon », « mes », « que j'ai mis »          le statut est à moi
//   « de Josias », « que Josias a mis »         il est à Josias
//   « à Josias », « avec Josias »               Josias le reçoit
//
// parseSend(mots, options) renvoie null si la phrase parle d'autre chose, sinon :
//   { action: 'status_send', mode: 'once' | 'reply', selection, period, kind, to }
//        selection, period : comme dans lib/langage.js ; kind : 'image', 'video', 'text' ou 'audio'
//        to : { type: 'name', name, names } | { type: 'here' } (« envoie-lui ») | { type: 'me' }
//        orQuoted : « mon statut », sans « dernier », en réponse à l'un d'eux : celui-là
//   missing : 'to' | 'count' | 'reply' | 'single'
//   refused : pourquoi rien ne sera envoyé, une clé de REFUSALS
//   choices : « envoie le statut à Josias » : le mien à Josias, ou celui de Josias ? Deux phrases claires
//
// « envoie-moi le statut que Josias a mis » : { action: 'status_save', sure }, celui de Josias, sans autre vérification.
// Au moindre mot qui change la demande et que je ne comprends pas, je n'envoie rien : le mauvais statut chez
// quelqu'un ne se rattrape pas.
const { periodAt } = require('./periode');
const { distance, normalize } = require('./nameSearch');

const MAX_PEOPLE = 5;
const HOW = 'Exemples : « .bot envoie mon dernier statut à Josias », « .bot envoie mes 3 derniers statuts à Josias et Awa », ou « .bot envoie ça à Josias » en réponse à ton statut.';
const REFUSALS = {
    other: 'Rien envoyé : je sais envoyer seulement TES statuts à quelqu\'un, pas ceux des autres. Pour le recevoir ici : « .bot envoie-moi le dernier statut de … ».',
    not: 'D\'accord, je n\'envoie rien. Tes statuts ne partent que quand tu me le demandes.',
    many: `Rien envoyé : ${MAX_PEOPLE} personnes au plus par demande. Écris leurs noms.`,
    group: 'Rien envoyé : j\'envoie tes statuts à des personnes, en privé, pas dans un groupe.',
    later: 'Rien envoyé : je ne sais pas envoyer un statut plus tard. Demande-le-moi au bon moment, sans heure ni jour.',
    which: `Rien envoyé : je ne suis pas sûr du statut ou de la personne. ${HOW}`
};

const set = (list) => new Set(list.split(' '));
const SEND = set('envoie envoyer envoi envoies envoyez envoye partage partager partages transfere transferer transferes transmets transmettre expedie expedier balance balancer file passe passer passes send share forward');
const SHOW = set('montre montrer montres donne donner donnes affiche afficher show give');
const FETCH = set('recupere recuperer recuperes recup telecharge telecharger enregistre enregistrer enregistres sauvegarde sauvegarder sauvegardes sauve sauver garde garder save get');
const LONG = [...SEND].filter((word) => word.length >= 6);
const MY = set('mon ma mes my');
const ARTICLES = set('le la les l un une des the');
const THIS = set('ce cet cette ces this');
const IT = set('ca cela ceci celuici celuila this it');
const OF = set('de du d des of from');
const TO = set('au aux avec to with pour chez vers');
const JOIN = set('et and puis');
const ALL = set('tous toutes tout toute all');
const LAST = set('dernier derniers derniere dernieres last latest recent recents');
const FIRST = set('premier premiers premiere premieres first');
const PLAIN = set('petit petits petite beau beaux belle joli jolis nouveau nouveaux nouvel nouvelle ancien vieux super propre propres');
const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, one: 1, two: 2, three: 3, four: 4, five: 5 };
const ORDINALS = { deuxieme: 2, second: 2, seconde: 2, troisieme: 3, quatrieme: 4, cinquieme: 5, sixieme: 6 };
const KINDS = { photo: 'image', photos: 'image', image: 'image', images: 'image', video: 'video', videos: 'video', texte: 'text', textes: 'text', vocal: 'audio', vocaux: 'audio', audio: 'audio', audios: 'audio' };
const POSTED = set('mis met mets mettre poste poster publie publier partage partager fait envoye envoyer republie republier reposte reposter');
const MUSIC = set('chanson chansons musique musiques son sons titre morceau clip paroles');
const RELATION = /^(?:fr[eè]re|s(?:œ|oe)ur|amie?|pote|copain|copine|cousine?|brother|sister|friend)$/;
const EVERYONE = /^(?:a |de )?(?:tous?|toutes?|tout le monde|(?:tous )?(?:mes|les) (?:contacts|amis|gens)|everyone|everybody|all)(?: .*)?$/;
// Politesses et façons d'envoyer : ne changent rien à la demande
const NOISE = [['s', 'il', 'te', 'plait'], ['s', 'il', 'vous', 'plait'], ['tout', 'de', 'suite'], ['en', 'prive'], ['en', 'mp'], ['en', 'dm'], ['en', 'inbox'], ['sur', 'whatsapp'], ['vite', 'fait'],
    ['stp'], ['svp'], ['please'], ['pls'], ['merci'], ['vite'], ['rapidement'], ['directement'], ['maintenant'], ['seulement'], ['juste'], ['aussi'], ['bro'], ['hein']];
const LATER = [['demain'], ['plus', 'tard'], ['tout', 'a', 'l', 'heure'], ['ce', 'soir'], ['cette', 'nuit'], ['quand'], ['des', 'que'], ['si'], ['chaque'], ['tous', 'les', 'jours']];

const startsWith = (list, i, words) => words.every((word, k) => list[i + k]?.n === word);
// « à » et « a » : le second peut être le verbe avoir (« que Josias a mis »)
const isPrep = (list, i) => TO.has(list[i]?.n) || (list[i]?.n === 'a' && !(POSTED.has(list[i + 1]?.n) && !/^à/i.test(list[i].raw)));
const near = (word, list) => list.has(word) || (word.length >= 6 && [...list].some((other) => other.length >= 6 && other[0] === word[0] && distance(word, other) <= 1));
const numberOf = ({ n }) => (/^\d{1,2}$/.test(n) ? Number(n) : NUMBERS[n]);
const ordinalOf = ({ n }) => ORDINALS[n] || Number((/^(\d{1,2})(?:e|eme|ieme|nd|rd|th)$/.exec(n) || [])[1]) || 0;
const isQualifier = (t) => numberOf(t) !== undefined || !!ordinalOf(t) || t.n === 'avantdernier' || PLAIN.has(t.n) || ALL.has(t.n) || near(t.n, LAST) || near(t.n, FIRST);
const isHour = ({ raw, n }) => /^\d{1,2}(?:h|:)\d{0,2}$/i.test(raw.replace(/[.,;!?]+$/, '')) || /^(?:midi|minuit)$/.test(n);
const isParticiple = (list, i) => /^(?:ai|as|a|ont|avait|avais|ete|est)$/.test(list[i - 1]?.n) && !/^à/i.test(list[i - 1].raw) || (i > 0 && /ée?s?[.,;!?]*$/i.test(list[i].raw) && !/^(?:peux|veux|faut|et)$/.test(list[i - 1].n));

function withoutNoise(list) {
    const out = [];
    for (let i = 0; i < list.length;) {
        // « à Bro » : un nom
        const found = isPrep(list, i - 1) || MY.has(list[i - 1]?.n) ? null : NOISE.find((words) => startsWith(list, i, words));
        if (found) {
            // « Josias, stp » : la virgule du dernier mot gardé suffit
            i += found.length;
        } else out.push(list[i++]);
    }
    return out;
}

function findVerb(list, s) {
    const known = (words) => list.findIndex((t, i) => words.has(t.n) && i !== s && !isParticiple(list, i));
    const voice = list.findIndex((t, i) => /^(?:fais|faire|fait)$/.test(t.n) && /^(?:passer|suivre|voir|parvenir)$/.test(list[i + 1]?.n));
    if (voice >= 0) return { at: voice + 1, from: voice, kind: list[voice + 1].n === 'voir' ? 'show' : 'send' };
    for (const [kind, words] of [['send', SEND], ['show', SHOW], ['fetch', FETCH]]) {
        const at = known(words);
        if (at >= 0) return { at, from: at, kind };
    }
    // « anvoie », « partge »
    const at = list.findIndex((t, i) => i !== s && !isParticiple(list, i) && t.n.length >= 5 && LONG.some((word) => distance(t.n, word) <= 1));
    return at >= 0 ? { at, from: at, kind: 'send' } : null;
}

// « Josias, Awa et le 228... » -> { type: 'name', name, names }, ou un autre genre de destinataire
function readPeople(words) {
    const plain = words.map(({ n }) => n).filter(Boolean).join(' ');
    if (!plain) return null;
    if (/^(?:moi|nous|me|m|moi meme)$/.test(plain)) return { type: 'me' };
    if (/^(?:lui|elle|ici|here|(?:ce|cette|cet) (?:contact|personne|gars|ami|amie))$/.test(plain)) return { type: 'here' };
    if (EVERYONE.test(plain)) return { type: 'many' };
    if (/(?:^| )(?:groupes?|group|grp)(?: |$)/.test(plain)) return { type: 'group' };
    if (/^(?:eux|elles|leur|vous|toi|qui|personne)$/.test(plain)) return null;
    const text = words.map(({ raw }) => raw).join(' ').replace(/(\b(?:qu|[ldnjmstc])') /giu, '$1');
    const trim = (name) => {
        let out = name.trim().replace(/^[\s,;:"«»]+|[\s,;:.!?"«»]+$/g, '');
        for (let before = ''; before !== out;) {
            before = out;
            out = out.replace(/^(?:à|a|au|aux|avec|to|with|pour|et|and)\s+(?=\S)/i, '').replace(/^(?:l'|(?:le|la|les|mon|ma|mes|ton|ta|notre|my)\s+)(?=\S)/i, '')
                .replace(/^(?:num[ée]ro|contacts?|nomm[ée]e?|amie?s?|potes?|copains?|copines?)\s+(?!d[eu] |d')(?=\S)/i, '');
        }
        return out;
    };
    const names = text.split(/\s*[,;]\s*|\s+(?:et|and|&|puis)\s+/i).map(trim).filter(Boolean);
    return names.length ? { type: 'name', name: trim(text), names } : null;
}

// Ce qui suit le statut : { mine, owner, people, period, kind, later, extra }
function readTail(list, { mine, book, now }) {
    const found = { mine, extra: [] };
    for (let i = 0; i < list.length;) {
        const { n } = list[i];
        const time = periodAt(list, i, now);
        if (time && !/^(?:un|une|\d+)$/.test(n)) { found.period ||= time.period; i += time.length; continue; }
        if (LATER.some((words) => startsWith(list, i, words))) { found.later = true; i++; continue; }
        if (n === 'que' || n === 'qu') {
            const me = /^(?:j|je|tu)$/.test(list[i + 1]?.n); // « que tu viens de publier » : par le bot, sur mon statut
            let end = i + 1;
            while (end < list.length && !POSTED.has(list[end].n)) end++;
            if (end === list.length) { found.extra.push(list[i]); i++; continue; }
            if (me) found.mine = true;
            // « que Josias a mis », « que Kevin vient de poster »
            else if (!found.mine) found.by = true, found.owner = list.slice(i + 1, end).filter(({ n: word }) => !/^(?:a|ont|vient|viens|de|d|t|m)$/.test(word));
            i = end + 1;
            if (/^(?:en|dans|sur)$/.test(list[i]?.n) && /^stat/.test(list[i + 1]?.n)) i += 2;
            continue;
        }
        if (OF.has(n) && list[i + 1]?.n === 'moi') { found.mine = true; i += 2; continue; }
        // « publié par Josias »
        if (POSTED.has(n) && list[i + 1]?.n === 'par' && !found.mine) { found.by = true; i++; continue; }
        if ((OF.has(n) || (n === 'par' && found.by)) && !found.mine && !found.owner) {
            let end = i + 1;
            while (end < list.length && !isPrep(list, end) && !periodAt(list, end, now)) end++;
            // « Awa à Lomé » : un contact dont le nom contient « à »
            for (let k = list.length; k > end; k--) if (book.has(nameOf(list.slice(i + 1, k)))) { end = k; break; }
            found.owner = list.slice(i + 1, end);
            i = end;
            continue;
        }
        if (KINDS[n]) { found.kind = KINDS[n]; i++; continue; }
        if (isPrep(list, i)) {
            // « à 18h »
            if (list[i + 1] && isHour(list[i + 1])) { found.later = true; i += 2; continue; }
            readReceiver(list.slice(i + 1), found, { book, now });
            break;
        }
        found.extra.push(list[i++]);
    }
    // « envoie mon statut Josias »
    if (!found.people && found.extra.length && isKnown(found.extra, book)) {
        found.people = readPeople(found.extra);
        found.extra = [];
    }
    return found;
}
// tous ces mots sont dans le nom d'un même contact
const isKnown = (list, book) => [...book].some((name) => nameOf(list).split(' ').every((word) => name.split(' ').includes(word)));
const nameOf = (list) => normalize(list.map(({ raw }) => raw).join(' '));

// « Josias et Awa pour leur montrer » : les personnes, puis ce qui les suit
function readReceiver(list, found, { book, now }) {
    let end = list.length;
    for (let i = 1; i < list.length; i++) {
        if (LATER.some((words) => startsWith(list, i, words))) { found.later = true; end = i; break; }
        const time = periodAt(list, i, now);
        if (time && i + time.length === list.length && !book.has(nameOf(list))) { // « à Kevin d'hier soir », « à Kevin aujourd'hui »
            if (OF.has(list[i].n)) found.period ||= time.period;
            end = i;
            break;
        }
        if (/^(?:pour|parce|car)$/.test(list[i].n) && !JOIN.has(list[i - 1].n)) { end = i; break; } // la raison
        const joined = JOIN.has(list[i - 1].n) || /[,;&]$/.test(list[i - 1].raw);
        if (isPrep(list, i) && !joined && !book.has(nameOf(list))) {
            if (list[i + 1] && isHour(list[i + 1])) { found.later = true; end = i; break; }
            found.extra.push(list[i]); // « avec la plage à Josias »
        }
    }
    found.said = list.slice(0, end);
    if (list[0] && LATER.some((words) => startsWith(list, 0, words))) found.later = true;
    found.people = readPeople(found.said);
}

// « mes 3 derniers », « tous mes » : quels statuts
function readSelection(words, plural, period, everything) {
    if (words.some(({ n }) => n === 'avantdernier')) return { type: 'before_last' };
    const ordinal = words.map(ordinalOf).find(Boolean);
    if (ordinal) return { type: 'index', index: ordinal };
    const count = words.map(numberOf).find((x) => x > 0);
    const type = words.some((t) => near(t.n, FIRST)) ? 'first' : 'last';
    if (count) return { type, count };
    if (words.some(({ n }) => ALL.has(n)) || (plural && (period || everything) && !words.some((t) => near(t.n, LAST) || near(t.n, FIRST)))) return { type: 'all' };
    return { type, count: plural ? null : 1 };
}

const SAID = ({ type, count }, plural) => (type === 'all' ? ['tous mes statuts', 'tous les statuts'] : count > 1 ? [`mes ${count} ${type === 'last' ? 'derniers' : 'premiers'} statuts`, `les ${count} ${type === 'last' ? 'derniers' : 'premiers'} statuts`]
    : plural ? ['mes statuts', 'les statuts'] : type === 'first' ? ['mon premier statut', 'le premier statut'] : ['mon dernier statut', 'le dernier statut']);

function parseSend(tokens, { isReply = false, contacts = [], now = Date.now(), isStatus, verbOf }) {
    const list = withoutNoise(tokens.map(({ raw, n }) => ({ raw, n, c: n })).filter(({ n }) => n));
    let s = list.findIndex((t) => isStatus(t));
    const verb = findVerb(list, s);
    if (!verb || list.some(({ n }) => /^(?:signe|signes|signer|signature|signatures|reglages?|mytho|repost|reposts|supprimes?|supprimees?)$/.test(n) && s >= 0 && list.findIndex((t) => t.n === n) < s + 3)) return null;
    const { at: v, from, kind: tone } = verb;
    // « arrête d'envoyer », « n'envoie pas », « active … »
    const before = list.slice(0, from);
    const kinds = before.map((t) => verbOf(t.n)).filter(Boolean);
    const not = kinds.includes('off') || before.some(({ n }) => /^(?:ne|n)$/.test(n)) || /^(?:pas|plus|jamais)$/.test(list[v + 1]?.n);
    if (/^(?:pas|plus|jamais)$/.test(list[v + 1]?.n)) { list.splice(v + 1, 1); if (s > v) s--; }
    if (kinds.some((kind) => ['on', 'cancel', 'repost', 'play', 'help'].includes(kind)) && s > from) return null;

    const book = new Set(contacts.map(normalize));
    const result = { action: 'status_send' };
    const refuse = (refused) => ({ ...result, refused });
    const toMe = /^(?:m|me)$/.test(list[from - 1]?.n);
    const toThem = list[from - 1]?.n === 'lui';

    // Deux ordres dans la même phrase
    const orders = (words) => words.some((t, i) => i > 0 && JOIN.has(words[i - 1].n) && (verbOf(t.n) || SEND.has(t.n))) || words.some((t) => isStatus(t));

    // --- Sans le mot « statut » : « envoie ça à Josias », « envoie-le à Josias »
    if (s < 0) {
        let rest = list.slice(v + 1);
        const it = rest.findIndex(({ n }) => IT.has(n));
        if (it >= 0) rest.splice(it, 1);
        const them = toThem || rest[0]?.n === 'lui';
        if (rest[0]?.n === 'lui') rest = rest.slice(1);
        if (/^(?:le|la)$/.test(rest[0]?.n) && (them || isPrep(rest, 1))) rest = rest.slice(1);
        if (from > 3 || (it < 0 && !isReply) || !(them ? !rest.length : isPrep(rest, 0))) return null;
        const found = them ? { people: { type: 'here' }, extra: [] } : readTail(rest, { mine: true, book, now });
        const { people } = found;
        if (!people || ['me', 'many', 'group'].includes(people.type) || found.extra.length || found.later || not) return null;
        if (orders(found.said || [])) return { action: 'unknown', missing: 'single' };
        return isReply ? { ...result, mode: 'reply', to: people } : { ...result, mode: 'reply', to: people, missing: 'reply', ask: 'Réponds directement à ton statut avec cette phrase, ou écris « .bot envoie mon dernier statut à … ».' };
    }

    // « ce que j'ai mis en statut », « ce que Josias a posté en statut » : comme « mon statut », « le statut de Josias »
    const que = list.findIndex(({ n }, i) => i > v && /^qu?e?$/.test(n));
    if (que > 0 && que < s && /^(?:en|dans|sur)$/.test(list[s - 1].n) && POSTED.has(list[s - 2].n) && /^(?:ai|a|as|ont)$/.test(list[s - 3]?.n) && tone !== 'fetch') {
        const word = (text) => ({ raw: text, n: text, c: text });
        const every = list.slice(v, que).some(({ n }) => ALL.has(n));
        const who = /^(?:j|je)$/.test(list[que + 1].n) ? null : list.slice(que + 1, s - 3);
        const start = list.slice(0, que).filter(({ n }, i) => i <= v || !(ALL.has(n) || THIS.has(n) || /^(?:un|peu)$/.test(n)));
        list.splice(0, s + 1, ...start, ...(every ? [word('tous')] : []), word(who ? 'le' : 'mon'), word('statut'), ...(who ? [word('que'), ...who, word('a'), word('mis')] : []));
        s = start.length + (every ? 2 : 1);
    }

    // --- Avant le mot « statut » : à qui il est, et combien
    let head, tail;
    if (v < s) [head, tail] = [list.slice(v + 1, s), list.slice(s + 1)];
    else { // « mon dernier statut, envoie-le à Josias »
        const after = list.slice(v + 1);
        while (after.length && /^(?:le|la|les)$/.test(after[0].n) && (after.length === 1 || isPrep(after, 1) || after[1].n === 'moi')) after.shift();
        if (after[0]?.n === 'moi') after[0] = { raw: 'à', n: 'a', c: 'a' }, after.splice(1, 0, { raw: 'moi', n: 'moi', c: 'moi' });
        [head, tail] = [list.slice(0, s), [...list.slice(s + 1, from), ...after]];
    }
    const chosen = [], unknown = [];
    let mine = false, det = null, j = head.length - 1;
    for (; j >= 0; j--) {
        const t = head[j];
        if (MY.has(t.n)) { mine = true; det = t.n; j--; break; }
        if (THIS.has(t.n)) { det = 'ce'; j--; break; }
        if (ARTICLES.has(t.n) && !(/^une?$/.test(t.n) && chosen.length)) { det = t.n; j--; break; }
        if (isQualifier(t)) { chosen.push(t); continue; }
        if (OF.has(t.n) || isPrep(head, j) || /^(?:moi|nous|me|lui|que|qu)$/.test(t.n)) break;
        unknown.push(t);
    }
    // « tous mes », « les 3 derniers de mes », « la vidéo de mon »
    let kind = null;
    for (; j >= 0 && (det || OF.has(head[j].n)); j--) {
        const t = head[j];
        if (KINDS[t.n]) kind = KINDS[t.n];
        else if (isQualifier(t)) chosen.push(t);
        else if (!OF.has(t.n) && !(ARTICLES.has(t.n) && head[j + 1] && (isQualifier(head[j + 1]) || KINDS[head[j + 1].n]))) break;
    }
    const plural = /^(?:mes|les|des)$/.test(det) || (!det && /^(?:statuts|stories|storys)$/.test(list[s].n)) || (det === 'my' && list[s].n === 'stories');
    // « send my brother status » : le statut de mon frère
    if (unknown.length && (!mine || unknown.some(({ n }) => RELATION.test(n) || book.has(n)))) { mine = false; } else if (unknown.length) return refuse('which');

    const found = readTail(tail, { mine, book, now });
    mine = found.mine;
    const owner = !mine && (unknown.length > 0 || found.owner?.length > 0);
    let { people } = found;
    // « envoie-moi … », « envoie-lui … », « envoie à Josias mon statut »
    let me = toMe, them = toThem;
    let lead = head.slice(0, j + 1);
    if (/^(?:moi|nous)$/.test(lead[0]?.n)) { me = true; lead = lead.slice(1); }
    if (lead[0]?.n === 'lui') { them = true; lead = lead.slice(1); }
    if (lead.some(({ n }) => MUSIC.has(n))) return null; // « envoie la chanson Mon statut »
    if (v < s && lead.length) {
        if (!isPrep(lead, 0) && !isKnown(lead, book)) return mine ? refuse('which') : null;
        const other = { extra: [] };
        readReceiver(isPrep(lead, 0) ? lead.slice(1) : lead, other, { book, now });
        if (other.extra.length || other.later || (people && other.people)) return mine ? refuse('which') : null;
        people ||= other.people;
        found.said ||= other.said;
    }
    if (them) people ||= { type: 'here' };
    if (people?.type === 'me') { me = true; people = null; }

    if (not) return mine ? refuse('not') : null;
    if (found.said && orders(found.said)) return people && (mine || owner) ? { action: 'unknown', missing: 'single' } : null;

    if (owner) {
        // « partage le statut de Kevin avec tout le monde » : le republier
        // « que Josias a mis », « publié par Josias » : sinon, « publié » serait pris pour l'ordre de publier
        if (!people && found.by && verbOf(list[v].n) !== 'repost') {
            const name = readPeople(found.owner);
            return name?.type === 'name' ? { action: 'status_save', mode: 'once', selection: readSelection(chosen, plural, null, true), target: name, sure: true } : null;
        }
        if (!people || people.type === 'many' || found.later) return null;
        return refuse('other');
    }

    const selection = readSelection(chosen, plural, found.period, me || tone !== 'send');
    if (!mine) {
        if (!people || me || tone === 'fetch' || !['name', 'here'].includes(people.type)) return null;
        if (det === 'ce' || isReply) return { ...result, mode: 'reply', to: people, ...(!isReply && { missing: 'reply', ask: 'Réponds directement à ton statut avec cette phrase, ou écris « .bot envoie mon dernier statut à … ».' }) };
        if (found.later || found.extra.length || people.type === 'here') return refuse('which');
        const names = people.names.join(' et ');
        const [my, their] = SAID(selection, plural);
        return { ...result, choices: [`envoie ${my} à ${names}`, `envoie-moi ${their} de ${names}`] };
    }

    if (found.later) return refuse('later');
    // « quand les gens reprennent mon statut affiche mon nom » : autre chose
    if (found.extra.length) return v > s && !people ? null : refuse('which');
    if (people?.type === 'many' || people?.type === 'group') return refuse(people.type);
    if (people?.names?.length > MAX_PEOPLE) return refuse('many');
    // « récupère mes statuts », « montre-moi mon statut » : dans ma discussion
    if (!people && (me || tone !== 'send')) people = { type: 'me' };
    kind ||= found.kind;
    const intent = { ...result, mode: 'once', selection, ...(found.period && { period: found.period }), ...(kind && { kind }), ...(people && { to: people }) };
    if (isReply && !chosen.length && !plural && !found.period) intent.orQuoted = true;
    if (!people) intent.missing = 'to';
    else if (selection.count === null) intent.missing = 'count';
    return intent;
}

// La réponse à « À qui ? »
function receiverOf(tokens) {
    const words = withoutNoise(tokens.map(({ raw, n }) => ({ raw, n, c: n })).filter(({ n }) => n));
    return readPeople(isPrep(words, 0) ? words.slice(1) : words);
}

module.exports = { parseSend, receiverOf, REFUSALS, MAX_PEOPLE };
