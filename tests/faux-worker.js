// Chargé avant worker.js par tests/redemarrage.test.js (NODE_OPTIONS) : le vrai bot, avec un faux WhatsApp piloté par des fichiers.
//   $FAUX_DIR/journal     une ligne par événement : connexion ouverte ou fermée, message parti
//   $FAUX_DIR/ordres/     un fichier par message à faire recevoir au bot
const fs = require('fs');
const path = require('path');

if (/\/worker\.js$/.test(process.argv[1] || '')) {
    const dir = process.env.FAUX_DIR;
    const later = setTimeout; // le vrai, avant faux-whatsapp.js
    const { world } = require('./faux-whatsapp.js');
    const version = path.basename(path.dirname(process.argv[1]));
    const note = (what, number, more) => fs.appendFileSync(path.join(dir, 'journal'), `${JSON.stringify({ at: Date.now(), what, number, pid: process.pid, version, ...more })}\n`);
    const { push } = world.made;
    world.made.push = function (sock) {
        const number = sock.user.id.split(/[:@]/)[0];
        const { sendMessage, end } = sock;
        sock.sendMessage = async (to, content, options) => {
            // un envoi lent : il finit un peu après l'annonce de l'arrêt (30 s au plus)
            if (to.startsWith('LENT')) {
                for (let i = 0; i < 300 && !fs.readFileSync(path.join(dir, 'journal'), 'utf8').includes('🔄 Je redémarre.'); i++) await new Promise((resolve) => later(resolve, 100));
                await new Promise((resolve) => later(resolve, 400));
            }
            const sent = await sendMessage(to, content, options);
            note('sent', number, { to, text: content.text || content.caption || Object.keys(content)[0] });
            return sent;
        };
        sock.end = (...args) => { note('end', number); return end(...args); };
        later(() => { note('open', number); sock.ev.emit('connection.update', { connection: 'open' }); }, 30);
        return push.call(this, sock);
    };
    setInterval(() => {
        for (const name of fs.readdirSync(path.join(dir, 'ordres')).filter((one) => one.endsWith('.json')).sort()) {
            const file = path.join(dir, 'ordres', name);
            const { number, type = 'notify', chat, text, at, ...key } = JSON.parse(fs.readFileSync(file, 'utf8'));
            const sock = world.sockets.get(number);
            if (!sock) continue;
            fs.rmSync(file);
            note('received', number, { text });
            sock.ev.emit('messages.upsert', { type, messages: [{ key: { remoteJid: chat, fromMe: true, ...key }, message: { conversation: text }, messageTimestamp: Math.floor(at / 1000), pushName: 'Ami' }] });
        }
    }, 30).unref();
}
