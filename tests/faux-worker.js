// Chargé avant worker.js par tests/redemarrage.test.js (NODE_OPTIONS) : le vrai bot, avec un faux WhatsApp piloté par des fichiers.
//   $FAUX_DIR/journal     une ligne par événement : connexion ouverte ou fermée, message parti
//   $FAUX_DIR/ordres/     un fichier par message à faire recevoir au bot
//   $FAUX_DIR/reseau-<numéro>   « off » : sa connexion ne tient plus, « cut » : une coupure, « loggedOut » : délié, « on »
const fs = require('fs');
const path = require('path');

if (/\/worker\.js$/.test(process.argv[1] || '')) {
    const dir = process.env.FAUX_DIR;
    const later = setTimeout; // le vrai, avant faux-whatsapp.js
    const { world } = require('./faux-whatsapp.js');
    const version = path.basename(path.dirname(process.argv[1]));
    const note = (what, number, more) => fs.appendFileSync(path.join(dir, 'journal'), `${JSON.stringify({ at: Date.now(), what, number, pid: process.pid, version, ...more })}\n`);
    const wire = (number) => path.join(dir, `reseau-${number}`);
    const network = (number) => { try { return fs.readFileSync(wire(number), 'utf8'); } catch (_) { return 'on'; } };
    const drop = (sock, statusCode) => {
        sock.dropped = true;
        sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: Object.assign(new Error('coupure'), { output: { statusCode } }) } });
    };
    setInterval(() => {
        for (const [number, sock] of world.sockets) {
            const state = network(number);
            if (state === 'on' || !sock.opened || sock.dropped) continue;
            if (state === 'cut') fs.rmSync(wire(number));
            drop(sock, state === 'loggedOut' ? 401 : 428);
        }
    }, 30).unref();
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
        const connect = () => {
            if (network(number) === 'off') return later(connect, 50); // sans réponse, jusqu'au retour du réseau
            sock.opened = true;
            note('open', number);
            sock.ev.emit('connection.update', { connection: 'open' });
        };
        later(connect, 30);
        return push.call(this, sock);
    };
    setInterval(() => {
        for (const name of fs.readdirSync(path.join(dir, 'ordres')).filter((one) => one.endsWith('.json')).sort()) {
            const file = path.join(dir, 'ordres', name);
            const { number, type = 'notify', chat, text, at, status, ...key } = JSON.parse(fs.readFileSync(file, 'utf8'));
            const sock = world.sockets.get(number);
            if (!sock) continue;
            fs.rmSync(file);
            note('received', number, { text });
            sock.ev.emit('messages.upsert', { type, messages: [{ status, key: { remoteJid: chat, fromMe: true, ...key }, message: { conversation: text }, messageTimestamp: Math.floor(at / 1000), pushName: 'Ami' }] });
        }
    }, 30).unref();
}
