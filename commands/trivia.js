const account = require('../lib/account');
const axios = require('axios');

const gamesOf = account.local(() => ({})); // parties en cours, par compte

async function startTrivia(sock, chatId) {
    if (gamesOf()[chatId]) {
        sock.sendMessage(chatId, { text: 'A trivia game is already in progress!' });
        return;
    }

    try {
        const response = await axios.get('https://opentdb.com/api.php?amount=1&type=multiple');
        const questionData = response.data.results[0];

        gamesOf()[chatId] = {
            question: questionData.question,
            correctAnswer: questionData.correct_answer,
            options: [...questionData.incorrect_answers, questionData.correct_answer].sort(),
        };

        sock.sendMessage(chatId, {
            text: `Trivia Time!\n\nQuestion: ${gamesOf()[chatId].question}\nOptions:\n${gamesOf()[chatId].options.join('\n')}`
        });
    } catch (error) {
        sock.sendMessage(chatId, { text: 'Error fetching trivia question. Try again later.' });
    }
}

function answerTrivia(sock, chatId, answer) {
    if (!gamesOf()[chatId]) {
        sock.sendMessage(chatId, { text: 'No trivia game is in progress.' });
        return;
    }

    const game = gamesOf()[chatId];

    if (answer.toLowerCase() === game.correctAnswer.toLowerCase()) {
        sock.sendMessage(chatId, { text: `Correct! The answer is ${game.correctAnswer}` });
    } else {
        sock.sendMessage(chatId, { text: `Wrong! The correct answer was ${game.correctAnswer}` });
    }

    delete gamesOf()[chatId];
}

module.exports = { startTrivia, answerTrivia };

module.exports.commands = [
    { name: 'trivia', run: (c) => startTrivia(c.sock, c.chatId) },
    {
        name: 'answer',
        run: async (c) => {
            const answer = c.userMessage.split(' ').slice(1).join(' ');
            if (answer) return answerTrivia(c.sock, c.chatId, answer);
            await c.sock.sendMessage(c.chatId, { text: 'Please provide an answer using .answer <answer>' }, { quoted: c.message });
        }
    }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "jeux",
        "names": [
            "trivia"
        ],
        "text": "Pose une question de culture générale (en anglais).",
        "example": ".trivia",
        "part": "Jeux"
    },
    {
        "section": "jeux",
        "names": [
            "answer"
        ],
        "text": "Répond à la question en cours.",
        "example": ".answer Paris",
        "part": "Jeux"
    }
];
