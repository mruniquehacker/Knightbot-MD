// Chargement à blanc : tout le code et toutes les commandes, sans compte, sans Internet et sans rien lancer.
// Appelé par lib/gardien/verification.js avant chaque redémarrage. Écrit « A-BLANC null », ou le problème en une ligne.
const fs = require('fs');
const net = require('net');
const childProcess = require('child_process');
const { inOneLine } = require('./gardien/raison');

net.Socket.prototype.connect = function () {
    process.nextTick(() => this.destroy(new Error('pas d\'Internet pendant la vérification')));
    return this;
};
for (const name of ['spawn', 'exec', 'execFile', 'fork']) {
    childProcess[name] = () => { throw new Error('aucun programme pendant la vérification'); };
}
for (const kind of ['log', 'info', 'warn', 'error']) console[kind] = () => { };

function end(problem) {
    fs.writeSync(1, `A-BLANC ${JSON.stringify(problem)}\n`);
    process.exit(0);
}

try {
    require('../settings');
    const { errors } = require('./commandLoader').loadCommands();
    if (errors.length) end(errors[0].split('\n')[0]);
    require('./connection'); // et main.js : tout ce que lance worker.js
    require('./langageProche').understand('tu es là ?'); // les phrases « .bot »
    require('./gardien/copies');
    require('./gardien/verification');
    end(null);
} catch (error) {
    end(inOneLine(error.stack) || String(error));
}
