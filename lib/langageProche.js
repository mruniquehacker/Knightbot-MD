// Quand lib/langage.js ne comprend pas une phrase, ce fichier la compare aux exemples de data-langage/ et
// trouve la commande la plus proche. Des mots en commun et des fautes tolérées : aucune IA, aucun réseau.
//
// Un fichier par commande dans data-langage/. « = » : une phrase modèle, que lib/langage.js comprend ;
// dessous, d'autres façons de la dire, une par ligne. Plusieurs « = » de suite : la première dont tous les
// {trous} sont remplis est prise. « =! » : publie, supprime, bloque ou agit devant les autres ; toujours proposée,
// jamais lancée d'office. « # » : commentaire. Trous : {nom} {titre} {texte} {ville} {sujet} (libres),
// {n} {langue} {lien} {numero} {periode} (vérifiés).
//
//   understand(phrase, options)   ce qu'il faut faire d'une phrase :
//     { intent }                  la lancer
//     { choices }                 proposer : [{ sentence, intent, careful }], 3 au plus
//     { intent: { action: 'unknown' } }   rien d'assez proche
//     { intent: { action: 'soon' } }      prévu, pas encore construit (lib/langageBientot.js)
//   options : celles de parse() ; learned(phrase) : le choix déjà fait pour cette phrase, ou undefined ;
//   contacts : les noms du carnet ; isPrivate(intention) : dont la réponse ne doit pas être vue ici
const fs = require('fs');
const path = require('path');
const { parse } = require('./langage');
const { languageOf } = require('./langues');
const { distance } = require('./nameSearch');
const { isPlanned, mentionsPlanned } = require('./langageBientot');

const DIR = path.join(__dirname, '..', 'data-langage');

// Notes de 0 à 1. Réglées sur les exemples eux-mêmes, chacun caché à son tour (tests/proche.test.js --reglage).
const SURE = 0.7;       // à partir d'ici, la commande est lancée...
const AHEAD = 0.08;    // ...si elle devance d'autant toute autre commande
const ALONE = [0.56, 0.2]; // moins proche, mais loin devant toutes les autres : lancée aussi
const MAYBE = 0.42;    // à partir d'ici, elle est proposée
const OPPOSED = 0.65;  // un exemple aussi proche, et nettement devant, fait douter de ce que lib/langage.js a compris
const MAX_CHOICES = 3;

// ---------------------------------------------------------------------------
// Les mots
// ---------------------------------------------------------------------------

const set = (list) => new Set(list.split(' '));
const table = (text) => new Map(text.trim().split('\n').map((line) => line.trim().split(' = ')).flatMap(([from, to]) => from.split(' ').map((word) => [word, to.split(' ')])));

// style SMS, mots collés, anglais courant -> mots habituels
const SHORT = table(`
    jveu jve jvx jveux jvx jv = je veux
    jcherche = je cherche
    jcrois = je crois
    jpeux jpe = je peux
    jsui jsuis chui = je suis
    jai g = j ai
    ta tas = t as
    tes = t es
    ya yaura = y a
    c cest sé cé = c est
    kes keske kesk keske = qu est ce que
    ke k = que
    ki = qui
    koi kwa kw = quoi
    kan qd qan kand = quand
    kon = qu on
    kel kelle quel quels quelle quelles = quel
    komen koman koment coment cmt = comment
    kombien cb cbien = combien
    pk pq pkoi pourkoi = pourquoi
    pr = pour
    ds = dans
    ac avc = avec
    sa ca cela ceci = ca
    tt tte tts toute toutes tous = tout
    tlm = tout le monde
    everyone everybody = tout le monde
    grp grpe gp group groupe groupes = groupe
    msg msgs mess msj mesage message messages = message
    vid vids video videos = video
    foto fotos pic pics photo photos picture = photo
    zik zic musik music musique musiques = musique
    statu status story stories storie = statut
    link links = lien
    num numero numeros number = numero
    qlq qlqn qqn = quelqu un
    perso = personne
    fb = facebook
    insta ig = instagram
    yt = youtube
    tictoc tiktoks tktk = tiktok
    pp = photo profil
    deleted = supprime
    vs = vous
    ns = nous
    nouvo nvo = nouveau
    slt = salut
`);
// ne disent rien de ce qui est demandé
const CHAT = set('stp svp please pls merci pardon abeg frere bro gars mec vite seulement maintenant vraiment juste donc alors bon ok hein deh dis oh eh mon-gars s-il-te-plait la bot ici-la aussi encore meme');
const FILLER = set('le la les l un une des de du d a au aux en y et ou ce cet cette ces je j me m moi tu te t toi il elle on nous vous se s lui que qu qui est es sont ai as ont avec sur dans pour par mon ma mes ton ta tes sa ses faut veux peux avait avais avaient etait etaient sera soit va vas vont vient viens doit dois doivent peut peuvent fait the a of to me my this in on for i you it');
// jamais dans un nom de contact
const NOT_NAME = set('envoie donne montre recupere publie republie a as ai ont avait avais avaient etait etaient sera soit va vas vont vient viens doit dois doivent peut peuvent fait m me te t s se j je tu il elle on nous vous ne n pas plus jamais que qu qui quand si ou comme ce cet cette ca c est es sont dit devient devienne mis pris veut faut chez');
const NEGATIVE = set('ne n pas plus jamais aucun aucune rien don');
// Se remplacent l'un l'autre dans une demande
const SYNONYMS = new Map();
for (const group of `donne envoie balance file passe montre affiche sors lache
    regarder mater voir visionner
    photo image
    clip video
    musique chanson son morceau titre
    gens membres personnes
    chefs chef boss patron responsables admins
    vire degage exclus expulse sors ejecte chasse
    supprime efface
    enleve retire
    arrete stop coupe desactive
    active allume
    interdis bloque empeche
    debloque debannis
    cherche trouve retrouve
    discretement cachette secret douce silence
    ecris ecrit marque
    cree fabrique genere
    mentionne tague tag
    annonce informe previens avertis
    ouvre rouvre
    change modifie remplace
    reposte republie repost
    ment menti mensonge mytho
    quitte part partent sort sortent
    entre entrent arrive arrivent rejoint
    lis lire prononce
    parler ecrire
    reglages parametres
    bannis ignore
    prends recupere
    enregistre garde sauvegarde
    refuse rejette bloque`.split('\n')) {
    const words = group.trim().split(' ');
    for (const word of words) SYNONYMS.set(word, new Set([...(SYNONYMS.get(word) || []), ...words]));
}
const LIKE_SYNONYM = 0.7;

// Rien n'est proposé pour ces mots seuls : ils ne disent pas de quoi on parle
const VAGUE = set('travail travaille travailles jours entre joueur jour mois semaine annee an tout monde sauf quelqu quelque chose truc personne gens quoi quel quand comment combien pourquoi rien autre bien bon bonne vie jour fois veut dire faire mettre mets met mettez fais faites lance donne font fois raconte raconter beau belle jolie prix fatigue aime ete etre avoir non oui comme si mais leplus');
// Publier, envoyer, supprimer, bloquer, régler : jamais proposé sans un de ces verbes dans la phrase
const VERBS = set(`publie publier poste poster reposte reposter repost republie republier partage partager programme programmer mets met mettre mettez envoie envoyer transfere transferer file balance passe donne
    oublies interdit vires effaces retires enleves undo rappelle rappeler recommence reprends raccroche annonces notifie signe signer ecris ecrire accueille souhaite salue pardonne prends prendre applique lie reject block post tweet fais rends rendre jarte dehors
    supprime supprimer efface effacer enleve enlever retire retirer vide vider nettoie nettoyer annule annuler delete clear remove jette
    bloque bloquer interdis interdire empeche empecher refuse refuser rejette rejeter bannis bannir ban ignore ignorer exclus exclure vire virer expulse expulser degage degager chasse chasser sors sortir ejecte kick
    debloque debloquer debannis unban autorise autoriser laisse laisser accepte accepter permets
    coupe couper desactive desactiver arrete arreter stop stoppe off eteins eteindre cesse active activer allume allumer enable disable mute unmute remets remettre
    ferme fermer ouvre ouvrir rouvre change changer modifie modifier remplace remplacer renomme renommer regle
    nomme nommer promeus promote demote destitue retrograde avertis avertir warn mentionne mentionner tague taguer tag appelle annonce annoncer informe previens prevenir dis demande demander reponds repondre alerte
    garde garder enregistre enregistrer sauvegarde sauvegarder save cree creer ajoute ajouter note noter retiens range oublie oublier relie relier connecte connecter deconnecte deconnecter reconnecte reconnecter debranche rebranche unpair disconnect redemarre redemarrer relance reboot restart rallume verrouille cache montre recupere surveille signale pair add send share hide show`);

// Le sens de la demande : « active » et « coupe », « bloque » et « laisse » ne se confondent jamais
const SIDES = Object.entries({
    off: 'desactive desactiver coupe couper arrete arreter arretes stop stoppe off eteins cesse',
    out: 'enleve enlever retire retirer annule vire virer exclus exclure expulse kick sors sort sortir degage chasse dehors remove retrograde demote',
    erase: 'supprime supprimer suprime efface effacer eface delete del vide nettoie clean clear',
    warn: 'avertis averti avertir warn warning avertissement', block: 'bloque bloquer interdis interdit interdiction empeche refuse rejette reject block',
    allow: 'laisse laisser autorise autoriser permets accepte accepter debloque allow'
}).map(([side, list]) => [side, set(list)]);

const bare = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

// Le son du mot, pas son écriture : « envoi » et « envoie », « supprimer » et « supprimé », « foto » et « photo »
function soundOf(word) {
    let s = word.replace(/ph/g, 'f').replace(/qu?/g, 'k').replace(/ch/g, '$').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/\$/g, 'ch')
        .replace(/g(?=[eiy])/g, 'j').replace(/gu(?=[eiy])/g, 'g').replace(/eau|au/g, 'o').replace(/ai|ei/g, 'e').replace(/y/g, 'i').replace(/z/g, 's').replace(/(?<!c)h/g, '');
    s = s.replace(/(.)\1+/g, '$1');
    if (s.length > 3) s = s.replace(/(?:er|es|et|ent|ee|ees|e|s|t|x|d)$/, '').replace(/[et]$/, '');
    return s;
}

// Un mot { raw, w, from, to } : from et to, sa place dans la phrase écrite (les trous gardent l'écriture d'origine)
function wordsOf(text) {
    const list = [];
    for (const found of text.matchAll(/https?:\/\/\S+|\+?\d[\d ().-]{6,}\d|\d+|\p{L}[\p{L}\p{M}]*|\{\w+\}/gu)) {
        const [raw] = found;
        const place = { raw, from: found.index, to: found.index + raw.length };
        const plain = bare(raw);
        const long = raw[0] !== '{' && !/^http|^\+?\d/.test(raw) && SHORT.get(plain);
        for (const w of long || [plain]) list.push({ ...place, w });
    }
    // « qui parle le plus » n'est pas « ne parle plus »
    list.forEach((word, i) => { if (word.w === 'plus' && /^les?$/.test(list[i - 1]?.w)) word.w = 'leplus'; });
    // « antilink on » : le dernier « on » allume
    if (list.length > 1 && list.at(-1).w === 'on') list.at(-1).w = 'active';
    return list;
}
// « laisse tomber » : arrête. Mêmes longueurs : les places dans la phrase écrite ne bougent pas.
const DROP = /\b(?:laisse[rz]? tomber|(?:j'?en|je m'?en) (?:veux|peux) plus)\b/gi;
// « d'accord », « s'il te plaît », « n'oublie pas de » : ni une demande, ni une négation
const tidy = (text) => text.replace(/[’‘`´]/g, "'").replace(/s'?il (?:te|vous) pla[iî]t|\bsil te plait\b/gi, (m) => ' '.repeat(m.length)).replace(/^(\s*)(n'?oublie[sz]? pas (?:de |d'))/i, (m) => ' '.repeat(m.length))
    .replace(DROP, (m) => 'arrete'.padEnd(m.length));

const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15, vingt: 20, trente: 30, soixante: 60 };
const PERIOD = set('hier avant-hier avant aujourd hui matin soir midi nuit semaine mois jour jours derniere dernier passe passee lundi mardi mercredi jeudi vendredi samedi dimanche depuis cette ce la le les il y a derniers heures');
const STRONG_PERIOD = set('hier aujourd matin soir nuit semaine mois lundi mardi mercredi jeudi vendredi samedi dimanche');

// Un texte libre finit rarement par « sur un » ; écrit après deux-points, il commence là
function loose(words) {
    let price = 0;
    for (let i = words.length - 1; i > 0 && FILLER.has(words[i].w); i--) price += 0.07;
    if (words[0].colon) price -= 0.15;
    return words.slice(1).some(({ colon }) => colon) ? price + 0.4 : price;
}

// Les mots peuvent-ils remplir ce trou ? Sinon null ; sinon ce que ça coûte.
const HOLES = {
    n: (words) => (words.length === 1 && (NUMBERS[words[0].w] || /^\d{1,4}$/.test(words[0].w)) ? 0 : null),
    langue: (words) => (words.length === 1 && languageOf(words[0].raw) ? 0 : null),
    lien: (words) => (words.length === 1 && /^http/.test(words[0].w) ? 0 : null),
    numero: (words) => (words.length === 1 && words[0].raw.replace(/\D/g, '').length >= 8 ? 0 : null),
    periode: (words) => (words.length <= 5 && words.every(({ w }) => PERIOD.has(w) || /^\d+$/.test(w)) && words.some(({ w }) => STRONG_PERIOD.has(w)) ? 0 : null),
    // le carnet de contacts dit quels mots sont des noms ; sinon, un mot inconnu peut en être un
    nom: (words, all) => (words.some(({ contact }) => contact) ? (words.every(({ contact, w }) => contact || w === 'et' || w === 'de') ? 0 : null)
        : words.length > 4 || words.some(({ w }) => NOT_NAME.has(w)) || words.every(({ w }) => FILLER.has(w) || CHAT.has(w)) ? null
        : 0.06 * (words.length - 1) + (FILLER.has(words[0].w) || CHAT.has(words.at(-1).w) ? 0.25 : 0) + (all.some(({ contact }) => contact) ? 0.5 : 0)),
    // « ce vocal », « ça » : le message auquel je réponds, pas un texte
    libre: (words) => (words.every(({ w }) => FILLER.has(w) || CHAT.has(w)) ? 0.5 : (/^(?:ca|ce|cet|cette)$/.test(words[0].w) ? 0.35 : 0) + 0.01 * words.length + loose(words))
};
const STRICT_HOLES = set('nom ville'); // un nom n'est presque jamais un mot de commande
const EMPTY = 0.45; // un trou sans rien : la question sera posée après

// ---------------------------------------------------------------------------
// Les exemples
// ---------------------------------------------------------------------------

let book = null;

function readFile(file, text) {
    const senses = [];
    let sense = null, inModels = false;
    for (const line of text.split('\n').map((l) => l.trim())) {
        if (!line || line[0] === '#') continue;
        const model = /^=(!?)\s*(.+)$/.exec(line);
        if (model) {
            if (!inModels) senses.push(sense = { file, careful: false, models: [], examples: [] });
            sense.careful ||= !!model[1];
            sense.models.push(model[2]);
        } else if (sense) sense.examples.push(line);
        inModels = !!model;
    }
    return senses;
}

// Lu une fois, au premier besoin : le même pour tous les comptes
function load() {
    if (book) return book;
    const senses = [];
    for (const name of fs.readdirSync(DIR).filter((f) => f.endsWith('.txt')).sort()) {
        senses.push(...readFile(name.slice(0, -4), fs.readFileSync(path.join(DIR, name), 'utf8')));
    }
    const examples = senses.flatMap((sense) => [...sense.models, ...sense.examples].map((text) => ({
        sense, text, words: wordsOf(tidy(text)).filter(({ w }) => !CHAT.has(w) || w === 'encore').map(({ w }) => (w[0] === '{' ? { hole: w.slice(1, -1) } : { w }))
    })));

    // un mot présent partout compte peu, un mot rare compte beaucoup
    const seen = new Map();
    for (const { sense, words } of examples) for (const { w } of words) if (w) seen.set(w, (seen.get(w) || new Set()).add(sense));
    const weights = new Map([...seen].map(([w, where]) => {
        const rare = Math.log(senses.length / where.size) / Math.log(senses.length);
        return [w, NEGATIVE.has(w) ? 0.6 : FILLER.has(w) ? 0.08 : Math.max(0.15, rare)];
    }));
    // combien d'exemples de chaque commande emploient chaque mot
    for (const sense of senses) Object.assign(sense, { words: new Map(), keys: new Set(sense.models.flatMap((model) => wordsOf(tidy(model)).map(({ w }) => w))) });
    for (const { sense, words } of examples) for (const { w } of words) if (w) sense.words.set(w, (sense.words.get(w) || 0) + 1);
    const byWord = new Map();
    for (const example of examples) {
        example.total = 0;
        for (const word of example.words) {
            if (word.hole) continue;
            word.weight = weights.get(word.w);
            example.total += word.weight;
            if (word.weight > 0.1) byWord.set(word.w, (byWord.get(word.w) || new Set()).add(example));
        }
        example.sides = sideOf(example.words);
        example.things = thingsOf(example.words);
    }
    const vocabulary = [...weights.keys()].map((w) => ({ w, sound: soundOf(w) }));
    return (book = { senses, examples, weights, byWord, vocabulary });
}

function sideOf(words) {
    const sides = {};
    for (const { w } of words) {
        if (!w) continue;
        if (NEGATIVE.has(w)) sides.not = true;
        for (const [side, list] of SIDES) if (list.has(w)) sides[side] = true;
    }
    return sides;
}
// Ce dont on parle : un exemple qui n'en dit rien ne suffit pas pour agir
const THINGS = set('statut message sticker tiktok instagram facebook youtube reel appel appels signature admin admins lien unique mention mentions sujet logo meteo groupe');
const thingsOf = (words) => new Set(words.map(({ w }) => w?.replace(/(?<=.{4})s$/, '')).filter((w) => THINGS.has(w)));
// 0 : même sens. Sinon, ce que l'écart coûte.
function clash(a, b) {
    const no = (x) => !!(x.not || x.off);
    let cost = no(a) === no(b) ? 0 : 0.2;
    if ((a.block && b.allow && !b.block) || (b.block && a.allow && !a.block)) cost += 0.2;
    for (const side of ['out', 'erase', 'warn']) if (!cost && !!a[side] !== !!b[side]) cost = 0.1;
    return cost;
}

// À quel point deux mots se ressemblent, de 0 à 1
function likeness(a, soundA, b, soundB, known) {
    if (a === b) return 1;
    if (a.length < 3 || b.length < 3) return 0;
    if (soundA === soundB && soundA.length >= 2) return Math.min(a.length, b.length) >= 5 ? 0.95 : 0.9; // « voit » et « voix » : court, moins sûr
    // un mot connu n'est pas une faute pour un autre : « image » n'est pas « imagine »
    if (known) return soundA.length >= 5 && soundB.length >= 5 && soundA.slice(0, 4) === soundB.slice(0, 4) && distance(soundA, soundB) <= 1 ? 0.8 : 0;
    if (a[0] !== b[0] && soundA[0] !== soundB[0]) return 0;
    const short = Math.min(a.length, b.length), long = Math.max(a.length, b.length);
    if (short >= 7 && a.slice(0, 7) === b.slice(0, 7)) return 0.75; // « fonctionnalités » et « fonctions »
    if (short < 4 || long - short > 3) return 0;
    if (short >= 5 && long - short <= 3 && (a.startsWith(b.slice(0, -1)) || b.startsWith(a.slice(0, -1)))) return 0.85;
    const wrong = distance(a, b);
    if (wrong === 1) return short >= 5 ? 0.88 : 0.7;
    if (wrong === 2 && short >= 7) return 0.75;
    return short >= 5 && distance(soundA, soundB) <= 1 && soundA.length >= 4 ? 0.7 : 0;
}

// ---------------------------------------------------------------------------
// La comparaison
// ---------------------------------------------------------------------------

// Un exemple qui ne tient qu'à un mot banal (« le son de {titre} ») prouve moins qu'un exemple précis
const trust = (example, holes) => {
    const proof = example.total + Object.keys(holes).filter((name) => ['langue', 'lien', 'numero', 'n', 'periode'].includes(name)).length * 0.5;
    return example.words.some(({ hole }) => hole) ? Math.min(1, 0.6 + 0.8 * proof) : 1;
};

// Aligne la phrase et un exemple, mot à mot : { score, holes }. Un trou prend un ou plusieurs mots.
const ASIDE = 0.65;
function align(words, example, alike) {
    const target = example.words;
    const n = words.length, m = target.length;
    const cost = Array.from({ length: m + 1 }, () => new Float64Array(n + 1).fill(Infinity));
    const from = Array.from({ length: m + 1 }, () => new Array(n + 1));
    cost[0][0] = 0;
    const take = (j, i, value, step) => { if (value < cost[j][i]) { cost[j][i] = value; from[j][i] = step; } };
    for (let j = 0; j <= m; j++) {
        for (let i = 0; i <= n; i++) {
            const now = cost[j][i];
            if (now === Infinity) continue;
            // une petite phrase avant ou après la demande (« je suis au volant, lis-moi ça ») gêne moins qu'un mot au milieu
            if (i < n) take(j, i + 1, now + words[i].weight * (j === 0 || j === m ? ASIDE : 1), [0, 1]);
            if (j === m) continue;
            const { hole, w, weight } = target[j];
            if (!hole) {
                take(j + 1, i, now + weight, [1, 0]);
                const same = i < n && alike(i, w);
                if (same) take(j + 1, i + 1, now + 2 * (1 - same) * weight, [1, 1]);
                continue;
            }
            take(j + 1, i, now + EMPTY, [1, 0]);
            const fits = HOLES[hole] || HOLES.libre;
            for (let k = 1, extra = 0; i + k <= n && k <= 40; k++) {
                // un mot connu avalé par un trou aurait dû être expliqué
                if (words[i + k - 1].known && !words[i + k - 1].contact) extra += (STRICT_HOLES.has(hole) ? 0.7 : 0.25) * words[i + k - 1].weight;
                const price = fits(words.slice(i, i + k), words);
                if (price !== null) take(j + 1, i + k, now + price + extra, [1, k, true]);
            }
        }
    }
    let i = n, inHoles = 0, aside = 0;
    const holes = {};
    for (let j = m; j || i;) {
        const [dj, di, filled] = from[j][i];
        if (!dj && (j === 0 || j === m)) aside += words[i - 1].weight * (1 - ASIDE);
        if (filled) {
            holes[target[j - 1].hole] = words.slice(i - di, i);
            for (const word of holes[target[j - 1].hole]) inHoles += word.weight;
        }
        j -= dj; i -= di;
    }
    const all = example.total + words.reduce((sum, word) => sum + word.weight, 0) - inHoles - aside;
    return { score: all ? Math.max(0, 1 - cost[m][n] / Math.max(all, 0.8)) * trust(example, holes) : 0, holes };
}

const CHECKED = set('n langue lien numero periode');
// Mêmes mots dans un autre ordre. Les mots qui restent, s'ils se suivent, remplissent le trou.
function jumbled(words, example, alike) {
    const used = new Set();
    let common = 0;
    for (const { w, weight } of example.words) {
        if (!w) continue;
        let best = -1, value = 0;
        for (let i = 0; i < words.length; i++) {
            if (used.has(i)) continue;
            const same = alike(i, w);
            if (same > value) { value = same; best = i; }
        }
        if (best >= 0) { used.add(best); common += value * weight; }
    }
    const holes = {};
    // les trous vérifiables d'abord : une langue, un nombre, un numéro se reconnaissent partout dans la phrase
    const wanted = example.words.filter(({ hole }) => {
        if (!hole) return false;
        if (!CHECKED.has(hole)) return true;
        const i = words.findIndex((word, k) => !used.has(k) && HOLES[hole]([word], words) === 0);
        if (i < 0) return true;
        used.add(i);
        holes[hole] = [words[i]];
        return false;
    });
    const left = words.map((_, i) => i).filter((i) => !used.has(i));
    let rest = left.reduce((sum, i) => sum + words[i].weight, 0), spent = 0;
    if (wanted.length === 1) {
        const named = wanted[0].hole === 'nom' && left.filter((i) => words[i].contact);
        const strong = named?.length ? named : left.filter((i) => !FILLER.has(words[i].w));
        const run = strong.length && strong.at(-1) - strong[0] === strong.length - 1 && strong.map((i) => words[i]);
        const price = run ? (HOLES[wanted[0].hole] || HOLES.libre)(run, words) : null;
        if (price === null) spent = EMPTY;
        else {
            holes[wanted[0].hole] = run;
            spent = price + run.reduce((sum, word) => sum + (word.known && !word.contact ? (STRICT_HOLES.has(wanted[0].hole) ? 0.7 : 0.25) * word.weight : 0), 0);
            rest -= run.reduce((sum, word) => sum + word.weight, 0);
        }
    } else if (wanted.length) return null;
    const inHole = new Set(Object.values(holes).flat());
    const all = example.total + [...used].reduce((sum, i) => sum + (inHole.has(words[i]) ? 0 : words[i].weight), 0) + rest;
    return { score: Math.max(0, 0.93 * (2 * common - spent) / Math.max(all, 0.8)), holes };
}

// Les mots des exemples qui ressemblent à celui-ci. Retenu : on écrit souvent les mêmes mots.
const met = new Map();
function likesOf(w) {
    if (met.has(w)) return met.get(w);
    const { vocabulary, weights } = load();
    const map = new Map();
    if (!/^http|^\+?\d/.test(w)) {
        const sound = soundOf(w), known = weights.has(w);
        for (const other of vocabulary) {
            const value = Math.max(likeness(w, sound, other.w, other.sound, known), SYNONYMS.get(w)?.has(other.w) ? LIKE_SYNONYM : 0);
            if (value) map.set(other.w, value);
        }
    }
    if (met.size >= 3000) met.clear();
    met.set(w, map);
    return map;
}

// contacts : les noms du carnet. Un mot courant (« Image ») n'est un nom que s'il est écrit avec une majuscule.
function markContacts(words, contacts) {
    if (!contacts?.length) return;
    const names = new Set(contacts.flatMap((name) => bare(name).split(/[^\p{L}\p{N}]+/u)).filter((word) => word.length >= 3));
    words.forEach((word, i) => {
        if (word.w.length < 3 || FILLER.has(word.w) || CHAT.has(word.w)) return;
        const exact = names.has(word.w);
        if (word.known) word.contact = exact && i > 0 && /^\p{Lu}/u.test(word.raw);
        else word.contact = exact || (word.w.length >= 5 && [...names].some((name) => Math.abs(name.length - word.w.length) <= 1 && name[0] === word.w[0] && distance(name, word.w) <= 1));
        if (word.contact) word.weight = 0.6;
    });
}

// Les sens les plus proches, du meilleur au moins bon : [{ sense, score, holes, clear }].
// hidden(exemple) : exemples à ignorer (réglage). clear : même sens positif ou négatif que l'exemple.
function rank(text, { hidden, contacts } = {}) {
    const { weights, byWord, examples } = load();
    const clean = tidy(text);
    const words = wordsOf(clean);
    if (!words.length || words.length > 60) return [];

    const likes = words.map(({ w }) => likesOf(w));
    words.forEach((word, i) => {
        const near = [...likes[i]].sort((a, b) => b[1] - a[1])[0];
        word.known = weights.has(word.w);
        word.weight = CHAT.has(word.w) ? 0.03 : word.known ? weights.get(word.w) : near ? weights.get(near[0]) * near[1] : 0.5;
    });
    markContacts(words, contacts);
    for (const word of words) if (/:\s*$/.test(clean.slice(0, word.from))) word.colon = true;
    const alike = (i, w) => likes[i].get(w) || 0;

    // seulement les exemples qui ont un mot utile en commun
    const some = new Map();
    likes.forEach((map) => {
        for (const [w, value] of map) for (const example of byWord.get(w) || []) some.set(example, (some.get(example) || 0) + value * weights.get(w));
    });
    // les exemples faits de mots courants seulement (« tu es là », « {texte} en {langue} »)
    for (const example of examples) if (!some.has(example) && example.total < 0.6) some.set(example, 0.05);
    const said = words.reduce((sum, { weight }) => sum + weight, 0);
    const pool = [...some].filter(([example]) => !hidden?.(example))
        .map(([example, common]) => [example, common / (example.total + (example.words.some(({ hole }) => hole) ? 0.4 : 1) * said)]).sort((a, b) => b[1] - a[1]).slice(0, 600);

    const sides = sideOf(words), things = thingsOf(words);
    const hiddenUses = (sense, w) => examples.filter((example) => example.sense === sense && hidden(example) && example.words.some((word) => word.w === w)).length;
    const best = new Map();
    for (const [example] of pool) {
        const straight = align(words, example, alike);
        const mixed = jumbled(words, example, alike);
        const found = mixed && mixed.score > straight.score ? mixed : straight;
        const inside = new Set(Object.values(found.holes).flat());
        const other = [...thingsOf(words.filter((word) => !inside.has(word)))].some((w) => !example.things.has(w));
        // et l'inverse : l'exemple parle de statuts, la phrase non
        const extra = [...example.things].some((w) => !things.has(w));
        const gap = clash(sides, example.sides) || (other ? 0.1 : extra ? 0.04 : 0);
        const score = found.score - gap;
        // il faut au moins un vrai mot de l'exemple, pas seulement un mot qui lui ressemble
        const firm = words.reduce((sum, word, i) => sum + (!inside.has(word) && example.words.some(({ w }) => w && alike(i, w) >= 0.95) ? word.weight : 0), 0);
        // mots dans le désordre et texte libre : ce qui remplit le trou est deviné (« ce sticker est trop bon, mets-le à mon nom »)
        const shaky = found === mixed && mixed.score > straight.score + 0.02 && !!(found.holes.texte || found.holes.titre);
        const clear = !gap && !shaky && (firm >= 0.3 || score >= 0.95);
        const list = best.get(example.sense) || [];
        list.push({ ...found, score, clear, example });
        best.set(example.sense, list);
    }
    return [...best].map(([sense, list]) => {
        list.sort((a, b) => b.score - a.score);
        // plusieurs exemples proches valent mieux qu'un seul
        const others = list.slice(1, 4).reduce((sum, { score }) => sum + score, 0) / 3;
        // les mots de la phrase sont-ils de ceux qu'on emploie pour cette commande ?
        const inHoles = new Set(Object.values(list[0].holes).flat());
        let usual = 0, total = 0;
        words.forEach((word, i) => {
            if (inHoles.has(word)) return;
            let value = 0;
            for (const [w, like] of likes[i]) {
                const uses = (sense.words.get(w) || 0) - (hidden && list.length && weights.has(w) && hiddenUses(sense, w) || 0);
                if (uses > 0) value = Math.max(value, like * (0.6 + 0.1 * Math.min(4, uses)));
            }
            usual += value * word.weight;
            total += word.weight;
        });
        const habit = total ? usual / total : 0;
        // De quoi parle la phrase, hors des trous ? about : un mot important de cette commande. verb : un verbe pour agir.
        // Un mot compte s'il est dans la phrase modèle, dans deux façons de le dire, ou s'il fait à lui seul l'exemple le plus proche.
        const counts = (w) => (sense.words.get(w) || 0) >= 2 || sense.keys.has(w);
        const orders = new Set(), topics = new Set(); // leurs places dans la phrase
        let about = false;
        words.forEach((word, i) => {
            if (inHoles.has(word) || word.contact) return;
            const auxiliary = /^(?:est|sont|etait|etaient|ete|a|ai|as|ont|avait)$/.test(words[i - 1]?.w) && /[ée]e?s?$/.test(word.raw); // « la banque est fermée » : pas un ordre
            for (const [w, like] of likes[i]) {
                // « voit » n'est pas « voix », « Messi » n'est pas « message » : un mot court doit être le bon
                const close = like >= 0.95 || (like >= 0.85 && Math.min(w.length, word.w.length) >= (like >= 0.88 ? 5 : 6)) || SYNONYMS.get(word.w)?.has(w);
                if (!sense.words.has(w) || !close) continue;
                const acts = VERBS.has(w) && (VERBS.has(word.w) || !word.known) && !auxiliary;
                if (acts) orders.add(i);
                if ([w, word.w].some((one) => VAGUE.has(one) || FILLER.has(one) || CHAT.has(one) || NEGATIVE.has(one)) || !(counts(w) || (word.weight >= 0.6 * list[0].example.total && list[0].example.words.some((one) => one.w === w)))) continue;
                // « recette » n'est peut-être pas « rejette » : une faute de frappe ne suffit pas à elle seule
                if (word.known || like >= 0.9 || !acts) about = true;
                topics.add(i);
            }
        });
        // « ferme » dit tout si l'exemple ne parle de rien d'autre ; sinon la chose doit être dite aussi
        const alone = !list[0].example.words.some(({ w }) => w && !VERBS.has(w) && !VAGUE.has(w) && !FILLER.has(w) && !CHAT.has(w) && !NEGATIVE.has(w));
        const usualVerb = words.some(({ w }) => VERBS.has(w) && (sense.keys.has(w) || sense.words.get(w) >= 4)); // « que Dieu te garde » n'est pas « mets en garde »
        const same = list[0].score >= 0.9; // presque mot pour mot un exemple
        // « enlève ce que tu as reposté » : le verbe, et un autre mot qui dit quoi
        const thing = [...topics].some((i) => [...orders].some((j) => i !== j));
        const verb = !!orders.size && (same || thing || (alone && about && usualVerb));
        about ||= same;
        const holes = Object.fromEntries(Object.entries(list[0].holes).map(([name, words]) => [name, clean.slice(words[0].from, words.at(-1).to).trim()]));
        // « Godwin nous fatigue, mets-le dehors » : l'exemple le plus proche ne nomme personne, la phrase si
        const people = words.filter((word) => word.contact && !inHoles.has(word));
        if (!holes.nom && people.length && people.every((word, i) => !i || words.indexOf(word) === words.indexOf(people[i - 1]) + 1) && sense.models.some((model) => model.includes('{nom}'))) {
            holes.nom = clean.slice(people[0].from, people.at(-1).to).trim();
        }
        return { sense, score: 0.75 * list[0].score + 0.07 * others + 0.18 * habit, holes, clear: list[0].clear, about, verb, example: list[0].example.text };
    }).sort((a, b) => b.score - a.score);
}

// Publie, supprime, bloque ou agit devant les autres ?
function isCareful(intent) {
    const { senses } = load();
    const deeds = book.careful ||= senses.filter((sense) => sense.careful).flatMap((sense) => sense.models.map((model) => parse(model.replace(/\{(\w+)\}/g, (_, name) => SAMPLE[name] || 'Awa'), { isReply: true })));
    return deeds.some((deed) => sameDeed(deed, intent));
}
const SAMPLE = { n: '3', numero: '22890000000' };

// Bavardage autour d'un nom ou d'un titre
const CHATTER_END = /(?:[ ,]+(?:stp|svp|pls|please|pour (?:nous |m'|s')?ambiancer|vite(?: fait)?|rapidement|un peu|pour moi|hein|deh|bro|mon fr[èe]re|frère|mon gars|ma go|l[aà]|maintenant|d[ée]j[aà]|ou pas|ou bien|y en a|il est o[uù]|elle est o[uù]|c'est o[uù]))+$/i;
const CHATTER_START = /^(?:(?:un peu|seulement|juste|moi|nous) )+/i;
const CHATTER_NAME = /^(?:(?:un peu|seulement|juste|moi|nous|le|la|du|au|ce|cette) )*(?:(?:gars|mec|type|go|nommée?) )+/i;
const WHEN = /[ ,]+(?:ce (?:soir|matin|midi)|cette (?:nuit|semaine)|aujourd'?hui|demain|maintenant|en ce moment|actuellement|là)$/i;

// « où tu dis bonne nuit », « mets Kofi » : le trou commence par un ordre. La coupure est douteuse : proposer.
const ORDER = /^(?:dis|dit|mets|met|fais|envoie|donne|ecris|écris|vrai|laisse|appelle)(?= \S)/i;

// La phrase modèle, avec les mots de l'utilisateur dans les trous
function fill({ models }, holes) {
    const tail = (value) => value.replace(/[\s?!.,;:]+$/, '');
    const trim = (name, value) => (name === 'ville' ? value.replace(WHEN, '') : value).replace(CHATTER_END, '').replace(name === 'nom' ? CHATTER_NAME : CHATTER_START, '');
    const model = models.find((text) => [...text.matchAll(/\{(\w+)\}/g)].every(([, name]) => holes[name])) || models.find((text) => !text.includes('{'));
    // « le son de Tiakola » : le nom commence après « de »
    const head = (value) => value.replace(/^(?:de |d')(?=\S)/i, '');
    return model && model.replace(/\{(\w+)\}/g, (_, name) => (name === 'texte' ? holes[name] : name === 'sujet' ? trim(name, tail(holes[name])).replace(/^(?:sur|pour) (?=\S)/i, '').replace(/^(?:l'|cette |une )histoire (?:de la |de l'|du |des |de |d')(?=\S)/i, '') : head(trim(name, tail(holes[name])))))
        .replace(/(^| )(\S+) \2(?= )/g, '$1$2'); // « que que »
}

// Ce qui montre, cherche ou fabrique, sans rien changer et sans rien envoyer à quelqu'un d'autre. Tout le reste agit, nouvelles fonctions comprises.
const HARMLESS = set('unknown soon play download menu archive_search archive_deleted data_show missed_show promise_list report_now report_state radar_list seen_show moves_show lists_show lock_show fans_show vault_list vault_get plan_list survey_show survey_image recap_make wrap_make card_make bond_show flames_show close_show news_show');
const HARMLESS_COMMANDS = set('comptes menu bot ping owner jid weather translate tts imagine sticker attp crop take igs igsc simage blur staff groupinfo settings topmembers warnings tiktok video play facebook instagram lyrics news ss removebg remini url tg');
function isActing(intent) {
    if (intent.action === 'command') return !HARMLESS_COMMANDS.has(intent.name);
    if (intent.action === 'status_send') return intent.to?.type !== 'me';
    if (['view_once', 'status_save', 'message_edited'].includes(intent.action)) return !['once', 'reply'].includes(intent.mode);
    return !HARMLESS.has(intent.action);
}

// La phrase dit-elle clairement d'agir ?
const hasVerb = (text) => wordsOf(tidy(String(text))).some(({ w }) => VERBS.has(w) || [...likesOf(w)].some(([other, like]) => like >= 0.9 && !isKnown(w) && VERBS.has(other)));
const isKnown = (w) => load().weights.has(w);

// Deux intentions qui font la même chose
const sameDeed = (a, b) => (a.to?.type === 'me') === (b.to?.type === 'me') && ['action', 'name', 'on', 'mode', 'video', 'mytho'].every((key) => (a[key] || false) === (b[key] || false)) &&
    (a.action !== 'command' || (a.args || '').split(' ')[0] === (b.args || '').split(' ')[0] || !/^(on|off|set|image|nom|publie|sans)( |$)/.test(`${a.args} ${b.args}`));

// Les commandes les plus proches, prêtes à être lancées : [{ sentence, intent, careful, score, clear }]
function nearest(text, options = {}) {
    const found = [];
    for (const { sense, score, holes, clear, about, verb, example } of rank(text, options).slice(0, 12)) {
        const sentence = fill(sense, holes);
        if (!sentence) continue;
        const intent = parse(sentence, options);
        // montrable : la phrase en parle, et publier, supprimer ou régler demande un verbe pour ça
        const fit = about && (verb || !(sense.careful || isActing(intent)));
        if (intent.action === 'unknown' || found.some((other) => other.sentence === sentence || (sameDeed(other.intent, intent) && JSON.stringify(other.intent) === JSON.stringify(intent)))) continue;
        // « tout ce qu'on a effacé hier » : la même demande existe avec un moment, et il se perdrait
        const timed = !holes.periode && /(?:^| )(?:avant-)?(?:hier|semaine|mois)(?: |$)/i.test(text) && load().senses.some(({ models }) => models.some((model) => model === `${sense.models[0]} {periode}`));
        const cut = timed || Object.values(holes).some((value) => ORDER.test(value));
        found.push({ sentence, intent, careful: sense.careful, score, clear, cut, fit, example, file: sense.file });
    }
    return found;
}

// ---------------------------------------------------------------------------
// La décision
// ---------------------------------------------------------------------------

// « Santrinos Raphael vite fait », « du gars Kodjo » : le bavardage n'est ni dans le titre ni dans le nom
function tidyNames(intent, contacts) {
    const clean = { ...intent };
    if (intent.query) clean.query = intent.query.replace(CHATTER_END, '').replace(CHATTER_START, '') || intent.query;
    if (intent.name === 'tiktok' && intent.args) clean.args = intent.args.replace(CHATTER_END, '').replace(CHATTER_START, '') || intent.args;
    if (intent.name === 'setgname') clean.args = intent.args.replace(/^(?:on (?:met|mets|veut) |mets |c'est )(?=\S)/i, '');
    if (intent.target?.name) {
        let name = intent.target.name.replace(CHATTER_NAME, '');
        const words = wordsOf(name);
        for (const word of words) word.known = load().weights.has(word.w);
        markContacts(words, contacts);
        const known = words.filter(({ contact }) => contact);
        // « Sena est joli » : le nom, c'est Sena
        if (known.length && words.some(({ contact, w }) => !contact && NOT_NAME.has(w))) name = name.slice(known[0].from, known.at(-1).to);
        // « où on », « regrette » : pas un nom ; à vérifier avec les exemples
        else if (!known.length && words.some(({ w }) => NOT_NAME.has(w))) clean.doubtful = 'phrase';
        else if (!known.length && contacts?.length && !/^[\p{Lu}\d+]/u.test(name)) clean.doubtful = 'inconnu';
        if (name && name !== intent.target.name) clean.target = { ...intent.target, name, names: [name] };
    }
    return clean;
}

const NOTHING = { action: 'unknown' };
// isPrivate : dans la discussion de quelqu'un, une proposition privée n'est montrée que si c'est la plus probable
const choicesOf = (all, { isPrivate } = {}, list = all.filter(({ fit }) => fit !== false)) => list.filter(({ intent }) => !isPrivate || isPrivate(list[0].intent) || !isPrivate(intent)).slice(0, MAX_CHOICES).map(({ sentence, intent, careful }) => ({ sentence, intent, careful }));

const MISS_YOU = /^(?:tu|vous|il|elle|ils|elles|on) (?:me|m['’]|te|t['’]|nous|vous|lui) ?(?:as |a |avez |ont |avais |avait )?(?:trop |tellement |beaucoup )?manqu/i;
function understand(text, options = {}) {
    const input = String(text || '').replace(/^\s*\.\s*bot(?![\p{L}\p{N}_-])[\s,:]*/iu, '').trim();
    if (isPlanned(input)) return { intent: { action: 'soon' } };
    if (MISS_YOU.test(input)) return { intent: NOTHING }; // un sentiment, pas « qu'est-ce que j'ai manqué »
    const strict = tidyNames(parse(input, options), options.contacts);
    const { doubtful } = strict;
    delete strict.doubtful;
    if (!input || strict.missing === 'single') return { intent: strict };
    // mes statuts, envoyés à quelqu'un : « mon », « de » et « à » décident, pas la ressemblance. Dans le doute, je propose.
    if (strict.action === 'status_send') return strict.choices ? { choices: strict.choices.map((sentence) => ({ sentence, intent: parse(sentence, options), careful: true })) } : { intent: strict };
    // un titre après « joue », un lien : tout ce qui suit appartient à la demande
    if (strict.action === 'download' || (strict.action === 'play' && strict.said)) return { intent: strict };

    // « le statut de mon frère » : pour les exemples, « frère » n'est qu'une politesse
    if (strict.sure || (['status_save', 'repost'].includes(strict.action) && /^(?:fr[eè]re|bro)(?: |$)/i.test(strict.target?.name))) return { intent: strict };

    const learned = options.learned?.(keyOf(input));
    const near = nearest(input, options);
    const understood = strict.action !== 'unknown';
    const [top] = near;

    // lib/langage.js a compris. Il se trompe parfois : un exemple très proche qui dit autre chose l'emporte sur lui.
    if (understood && !strict.guessed && !strict.loose && strict.missing !== 'action') {
        const own = near.find(({ intent }) => sameDeed(intent, strict));
        const behind = top && top !== own && !sameDeed(top.intent, strict) ? top.score - (own?.score || 0) : 0;
        // publier, supprimer, bloquer : il faut en plus qu'un exemple dise la même chose
        // une chanson, une recherche, une image : ces demandes prennent n'importe quels mots, il faut moins pour en douter
        const open = strict.action === 'play' || strict.action === 'archive_search' || ['imagine', 'tts', 'translate'].includes(strict.name);
        const unnamed = doubtful && top && top.score >= MAYBE && (behind > 0 || JSON.stringify(top.intent.target) !== JSON.stringify(strict.target));
        const doubt = unnamed || doubtful === 'phrase' || (isCareful(strict) ? behind >= 0.03 && top.score >= MAYBE : behind >= AHEAD && top.score >= (open ? 0.5 : OPPOSED));
        // « donne le titre d'admin à Afi » : une chanson ? Un exemple qui parle d'admin dit mieux
        const better = open && own && !own.clear && near.some(({ intent, clear, score }) => clear && score >= 0.6 && !sameDeed(intent, strict));
        if (!doubt && !better) return { intent: strict };
    }

    // « cherche le msg où on parlait du visa » : l'exemple sait où commence le sujet
    if (strict.loose && top?.clear && top.score >= SURE && sameDeed(top.intent, strict)) return { intent: top.intent, sentence: top.sentence };

    // « mets Booba » : une chanson, si aucune commande ne dit mieux
    const thing = strict.loose && strict.query && /^(?:lui|leur|ça|ca|ce|cet|cette|le|la|les)(?= (?:à|a|en|dans|sur|ça|ca)\b)/i.test(strict.query); // « mets lui ça en ewe » : pas une chanson
    if (strict.loose && !thing && (!top || top.score < MAYBE || sameDeed(top.intent, strict))) return { intent: strict };

    if (learned) {
        const intent = parse(learned.sentence, options);
        const known = { sentence: learned.sentence, intent, careful: learned.careful };
        // publier, supprimer, bloquer : même déjà choisi, je redemande ; ce choix vient en premier
        const allowed = !isActing(intent) || hasVerb(input);
        if (intent.action !== 'unknown' && allowed) return learned.careful ? { choices: choicesOf([known, ...near.filter(({ sentence, score }) => sentence !== learned.sentence && score >= MAYBE)], options), again: true } : { intent, learned: true };
    }

    // « le rapport de stage » n'est pas mon rapport du matin : après « de », un mot jamais vu, hors du nom ou du titre compris
    const heard = String(JSON.stringify([top?.intent.target, top?.intent.query, top?.intent.args]) || '').toLowerCase();
    const strange = /(?:^| )(?:de |du |d')([\p{L}]{4,})[\s?!.]*$/iu.exec(tidy(input))?.[1].toLowerCase();
    const other = strange && !heard.includes(strange) && !isKnown(bare(strange)) && ![...likesOf(bare(strange))].some(([, like]) => like >= 0.8);
    if (top && top.fit && top.clear && !top.careful && !top.cut && !other) {
        const rival = near.find((one) => one !== top && !sameDeed(one.intent, top.intent));
        const lead = top.score - (rival?.score || 0);
        if ((top.score >= SURE && lead >= AHEAD) || (top.score >= ALONE[0] && lead >= ALONE[1])) return { intent: top.intent, sentence: top.sentence };
    }
    // les exemples écartés font encore douter, mais ne sont jamais montrés
    const choices = near.some(({ fit, score, intent }) => fit && score >= (isActing(intent) ? MAYBE - 0.1 : MAYBE)) ? choicesOf(near, options) : []; // un verbe pour agir et la chose dite : déjà une bonne preuve
    if (choices.length) return { choices };
    // « désactive … ça me fatigue » : « ça me fatigue » n'est le nom de personne. Mieux vaut ne rien faire.
    // un doute sur une action qui publie, supprime ou règle : rien n'est lancé
    if (understood && isActing(strict) && top && top.score >= MAYBE) return { intent: NOTHING };
    if (understood && !strict.guessed && !thing && doubtful !== 'phrase') return { intent: strict };
    return { intent: mentionsPlanned(input) ? { action: 'soon' } : NOTHING };
}

// La même phrase : sans tenir compte des majuscules, des accents, de la ponctuation ni des politesses
const keyOf = (text) => wordsOf(tidy(String(text).replace(/^\s*\.\s*bot(?![\p{L}\p{N}_-])[\s,:]*/iu, ''))).map(({ w }) => w).filter((w) => !CHAT.has(w)).join(' ');

module.exports = { understand, nearest, rank, load, keyOf, sameDeed, isCareful, isActing, hasVerb, soundOf, isKnownWord: (word) => load().weights.has(bare(word)), wordsOf, SURE, AHEAD, MAYBE };
