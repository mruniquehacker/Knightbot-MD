// « Publie ça en statut demain à 7h », « mes statuts programmés », « annule le statut programmé ». La partie de
// lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau. Heures en GMT+0.
//   { action: 'plan_add', at (ms), … }   le reste : comme post_send (lib/langagePublier.js) : only, except, words, signed, lock
//        sans heure : { missing: 'words', day } ; la réponse arrive dans args, lue par readWhen()
//   { action: 'plan_list' }   { action: 'plan_cancel', n | all }   { action: 'plan_now', n }
//   refused : une clé de REFUSALS
const { words, tidy, textOf, plain } = require('./mots');
const { takeDay, takeTime, startOfDay } = require('./avenir');
const { atColon, parsePost } = require('./langagePublier');

const REFUSALS = {
    past: 'Rien programmé : cette heure est déjà passée. Écris par exemple « .bot publie ça en statut demain à 7h ».',
    none: 'Rien programmé : cette date n\'existe pas.',
    repeat: 'Rien programmé : je publie un statut une seule fois, pas tous les jours. Écris par exemple « .bot publie ça en statut demain à 7h ».',
    other: 'Rien programmé : je programme seulement ta photo, ta vidéo ou ton texte. Réponds-lui avec « .bot publie ça en statut demain à 7h ».',
    who: 'Rien programmé : je ne suis pas sûr de qui doit le voir. Écris par exemple « .bot publie ça en statut demain à 7h seulement pour Awa et Paul ».',
    limit: 'Rien programmé : pour servir seulement les premiers, il faut un statut verrouillé : « .bot publie ça en statut verrouillé, code 🔥, pour les 10 premiers, demain à 7h ».'
};
const ASK_TIME = 'À quelle heure ? Exemple : 7h30.', ASK_WHEN = 'Quand ? Exemple : demain à 7h.';

const MINUTE = 60 * 1000;
const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15, vingt: 20, trente: 30, quarante: 40 };
const NUM = `(\\d{1,3}|${Object.keys(NUMBERS).join('|')})`;
const IN = new RegExp(`^(?:d ici|dans|apres) (?:(une) (demi) ?heure|(?:${NUM} (?:heures?|h))(?: (?:et )?(?:(demie?)|(\\d{1,2})(?: ?(?:min|mn|minutes?))?))?|${NUM} ?(?:min|mn|minutes?))(?= |$)`);
const REPEAT = /(?:^| )(?:tous les|toutes les|chaque|tt les|quotidien)(?: |$)/;

// « demain à 7h » dans une liste de mots -> { at } ou { day } (l'heure manque), et le reste ; { bad } ; null
function readWhen(list, now, day) {
    list = list.map((word) => (/^(?:mat|matinee?)$/.test(word.c) ? { ...word, c: 'matin' } : word));
    for (let i = 0; i < list.length; i++) {
        const found = IN.exec(textOf(list.slice(i)));
        if (!found) continue;
        const value = (word) => Number(word) || NUMBERS[word] || 0;
        const [text, , half, hours, andHalf, extra, minutes] = found;
        const total = half ? 30 : hours ? value(hours) * 60 + (andHalf ? 30 : Number(extra || 0)) : value(minutes);
        return total ? { at: now + total * MINUTE, rest: [...list.slice(0, i), ...list.slice(i + text.split(' ').length)] } : null;
    }
    const evening = /(?:^| )(?:soir|apres midi)(?: |$)/.test(textOf(list));
    const dated = takeDay(list, now);
    if (dated?.bad) return { bad: dated.bad };
    let { time, rest } = dated || { rest: list };
    // « à 7h demain », « demain soir à 8h »
    const clock = !(dated && time !== undefined && /\d/.test(textOf(list.filter((word) => !rest.includes(word))).replace(/\d+(?:\/\d+)+|^le \d+/g, ''))) && takeTime(rest);
    if (clock) ({ time, rest } = clock);
    if (evening && time !== undefined && time < 12 * 60) time += 12 * 60;
    rest = rest.filter(({ c }, i) => !(evening && /^(?:soir)$/.test(c) && i >= 0));
    if (!dated && !clock) return null;
    const start = dated?.day ?? day;
    if (time === undefined) return { day: start, rest };
    if (start !== undefined) return start + time * MINUTE > now ? { at: start + time * MINUTE, rest } : { bad: 'past' };
    // « à 18h » : aujourd'hui, ou demain si c'est passé ; la question dit toujours quel jour
    const today = startOfDay(now) + time * MINUTE;
    return { at: today > now ? today : today + 24 * 60 * MINUTE, rest };
}

const PLAN = /^(?:programm?e[sr]?|planifie|planifier|prevois|prevoir|prepare|schedule)$/;
const PUBLISH = /^(?:publie|publi|publies|publier|poste|poster|post|republie|republier|reposte|reposter)$/;
const PUT = /^(?:mets|met|mettre|partage|partager|share|envoie|envoyer|balance|ajoute|affiche)$/;
const STATUS = /(?:^| )(?:statuts?|statutt|stat|status|storys?|stories)(?: |$)/;

function parseAdd(input, { isReply, hasMedia, now = Date.now() }) {
    const [head, after] = atColon(input);
    const full = words(head); // avec les emojis : l'un d'eux peut être un code
    const list = tidy(full).filter(({ c }) => c !== '¤');
    const text = textOf(list);
    const at = list.findIndex(({ c }) => PLAN.test(c) || PUBLISH.test(c) || PUT.test(c));
    if (at < 0 || at > 3 || /(?:^| )(?:ne|n|rappelle|rappel|arrete|annule|supprime|efface|combien|quand|qui|previens)(?: |$)/.test(textOf(list.slice(0, at + 1)))) return null;
    const planned = PLAN.test(list[at].c);
    if (!STATUS.test(` ${text} `) && !(PUBLISH.test(list[at].c)) && !(planned && isReply)) return null;
    // « programme les statuts », « mes statuts programmés » : pas une publication
    if (planned && !after && !isReply && !hasMedia && !/(?:^| )(?:un|ce|cette|ca|sa|cet|le) /.test(`${textOf(list.slice(at + 1))} `)) return null;

    const add = (more) => ({ action: 'plan_add', ...more });
    const when = readWhen(full, now);
    if (!when && !planned) return null;
    if (REPEAT.test(text)) return add({ refused: 'repeat' });
    if (when?.bad) return add({ refused: when.bad });

    const rest = (when ? when.rest : full).map((word) => (PLAN.test(word.c) && word === list[at] ? { raw: 'publie', c: 'publie' } : word));
    let sentence = rest.map(({ raw }) => raw).filter(Boolean).join(' ').replace(/(?:[\s,]+(?:stp|svp|please|pls|merci|bro|fr[eè]re|hein|deh|s'il te pla[iî]t))+[\s!.]*$/i, '').replace(/[\s,]+$/, '').replace(/\s+(?:pour|a|à|vers)$/i, '');
    if (planned && !STATUS.test(` ${textOf(rest)} `)) sentence = sentence.replace(/^((?:\S+ ){0,3}?publie(?:[ -](?:moi|ça|ca|sa|le|la|cette \S+|ce \S+|cet \S+))*)/i, '$1 en statut');
    const tail = after ? ` : ${after}` : '';
    // rien sur les personnes : les réglages du téléphone, comme « publie ça en statut »
    let post = parsePost(sentence + tail, { isReply });
    if (!post) {
        const all = parsePost(`${sentence} pour tout le monde${tail}`, { isReply });
        post = all && !all.refused ? all : null;
    }
    if (!post) return planned || (when.at !== undefined && takeDay(list, now)) ? add({ refused: 'other' }) : null;
    if (post.refused) return add({ refused: post.refused });
    return { ...post, action: 'plan_add', ...(when?.at !== undefined ? { at: when.at } : { missing: 'words', ask: when ? ASK_TIME : ASK_WHEN, ...(when && { day: when.day }) }) };
}

const PLANNED = '(?:program\\w*|planifiee?s?|prevue?s?|en attente|a venir)';
const ORDINAL = { premier: 1, premiere: 1, deuxieme: 2, second: 2, '2e': 2, '2eme': 2, troisieme: 3, '3e': 3, '3eme': 3 };
const N = `(?<n>\\d{1,2}|${Object.keys(ORDINAL).join('|')})`;
const LINES = [
    ['plan_cancel', `^(?:annule|annuler|supprime|supprimer|efface|enleve|retire|oublie|arrete|stoppe|laisse tomber) (?:(?<all>(?:tous |toutes )?(?:mes|les) )|(?:le |mon |ce |la )?)(?:${N} )?(?:statuts?|publications?|programmations?)(?: (?:numero )?(?<m>\\d{1,2}))? ?(?:${PLANNED}|de demain|de ce soir|d aujourd hui)(?: (?:numero )?(?<k>\\d{1,2}))?$`],
    ['plan_cancel', '^(?:annule|annuler|supprime|efface|arrete) (?:la |ma )(?:programmation|publication (?:programmee|prevue))(?: (?:du|de mon) statut)?$'],
    ['plan_now', `^(?:publie|poste|envoie|lance|publier)(?: le| la)? (?:(?:le |la )?statuts? )?(?:${N} )?(?:statuts? )?(?:${PLANNED} )?(?:numero )?(?<m>\\d{1,2} )?(?:maintenant|tout de suite|quand meme|now|direct)$`],
    ['plan_now', `^(?:publie|poste|lance) (?:le |mon )?statut ${PLANNED}$`],
    ['plan_list', `^(?:(?:montre|affiche|donne|dis|voir|liste)(?: moi)? )?(?:(?:quels|quelles) (?:sont )?|c est quoi |il y a quels |combien de |tous |ou en sont )?(?:les |mes |mon |le )?statuts? (?:(?:est ce que )?(?:j ai |sont |est |qui sont )?(?:encore )?)?${PLANNED}$`],
    ['plan_list', '^(?:j ai (?:quoi|quels statuts)|qu est ce que j ai|qu est ce qui est|il y a quoi) (?:de |d )?(?:program\\w*|prevu|planifie)(?: en statut| comme statuts?)?$']
].map(([action, source]) => [action, new RegExp(source)]);

function parseLines(input, { isReply, hasMedia }) {
    const list = words(input).filter(({ c }) => c !== '¤');
    const text = textOf(list).replace(/^(?:bot|stp|ok|oui|bon|svp) /, '').replace(/ (?:stp|svp|please|merci)$/, '');
    for (const [action, pattern] of LINES) {
        const found = pattern.exec(text);
        if (!found) continue;
        // « publie-le maintenant », en réponse à une photo : c'est cette photo
        if (action === 'plan_now' && (isReply || hasMedia)) return null;
        const { n, m, k, all } = found.groups || {};
        const number = ORDINAL[n] || Number(n || m || k) || null;
        return { action, ...(number && { n: number }), ...(action === 'plan_cancel' && all && !number && /statuts/.test(text) && { all: true }) };
    }
    return null;
}

const parsePlan = (input, options = {}) => (/progr|plani|prev|prép|prep|publi|post|stat|stor|mainten|suite|sched/i.test(plain(input)) ? parseLines(input, options) || parseAdd(input, options) : null);

module.exports = { parsePlan, readWhen: (text, now, day) => readWhen(tidy(words(text)), now, day), REFUSALS };
