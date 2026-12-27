// Le dialogue des phrases souples, sur le faux WhatsApp : « Tu voulais dire : 1… 2… 3… ? », la réponse, ce qui est retenu.
//
//   node tests/dialogue.test.js [mot du nom d'un test...]
const fs = require('fs');
const { A, B, SELF, GROUP, STATUS, GODWIN, AWA, image, statusOf, live, bench } = require('./banc');

// Des phrases que lib/langage.js ne comprend pas
const VAGUE = 'le bot est vivant ou il est mort';          // tu es là
const CAREFUL = 'Awa son dernier statut mets ça chez moi'; // republie le dernier statut de Awa
const PRIVATE = 'les infos perso que tu conserves sur ma vie'; // qu'est-ce que tu gardes sur moi
const PROPOSAL = /^Tu voulais dire :\n1\. /;

const lastText = (t, chat = SELF, from = 0) => t.sent.slice(from).filter((s) => s.to === chat && s.text).at(-1)?.text || '';
async function asks(t, text, chat = SELF, where = chat) {
    const from = t.sent.length;
    await t.mine(text, chat);
    await t.until(() => t.sent.slice(from).some((s) => s.to === where && s.text));
    await t.wait(150);
    return lastText(t, where, from);
}
const numberOf = (list, pattern) => Number(list.split('\n').find((line) => /^\d\. /.test(line) && pattern.test(line))?.[0]);
const raw = (t, name) => { try { return fs.readFileSync(t.file(name), 'utf8'); } catch { return '[]'; } };
// ce que les autres peuvent voir
const visible = (t) => t.calls.filter(([name, to]) => (name === 'relayMessage' && to === STATUS) || /^group/.test(name) && !/Metadata|FetchAll/.test(name)).length + t.sent.filter((s) => s.delete || s.to === STATUS).length;
const godwinStatus = (t, id = 'S1') => t.receive(image(id, { caption: `statut ${id}` }), { ...statusOf(AWA), id });

const TESTS = [
    {
        name: 'publier : proposé, rien avant ma réponse, puis fait',
        lives: [async (t) => {
            await t.knows();
            await godwinStatus(t);
            const list = await asks(t, `.bot ${CAREFUL}`);
            if (!PROPOSAL.test(list)) return `pas de proposition : ${list}`;
            const n = numberOf(list, /republie le dernier statut de Awa/);
            if (!n) return list;
            await t.wait(300);
            if (visible(t)) return 'publié avant ma réponse';
            await t.mine(String(n));
            return await t.publishes('statut S1') || lastText(t);
        }]
    },
    {
        name: 'publier : même déjà choisi, je redemande, ce choix en premier',
        lives: [async (t) => {
            await t.knows();
            await godwinStatus(t);
            const list = await asks(t, `.bot ${CAREFUL}`);
            await t.mine(String(numberOf(list, /republie le dernier statut de Awa/)));
            return await t.publishes('statut S1') || lastText(t);
        }, async (t) => {
            await t.knows();
            const list = await asks(t, `.bot ${CAREFUL}`);
            await t.wait(300);
            if (visible(t)) return 'publié sans redemander';
            return /^Tu voulais dire :\n1\. republie le dernier statut de Awa/.test(list) || list;
        }]
    },
    {
        name: 'non : rien n\'est fait',
        lives: [async (t) => {
            await t.knows();
            await godwinStatus(t);
            await asks(t, `.bot ${CAREFUL}`);
            const answer = await asks(t, 'non');
            await t.mine('1');
            await t.wait(300);
            return !visible(t) && /je ne fais rien/.test(answer) || answer;
        }]
    },
    {
        name: 'numéro hors liste : dit, puis le bon numéro marche',
        lives: [async (t) => {
            await t.knows();
            await godwinStatus(t);
            const list = await asks(t, `.bot ${CAREFUL}`);
            const wrong = await asks(t, '9');
            if (!/pas dans la liste/.test(wrong)) return wrong;
            await t.mine(`.bot ${numberOf(list, /republie le dernier statut de Awa/)}`); // « .bot 1 » marche aussi
            return await t.publishes('statut S1') || lastText(t);
        }]
    },
    {
        name: 'le choix est retenu après un redémarrage, pour ce compte seulement',
        both: true,
        lives: [async (t) => {
            await t.knows();
            const list = await asks(t, `.bot ${PRIVATE}`);
            if (!PROPOSAL.test(list)) return `pas de proposition : ${list}`;
            const answer = await asks(t, String(numberOf(list, /qu'est-ce que tu gardes sur moi/)));
            return /garde/i.test(answer) && !PROPOSAL.test(answer) || answer;
        }, async (t, u) => {
            const answer = await asks(t, `.bot ${PRIVATE.toUpperCase()}, stp !`);
            if (PROPOSAL.test(answer) || !/garde/i.test(answer)) return `redemandé : ${answer}`;
            const other = await asks(u, `.bot ${PRIVATE}`, `${B}@s.whatsapp.net`);
            return PROPOSAL.test(other) && raw(u, 'phrases-apprises.json') === '[]' || `autre compte : ${other}`;
        }]
    },
    {
        name: 'phrase claire : lancée directement',
        lives: [async (t) => {
            const answer = await asks(t, `.bot ${VAGUE}`);
            return !!answer && !PROPOSAL.test(answer) && !/pas compris/.test(answer) || answer;
        }]
    },
    {
        name: 'phrases ratées : sans nom ni numéro, dans ma discussion seulement, 30 jours, retirées si je choisis',
        later: 60 * 24 * 31,
        lives: [async (t) => {
            await t.knows();
            const no = await asks(t, '.bot zblorg Godwin frumax 22891234567');
            if (no !== 'Je ne sais pas encore faire ça. Écris .menu pour voir la liste.') return no;
            const list = await asks(t, `.bot ${CAREFUL}`);
            const file = raw(t, 'phrases-ratees.json');
            if (/Godwin|Awa|91234567/i.test(file)) return `noms gardés : ${file}`;
            const from = t.sent.length;
            const shown = await asks(t, '.bot phrases ratées', GODWIN, SELF);
            if (t.sent.slice(from).some((s) => s.to === GODWIN)) return 'montré chez Godwin';
            if (!/zblorg \[nom\] frumax \[numéro\]/.test(shown) || !/J'ai proposé/.test(shown)) return shown;
            const again = await asks(t, `.bot ${CAREFUL}`);
            await asks(t, String(numberOf(again, /envoie-moi|republie/)));
            const after = await asks(t, '.bot phrases ratées');
            return !/J'ai proposé/.test(after) && !!list || after;
        }, async (t) => {
            const shown = await asks(t, '.bot phrases ratées');
            return /^Aucune phrase ratée/.test(shown) || shown;
        }]
    },
    {
        name: '« lance les oscars » : bientôt disponible ; phrase sans rapport : une seule ligne ; « 1 » ne publie rien',
        lives: [async (t) => {
            await t.knows();
            for (const [text, wanted] of [['lance les oscars', 'Bientôt disponible 🔥'], ['sauf mes parents', 'Je ne sais pas encore faire ça. Écris .menu pour voir la liste.']]) {
                const said = await asks(t, `.bot ${text}`);
                if (said !== wanted) return `${text} : ${said}`;
                await t.mine('1');
                await t.wait(200);
            }
            return !visible(t) || 'quelque chose est parti';
        }]
    },
    {
        name: 'phrases ratées : un autre ne les voit pas',
        lives: [async (t) => {
            await asks(t, '.bot zblorg frumax');
            const from = t.sent.length;
            await t.receive({ conversation: '.bot phrases ratées' }, { chat: GODWIN });
            await t.receive({ conversation: '.bot phrases ratées' }, { chat: GROUP, participant: GODWIN });
            await t.wait(400);
            return !t.sent.slice(from).some((s) => /zblorg|ratées/.test(s.text || '')) || lastText(t, GODWIN, from);
        }]
    },
    {
        name: 'oublie mes choix, efface toutes mes données',
        lives: [async (t) => {
            await t.knows();
            fs.writeFileSync(t.file('phrases-apprises.json'), JSON.stringify([{ key: 'truc', sentence: 'tu es là', careful: false, at: Date.now() }]));
            const forgot = await asks(t, '.bot oublie mes choix');
            if (!/oublié tes choix/.test(forgot) || raw(t, 'phrases-apprises.json').includes('truc')) return forgot;
            await asks(t, '.bot zblorg frumax');
            await asks(t, '.bot efface toutes mes données');
            await asks(t, 'oui');
            await t.wait(300);
            const left = ['phrases-apprises.json', 'phrases-apprises.json.bak', 'phrases-ratees.json', 'phrases-ratees.json.bak'].map((name) => raw(t, name)).join('');
            return !/zblorg|truc/.test(left) || left;
        }]
    },
    {
        name: 'dans la discussion d\'un autre, une proposition privée va chez moi',
        lives: [async (t) => {
            await t.knows();
            const from = t.sent.length;
            await t.mine(`.bot ${PRIVATE}`, GODWIN);
            await t.until(() => t.sent.length > from);
            await t.wait(300);
            const wrong = t.sent.slice(from).filter((s) => s.to === GODWIN && /Tu voulais dire|gardes/.test(s.text || ''));
            return !wrong.length && t.sent.slice(from).some((s) => s.to === SELF) || JSON.stringify(t.sent.slice(from).map((s) => [s.to, s.text]));
        }]
    },
    {
        name: 'exclure : proposé dans le groupe, personne exclu avant ma réponse',
        lives: [async (t) => {
            await t.knows();
            const list = await asks(t, '.bot Godwin nous fatigue trop mets le dehors', GROUP);
            await t.wait(300);
            if (!PROPOSAL.test(list) || visible(t)) return `${visible(t)} : ${list}`;
            const n = numberOf(list, /exclus Godwin/);
            const sure = await asks(t, String(n), GROUP); // .kick demande encore « oui », comme avant
            if (!/Exclure/.test(sure) || visible(t)) return sure;
            await t.mine('oui', GROUP);
            return await t.did('groupParticipantsUpdate', (_, people, action) => action === 'remove' && people.length === 1) || list;
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const test = TESTS[index];
    live({ step: `vie${step}`, later: step ? test.later : 0 }, async ({ open, result }) => {
        const t = await open(A, true);
        const u = test.both && await open(B, false);
        result.verdict = await test.lives[step](t, u);
        result.sent = t.sent.slice(-6).map((s) => `${s.to} ${s.text || s.caption || JSON.stringify(s.delete || {})}`.slice(0, 500));
    });
} else main();

async function main() {
    const words = process.argv.slice(2).map((word) => word.toLowerCase());
    const { slot, life } = bench(__filename);
    let passed = 0, failed = 0;
    await Promise.all(TESTS.map((test, index) => (words.length && !words.some((word) => test.name.toLowerCase().includes(word)) ? null : slot(async (accounts) => {
        for (let step = 0; step < test.lives.length; step++) {
            const { verdict, crash, sent, logs } = await life(accounts, { index, step });
            if (verdict === true) continue;
            failed++;
            console.log(`ÉCHEC  ${test.name}${typeof verdict === 'string' ? ` : ${verdict.slice(0, 500)}` : ''}`);
            if (process.env.DETAIL || crash) console.log(JSON.stringify({ vie: step + 1, crash, sent, logs }, null, 1));
            return;
        }
        passed++;
        console.log(`OK     ${test.name}`);
    }))));
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
