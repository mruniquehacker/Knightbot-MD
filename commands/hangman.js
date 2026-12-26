const savedState = require('../lib/savedState');

const words = ['javascript', 'bot', 'hangman', 'whatsapp', 'nodejs'];
const games = savedState('pendu.json'); // parties en cours : discussion -> partie

function startHangman(sock, chatId) {
    const word = words[Math.floor(Math.random() * words.length)];
    const maskedWord = '_ '.repeat(word.length).trim();

    games.set(chatId, {
        word,
        maskedWord: maskedWord.split(' '),
        guessedLetters: [],
        wrongGuesses: 0,
        maxWrongGuesses: 6,
    });

    sock.sendMessage(chatId, { text: `Game started! The word is: ${maskedWord}` });
}

function guessLetter(sock, chatId, letter) {
    const game = games.get(chatId);
    if (!game) {
        sock.sendMessage(chatId, { text: 'No game in progress. Start a new game with .hangman' });
        return;
    }

    const { word, guessedLetters, maskedWord, maxWrongGuesses } = game;

    if (guessedLetters.includes(letter)) {
        sock.sendMessage(chatId, { text: `You already guessed "${letter}". Try another letter.` });
        return;
    }

    guessedLetters.push(letter);

    if (word.includes(letter)) {
        for (let i = 0; i < word.length; i++) {
            if (word[i] === letter) {
                maskedWord[i] = letter;
            }
        }
        games.set(chatId, game);
        sock.sendMessage(chatId, { text: `Good guess! ${maskedWord.join(' ')}` });

        if (!maskedWord.includes('_')) {
            sock.sendMessage(chatId, { text: `Congratulations! You guessed the word: ${word}` });
            games.delete(chatId);
        }
    } else {
        game.wrongGuesses += 1;
        games.set(chatId, game);
        sock.sendMessage(chatId, { text: `Wrong guess! You have ${maxWrongGuesses - game.wrongGuesses} tries left.` });

        if (game.wrongGuesses >= maxWrongGuesses) {
            sock.sendMessage(chatId, { text: `Game over! The word was: ${word}` });
            games.delete(chatId);
        }
    }
}

module.exports = { startHangman, guessLetter };

module.exports.commands = [
    { name: 'hangman', run: (c) => startHangman(c.sock, c.chatId) },
    {
        name: 'guess',
        run: async (c) => {
            const letter = c.userMessage.split(' ')[1];
            if (letter) return guessLetter(c.sock, c.chatId, letter);
            await c.sock.sendMessage(c.chatId, { text: 'Please guess a letter using .guess <letter>' }, { quoted: c.message });
        }
    }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "jeux",
        "names": [
            "hangman"
        ],
        "text": "Lance une partie de pendu.",
        "example": ".hangman",
        "part": "Jeux"
    },
    {
        "section": "jeux",
        "names": [
            "guess"
        ],
        "text": "Propose une lettre au pendu.",
        "example": ".guess e",
        "part": "Jeux"
    }
];
