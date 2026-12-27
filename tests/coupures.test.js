// lib/coupures.js seul : qui est signalé au propriétaire du bot, quand, et une seule fois. Rien ne se connecte.
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mawulabs-coupures-'));
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
process.env.COUPURE_MS = '400'; // au lieu de 10 minutes
const OWNER = require('../settings').ownerNumber;
const account = require('../lib/account');
const { watch } = require('../lib/coupures');
const A = '22890000011', B = '22890000012';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Une vie du superviseur. keeps : le processus garde la ligne et le dit.
function life(numbers, { keeps = true } = {}) {
    const lines = [];
    const outages = watch({
        numbers, tell: (key, text) => {
            if (!lines.some((line) => line.key === key)) lines.push({ key, text });
            if (keeps) setImmediate(() => outages.told(key));
        }
    });
    return { ...outages, lines };
}

const TESTS = {
    'Internet coupé pour tous, puis revenu : rien ; un compte qui ne revient pas : une ligne': async () => {
        const t = life([OWNER, A, B]);
        for (const n of [OWNER, A, B]) t.opened(n);
        for (const n of [OWNER, A, B]) t.closed(n);
        await wait(900);
        t.opened(OWNER);
        await wait(150);
        t.opened(A); // un peu plus tard que moi
        if (t.lines.length) return `au retour : ${t.lines[0].text}`;
        await wait(900);
        return t.lines.length === 1 && t.lines[0].text.includes(B) && !t.lines[0].text.includes(A) || JSON.stringify(t.lines);
    },
    'petite coupure, .unpair, code expiré : rien': async () => {
        const t = life([OWNER, A, B]);
        for (const n of [OWNER, A, B]) t.opened(n);
        t.closed(A);
        await wait(150);
        t.opened(A);
        t.gone(B, 'stopped');
        t.gone('22890000013', 'expired');
        await wait(800);
        return !t.lines.length || t.lines[0].text;
    },
    'délié pendant que je suis déconnecté, puis redémarrage : dit à mon retour, une seule fois': async () => {
        const first = life([OWNER, A]);
        first.opened(A);
        account.saveInfo(A, { disabled: 'loggedOut' });
        first.gone(A, 'loggedOut');
        if (first.lines.length) return 'dit sans moi';
        const second = life([OWNER], { keeps: false }); // la ligne se perd avec le processus
        second.opened(OWNER);
        const third = life([OWNER]);
        third.opened(OWNER);
        await wait(300);
        const fourth = life([OWNER]);
        fourth.opened(OWNER);
        await wait(300);
        if (second.lines[0]?.key !== third.lines[0]?.key) return 'deux clés pour la même ligne : elle arriverait deux fois';
        return third.lines.length === 1 && /a retiré le bot/.test(third.lines[0].text) && !fourth.lines.length || JSON.stringify([third.lines, fourth.lines]);
    },
    'fiche abîmée : dite une seule fois, même après plusieurs redémarrages': async () => {
        account.saveInfo(B, { disabled: 'damaged' });
        const said = [];
        for (let i = 0; i < 3; i++) {
            const t = life([OWNER, A]);
            t.opened(OWNER);
            t.opened(A);
            await wait(100);
            said.push(...t.lines);
        }
        return said.length === 1 && /fiche était abîmée/.test(said[0].text) || JSON.stringify(said);
    }
};

(async () => {
    let failed = 0;
    for (const [name, test] of Object.entries(TESTS)) {
        process.env.ACCOUNTS_DIR = path.join(root, String(Object.keys(TESTS).indexOf(name)));
        for (const number of [OWNER, A, B]) account.prepare(number, { main: number === OWNER });
        let verdict;
        try { verdict = await test(); } catch (error) { verdict = error.stack; }
        if (verdict !== true) failed++;
        console.log(verdict === true ? `OK     ${name}` : `ÉCHEC  ${name} : ${verdict}`);
    }
    process.exit(failed ? 1 : 0);
})();
