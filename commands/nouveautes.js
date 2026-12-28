// L'annonce des nouveautés, écrite dans NOUVEAUTES.md (lib/nouveautes.js). Phrases : lib/langageNouveautes.js.
// Rien ne part tout seul : le propriétaire du bot voit l'aperçu et répond « envoie ». Ensuite chaque compte se l'écrit à lui-même,
// entre 9 h et 20 h (GMT), un compte par minute, une seule fois. Les comptes vivent dans plusieurs processus : tout passe par le disque.
//   accounts/annonce.json   la dernière annonce envoyée : { id, title, text, at, numbers, told }. Seul le compte du propriétaire l'écrit
//   nouveautes.json         ce compte : { off, got, at, trying, tried } ; got : la dernière reçue, trying : un envoi commencé
const path = require('path');
const fs = require('fs');
const account = require('../lib/account');
const envois = require('../lib/envois');
const horloge = require('../lib/horloge');
const jsonFile = require('../lib/jsonFile');
const live = require('../lib/live');
const nouveautes = require('../lib/nouveautes');
const { mayRestart: isBotOwner } = require('./redemarrer');

const MINUTE = 60 * 1000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const FROM = 9, TO = 20;           // heures GMT
const TURN = MINUTE;               // le tour d'un compte...
const PART = TURN * 2 / 3;         // ... et la partie où il peut écrire : deux envois ont toujours 20 secondes d'écart
const SENDING = 10 * MINUTE;       // un envoi commencé depuis plus longtemps a été coupé
const SHOWN = 7 * DAY;             // dans le menu

const sentFile = () => path.join(account.root(), 'annonce.json');
const launched = () => jsonFile.read(sentFile(), null, { backup: false });
const file = () => account.dataPath('nouveautes.json');
const load = () => ({ off: false, got: 0, at: 0, trying: 0, tried: 0, ...jsonFile.read(file(), {}) });
const change = (changes) => jsonFile.update(file(), {}, (data) => { Object.assign(data, changes); });
// Le fichier d'un autre compte : lu seulement, jamais réparé d'ici
function peek(number) {
    try { return JSON.parse(fs.readFileSync(path.join(account.dirOf(number), 'data', 'nouveautes.json'), 'utf8')); } catch (_) { return {}; }
}
const accounts = (n) => `${n} compte${n > 1 ? 's' : ''}`;
const isOpen = (now) => { const hour = new Date(now).getUTCHours(); return hour >= FROM && hour < TO; };

// Chacun sa minute, à tour de rôle : pas de rafale, même quand tous reviennent après une longue coupure
function isMyTurn({ numbers }, number, now) {
    return isOpen(now) && Math.floor(now / TURN) % numbers.length === numbers.indexOf(number) && now % TURN < PART;
}

// Combien de temps les envois ont été permis entre ces deux moments
function openMs(from, to) {
    let total = 0;
    for (let day = Math.floor(from / DAY) * DAY; day < to; day += DAY) total += Math.max(0, Math.min(to, day + TO * HOUR) - Math.max(from, day + FROM * HOUR));
    return total;
}

// ---------------------------------------------------------------------------
// Le propriétaire du bot : aperçu, envoi, résultat
// ---------------------------------------------------------------------------

function count({ id, numbers }) {
    const result = { got: 0, off: 0, away: 0, cut: 0, waiting: 0 };
    for (const number of numbers) {
        const { got = 0, off, trying, tried = 0 } = peek(number);
        const sheet = account.info(number);
        if (got >= id) result.got++;
        else if (trying === id && Date.now() - tried > SENDING) result.cut++;
        else if (off) result.off++;
        else if (!sheet || sheet.disabled) result.away++;
        else result.waiting++;
    }
    return result;
}

function outcome(sent, { got, off, away, cut, waiting }) {
    const lines = [`Annonce envoyée à ${accounts(got)} sur ${sent.numbers.length}.`];
    const late = away + waiting;
    if (late) lines.push(late > 1 ? `${late} comptes ne sont pas connectés : ils la recevront à leur retour.` : '1 compte n\'est pas connecté : il la recevra à son retour.');
    if (off) lines.push(`${accounts(off)} : nouveautés coupées entre-temps.`);
    if (cut) lines.push(`${accounts(cut)} : envoi coupé au milieu. Je ne le refais pas, pour ne pas l'envoyer deux fois.`);
    return lines.join('\n');
}

// Vérifie tout : { refused } ou { question, id, text }
function preview() {
    if (!isBotOwner()) throw new Error('réservé au propriétaire du bot');
    const news = nouveautes.latest();
    if (!news) return { refused: '❌ Rien à annoncer : NOUVEAUTES.md est vide.' };
    const wrong = nouveautes.problems(news);
    if (wrong.length) return { refused: `❌ Rien envoyé. Dans l'annonce, ${wrong.length > 1 ? `${wrong.length} choses à corriger :\n• ${wrong.join('\n• ')}` : wrong[0]}` };
    const before = launched();
    if (before?.id >= news.id) return { refused: `« ${before.title} » est déjà partie, elle ne repart pas.\n${outcome(before, count(before))}` };

    const linked = account.list().filter((number) => account.info(number).linked);
    const numbers = linked.filter((number) => !peek(number).off);
    if (!numbers.length) return { refused: '❌ Rien envoyé : aucun compte ne veut les nouveautés.' };
    const away = numbers.filter((number) => account.info(number).disabled).length;
    const notes = [
        away && `Dont ${accounts(away)} déconnecté${away > 1 ? 's' : ''}, qui la recevr${away > 1 ? 'ont à leur' : 'a à son'} retour.`,
        linked.length > numbers.length && `Sans compter ${accounts(linked.length - numbers.length)} qui ${linked.length - numbers.length > 1 ? 'ont' : 'a'} coupé les nouveautés.`
    ].filter(Boolean);
    const text = nouveautes.render(news);
    return {
        id: news.id, title: news.title, text, numbers,
        question: `${nouveautes.PREVIEW}\n\n${text}\n\n━━━━━━\nPour *${accounts(numbers.length)}*, chacun dans sa discussion avec lui-même, entre ${FROM} h et ${TO} h (GMT), un par minute.${notes.length ? `\n${notes.join('\n')}` : ''}\n\nRéponds *envoie* ou *non* (5 minutes).`
    };
}

function launch({ text: seen }) {
    const { refused, question, ...news } = preview();
    if (refused) return refused;
    if (news.text !== seen) return '❌ Rien envoyé : l\'annonce a changé depuis l\'aperçu. Redemande-le avec « .bot annonce la mise à jour ».';
    jsonFile.write(sentFile(), { ...news, at: Date.now(), told: false }, { backup: false });
    if (launched()?.id !== news.id) throw new Error('l\'annonce n\'est pas sur le disque');
    return `✅ ${isOpen(Date.now()) ? 'L\'envoi commence' : `L'envoi commencera à ${FROM} h (GMT)`} : ${accounts(news.numbers.length)}, un par minute. Je te dis ici quand c'est fini.`;
}

// Fini : tout le monde l'a, ou chaque compte connecté a eu deux fois son tour
function report(sent) {
    if (sent.told) return;
    const result = count(sent);
    const waited = openMs(Math.max(sent.at, live.since()), Date.now());
    if (result.waiting && waited < (2 * sent.numbers.length + 5) * TURN) return;
    envois.add(`annonce:${sent.id}`, outcome(sent, result));
    jsonFile.write(sentFile(), { ...sent, told: true }, { backup: false });
}

// ---------------------------------------------------------------------------
// Chaque compte
// ---------------------------------------------------------------------------

const FOOTER = 'Écris ces phrases ici, dans ta discussion avec toi-même.\n_Pour ne plus recevoir les nouveautés, écris : .bot coupe les nouveautés_';

async function deliver() {
    const sent = launched();
    if (!sent) return;
    const { number } = account.current();
    const { off, got, trying } = load();
    // trying : noté avant d'envoyer. Un arrêt au milieu ne fait jamais partir l'annonce deux fois.
    if (!off && got < sent.id && trying !== sent.id && sent.numbers.includes(number) && isMyTurn(sent, number, Date.now())) {
        const socket = live.socket();
        if (socket) {
            change({ trying: sent.id, tried: Date.now() });
            try {
                await socket.sendMessage(`${number}@s.whatsapp.net`, { text: `${sent.text}\n\n${FOOTER}` });
            } catch (error) {
                change({ trying: 0 }); // pas parti : au prochain tour
                throw error;
            }
            change({ got: sent.id, at: Date.now(), trying: 0 });
        }
    }
    if (isBotOwner()) report(launched());
}
horloge.every(deliver);

const show = () => {
    const sent = launched();
    return sent ? sent.text : 'Pas encore de nouveauté annoncée. Écris .menu pour voir tout ce que je sais faire.';
};

function set(on) {
    change({ off: !on });
    if (load().off === on) throw new Error('le réglage n\'est pas sur le disque');
    return on ? '✅ Tu recevras les nouveautés ici, au plus une fois par annonce.'
        : '✅ Tu ne recevras plus les nouveautés. Pour les voir quand tu veux : « .bot nouveautés ». Pour les recevoir de nouveau : « .bot active les nouveautés ».';
}

// En haut du menu pendant 7 jours : le titre, ou null. Un compte arrivé après l'annonce ne la voit pas.
function banner() {
    try {
        const sent = launched();
        if (!sent?.numbers.includes(account.current().number)) return null;
        const { got, at } = load();
        return Date.now() - (got === sent.id ? at : sent.at) < SHOWN ? sent.title : null;
    } catch (error) {
        console.error('Nouveautés absentes du menu :', error.message); // le menu s'ouvre quand même
        return null;
    }
}

const run = (intent) => (intent.action === 'news_set' ? set(intent.on) : show());

module.exports = { run, preview, launch, show, banner, isBotOwner, isOn: () => !load().off, setGeneral: set };

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        section: 'outils', part: 'Le bot', names: ['bot'], title: 'Nouveautés',
        phrases: ['nouveautés', 'coupe les nouveautés', 'active les nouveautés'],
        text: 'Ce que le bot sait faire de nouveau. Tu le reçois dans ta discussion avec toi-même, une seule fois par annonce.'
    },
    {
        section: 'owner', names: ['bot'], title: 'Annoncer les nouveautés', phrases: ['annonce la mise à jour'],
        text: 'Montre l’annonce et le nombre de comptes. Rien ne part avant ton « envoie ». Ensuite, un compte par minute, entre 9 h et 20 h (GMT).',
        tip: 'Le texte est dans NOUVEAUTES.md. La même phrase, plus tard, dit combien de comptes l’ont reçue.'
    }
];
