// « Demande en statut : c'est quoi mon meilleur défaut ? », « les réponses à ma question », « fais-en une image ».
// La partie de lib/langage.js qui comprend ces phrases. Aucune IA, aucun réseau.
//   { action: 'post_send' | 'plan_add', survey : ma question, words : ce qui sera publié, … }   comme lib/langagePublier.js : « seulement pour… », « demain à 7h »
//   { action: 'survey_show' }   { action: 'survey_image' }
// survey : j'ai déjà posé une question. Sans elle, « fais-en une image » reste à .imagine.
const { words, tidy, textOf } = require('./mots');
const { atColon, parsePost } = require('./langagePublier');
const { parsePlan } = require('./langageProgramme');

const REFUSALS = {
    question: 'Rien publié : quelle question ? Écris-la dans la même phrase : « .bot demande en statut : c\'est quoi mon meilleur défaut ? ».',
    lock: 'Rien publié : une question ne peut pas être verrouillée, personne ne pourrait la lire.',
    who: 'Rien publié : je ne suis pas sûr de qui doit la voir. Écris par exemple « .bot demande en statut seulement pour Awa et Paul : c\'est quoi mon défaut ? ».'
};
const HINT = '💬 Réponds à ce statut.'; // ajouté sous ma question, et montré avant de publier
const ASK = '(?:demande|demander|demandes|dmd|pose|poser|poses|question|questionne|interroge|sondage|fais un sondage|lance une question|lance un sondage|mets une question|publie une question|poste une question|publie la question|ask)';
const WHERE = '(?:(?:en|dans|sur|on|a|au|comme|par) (?:un |mon |ma |mes |le |la |my )?)?(?:statuts?|statutt|stat|status|storys?|stories|story)';
const START = new RegExp(`^${ASK}(?: (?:une question|la question|cette question|ma question|un truc|ca|ceci))?(?: (?:a|aux) (?:tout le monde|tous|mes contacts|les gens|mes amis))? ${WHERE}(?= |$)`);
// après « statut », sans deux-points : pour qui, quand ; sinon c'est la question
const ABOUT = /^(?:seulement|juste|uniquement|pour|sauf|sans|mais|que pour|a part|demain|ce soir|dans \d\S*|a \d\S*|le \d\S*|verrouille|avec le code)(?: |$)/;

// ma question, exactement comme je l'ai écrite
const afterWord = (input, word) => input.slice(input.indexOf(word) + word.length).trim();

function parseAsk(input, options) {
    const [head, after] = atColon(input);
    const list = tidy(words(head)).filter(({ c }) => c !== '¤');
    const text = textOf(list);
    const found = START.exec(text);
    if (!found) return null;
    // « mes amis » n'est jamais tout le monde
    if (/ (?:a|aux) mes amis /.test(found[0])) return { action: 'post_send', survey: true, refused: 'who' };
    const size = found[0].split(' ').length, rest = list.slice(size);
    const tail = rest.map(({ raw }) => raw).filter(Boolean).join(' ');
    let said = after, about = tail;
    if (rest.length && !ABOUT.test(textOf(rest))) [said, about] = [afterWord(input, list[size - 1].raw), ''];
    said ||= options.quotedText;
    if (!said) return { action: 'post_send', survey: true, refused: 'question' };
    const sentence = `publie en statut ${about}`.trim();
    const ending = ` : ${said}`;
    const post = (about && (parsePlan(sentence + ending, options) || parsePost(sentence + ending))) || (!about && parsePost(`${sentence} pour tout le monde${ending}`));
    if (!post) return { action: 'post_send', survey: true, refused: 'who' };
    if (post.lock) return { action: 'post_send', survey: true, refused: 'lock' };
    return { ...post, ...(!post.refused && { words: `❓ ${said}\n\n${HINT}` }), survey: said };
}

const SHOW = '(?:montre|affiche|donne|envoie|dis|voir|lis|ouvre|resume|rassemble)';
const ANSWERS = '(?:reponses?|resultats?|retours)';
const TO = '(?: (?:a|de|du|sur|pour|en) (?:ma |mon |la |le |cette |ce )?(?:derniere? )?(?:question|statut|sondage)(?: (?:en|de mon|du) statut)?)';
const SHOW_RULES = [
    `^(?:${SHOW}(?: moi)? )?(?:(?:les|mes|toutes les|quelles sont les) )?${ANSWERS}${TO}?$`,
    `^(?:${SHOW}(?: moi)? )?(?:qui a|qui ont|combien (?:de (?:gens|personnes) )?(?:ont|a)|ceux qui ont|ils ont|quelqu un a|est ce qu on a|on a) repondu${TO}$`,
    `^(?:j ai (?:eu )?|il y a |j ai recu )?(?:combien de|quelles|des) reponses?(?: est ce que j ai)?${TO}?$`,
    '^(?:qu est ce qu |c est quoi ce qu )(?:ils|on|les gens) (?:ont|a|m ont|m a) repondu(?: a ma question)?$'
].map((source) => new RegExp(source));
const MAKE = '(?:fais|fait|faire|cree|genere|mets|met|transforme|sors|donne|prepare)';
const IMAGE_ALL = new RegExp(`^${MAKE}(?: moi)? (?:(?:une? )?(?:image|photo|visuel|affiche) (?:avec|de|des|du|pour) (?:toutes )?(?:les |mes |ces )?(?:${ANSWERS}|ma question)|(?:les |mes |ces )?${ANSWERS} (?:en|dans une|sur une) (?:image|photo))${TO}?$`);
const IMAGE_IT = new RegExp(`^${MAKE}(?: moi)? (?:en|le|la|les|ca)(?: moi)? (?:en )?(?:une? )?(?:image|photo|visuel)$|^${MAKE}(?: moi)? ca en (?:image|photo)$|^en image$`);

function parseSurvey(input, { survey, isReply, hasMedia, quotedText = '', now } = {}) {
    if (/statu|stat\b|stor/i.test(input.normalize('NFD').replace(/\p{M}/gu, ''))) {
        const asked = parseAsk(input, { quotedText, now });
        if (asked) return asked;
    }
    const text = textOf(tidy(words(input.replace(/-en(?=\s|$)/gi, ' en'))).filter(({ c }) => c !== '¤'));
    if (IMAGE_ALL.test(text)) return { action: 'survey_image' };
    // en réponse à une photo ou à un autre message, « en » n'est pas ma question
    if (survey && !hasMedia && (!isReply || /^📬/u.test(quotedText)) && IMAGE_IT.test(text)) return { action: 'survey_image' };
    return SHOW_RULES.some((pattern) => pattern.test(text)) ? { action: 'survey_show' } : null;
}

module.exports = { parseSurvey, HINT, REFUSALS };
