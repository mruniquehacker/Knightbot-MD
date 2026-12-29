// .comptes, .pair et .unpair avec plusieurs personnes : noms, pseudos, numéros, rangs, « tout le monde ». Le processus principal est imité.
//   node tests/comptes.test.js [mots]
const { SELF, GROUP, AWA, pn, B } = require('./banc');
const { run, asks } = require('./lot2');

const N = { awa: AWA.split('@')[0], paul: '22890000003', zoe: '22891000004', kossi: '22891000005', kossi2: '22891000006', gone: '22891000007' };
const cut = (args, who) => ({ action: 'command', name: 'unpair', args, ...(who && { who }) });
const back = (args, who) => ({ action: 'command', name: 'pair', args, ...(who && { who }) });
const list = { action: 'command', name: 'comptes' };
const PHRASES = [
    ['déconnecte tout le monde', cut('tout le monde')], ['deconnecte tout le monde stp', cut('tout le monde')], ['déconnecte tous les comptes', cut('tous les comptes')],
    ['déconnecte tout le monde sauf Awa et Paul', cut('tout le monde sauf Awa et Paul', ['awa et paul'])], ['déconnecte Awa et Paul', cut('Awa et Paul', ['Awa et Paul'])],
    ['déconnecte Awa, Paul et 22890000000', cut('Awa, Paul et 22890000000')], ['déconnecte 22890000000 22891000000', cut('22890000000 22891000000')],
    ['coupe le numéro 22890000000 22891000000', cut('22890000000 22891000000')], ['coupe le numéro +228 90 00 00 00', cut('22890000000')],
    ['vire Paul du bot', cut('Paul')], ['coupe le bot de Paul', cut('Paul')], ['tu peux déconnecter Awa ?', cut('Awa')],
    ['reconnecte Awa et Paul', back('Awa et Paul')], ['reconnecte tout le monde', back('tout le monde')], ['relie le numéro 22890000000', back('22890000000')],
    ['montre les comptes', list], ['qui est connecté au bot', list], ['combien de personnes utilisent le bot', list],
    ['vire Paul', { name: 'kick' }], ['vire Paul du groupe', { name: 'kick' }], ['redonne le bot à Paul', null], ['qui se sert du bot', list], ['déconnecte-toi', null], ['déconnecte le wifi', null], ['coupe les flammes avec Awa', { action: 'flames_set' }]
];

// Les comptes, et un faux processus principal qui note ce qu'on lui demande
function setup(t, { fail } = {}) {
    const asked = [];
    const add = (number, sheet) => t.account.saveInfo(number, { linked: true, ...sheet });
    add(N.awa, {}); // dans mon carnet : Awa
    add(N.paul, { pseudo: 'Paul 🔥' });
    add(N.zoe, { pseudo: 'Zoé' });
    add(N.kossi, { pseudo: 'Kossi A' });
    add(N.kossi2, { pseudo: 'Kossi B', disabled: 'unpaired' });
    add(N.gone, { pseudo: 'Parti', disabled: 'loggedOut' });
    process.connected = true;
    process.send = ({ type, id, action, number }) => {
        if (type !== 'request') return true;
        const say = (event, more) => setTimeout(() => process.emit('message', { type: 'event', id, event, ...more }), 5);
        if (action === 'online') return say('online', { numbers: [N.awa, N.paul, N.zoe] });
        asked.push(`${action} ${number}`);
        if (number === fail) return say('failed', { reason: 'raison du test' });
        if (action === 'unpair') { t.account.saveInfo(number, { disabled: 'unpaired' }); return say('stopped'); }
        if (t.account.info(number)?.disabled === 'unpaired') { t.account.saveInfo(number, { disabled: null }); return say('open'); }
        if (t.account.info(number)?.linked && !t.account.info(number).disabled) return say('already');
        say('code', { code: `CODE-${number.slice(-4)}` });
        setTimeout(() => say('open', { coded: true }), 60);
    };
    return { asked, flush: () => asked.splice(0).sort().join(', ') };
}
const u = (...numbers) => numbers.map((n) => `unpair ${n}`).sort().join(', ');
const p = (...numbers) => numbers.map((n) => `pair ${n}`).sort().join(', ');

const TESTS = [
    {
        name: 'la liste ; couper par rang, nom, pseudo, numéros avec des espaces, sans indicatif',
        lives: [async (t) => {
            const main = setup(t);
            await t.knows();
            let said = await asks(t, '.unpair 1 3'); // aucune liste montrée : je la montre, je ne coupe rien
            if (main.flush() || !/Voici la liste/.test(said)) return `sans liste : ${said}`;
            said = await asks(t, '.comptes');
            if (!/3 connectés sur 6/.test(said) || !/1\. Awa \(\+22890000002\) : ✅/.test(said) || !/Kossi B .*⏸️/.test(said) || !/Parti .*🔌/.test(said) || !/Kossi A .*🔄/.test(said)) return said;
            said = await asks(t, '.unpair 1 3');
            if (main.flush() !== u(N.awa, N.zoe) || !/2 comptes coupés : Awa .*, Zoé /.test(said)) return `rangs : ${said}`;
            said = await asks(t, '.pair 1 3');
            if (main.flush() !== p(N.awa, N.zoe) || !/2 comptes reconnectés, sans code/.test(said)) return `retour : ${said}`;
            said = await asks(t, '.bot déconnecte Awa et paul');
            if (main.flush() !== u(N.awa, N.paul)) return `noms : ${said}`;
            said = await asks(t, '.unpair 228 91 00 00 04 +22891000005');
            if (main.flush() !== u(N.zoe, N.kossi)) return `espaces : ${said}`;
            said = await asks(t, '.pair Awa Zoé');
            if (main.flush() !== p(N.awa, N.zoe)) return `deux noms sans « et » : ${said}`;
            said = await asks(t, '.unpair 91 00 00 04');
            if (main.flush() !== u(N.zoe)) return `sans indicatif : ${said}`;
            said = await asks(t, '.unpair 1 99');
            return !main.flush() && /1 99/.test(said) || `rang inconnu : ${said}`;
        }]
    },
    {
        name: 'dans le doute, rien pour cette personne : deux Kossi, inconnu, pas relié, déjà coupé, moi',
        lives: [async (t) => {
            const main = setup(t);
            await t.knows();
            let said = await asks(t, '.unpair Kossi');
            if (main.flush() || !said.includes(`.unpair ${N.kossi} `) || !said.includes(`.unpair ${N.kossi2} `)) return `deux Kossi : ${said}`;
            said = await asks(t, '.unpair Awa, Zorglub');
            if (main.flush() !== u(N.awa) || !/Awa .* est coupé/.test(said) || !/« Zorglub » : aucun compte/.test(said)) return `un inconnu : ${said}`;
            said = await asks(t, '.unpair Godwin'); // mon contact, pas relié
            if (main.flush() || !/aucun compte relié/.test(said)) return `contact : ${said}`;
            said = await asks(t, '.unpair 22893000000');
            if (main.flush() || !/n'est pas relié/.test(said)) return `numéro : ${said}`;
            said = await asks(t, '.unpair Kossi B');
            if (main.flush() || !/Déjà arrêté/.test(said)) return `déjà coupé : ${said}`;
            said = await asks(t, `.unpair ${SELF.split('@')[0]}`);
            if (main.flush() || !/jamais/.test(said)) return `moi : ${said}`;
            said = await asks(t, '.unpair all sauf Zorglub');
            if (main.flush() || !/coupé personne/.test(said)) return `sauf un inconnu : ${said}`;
            const from = t.sent.length;
            await t.mine('oui');
            await t.wait(300);
            return !main.flush() && t.sent.length === from || 'un « oui » a coupé quelqu\'un';
        }]
    },
    {
        name: 'tout le monde : une question avec les noms, « oui » ne coupe que ceux-là, jamais moi ; puis tout revient',
        lives: [async (t) => {
            const main = setup(t);
            await t.knows();
            let said = await asks(t, '.bot déconnecte tout le monde sauf Awa');
            if (main.flush()) return 'coupé sans mon oui';
            if (!/Couper\* 3 comptes/.test(said) || !/Pas touché : Awa/.test(said) || /Kossi B|Parti/.test(said)) return said;
            said = await asks(t, 'non');
            if (main.flush()) return 'coupé après « non »';
            await asks(t, '.unpair all');
            t.account.saveInfo('22891000009', { linked: true, pseudo: 'Nouveau' }); // relié entre-temps : pas dans la question
            said = await asks(t, 'oui');
            if (main.flush() !== u(N.awa, N.paul, N.zoe, N.kossi) || !/4 comptes coupés/.test(said)) return `oui : ${said}`;
            said = await asks(t, '.pair all');
            if (main.flush() || !/5 comptes coupés \?/.test(said) || /Parti/.test(said)) return `retour, question : ${said}`;
            said = await asks(t, 'oui');
            return main.flush() === p(N.awa, N.paul, N.zoe, N.kossi, N.kossi2) && /5 comptes reconnectés, sans code/.test(said) || `retour : ${said}`;
        }]
    },
    {
        name: 'la question survit à un redémarrage ; écrite ailleurs, la réponse reste chez moi',
        lives: [async (t) => {
            const main = setup(t);
            await t.knows();
            const said = await asks(t, '.unpair all', AWA);
            return !main.flush() && /4 comptes/.test(said) || said;
        }, async (t) => {
            const main = setup(t);
            const said = await asks(t, 'oui');
            if (main.flush() !== u(N.awa, N.paul, N.zoe, N.kossi)) return `après redémarrage : ${said}`;
            const again = await asks(t, 'bot déconnecte Paul', GROUP);
            return /Déjà arrêté : Paul/.test(again) || again;
        }]
    },
    {
        name: 'plusieurs nouveaux numéros : un guide et un code chacun, chez moi ; une panne est dite avec sa raison',
        lives: [async (t) => {
            const main = setup(t, { fail: N.zoe });
            await t.knows();
            await t.mine('.pair 22893000001 22893000002 Awa', AWA);
            await t.until(() => t.sent.filter((s) => /est relié/.test(s.text)).length === 2);
            if (main.flush() !== p('22893000001', '22893000002', N.awa)) return 'demandes';
            if (t.sent.some((s) => s.to !== SELF)) return 'écrit chez quelqu\'un';
            const texts = t.sent.map((s) => s.text), at = texts.findIndex((text) => /Relier le \+22893000001/.test(text));
            if (at < 0 || texts[at + 1] !== 'CODE-0001' || !texts.includes('CODE-0002') || !/Déjà connecté : Awa/.test(texts[0])) return texts.join(' // ');
            const said = await asks(t, '.unpair Zoé Paul');
            return main.flush() === u(N.zoe, N.paul) && /Paul .*coupé/.test(said) && /Impossible de couper Zoé .* : raison du test/.test(said) || said;
        }]
    },
    {
        name: 'un autre utilisateur : refusé, et rien sans le point',
        both: true,
        lives: [async (t, other) => {
            const main = setup(t);
            const before = other.sent.length;
            await other.mine('bot déconnecte tout le monde', pn(B));
            await t.wait(400);
            if (other.sent.length !== before) return `réponse sans le point : ${other.sent.at(-1).text}`;
            await other.ask('.unpair all', pn(B));
            return !main.flush() && /Réservé/.test(other.sent.at(-1).text) || other.sent.at(-1).text;
        }]
    }
];

run(__filename, TESTS, PHRASES);
