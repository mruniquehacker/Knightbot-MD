// L'horloge : ce qui doit partir à une heure donnée (rappels, rapport du matin).
//   every(tâche)   tâche() est appelée toutes les 30 secondes, dans chaque compte connecté, et à chaque connexion.
// Rien n'est programmé en mémoire : la tâche regarde l'heure et ce qui est écrit sur disque, un redémarrage ne perd rien.
const account = require('./account');
const live = require('./live');
const envois = require('./envois');
const encours = require('./encours');

const TICK_MS = Number(process.env.HORLOGE_MS) || 30 * 1000;
const tasks = [];

// Dans le compte en cours. Une panne de l'une n'arrête pas les autres.
function tick() {
    if (!live.socket()) return; // pas connecté : à la prochaine connexion
    for (const task of tasks) {
        encours.during(Promise.resolve().then(task).catch((error) => console.error(`[${account.current().number}] Horloge :`, error.message)));
    }
    envois.flush();
}

setInterval(() => account.forEach(tick), TICK_MS).unref();

module.exports = { every: (task) => tasks.push(task), tick };
