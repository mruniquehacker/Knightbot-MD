// L'annonce des nouveautés, écrite dans NOUVEAUTES.md. Ce fichier la lit et la vérifie ; commands/nouveautes.js l'envoie.
//   latest()          la plus récente : { id, date, title, items: [{ emoji, about, phrase, does }], unread } ; null s'il n'y en a pas
//   problems(annonce) ce qui empêche de l'envoyer, en mots simples ; [] si tout va bien
//   render(annonce)   le texte, comme les utilisateurs le voient
//   isOwn(texte)      un aperçu ou une annonce du bot : jamais lu comme une demande
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'NOUVEAUTES.md');
const MAX_ITEMS = 3, MAX_TITLE = 40, MAX_ABOUT = 120;
const PREVIEW = '👀 *Aperçu de l\'annonce*';
const TECHNICAL = /(?<!\p{L})(?:bugs?|corrig\p{L}*|corrections?|erreurs?|plantages?|serveurs?|api|json|sqlite|node|baileys|commits?|modules?|processus|scripts?|base de données)(?!\p{L})/iu;
const OWNERS = ['news_send', '.restart', '.pair', '.unpair', '.comptes', '.cleartmp']; // ce que les utilisateurs ne peuvent pas faire

function latest(text) {
    try {
        text ??= fs.readFileSync(FILE, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
    const all = text.split(/^## /m).slice(1).map((block) => {
        const [heading, ...lines] = block.split('\n').map((line) => line.trim());
        const [, id = 0, date = '', title = ''] = /^(\d+) \| (\d\d\/\d\d\/\d{4}) \| (.+)$/.exec(heading) || [];
        const items = [], unread = title ? [] : [heading];
        for (const line of lines.filter(Boolean)) {
            const [, emoji, about] = /^- (\S+) (.+)$/.exec(line) || [];
            const [, phrase, does] = /^\.bot (.+?) <!-- (\S+) -->$/.exec(line) || [];
            if (about) items.push({ emoji, about });
            else if (phrase && items.length && !items.at(-1).phrase) Object.assign(items.at(-1), { phrase, does });
            else unread.push(line);
        }
        return { id: Number(id), date, title, items, unread };
    });
    // un titre illisible doit bloquer, pas faire repartir l'annonce d'avant
    return all.find(({ id }) => !id) || all.sort((a, b) => b.id - a.id)[0] || null;
}

const doneBy = (intent) => (intent.action === 'command' ? `.${intent.name}` : intent.action);

// Avec ou sans carnet de contacts, la phrase doit être lancée tout de suite, sans question
function phraseProblem({ phrase, does }) {
    const { understand } = require('./langageProche');
    for (const contacts of [[], ['Awa', 'Paul', 'Tata Rose']]) {
        const { intent, choices } = understand(phrase, { contacts });
        if (choices || !intent || ['unknown', 'soon'].includes(intent.action) || intent.refused) return `la phrase « .bot ${phrase} » n'est pas comprise.`;
        if (intent.missing) return `la phrase « .bot ${phrase} » ne suffit pas : le bot poserait encore une question.`;
        if (doneBy(intent) !== does) return `la phrase « .bot ${phrase} » lance une autre fonction que celle annoncée.`;
        if (OWNERS.includes(doneBy(intent))) return `la phrase « .bot ${phrase} » est réservée au propriétaire du bot.`;
    }
    return null;
}

function problems({ title, items, unread }) {
    const found = unread.map((line) => `je ne sais pas lire cette ligne : « ${line} ».`);
    if (title.length > MAX_TITLE) found.push(`le titre est trop long (${MAX_TITLE} lettres au plus).`);
    if (!items.length) found.push('elle ne contient aucune nouveauté.');
    if (items.length > MAX_ITEMS) found.push(`elle contient ${items.length} nouveautés, ${MAX_ITEMS} au plus.`);
    for (const text of [title, ...items.map(({ about }) => about)]) {
        const word = TECHNICAL.exec(text)?.[0];
        if (word) found.push(`« ${word} » n'a pas sa place dans une annonce.`);
    }
    for (const item of items) {
        if (!/^\p{Extended_Pictographic}/u.test(item.emoji)) found.push(`il manque un emoji devant « ${item.about} »`);
        if (item.about.length > MAX_ABOUT || !/[.!?]$/.test(item.about) || /[.!?] /.test(item.about)) found.push(`une seule phrase courte par nouveauté : « ${item.about} »`);
        const wrong = item.phrase ? phraseProblem(item) : `il manque une phrase .bot sous « ${item.about} »`;
        if (wrong) found.push(wrong);
    }
    return found;
}

const render = ({ title, items }) => `🆕 *${title}*\n\n${items.map(({ emoji, about, phrase }) => `${emoji} ${about}\n.bot ${phrase}`).join('\n\n')}`;

const isOwn = (text) => /^(?:🆕 \*|👀 \*Aperçu)/u.test(text);

module.exports = { latest, problems, render, isOwn, PREVIEW };
