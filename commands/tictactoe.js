const savedState = require('../lib/savedState');
const TicTacToe = require('../lib/tictactoe');

// Parties en cours : elles survivent à un redémarrage, et s'effacent après un jour sans coup joué
const games = savedState('morpion.json', {
    maxAge: 24 * 3600 * 1000,
    revive: (room) => ({ ...room, game: Object.assign(new TicTacToe(), room.game) })
});

async function tictactoeCommand(sock, chatId, senderId, text) {
    try {
        // Check if player is already in a game
        if (games.values().find(room => 
            room.id.startsWith('tictactoe') && 
            [room.game.playerX, room.game.playerO].includes(senderId)
        )) {
            await sock.sendMessage(chatId, { 
                text: '❌ You are still in a game. Type *surrender* to quit.' 
            });
            return;
        }

        // Look for existing room
        let room = games.values().find(room => 
            room.state === 'WAITING' && 
            (text ? room.name === text : true)
        );

        if (room) {
            // Join existing room
            room.o = chatId;
            room.game.playerO = senderId;
            room.state = 'PLAYING';
            games.set(room.id, room);

            const arr = room.game.render().map(v => ({
                'X': '❎',
                'O': '⭕',
                '1': '1️⃣',
                '2': '2️⃣',
                '3': '3️⃣',
                '4': '4️⃣',
                '5': '5️⃣',
                '6': '6️⃣',
                '7': '7️⃣',
                '8': '8️⃣',
                '9': '9️⃣',
            }[v]));

            const str = `
🎮 *TicTacToe Game Started!*

Waiting for @${room.game.currentTurn.split('@')[0]} to play...

${arr.slice(0, 3).join('')}
${arr.slice(3, 6).join('')}
${arr.slice(6).join('')}

▢ *Room ID:* ${room.id}
▢ *Rules:*
• Make 3 rows of symbols vertically, horizontally or diagonally to win
• Type a number (1-9) to place your symbol
• Type *surrender* to give up
`;

            // Send message only once to the group
            await sock.sendMessage(chatId, { 
                text: str,
                mentions: [room.game.currentTurn, room.game.playerX, room.game.playerO]
            });

        } else {
            // Create new room
            room = {
                id: 'tictactoe-' + (+new Date),
                x: chatId,
                o: '',
                game: new TicTacToe(senderId, 'o'),
                state: 'WAITING'
            };

            if (text) room.name = text;
            games.set(room.id, room);

            await sock.sendMessage(chatId, { 
                text: `⏳ *Waiting for opponent*\nType *.ttt ${text || ''}* to join!`
            });

        }

    } catch (error) {
        console.error('Error in tictactoe command:', error);
        await sock.sendMessage(chatId, { 
            text: '❌ Error starting game. Please try again.' 
        });
    }
}

async function handleTicTacToeMove(sock, chatId, senderId, text) {
    try {
        // Find player's game
        const room = games.values().find(room => 
            room.id.startsWith('tictactoe') && 
            [room.game.playerX, room.game.playerO].includes(senderId) && 
            room.state === 'PLAYING'
        );

        const isSurrender = /^(surrender|give up)$/i.test(text);

        if (!room && isSurrender) {
            const waiting = games.values().find((r) => r.state === 'WAITING' && r.game.playerX === senderId);
            if (!waiting) return;
            games.delete(waiting.id);
            await sock.sendMessage(chatId, { text: 'Partie annulée : tu n\'attends plus d\'adversaire.' });
        }
        if (!room) return;
        
        if (!isSurrender && !/^[1-9]$/.test(text)) return;

        // Allow surrender at any time, not just during player's turn
        if (senderId !== room.game.currentTurn && !isSurrender) {
            await sock.sendMessage(chatId, { 
                text: '❌ Not your turn!' 
            });
            return;
        }

        let ok = isSurrender ? true : room.game.turn(
            senderId === room.game.playerO,
            parseInt(text) - 1
        );

        if (!ok) {
            await sock.sendMessage(chatId, { 
                text: '❌ Invalid move! That position is already taken.' 
            });
            return;
        }

        if (!isSurrender) games.set(room.id, room);

        let winner = room.game.winner;
        let isTie = room.game.turns === 9;

        const arr = room.game.render().map(v => ({
            'X': '❎',
            'O': '⭕',
            '1': '1️⃣',
            '2': '2️⃣',
            '3': '3️⃣',
            '4': '4️⃣',
            '5': '5️⃣',
            '6': '6️⃣',
            '7': '7️⃣',
            '8': '8️⃣',
            '9': '9️⃣',
        }[v]));

        if (isSurrender) {
            // Set the winner to the opponent of the surrendering player
            winner = senderId === room.game.playerX ? room.game.playerO : room.game.playerX;
            
            // Send a surrender message
            await sock.sendMessage(chatId, { 
                text: `🏳️ @${senderId.split('@')[0]} has surrendered! @${winner.split('@')[0]} wins the game!`,
                mentions: [senderId, winner]
            });
            
            // Delete the game immediately after surrender
            games.delete(room.id);
            return;
        }

        let gameStatus;
        if (winner) {
            gameStatus = `🎉 @${winner.split('@')[0]} wins the game!`;
        } else if (isTie) {
            gameStatus = `🤝 Game ended in a draw!`;
        } else {
            gameStatus = `🎲 Turn: @${room.game.currentTurn.split('@')[0]} (${senderId === room.game.playerX ? '❎' : '⭕'})`;
        }

        const str = `
🎮 *TicTacToe Game*

${gameStatus}

${arr.slice(0, 3).join('')}
${arr.slice(3, 6).join('')}
${arr.slice(6).join('')}

▢ Player ❎: @${room.game.playerX.split('@')[0]}
▢ Player ⭕: @${room.game.playerO.split('@')[0]}

${!winner && !isTie ? '• Type a number (1-9) to make your move\n• Type *surrender* to give up' : ''}
`;

        const mentions = [
            room.game.playerX, 
            room.game.playerO,
            ...(winner ? [winner] : [room.game.currentTurn])
        ];

        await sock.sendMessage(room.x, { 
            text: str,
            mentions: mentions
        });

        if (room.x !== room.o) {
            await sock.sendMessage(room.o, { 
                text: str,
                mentions: mentions
            });
        }

        if (winner || isTie) {
            games.delete(room.id);
        }

    } catch (error) {
        console.error('Error in tictactoe move:', error);
    }
}

module.exports = {
    tictactoeCommand,
    handleTicTacToeMove
};

module.exports.commands = [
    { name: 'ttt', aliases: ['tictactoe'], run: (c) => tictactoeCommand(c.sock, c.chatId, c.senderId, c.userMessage.split(' ').slice(1).join(' ')) },
    {
        name: 'move',
        run: async (c) => {
            const position = parseInt(c.userMessage.split(' ')[1], 10);
            if (isNaN(position)) {
                return c.sock.sendMessage(c.chatId, { text: 'Please provide a valid position number for Tic-Tac-Toe move.' }, { quoted: c.message });
            }
            await handleTicTacToeMove(c.sock, c.chatId, c.senderId, String(position));
        }
    },
    { name: 'surrender', noArgs: true, run: (c) => handleTicTacToeMove(c.sock, c.chatId, c.senderId, 'surrender') }
];

// Description pour .menu (lib/menu.js)
module.exports.help = [
    {
        "section": "jeux",
        "names": [
            "ttt"
        ],
        "text": "Morpion à deux.",
        "example": ".ttt salon1",
        "options": [
            ".ttt : créer ou rejoindre une partie",
            ".ttt <salle> : une partie précise"
        ],
        "tip": "Pour jouer, envoie un chiffre de 1 à 9.",
        "part": "Jeux"
    },
    {
        "section": "jeux",
        "names": [
            "move"
        ],
        "text": "Joue une case au morpion.",
        "example": ".move 5",
        "part": "Jeux"
    },
    {
        "section": "jeux",
        "names": [
            "surrender"
        ],
        "text": "Abandonne la partie de morpion.",
        "example": ".surrender",
        "part": "Jeux"
    }
];
