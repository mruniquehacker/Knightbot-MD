// Les phrases du rapport du matin. La partie de lib/langage.js qui les comprend. Aucune IA, aucun réseau.
//   { action: 'report_now', period }        « qu'est-ce que j'ai raté cette nuit ? » (period : lib/periode.js, absente si non dite)
//   { action: 'report_set', on: true, time }  « envoie-moi un rapport tous les matins à 7h » (time en minutes)
//        unsure : l'heure est dite, pas « tous les matins » : à confirmer
//   { action: 'report_set', on: false }     « arrête le rapport du matin »
//   { action: 'report_state' }              « le rapport est à quelle heure ? »
//   refused : une clé de REFUSALS
// Tous les mots de la phrase doivent parler d'un rapport : « résume ce document » est autre chose.
const { words, tidy, textOf } = require('./mots');
const { takeTime } = require('./avenir');
const { takePeriod } = require('./periode');

const DEFAULT_TIME = 7 * 60;
const REFUSALS = {
    place: 'Je fais le rapport de tout ton WhatsApp, pas encore d\'un seul groupe : « .bot qu\'est-ce que j\'ai raté cette nuit ? ».',
    mine: 'Rien envoyé : ce rapport parle de tes discussions, il n\'arrive que chez toi.',
    morning: 'Le rapport part le matin, entre 4 h et midi. Exemple : « .bot envoie-moi un rapport tous les matins à 7h ».'
};

const set = (list) => new Set(list.split(' '));
const MISSED = /^(?:rate|rater|ratee?s?|ratte|manque|manquer|loupe|louper)$/;
const REPORT = /^(?:rapports?|raport|rappor|raports|repport|resume|resumer|recap|recapitulatif)$/;
const OFF = set('arrete arreter arretes coupe couper desactive desactiver stop stoppe annule annuler enleve enlever supprime supprimer retire');
const ON = set('active activer reactive programme programmer allume');
const NO = set('plus pas jamais');
const EACH = set('chaque tous toutes');
const PLAIN = set('le la les l un une des mon ma mes moi me m nous j je ai ait avait avais tu t as a est ete s il y eu ce cette cet que qu quoi qui quel quelle de du d en et pour sur pendant quand ' +
    'dormais dormait dormir sommeil nuit matin matins matinee jour jours soir soirs tout toute passe important importante chose choses quelque truc trucs neuf whatsapp ' +
    'envoie envoies envoyer envoi fais fait faire donne donner dis dit montre montrer affiche prepare met mets mettre veux voudrais recevoir avoir voir savoir rappelle change changer heure heures h hein ' +
    'bonjour reveil ne n compte rendu rapide petit complet hier semaine aujourdhui avanthier derniere dernier mois depuis lundi mardi mercredi jeudi vendredi samedi dimanche partir part encore automatique automatiquement marche');
const PLACE = /(?:^| )(?:ici|(?:dans|sur) (?:ce|le|mon|les|mes) groupes?|du groupe|de ce groupe|dans (?!la |ma ).+)$/;

// lib/periode.js attend « aujourdhui » et « avanthier » en un mot, et « cette nuit »
function forPeriod(list) {
    const out = [];
    for (const word of list) {
        const last = out.at(-1);
        if (last && ((last.c === 'aujourd' && word.c === 'hui') || (last.c === 'avant' && word.c === 'hier'))) {
            out[out.length - 1] = { raw: `${last.raw} ${word.raw}`.trim(), c: last.c + word.c };
        } else if (word.c === 'nuit' && last && /^(?:la|une|ma|cet)$/.test(last.c)) {
            out[out.length - 1] = { raw: 'cette', c: 'cette' };
            out.push({ raw: 'nuit', c: 'nuit' });
        } else if (/^(?:dormais|dormait|sommeil)$/.test(word.c)) out.push({ raw: 'cette', c: 'cette' }, { raw: 'nuit', c: 'nuit' });
        else out.push(word);
    }
    return out;
}

function parseReport(input, { now = Date.now() } = {}) {
    const list = tidy(words(input));
    const has = (test) => list.some(({ c }) => (test instanceof RegExp ? test.test(c) : test.has(c)));
    const text = textOf(list);
    const noun = has(REPORT) || /(?:^| )compte rendu(?: |$)/.test(text);
    const missed = /(?:^| )(?:j (?:ai|avais)|ai je|jai) (?:\S+ )?(?:rate|rater|ratee|ratte|manque|manquer|loupe|louper)(?: |$)|(?:^| )(?:rate|manque|loupe) quoi$/.test(text);
    const happened = /(?:^| )(?:passe quoi|s est passe|quoi de neuf|du neuf|de neuf)(?: |$)/.test(text) && /nuit|matin|hier|dorm|sommeil/.test(text);
    if (!noun && !missed && !happened) return null;

    if (PLACE.test(text) && list.filter(({ c }) => !PLAIN.has(c) && !MISSED.test(c) && !REPORT.test(c)).length <= 5 && !/^(?:publie|partage|traduis|poste)/.test(text)) return { action: 'report_now', refused: 'place' };
    const clock = takeTime(list);
    // « envoie le rapport à Paul »
    const last = list.at(-1).c;
    if (noun && !clock && /^(?:envoie|envoi|donne|montre|partage|transfere|passe) /.test(text) && / (?:a|au|avec|chez) (?:\S+ )?\S+$/.test(text) && !PLAIN.has(last)) return { action: 'report_now', refused: 'mine' };
    const rest = clock ? clock.rest : list;
    if (!rest.every(({ c }) => c === '¤' || PLAIN.has(c) || MISSED.test(c) || REPORT.test(c) || OFF.has(c) || ON.has(c) || NO.has(c) || EACH.has(c))) return null;

    // « tous les matins dis-moi ce que j'ai raté » est un réglage aussi
    const daily = /(?:^| )(?:chaque|tous les|toutes les) (?:matins?|jours?|matinees?|soirs?|nuits?)(?: |$)/.test(text);
    const cut = has(OFF) || /(?:^| )(?:veux|envoie|envoies|fais|donne|recevoir) (?:\S+ )?(?:plus|pas)(?: |$)|^plus de |^pas de /.test(text);
    // « n'arrête pas le rapport » : rien à changer, je dis où il en est
    if (noun && has(OFF) && /(?:^| )(?:n |ne )?\S+ pas(?: |$)/.test(text)) return { action: 'report_state' };
    if (noun && cut) return { action: 'report_set', on: false };
    if (noun && /quelle heure|a quel heure|quel heure|est ce que|est (?:active|actif|allume)|marche encore/.test(text)) return { action: 'report_state' };
    if (missed && cut) return null;

    if (daily || (noun && (has(ON) || clock))) {
        const time = clock?.time ?? DEFAULT_TIME;
        if (/ soirs?(?: |$)/.test(text) || time < 4 * 60 || time >= 12 * 60) return { action: 'report_set', refused: 'morning' };
        const sure = daily || has(ON) || /(?:du|le) matin(?: |$)|^(?:change|mets|met) /.test(text);
        return { action: 'report_set', on: true, time, ...(!sure && { unsure: true }) };
    }
    if (clock) return null;
    const { period } = takePeriod(forPeriod(list), now);
    // « le rapport du matin » : celui de la nuit
    return { action: 'report_now', ...(period && { period }) };
}

module.exports = { parseReport, forPeriod, REFUSALS, DEFAULT_TIME };
