// Mes flammes (lot 4.5) : phrases, jours de suite, rappel de 20 h une seule fois et chez moi seulement, redémarrage, deux utilisateurs.
//
//   node tests/flammes.test.js            tout
//   node tests/flammes.test.js rappel     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const fs = require('fs');
const { B, pn, SELF, AWA, GODWIN } = require('./banc');
const { says, asks, onlyMe, run, drawn } = require('./lot2');
const { people, posts } = require('./statuts');

const show = (name) => ({ action: 'flames_show', target: name });
const set = (on, name) => ({ action: 'flames_set', on, target: name });
const PHRASES = [
    ['mes flammes', show()], ['montre-moi mes flames stp', show()], ['j\'ai combien de flammes', show()], ['mes flammes en cours ?', show()], ['ma flamme avec Awa', show('Awa')], ['combien de flammes avec tonton Kossi', show('tonton Kossi')],
    ['active les flammes', set(true)], ['active les flammes avec Awa', set(true, 'Awa')], ['préviens-moi quand une flamme va s\'éteindre', set(true)], ['préviens-moi si ma flamme avec Awa va s\'éteindre', set(true, 'Awa')],
    ['coupe les flammes', set(false)], ['coupe les flammes avec Awa', set(false, 'Awa')], ['ne me préviens plus pour les flammes', set(false)], ['désactive le rappel des flammes', set(false)],
    // --- pièges
    ['joue Flammes', { action: 'play' }], ['n\'active pas les flammes', null], ['préviens-moi si quelqu\'un dit flammes', { action: 'radar_add' }], ['génère une image de flammes', { action: 'command' }], ['cherche flammes', { action: 'archive_search' }]
];

const DAY = 24 * 60;
// avance jusqu'à cette heure (GMT) : aujourd'hui si elle n'est pas passée, sinon demain
const until = (t, hour) => { const now = new Date(Date.now()); t.advance((hour * 60 - now.getUTCHours() * 60 - now.getUTCMinutes() + DAY) % DAY + 0.05); };
const both = async (t, person) => { await says(t, 'salut', person); await t.mine('oui', person); };
const warned = (t, self = SELF) => t.sent.filter(({ to, text }) => to === self && /s'éteindre à minuit/.test(text || '')).map(({ text }) => text);
// « days » jours de suite avec Awa, à 10 h ; Godwin un jour de moins
async function burn(t, days) {
    for (let i = 0; i < days; i++) {
        until(t, 10);
        await both(t, AWA);
        if (i) await both(t, GODWIN);
        if (i < days - 1) t.advance(60);
    }
}

// « mes flammes » : ce qui est écrit sur l'image, puis sa légende ; ou la réponse, s'il n'y a pas d'image
async function flames(t, words, self = SELF) {
    const seen = drawn(), from = t.sent.length;
    await t.mine(words, self);
    await t.until(() => t.sent.length > from, 20000);
    await t.wait(200);
    const [one, ...more] = t.sent.slice(from);
    if (more.length || one.to !== self) return `${more.length + 1} messages, vers ${one.to}`;
    return seen.length ? `${seen[0].svg.includes('fill="#000000"') ? 'NOIR ' : ''}${seen[0].words.slice(seen[0].words.indexOf('Encore en vie') + 1, -1).join(' ')} ${one.caption}` : one.text;
}

const TESTS = [
    {
        name: 'jours de suite comptés, avec ce qui manque aujourd\'hui ; aucun rappel si je n\'ai rien activé',
        lives: [async (t) => {
            await people(t);
            const none = await asks(t, '.bot mes flammes');
            if (!/^Aucune flamme pour l'instant : il faut vous écrire tous les deux, 3 jours de suite\.\nDepuis le /.test(none)) return none;
            await burn(t, 4);
            const now = await flames(t, '.bot mes flammes');
            if (!/^A Awa c'est bon pour aujourd'hui 4 j G Godwin c'est bon pour aujourd'hui 3 j 🪞 [^]*Rappel du soir : coupé/.test(now)) return now;
            t.advance(60); until(t, 9);
            await says(t, 'bonjour', AWA);
            const next = await flames(t, '.bot mes flammes en noir');
            if (!/^NOIR A Awa il manque ton message 4 j G Godwin personne n'a encore écrit aujourd'hui 3 j 🪞/.test(next)) return next;
            const one = await flames(t, '.bot ma flamme avec Awa');
            if (!/^A Awa il manque ton message 4 j 🪞/.test(one)) return one;
            const hidden = await flames(t, '.bot mes flammes sans les noms');
            if (!/^1 Contact 1 .* 2 Contact 2 /.test(hidden) || /Awa|Godwin/.test(hidden)) return hidden;
            until(t, 20); t.advance(3);
            await t.wait(400);
            if (warned(t).length) return warned(t)[0];
            t.advance(2 * DAY);
            const lost = await asks(t, '.bot mes flammes');
            return /^Aucune flamme/.test(lost) && onlyMe(t) && !posts(t).length || lost;
        }]
    },
    {
        name: 'rappel de 20 h : une fois, chez moi, seulement ce qui va s\'éteindre ; pas deux fois après un redémarrage',
        lives: [async (t) => {
            await people(t);
            await burn(t, 4);
            const on = await asks(t, '.bot active les flammes', AWA);
            if (!/^✅ Vers 20 h \(GMT\), je te préviens ici si une flamme va s'éteindre\. Je n'écris rien à ta place\.$/.test(on)) return on;
            until(t, 20); t.advance(3);
            await t.wait(400);
            if (warned(t).length) return `rien ne devait s'éteindre : ${warned(t)[0]}`;
            t.advance(5 * 60); until(t, 10);
            await both(t, GODWIN);
            await t.mine('tu es là ?', AWA);
            until(t, 20); t.advance(3);
            await t.until(() => warned(t).length, 5000);
            await t.wait(300);
            fs.writeFileSync(t.file('heure-du-test.txt'), String(Date.now())); // la vie suivante reprend à la même heure
            const [text] = warned(t);
            return warned(t).length === 1 && /^🔥 \*Une flamme va s'éteindre à minuit \(GMT\)\*\n• Awa : 4 jours \(il manque sa réponse\)\n\n/.test(text) && onlyMe(t) || JSON.stringify(warned(t));
        }, async (t) => {
            await people(t);
            t.advance((Number(fs.readFileSync(t.file('heure-du-test.txt'), 'utf8')) - Date.now()) / 60000 + 3);
            const still = await flames(t, '.bot mes flammes');
            if (!/Awa il manque sa réponse 4 j/.test(still) || !/Rappel du soir : activé/.test(still)) return still;
            await t.wait(500);
            if (warned(t).length) return 'prévenu deux fois';
            const off = await asks(t, '.bot coupe les flammes');
            const after = await flames(t, '.bot mes flammes');
            return /^✅ Plus de rappel pour les flammes/.test(off) && /Rappel du soir : coupé/.test(after) || `${off} // ${after}`;
        }]
    },
    {
        name: 'une seule personne : activée, puis coupée', later: 0,
        lives: [async (t) => {
            await people(t);
            const soon = await asks(t, '.bot active les flammes avec Awa');
            if (!/si la flamme avec Awa va s'éteindre.* Elle s'allume à 3 jours de suite ; vous en êtes à 0\.$/.test(soon)) return soon;
            await burn(t, 4);
            t.advance(14 * 60); until(t, 20); t.advance(3); // le lendemain soir : personne n'a écrit
            await t.until(() => warned(t).length, 5000);
            await t.wait(300);
            const texts = warned(t);
            if (texts.length !== 1 || !/• Awa : 4 jours/.test(texts[0]) || /Godwin/.test(texts[0])) return JSON.stringify(texts);
            const off = await asks(t, '.bot coupe les flammes avec Awa');
            return /^✅ Plus de rappel pour la flamme avec Awa/.test(off) || off;
        }]
    },
    {
        name: 'deux utilisateurs : chacun ses flammes et son rappel', both: true,
        lives: [async (t, u) => {
            await people(t);
            await asks(u, '.bot active les flammes', undefined, pn(B));
            await burn(t, 4);
            const other = await asks(u, '.bot mes flammes', undefined, pn(B));
            const mine = await flames(t, '.bot mes flammes');
            return /^Aucune flamme/.test(other) && /Awa .* 4 j/.test(mine) && /Rappel du soir : coupé/.test(mine) || `${other} // ${mine}`;
        }]
    }
];

run(__filename, TESTS, PHRASES);
