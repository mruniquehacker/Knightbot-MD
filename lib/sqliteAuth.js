// Session WhatsApp dans un fichier SQLite : le stockage de Baileys (useSqliteAuthState),
// branché sur le SQLite intégré à Node pour ne rien avoir à installer ni compiler.
const { DatabaseSync } = require('node:sqlite');
const { useSqliteAuthState } = require('@whiskeysockets/baileys');

// Baileys attend l'interface de better-sqlite3
function openDatabase(file) {
    const db = new DatabaseSync(file);
    db.exec('PRAGMA busy_timeout = 5000');
    return {
        pragma: (text) => db.exec(`PRAGMA ${text}`),
        exec: (sql) => db.exec(sql),
        prepare: (sql) => db.prepare(sql),
        close: () => db.close(),
        transaction(task) {
            const transaction = (...args) => {
                db.exec('BEGIN IMMEDIATE');
                try {
                    const result = task(...args);
                    db.exec('COMMIT');
                    return result;
                } catch (error) {
                    db.exec('ROLLBACK');
                    throw error;
                }
            };
            transaction.immediate = transaction;
            return transaction;
        }
    };
}

async function useSqliteAuth(file) {
    const database = openDatabase(file);
    try {
        return await useSqliteAuthState({ database });
    } catch (error) {
        database.close();
        throw error;
    }
}

module.exports = { useSqliteAuth };
