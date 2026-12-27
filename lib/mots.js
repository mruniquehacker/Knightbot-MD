// Les mots d'une phrase, pour les petits analyseurs du lot 2 (promesses, rapport, radar) et pour lire les
// promesses dans l'archive. Aucune IA, aucun réseau.
//   words(texte)          [{ raw : mot écrit, c : mot attendu }] ; « jte doi » -> je te dois
//   find(mots, motif)     les groupes nommés du motif, en mots écrits ; null si la phrase ne suit pas le motif
//   written(mots)         le texte écrit, sans la ponctuation du début ni de la fin
const table = (text) => new Map(text.trim().split('\n').flatMap((line) => {
    const [from, to] = line.trim().split(' = ');
    return from.split(' ').map((word) => [word, to.split(' ')]);
}));

// style SMS, mots collés -> mots habituels
const SHORT = table(`
    jte jtes jt = je te
    jle = je le
    jv jvai jvais jva = je vais
    jve jveu jveux jvx = je veux
    mdoit mdoi medoit medoi = me doit
    tenvoie tenvoi tenvoies = t envoie
    ki = qui
    ke k = que
    koi kwa kw kwoi = quoi
    kes keske kesk keske = qu est ce que
    kelkun kelkin qlqn qlq1 qqn qq1 quelquun quelkun = quelqu un
    kan kand qd qan = quand
    kon = qu on
    ya = y a
    repon repons repnd rep = repond
    dek deke desk deske = des que
    kitte kite kit kitter quite = quitte
    jai jaii = j ai
    cb cbien kombien konbien = combien
    pr = pour
    ds = dans
    ac avc = avec
    pa = pas
    tjr tjrs tjs toujour = toujours
    encor enkor = encore
    argen larjan arjan = argent
    dmn dem 2main demin dmain = demain
    auj ajd ojd aujourdhui aujourdui = aujourd hui
    apredemain apresdemain = apres demain
    vend vendr = vendredi
    lun = lundi
    merc = mercredi
    sam = samedi
    dim = dimanche
    pro prochin proch = prochaine
    wkd weekend = week end
    msg msgs mess msj = message
    tt tte tts = tout
    ns = nous
    grp grpe gp group = groupe
    statu status story storie = statut
    previen previens prevenir prevenirmoi previns = previens
`);

const plain = (raw) => raw.normalize('NFKD').replace(/\p{M}/gu, '').replace(/œ/g, 'oe').toLowerCase();

// Un mot long reste entier ; la ponctuation compte seulement dans « 30/12 », « 7:30 » et « 2,5 »
function words(text) {
    const list = [];
    const clean = String(text || '').replace(/[’‘`´]/g, '\'').replace(/(^|[^\p{L}\p{N}])(qu|lorsqu|jusqu|[ldnjmstc])'(?=\p{L})/giu, '$1$2\' ')
        .replace(/-(moi|nous|toi|le|la|les|lui|ce|on|il|elle|tu|je|dessous|demain|end|hui)(?![\p{L}\p{N}])/giu, ' $1');
    for (const raw of clean.split(/\s+/).filter(Boolean)) {
        const bare = plain(raw).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}€$]+$/gu, '');
        const c = /^\d/.test(bare) ? bare : bare.replace(/[^\p{L}\p{N}]/gu, '');
        if (!c) { list.push({ raw, c: '¤' }); continue; } // ponctuation, emoji
        const long = c === 'aujourdhui' && /'/.test(raw) ? ['aujourd', 'hui'] : SHORT.get(c) || [c];
        long.forEach((w, i) => list.push({ raw: i ? '' : raw, c: w }));
    }
    return list;
}

const textOf = (list) => list.map(({ c }) => c).join(' ');

function find(list, pattern) {
    const text = textOf(list);
    const found = new RegExp(pattern.source ?? pattern, 'd').exec(text);
    if (!found) return null;
    const groups = {};
    for (const [name, range] of Object.entries(found.indices.groups || {})) {
        if (!range || range[0] === range[1]) continue;
        const first = text.slice(0, range[0]).split(' ').length - 1;
        groups[name] = list.slice(first, first + text.slice(range[0], range[1]).split(' ').length);
    }
    return groups;
}

const written = (list) => list.map(({ raw }) => raw).filter(Boolean).join(' ').replace(/(^|\s)(\p{L}{1,2}') /giu, '$1$2')
    .replace(/^[\s,;:.!?"«»-]+|[\s,;:.!?"«»-]+$/g, '').trim();

// Politesses du début et de la fin : ne changent rien à la demande
const HELLO = /^(?:stp|svp|please|pls|bon|ok|alors|hey|bro|frere|bot|salut|dis donc|s il te plait|(?:est ce que )?(?:tu peux|peux tu|tu pourrais|pourrais tu)|(?:je veux|je voudrais|j aimerais|il faut|faut)(?: que tu)?|¤)(?= )/;
const BYE = / (?:stp|svp|please|pls|merci|bro|frere|hein|deh|s il te plait|maintenant|¤)$/;
function tidy(list) {
    for (let found; (found = HELLO.exec(textOf(list)));) list = list.slice(found[0].split(' ').length);
    for (let found; (found = BYE.exec(textOf(list)));) list = list.slice(0, -found[0].trim().split(' ').length);
    return list;
}

module.exports = { words, find, written, tidy, textOf, plain };
