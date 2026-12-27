// La file des chansons et des vidéos, commune à tous les comptes et à tous les processus du bot. Aucune demande n'est refusée.
//   - 3 chansons à la fois, et 1 vidéo dans une file à part (une seule demande en tout quand YouTube bloque) ;
//   - chacun son tour : 10 demandes d'une personne ne bloquent pas les autres.
//
//   inLine(voie, personne, tâche, { places, ready })   voie : 'son' ou 'video'. places(voie) : combien à la fois, 0 : attendre l'autre voie
//     ready() : la réponse est arrivée autrement (quelqu'un d'autre a demandé la même chose) : plus besoin d'attendre
//
// Un ticket = un fichier vide dans accounts/.file/ ; tout est dans son nom : voie.tour.heure.personne.processus-numéro.(attend|cours)
// Le tour : ma première demande a le tour en cours, la deuxième le suivant... Celui qui n'a rien demandé passe donc avant ma deuxième.
const fs = require('fs');
const path = require('path');
const account = require('./account');
const lock = require('./verrou');

const POLL_MS = 300;
const LOST_MS = 60 * 1000;  // un ticket que son processus ne touche plus : le bot a été tué
const BEAT_MS = 5000;

const dir = () => path.join(account.root(), '.file');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const touch = (name) => { try { fs.utimesSync(path.join(dir(), name), Date.now() / 1000, Date.now() / 1000); } catch (error) { if (error.code !== 'ENOENT') throw error; } };
const drop = (name) => fs.rmSync(path.join(dir(), name), { force: true });
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

let count = 0;
const mine = new Set(); // les tickets de ce processus

function tickets() {
    return fs.readdirSync(dir()).map((name) => {
        const [lane, turn, at, person, owner, state] = name.split('.');
        if (!state) return null;
        const ticket = { name, lane, turn: Number(turn), at: Number(at), person, owner, running: state === 'cours' };
        const pid = Number(owner.split('-')[0]);
        try {
            if (pid === process.pid ? mine.has(owner) : isAlive(pid) && Date.now() - fs.statSync(path.join(dir(), name)).mtimeMs < LOST_MS) return ticket;
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            return null; // vient d'être retiré
        }
        drop(name);
        return null;
    }).filter(Boolean);
}

const busy = (all, { person }) => all.filter((other) => other.running && other.person === person).length; // à tour égal, celui qui n'a rien en cours
const nameOf = ({ lane, turn, at, person, owner }, state) => [lane, String(turn).padStart(6, '0'), at, person, owner, state].join('.');

// Une seule personne à la fois touche à la file
async function alone(task) {
    let release;
    while (!(release = lock(path.join(dir(), 'verrou'), 10000))) await sleep(20);
    try {
        return task();
    } finally {
        release();
    }
}

async function inLine(lane, person, task, { places, ready = () => false }) {
    fs.mkdirSync(dir(), { recursive: true });
    const owner = `${process.pid}-${++count}`;
    mine.add(owner);
    let ticket;
    const beat = setInterval(() => { if (ticket) touch(nameOf(ticket, ticket.running ? 'cours' : 'attend')); }, BEAT_MS);
    beat.unref();
    try {
        await alone(() => {
            const all = tickets().filter((other) => other.lane === lane);
            const now = Math.min(...all.filter(({ running }) => !running).map(({ turn }) => turn), Math.max(0, ...all.map(({ turn }) => turn)));
            const last = Math.max(-1, ...all.filter((other) => other.person === person).map(({ turn }) => turn));
            const fresh = { lane, person, owner, at: Date.now(), turn: Math.max(now, last + 1), running: false };
            fs.writeFileSync(path.join(dir(), nameOf(fresh, 'attend')), '');
            touch(nameOf(fresh, 'attend'));
            ticket = fresh;
        });
        for (; ; await sleep(POLL_MS)) {
            if (ready()) break;
            const mayGo = await alone(() => {
                const all = tickets(), free = places(lane, all.filter(({ running }) => running));
                if (free <= 0) return false;
                const next = all.filter((other) => other.lane === lane && !other.running).sort((a, b) => a.turn - b.turn || busy(all, a) - busy(all, b) || a.at - b.at || (a.owner < b.owner ? -1 : 1)).slice(0, free);
                if (!next.some((other) => other.owner === owner)) return false;
                fs.renameSync(path.join(dir(), nameOf(ticket, 'attend')), path.join(dir(), nameOf(ticket, 'cours')));
                ticket.running = true;
                return true;
            });
            if (mayGo) break;
        }
        return await task();
    } finally {
        clearInterval(beat);
        mine.delete(owner);
        if (ticket) { drop(nameOf(ticket, 'attend')); drop(nameOf(ticket, 'cours')); }
    }
}

module.exports = { inLine };
