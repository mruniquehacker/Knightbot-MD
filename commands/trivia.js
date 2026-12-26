// .trivia : question de culture générale. .answer <numéro ou réponse> : y répondre.
// Les questions en cours sont gardées dans data/trivia.json : elles survivent à un redémarrage.
const account = require('../lib/account');
const jsonFile = require('../lib/jsonFile');
const { pick } = require('../lib/textes');

const file = () => account.dataPath('trivia.json');
const plain = (text) => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const show = ({ question, choices }) => `🧠 ${question}\n\n${choices.map((choice, i) => `${i + 1}. ${choice}`).join('\n')}\n\nRéponds avec .answer et le numéro.`;

function trivia(c) {
    const say = (text) => c.sock.sendMessage(c.chatId, { text }, { quoted: c.message });
    const current = jsonFile.read(file(), {})[c.chatId];
    if (current) return say(`Une question attend déjà sa réponse :\n\n${show(current)}`);
    const { question, reponse, pieges } = pick('culture');
    const choices = [...pieges];
    choices.splice(Math.floor(Math.random() * 4), 0, reponse);
    const game = { question, answer: reponse, choices };
    jsonFile.update(file(), {}, (games) => { games[c.chatId] = game; });
    return say(show(game));
}

function answer(c) {
    const say = (text) => c.sock.sendMessage(c.chatId, { text }, { quoted: c.message });
    const game = jsonFile.read(file(), {})[c.chatId];
    if (!game) return say('Aucune question en cours. Écris .trivia pour en avoir une.');
    if (!c.args) return say(`Donne ta réponse. Exemple : .answer 2\n\n${show(game)}`);
    // le texte d'une réponse passe avant son numéro : « .answer 8 » peut être une réponse, pas la 8e
    const choice = game.choices.find((x) => plain(x) === plain(c.args)) || (/^[1-4]$/.test(c.args) && game.choices[c.args - 1]);
    if (!choice) return say(`Cette réponse n’est pas dans la liste.\n\n${show(game)}`);
    jsonFile.update(file(), {}, (games) => { delete games[c.chatId]; });
    return say(choice === game.answer ? `✅ Bravo ! La réponse est bien : ${game.answer}.` : `❌ Raté. La bonne réponse était : ${game.answer}.`);
}

module.exports.commands = [
    { name: 'trivia', noArgs: true, run: trivia },
    { name: 'answer', run: answer }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    { section: 'jeux', part: 'Jeux', names: ['trivia'], text: 'Une question de culture générale.', example: '.trivia' },
    { section: 'jeux', part: 'Jeux', names: ['answer'], text: 'Répond à la question en cours.', example: '.answer 2' }
];
