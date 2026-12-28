// L'annonce des nouveautés : phrases, vérification de NOUVEAUTES.md, aperçu et « envoie », un compte par minute chez lui-même,
// une seule fois même après un arrêt, compte déconnecté, compte nouveau, réglage, menu.
//
//   node tests/nouveautes.test.js            tout
//   node tests/nouveautes.test.js menu       les essais dont le nom contient ce mot
const fs = require('fs');
const path = require('path');
const { A, B, pn, SELF, AWA, GROUP } = require('./banc');
const { asks, onlyMe, run } = require('./lot2');
const { people } = require('./statuts');

const does = (action, more) => ({ action, ...more });
const show = does('news_show'), send = does('news_send'), on = does('news_set', { on: true }), off = does('news_set', { on: false });
const PHRASES = [
    ['nouveautés', show], ['montre-moi les nouveautés stp', show], ['c\'est quoi les nouveautés du bot ?', show], ['la dernière mise à jour', show], ['quoi de neuf dans le bot ?', show],
    ['coupe les nouveautés', off], ['je ne veux plus recevoir les nouveautés', off], ['ne m\'envoie plus les nouveautés', off], ['plus de nouveautés stp', off], ['active les nouveautés', on], ['je veux recevoir les nouveautés', on],
    ['annonce la mise à jour', send], ['annonce la maj', send], ['annonce les nouveautés à tout le monde', send], ['envoie l\'annonce de la mise à jour', send],
    // --- pièges
    ['joue Nouveautés', { action: 'play' }], ['annonce la mise à jour du règlement', null], ['annonce que la réunion est à 8h', null], ['cherche nouveautés', { action: 'archive_search' }],
    ['préviens-moi si quelqu\'un dit nouveautés', { action: 'radar_add' }], ['n\'annonce pas la mise à jour', null], ['redémarre avec la nouvelle version', null]
];

const pnB = pn(B);
// Le faux compte principal devient celui du propriétaire du bot
const owner = () => { require(path.join(process.cwd(), 'settings')).ownerNumber = A; };
const shared = () => path.join(process.env.ACCOUNTS_DIR, 'annonce.json');
const put = (more) => {
    fs.mkdirSync(process.env.ACCOUNTS_DIR, { recursive: true });
    fs.writeFileSync(shared(), JSON.stringify({ id: 9, title: 'Essai', text: '🆕 *Essai*\n\n🔥 Tes flammes.\n.bot mes flammes', at: Date.now(), numbers: [A, B], told: false, ...more }));
};
const news = (t, chat) => t.sent.filter(({ to, text }) => /^🆕 \*/.test(text || '') && /coupe les nouveautés_$/.test(text) && (!chat || to === chat));
// avance au début d'une minute qui revient à ce compte, à cette heure (GMT)
function turn(t, index, hour, total = 2) {
    const now = Date.now(), today = Math.floor(now / 86400000) * 86400000;
    let at = today + hour * 3600000;
    while (at <= now || Math.floor(at / 60000) % total !== index) at += at <= now && at + 3600000 <= now ? 86400000 : 60000;
    t.advance((at - now) / 60000 + 0.02);
    return t.wait(500);
}
// du matin au jour où tout recommence : la même horloge dans la vie suivante
const note = (t) => fs.writeFileSync(path.join(process.env.ACCOUNTS_DIR, 'heure.txt'), String(Date.now()));
const resume = (t) => t.advance((Number(fs.readFileSync(path.join(process.env.ACCOUNTS_DIR, 'heure.txt'), 'utf8')) - Date.now()) / 60000 + 0.1);

const ITEM = '- 🔥 Vois tes flammes.\n  .bot mes flammes <!-- flames_show -->\n';
const BROKEN = [
    [`## 3 | 01/01/2027 | Essai\n${ITEM}- 🎁 Un truc.\n  .bot blabla zorglub <!-- card_make -->`, /« \.bot blabla zorglub » n'est pas comprise/],
    [`## 3 | 01/01/2027 | Essai\n- 🎁 Un truc.\n  .bot fais ma carte <!-- recap_make -->`, /« \.bot fais ma carte » lance une autre fonction/],
    [`## 3 | 01/01/2027 | Essai\n- 🎁 Un truc.\n  .bot redémarre <!-- .restart -->`, /« \.bot redémarre » est réservée/],
    [`## 3 | 01/01/2027 | Essai\n- 🎁 Un truc.\n  .bot republie ce statut <!-- repost -->`, /ne suffit pas/],
    [`## 3 | 01/01/2027 | Essai\n${ITEM.repeat(4)}`, /contient 4 nouveautés, 3 au plus/],
    [`## 3 | 01/01/2027 | Essai\n- 🎁 Un bug est corrigé.\n  .bot mes flammes <!-- flames_show -->`, /« bug » n'a pas sa place/],
    [`## 3 | 01/01/2027 | Essai\n- 🎁 Un truc.`, /manque une phrase \.bot/],
    [`## 3 | 01/01/2027 | Essai\n- Un truc sans image.\n  .bot mes flammes <!-- flames_show -->`, /manque un emoji/],
    [`## 3 | 01/01/2027 | Essai`, /aucune nouveauté/],
    [`## trois | Essai\n${ITEM}\n## 2 | 01/01/2027 | Avant\n${ITEM}`, /ne sais pas lire cette ligne/]
];

const TESTS = [
    {
        name: 'NOUVEAUTES.md : chaque phrase est comprise et lance la bonne fonction ; une erreur est nommée',
        lives: [async () => {
            const { latest, problems, render } = require('../lib/nouveautes');
            const news = latest();
            const wrong = problems(news);
            if (wrong.length) return wrong.join(' / ');
            if (/<!--|undefined/.test(render(news)) || render(news).length > 700) return render(news);
            for (const [text, wanted] of BROKEN) if (!problems(latest(text)).some((one) => wanted.test(one))) return `${wanted} : ${JSON.stringify(problems(latest(text)))}`;
            return latest(`## 2 | 01/01/2027 | Avant\n${ITEM}\n## 10 | 02/01/2027 | Après\n${ITEM}`).title === 'Après' || 'pas la plus récente';
        }]
    },
    {
        name: 'les phrases de l\'annonce, essayées pour de vrai : chacune répond', before: [owner],
        lives: [async (t) => {
            await people(t);
            const { latest } = require('../lib/nouveautes');
            for (const { phrase } of latest().items) {
                const from = t.sent.length;
                await t.mine(`.bot ${phrase}`);
                if (!await t.until(() => t.sent.length > from, 15000)) return `« ${phrase} » : aucune réponse`;
                await t.wait(400);
                const bad = t.sent.slice(from).find(({ to, text }) => to !== SELF || /^❌|Je ne sais pas|Bientôt|Tu voulais dire/.test(text || ''));
                if (bad) return `« ${phrase} » : ${bad.to} ${bad.text}`;
            }
            return true;
        }]
    },
    {
        name: 'aperçu, « envoie », un compte par minute chez lui-même, le résultat ; rien de plus après un redémarrage', both: true, before: [owner, owner],
        lives: [async (t, u) => {
            await people(t);
            await turn(t, 0, 6);
            const no = await asks(u, '.bot annonce la mise à jour', undefined, pnB);
            if (!/^Je ne sais pas encore faire ça/.test(no)) return `pas l'owner : ${no}`;
            const seen = await asks(t, '.bot annonce la mise à jour', GROUP);
            if (!/^👀 \*Aperçu de l'annonce\*\n\n🆕 \*.+Pour \*2 comptes\*.+Réponds \*envoie\* ou \*non\*/s.test(seen)) return seen;
            if (!/^Rien n'est parti/.test(await asks(t, 'oui'))) return 'oui a suffi';
            if (!/^D'accord, je ne fais rien/.test(await asks(t, 'non'))) return 'non ignoré';
            await t.mine('envoie'); await t.wait(300);
            if (fs.existsSync(shared())) return 'envoyé après « non »';
            await asks(t, '.bot annonce la mise à jour');
            const go = await asks(t, 'envoie');
            if (!/^✅ L'envoi commencera à 9 h \(GMT\) : 2 comptes, un par minute/.test(go)) return go;
            await turn(t, 0, 8); await turn(t, 1, 8);
            if (news(t).length + news(u).length) return 'parti avant 9 h';
            await turn(t, 0, 9);
            if (news(t, SELF).length !== 1 || news(u).length) return `au tour du premier : ${news(t).length} et ${news(u).length}`;
            await turn(t, 1, 9);
            if (news(t).length !== 1 || news(u, pnB).length !== 1 || news(u).length !== 1) return `au tour du second : ${news(t).length} et ${news(u).length}`;
            if (!await t.until(() => t.said(SELF, /^Annonce envoyée à 2 comptes sur 2\.$/), 3000)) return `pas de résultat : ${t.sent.at(-1).text}`;
            if (u.said(pnB, /Annonce envoyée/)) return 'résultat dit à un autre';
            // l'annonce elle-même, si WhatsApp nous la rendait : aucune phrase n'est exécutée
            const before = t.sent.length;
            await t.mine(news(t)[0].text); await t.mine(seen); await t.wait(400);
            if (t.sent.length !== before) return `annonce exécutée : ${t.sent.at(-1).text}`;
            const again = await asks(t, '.bot annonce la mise à jour');
            if (!/est déjà partie, elle ne repart pas\.\nAnnonce envoyée à 2 comptes sur 2\.$/.test(again)) return again;
            note(t);
            return onlyMe(t) === true && onlyMe(u, pnB);
        }, async (t, u) => {
            resume(t);
            for (const index of [0, 1, 0, 1]) await turn(t, index, 11);
            return !news(t).length && !news(u).length && !t.said(SELF, /Annonce envoyée/) || 'envoyée ou dite deux fois';
        }]
    },
    {
        name: 'compte déconnecté : compté, puis seulement la dernière annonce à son retour', both: true, keepStart: true,
        before: [owner, () => { owner(); put({ numbers: [A, B] }); }],
        lives: [async (t, u) => {
            await turn(t, 0, 6);
            t.account.saveInfo(B, { disabled: 'loggedOut' });
            const seen = await asks(t, '.bot annonce la mise à jour');
            if (!/Pour \*2 comptes\*.+Dont 1 compte déconnecté, qui la recevra à son retour/s.test(seen)) return seen;
            await asks(t, 'envoie');
            await turn(t, 0, 10);
            const said = await t.until(() => t.said(SELF, /^Annonce envoyée à 1 compte sur 2\.\n1 compte n'est pas connecté : il la recevra à son retour\.$/), 3000);
            t.account.saveInfo(B, { disabled: null });
            note(t);
            return said && !news(u).length || `${t.sent.at(-1).text} ; ${news(u).length}`;
        }, async (t, u) => {
            resume(t);
            await turn(t, 1, 11); await turn(t, 0, 11); await turn(t, 1, 11);
            const [one] = news(u, pnB);
            return news(u).length === 1 && /^🆕 \*Essai\*/.test(one.text) || JSON.stringify(news(u));
        }]
    },
    {
        name: 'compte arrivé après l\'annonce : ni message, ni menu ; « nouveautés » marche', both: true, before: [() => put({ numbers: [A] })],
        lives: [async (t, u) => {
            await turn(t, 0, 10); await turn(t, 1, 10);
            if (news(t).length !== 1 || news(u).length) return `${news(t).length} et ${news(u).length}`;
            await u.ask('.menu', pnB);
            if (!u.sent.at(-1).list || /🆕/.test(JSON.stringify(u.sent.at(-1)))) return 'dans son menu';
            const text = await asks(u, '.bot nouveautés', AWA, pnB);
            return /^🆕 \*Essai\*/.test(text) || text;
        }]
    },
    {
        name: 'réglage : coupé, rien n\'arrive, et seulement ça ; réactivé, il reçoit', both: true, before: [owner],
        lives: [async (t, u) => {
            await turn(t, 0, 6);
            const cut = await asks(u, '.bot coupe les nouveautés', undefined, pnB);
            if (!/^✅ Tu ne recevras plus les nouveautés/.test(cut)) return cut;
            const seen = await asks(t, '.bot annonce la mise à jour');
            if (!/Pour \*1 compte\*.+Sans compter 1 compte qui a coupé les nouveautés/s.test(seen)) return seen;
            put();
            await turn(t, 1, 10);
            if (news(u).length) return 'reçue malgré le réglage';
            if (!/^🆕 \*Essai\*/.test(await asks(u, '.bot nouveautés', undefined, pnB))) return '« nouveautés » coupé aussi';
            await turn(t, 0, 11);
            const back = await asks(u, '.bot active les nouveautés', undefined, pnB);
            await turn(t, 1, 11);
            return /^✅ Tu recevras/.test(back) && news(u).length === 1 || `${back} ; ${news(u).length}`;
        }]
    },
    {
        name: 'menu : « 🆕 Nouveautés » en premier pendant 7 jours, le clic répond chez moi', before: [() => put({ numbers: [A] })],
        lives: [async (t) => {
            await t.ask('.menu', AWA);
            const { list, to } = t.sent.at(-1);
            const [first] = list?.sections || [];
            if (to !== SELF || first?.rows[0].title !== '🆕 Nouveautés' || first.rows[0].description !== 'Essai') return JSON.stringify(t.sent.at(-1)).slice(0, 400);
            await t.ask('.menu texte');
            if (!/^🆕 \*Nouveautés\* : Essai\n/.test(t.sent.at(-1).text)) return t.sent.at(-1).text.slice(0, 200);
            const from = t.sent.length;
            await t.mine({ listResponseMessage: { title: 'x', listType: 1, singleSelectReply: { selectedRowId: first.rows[0].id } } }, AWA);
            if (!await t.until(() => t.sent.length > from, 3000) || t.sent.at(-1).to !== SELF || !/^🆕 \*Essai\*/.test(t.sent.at(-1).text)) return `clic : ${JSON.stringify(t.sent.slice(from)).slice(0, 300)}`;
            const shown = await asks(t, '.menu nouveautés', AWA);
            if (!/^🆕 \*Essai\*/.test(shown)) return shown;
            t.advance(8 * 24 * 60);
            await t.ask('.menu');
            return !/🆕/.test(JSON.stringify(t.sent.at(-1).list)) || 'encore là après 8 jours';
        }]
    },
    {
        name: 'envoi coupé net au milieu : jamais refait, et dit au propriétaire', before: [() => {
            owner(); put({ numbers: [A] });
            fs.mkdirSync(path.join(process.env.ACCOUNTS_DIR, A, 'data'), { recursive: true });
            fs.writeFileSync(path.join(process.env.ACCOUNTS_DIR, A, 'data', 'nouveautes.json'), JSON.stringify({ trying: 9, tried: Date.now() }));
        }],
        lives: [async (t) => {
            await turn(t, 0, 10, 1);
            t.advance(30); await t.wait(500);
            return !news(t).length && t.said(SELF, /^Annonce envoyée à 0 compte sur 1\.\n1 compte : envoi coupé au milieu/) || JSON.stringify(t.sent.slice(-2));
        }]
    },
    {
        name: 'WhatsApp refuse l\'envoi : réessayé au tour suivant, une seule annonce', before: [() => put({ numbers: [A] })],
        lives: [async (t) => {
            const socket = t.fakeSocket(), real = socket.sendMessage;
            let refused = 0;
            socket.sendMessage = async (...args) => { if (/^🆕/.test(args[1]?.text || '') && !refused++) throw new Error('refus'); return real.apply(socket, args); };
            await turn(t, 0, 10, 1);
            await turn(t, 0, 11, 1); await turn(t, 0, 12, 1);
            return refused >= 1 && news(t).length === 1 || `${refused} refus, ${news(t).length} envois`;
        }]
    }
];

// Chaque vie commence à 3 h (GMT) : en pleine journée, l'annonce partirait dès l'ouverture, avant que l'essai ne regarde
function night() {
    const now = Date.now(), day = 86400000, at = Math.floor(now / day) * day + 3 * 3600000;
    const shift = (at > now ? at : at + day) - now, real = Date.now;
    Date.now = () => real() + shift;
}
for (const test of TESTS) {
    const { before = [] } = test;
    test.before = test.lives.map((_, step) => () => { night(); before[step]?.(); });
}

run(__filename, TESTS, PHRASES);
