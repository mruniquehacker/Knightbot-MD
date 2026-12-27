// Le verrou accounts/.lock : le numéro du processus qui tient les sessions WhatsApp.
// Après une panne, ce numéro peut avoir été redonné à un tout autre programme : il ne compte que si c'est bien le bot.
const fs = require('fs');

function isBot(pid) {
    try {
        process.kill(pid, 0);
    } catch (error) {
        if (error.code !== 'EPERM') return false; // ce processus n'existe plus
    }
    try {
        return /(?:^|[\/\0])index\.js(?:\0|$)/.test(fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'));
    } catch (_) {
        return true; // pas de /proc sur ce système : dans le doute, il compte
    }
}

// Le processus du bot qui tourne déjà, ou null
function holder(file) {
    try {
        const pid = Number(fs.readFileSync(file, 'utf8'));
        return pid && pid !== process.pid && isBot(pid) ? pid : null;
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

module.exports = { holder };
