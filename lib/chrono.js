// Le temps de chaque étape d'une demande. Écrit dans le terminal, sans dire ce qui a été demandé.
const seconds = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

function chrono() {
    const from = performance.now(), steps = {};
    const add = (name, ms) => { steps[name] = (steps[name] || 0) + ms; };
    return {
        steps, add,
        time: async (name, task) => {
            const start = performance.now();
            try { return await task(); } finally { add(name, performance.now() - start); }
        },
        total: () => performance.now() - from,
        line: () => `${Object.entries(steps).map(([name, ms]) => `${name} ${seconds(ms)}`).join(', ')} ; total ${seconds(performance.now() - from)}`
    };
}
module.exports = chrono;
