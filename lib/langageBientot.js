// Fonctions prévues (feuille de route) mais pas encore construites : « Bientôt disponible 🔥 ».
// Une fonction construite : retirer sa ligne ici. tests/horssujet.test.js vérifie les deux listes.
const PLAN = '(?:montre|donne|affiche|fais|fait|envoie|cree|voir|active|calcule)(?: moi)? ';
const MINE = '(?:mes|mon|ma|nos|notre|les|le|la|l|un|une|des|tes|ton|ta) ';

// La phrase entière : passe avant tout le reste
const WHOLE = [
    `(?:${PLAN})?(?:${MINE})?flam+es?(?: (?:avec|de|entre|du) .+)?`, `combien de flam+es?(?: .+)?`,
    `(?:${PLAN})?(?:${MINE})?bilans?(?: (?:du|de|d|des|sans|avec|en|mensuel|annuel|whatsapp|cette|ce).*)?`,
    `(?:${PLAN})?(?:${MINE})?cartes?(?: (?:de|du|d) .+)?`,
    `(?:analyse|note|mesure|calcule) (?:mon|notre|l) amitie(?: .+)?`, `(?:${PLAN})?(?:mon|notre) amitie avec .+`,
    `(?:${PLAN}|lance |organise )(?:un |le )?(?:quiz|quizz|blind ?test|imposteur|loup garou|tournoi|duel|journal du (?:soir|groupe)|proces|tribunal)(?: .+)?`,
    `(?:${PLAN}|lance )(?:les |des |mes |nos )?(?:souvenirs|oscars)(?: .+)?`, `lance (?:la )?roulette(?: .+)?`,
    `(?:active |mets |lance |enleve |coupe )?(?:le )?mode fantome(?: .+)?`, `clash(?:e|er)?(?: moi| \\S+){1,2}`, `juge \\S+(?: .+)?`,
    `(?:c est |qui est )?(?:qui )?(?:le )?roi (?:du groupe|de la semaine)`, `reveille moi (?:a|demain|dans) .+`, `sauve moi dans .+`
].map((pattern) => new RegExp(`^${pattern}$`));

// Un mot qui ne laisse pas de doute, quand rien d'autre n'a été compris
const WORDS = /\b(?:flammes?|bilans?|blind ?test|loup garou|imposteur|oscars|anti ex|mode fantome|autodestruction|couvre feu|repondeur|tribunal|carte de joueur)\b/;

const plain = (text) => String(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/ (?:stp|svp|s il te plait)$/, '').trim();

const isPlanned = (text) => { const said = plain(text); return WHOLE.some((pattern) => pattern.test(said)); };
const mentionsPlanned = (text) => WORDS.test(plain(text));

module.exports = { isPlanned, mentionsPlanned, SOON: 'Bientôt disponible 🔥' };
