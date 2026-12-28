// « .bot envoie mon dernier statut à Josias » : MES statuts, envoyés à quelqu'un.
//   node tests/monstatut.test.js [mot du nom d'un test...]
// D'abord les phrases (seulement ce que le bot comprend), puis la vie du bot sur le faux WhatsApp.
const { A, B, pn, SELF, STATUS, GODWIN, AWA, PAUL, LIDS, image, statusOf, live, bench } = require('./banc');

// --- Les phrases --------------------------------------------------------------
// envoie : MES statuts. reçois : ceux d'un autre, dans ma discussion, comme avant. R : en réponse à un message.
const GOOD = [
    ['envoie mon dernier statut à Josias', 'envoie dernier → Josias'],
    ['Envoi mon dernier status à josias', 'envoie dernier → josias'],
    ['envoi mes 3 derniers status a Josias et Awa', 'envoie 3 derniers → Josias + Awa'],
    ['partage mon statut avec maman', 'envoie dernier → maman'],
    ['envoie tous mes statuts d\'aujourd\'hui à Kevin', 'envoie tous (aujourd\'hui) → Kevin'],
    ['R envoie ça à Josias', 'envoie celui-ci → Josias'],
    ['R envoie-le à Josias et Awa', 'envoie celui-ci → Josias + Awa'],
    ['R partage ce statut avec Kevin', 'envoie celui-ci → Kevin'],
    ['envoie ça à Josias', 'demande reply'],
    ['envoyer mon statu a josias stp', 'envoie dernier → josias'],
    ['tu peux envoyer mes deux derniers statuts à Josias, Awa et Kevin ?', 'envoie 2 derniers → Josias + Awa + Kevin'],
    ['anvoie mon dernié statut a Josias', 'envoie dernier → Josias'],
    ['partge mes 2 derniers story avec Awa Doe', 'envoie 2 derniers → Awa Doe'],
    ['transfère ma dernière story à Kevin', 'envoie dernier → Kevin'],
    ['fais passer mon statut à Josias', 'envoie dernier → Josias'],
    ['montre mon dernier statut à Awa', 'envoie dernier → Awa'],
    ['envoie à Josias mon dernier statut', 'envoie dernier → Josias'],
    ['mon dernier statut, envoie-le à Josias', 'envoie dernier → Josias'],
    ['envoie le dernier statut que j\'ai publié à Josias', 'envoie dernier → Josias'],
    ['envoie mon premier statut à Kevin', 'envoie premier → Kevin'],
    ['envoie mon avant-dernier statut à Kevin', 'envoie avant-dernier → Kevin'],
    ['envoie mon statut de ce matin à Kevin', 'envoie dernier (ce matin) → Kevin'],
    ['envoie mes statuts d\'hier soir à maman', 'envoie tous (hier soir) → maman'],
    ['envoie la vidéo de mon statut à Josias', 'envoie dernier video → Josias'],
    ['envoie mon dernier statut au +228 90 00 00 02', 'envoie dernier → +228 90 00 00 02'],
    ['send my last status to Josias', 'envoie dernier → Josias'],
    ['envoie-lui mon dernier statut', 'envoie dernier → ici'],
    ['envoie-moi mon dernier statut', 'envoie dernier → moi'],
    ['récupère mes statuts', 'envoie tous → moi'],
    ['partage mon statut', 'demande to'],
    ['envoie ce que j\'ai mis en statut à Josias', 'envoie dernier → Josias'],
    ['envoie tout ce que j\'ai mis en statut à Josias', 'envoie tous → Josias'],
    ['envoie mon statut Josias', 'envoie dernier → Josias'],
    ['envoie le statut que tu viens de publier à Josias', 'envoie dernier → Josias'],
    ['envoie mes statuts à Josias', 'demande count']
];
// Les pièges : « de » dit à qui est le statut, « à » dit qui le reçoit
const TRAPS = [
    ['envoie-moi le statut de mon frère', 'reçois dernier de frère'],
    ['envoie-moi le statut de Josias', 'reçois dernier de Josias'],
    ['envoie les 3 derniers statuts de Josias', 'reçois 3 derniers de Josias'],
    ['envoie-moi le statut à Josias', 'reçois dernier de Josias'],
    ['envoie-moi le statut que Josias a mis', 'reçois dernier de Josias'],
    ['envoie-moi tous les statuts de Josias', 'reçois tous de Josias'],
    ['montre un peu ce que Josias a mis en statut', 'reçois dernier de Josias'],
    ['envoie-moi le dernier statut publié par Josias', 'reçois dernier de Josias'],
    ['envoie ce que Kevin a mis en statut à Josias', 'refus other'],
    ['envoie le statut de Kevin à moi', 'reçois dernier de Kevin'],
    ['envoie le statut de Kevin à Josias', 'refus other'],
    ['envoie le statut de mon frère à Josias', 'refus other'],
    ['envoie les 2 derniers statuts de Josias à Awa', 'refus other'],
    ['partage le statut de maman avec papa', 'refus other'],
    ['envoie à Josias le statut de Kevin', 'refus other'],
    ['envoie-lui le statut de Kevin', 'refus other'],
    ['envoie à Josias le statut que Kevin a posté', 'refus other'],
    ['send Kevin status to Josias', 'refus other'],
    ['send my brother status to Josias', 'refus other'],
    ['envoie le statut à Josias', 'propose envoie mon dernier statut à Josias / envoie-moi le dernier statut de Josias'],
    ['partage le statut de Josias', 'republie dernier de Josias'],
    ['envoie mon statut à mon frère', 'envoie dernier → frère'],
    ['envoie mon statut à la sœur de Josias', 'envoie dernier → sœur de Josias'],
    ['n\'envoie pas mon statut à Josias', 'refus not'],
    ['arrête d\'envoyer mes statuts à Josias', 'refus not'],
    ['envoie mon statut à tout le monde', 'refus many'],
    ['envoie mon statut au groupe Famille', 'refus group'],
    ['envoie mon statut à Josias demain', 'refus later'],
    ['envoie mon statut à 18h à Josias', 'refus later'],
    ['envoie mon statut sur le mariage à Josias', 'refus which'],
    ['envoie mon statut avec la plage à Josias', 'refus which'],
    ['envoie mon statut à Josias et supprime le', 'demande single'],
    ['enregistre mes statuts', 'envoie tous → moi'] // allumait la sauvegarde des statuts de TOUT LE MONDE
];

const countOf = (s) => (!s ? '?' : s.type === 'all' ? 'tous' : s.type === 'before_last' ? 'avant-dernier' : s.type === 'index' ? `n°${s.index}`
    : `${s.count > 1 ? `${s.count} ` : ''}${s.type === 'last' ? 'dernier' : 'premier'}${s.count > 1 ? 's' : ''}`);
function read(phrase) {
    const { understand } = require('../lib/langageProche');
    const contacts = ['Josias', 'Awa', 'Awa Doe', 'Kevin', 'Maman', 'Papa', 'Mon frère', 'Kofi'];
    const { intent, choices } = understand(phrase.replace(/^R /, ''), { isReply: /^R /.test(phrase), contacts, now: Date.UTC(2026, 11, 27, 14) });
    if (choices) return `propose ${choices.map((c) => c.sentence).join(' / ')}`;
    if (intent.refused) return `refus ${intent.refused}`;
    if (intent.missing) return `demande ${intent.missing}`;
    if (intent.action === 'status_send') {
        const { to } = intent;
        const what = intent.mode === 'reply' ? 'celui-ci' : `${countOf(intent.selection)}${intent.kind ? ` ${intent.kind}` : ''}${intent.period ? ` (${intent.period.label})` : ''}`;
        return `envoie ${what} → ${to.type === 'name' ? to.names.join(' + ') : { here: 'ici', me: 'moi' }[to.type]}`;
    }
    const verb = { status_save: intent.mode === 'once' ? 'reçois' : 'règle', repost: 'republie' }[intent.action];
    return verb ? `${verb} ${countOf(intent.selection)} de ${intent.target?.name || intent.target?.type}` : intent.action;
}

// --- La vie du bot --------------------------------------------------------------
const JOSIAS = pn('22890000011'), JOSIAS2 = pn('22890000012');
const PEOPLE = [{ id: JOSIAS, name: 'Josias' }, { id: AWA, name: 'Awa' }, { id: PAUL, name: 'Paul' }, { id: GODWIN, name: 'Godwin' }];
const OWN = { chat: STATUS, fromMe: true, participant: LIDS[SELF], participantAlt: SELF };
const mine = (t, id, content = image(id, { caption: `légende ${id}` })) => t.receive(content, { ...OWN, id });
const start = async (t, more = []) => { t.emit('contacts.upsert', [...PEOPLE, ...more]); await t.wait(150); };
const others = (t) => t.sent.filter((s) => s.to !== SELF);
const words = (s) => s.text || s.caption || '';
// écrit une phrase et attend la réponse du bot dans ma discussion
async function says(t, content, chat = SELF) {
    const from = t.sent.length;
    await t.mine(content, chat);
    await t.until(() => t.sent.slice(from).some((s) => s.to === SELF && s.text));
    await t.wait(100);
    return t.sent.slice(from).filter((s) => s.to === SELF && s.text).at(-1)?.text || '';
}
const replying = (text, stanzaId, participant = SELF) => ({ extendedTextMessage: { text, contextInfo: { stanzaId, participant, remoteJid: STATUS, quotedMessage: { conversation: 'x' } } } });

const TESTS = [
    {
        name: 'publiés depuis le téléphone : photo, vidéo, texte et vocal partent avec leur légende, dans l\'ordre, sans rien d\'ajouté ; encore là après un redémarrage',
        lives: [async (t) => {
            await start(t);
            await mine(t, 'P1');
            await mine(t, 'V1', { videoMessage: { mimetype: 'video/mp4', directPath: 'V1', mediaKey: 'KEY', caption: 'ma vidéo', seconds: 5 } });
            await mine(t, 'T1', { extendedTextMessage: { text: 'mon texte', backgroundArgb: 4280000000 } });
            await mine(t, 'A1', { audioMessage: { mimetype: 'audio/ogg; codecs=opus', directPath: 'A1', mediaKey: 'KEY', ptt: true, seconds: 3 } });
            await t.wait(300);
            return !t.sent.some((s) => /P1|V1|A1|mon texte/.test(words(s) + s.file)) || 'mes statuts me sont renvoyés tout seuls';
        }, async (t) => {
            await start(t);
            const answer = await says(t, '.bot envoie mes 4 derniers statuts à Josias');
            const [p, v, x, a, ...more] = others(t);
            if (more.length || !a || others(t).some((s) => s.to !== JOSIAS)) return `${answer} ${others(t).map((s) => s.to)}`;
            if (!p.image || p.caption !== 'légende P1' || !p.file.includes('MEDIA-P1;')) return 'photo';
            if (!v.video || v.caption !== 'ma vidéo' || !v.file.includes('MEDIA-V1;')) return 'vidéo';
            if (x.text !== 'mon texte') return 'texte';
            if (!a.audio || !a.ptt || !a.file.includes('MEDIA-A1;')) return 'vocal';
            if (others(t).some((s) => s.contextInfo || s.options.quoted)) return 'un ajout au message';
            return answer === '✅ 4 statuts envoyés à Josias.' || answer;
        }]
    },
    {
        name: 'mon dernier statut, une sorte à la fois, même sans le point : photo, vidéo, texte, vocal ; réponse « ✅ Envoyé à Josias »',
        lives: [async (t) => {
            await start(t);
            const kinds = [
                ['photo', image('P9', { caption: 'ma légende' }), (s) => s.image && s.caption === 'ma légende'],
                ['vidéo', { videoMessage: { mimetype: 'video/mp4', directPath: 'V9', mediaKey: 'KEY', caption: 'ma vidéo', seconds: 5 } }, (s) => s.video && s.caption === 'ma vidéo'],
                ['texte', { extendedTextMessage: { text: 'mon texte' } }, (s) => s.text === 'mon texte'],
                ['vocal', { audioMessage: { mimetype: 'audio/ogg; codecs=opus', directPath: 'A9', mediaKey: 'KEY', ptt: true, seconds: 3 } }, (s) => s.audio && s.ptt]
            ];
            for (const [i, [kind, content, right]] of kinds.entries()) {
                t.advance(1);
                await mine(t, `N${i}`, content);
                await t.wait(200);
                const from = others(t).length;
                const answer = await says(t, `${i % 2 ? '.bot' : 'Bot'} envoie mon dernier statut à Josias`, i % 2 ? SELF : AWA);
                const [one, ...more] = others(t).slice(from);
                if (more.length || one?.to !== JOSIAS || !right(one) || one.contextInfo || one.options.quoted) return `${kind} : ${JSON.stringify(others(t).slice(from)).slice(0, 300)}`;
                if (answer !== '✅ Envoyé à Josias') return `${kind} : ${answer}`;
            }
            return true;
        }]
    },
    {
        name: 'publié par le bot : gardé aussi',
        lives: [async (t) => {
            await start(t);
            t.emit('settings.update', { setting: 'statusPrivacy', value: { mode: 2, userJid: [] } });
            await t.receive(image('G1', { caption: 'statut de Godwin' }), { ...statusOf(GODWIN), id: 'G1' });
            await t.mine('.bot republie le dernier statut de Godwin');
            if (!await t.publishes('statut de Godwin')) return 'pas publié';
            await t.wait(300);
            const answer = await says(t, '.bot envoie mon dernier statut à Awa');
            return answer === '✅ Envoyé à Awa' && others(t).some((s) => s.to === AWA && s.caption === 'statut de Godwin') || answer;
        }]
    },
    {
        name: 'écrit chez quelqu\'un d\'autre : rien ne s\'affiche là-bas ; « envoie-lui » vise cette personne',
        lives: [async (t) => {
            await start(t);
            await mine(t, 'P1');
            await mine(t, 'P2');
            const answer = await says(t, '.bot envoi mon dernier status à josias', GODWIN);
            if (answer !== '✅ Envoyé à Josias' || others(t).length !== 1 || others(t)[0].caption !== 'légende P2') return answer;
            const lui = await says(t, '.bot envoie-lui mon premier statut', GODWIN);
            return lui === '✅ Envoyé à Godwin' && others(t).at(-1).to === GODWIN && others(t).at(-1).caption === 'légende P1' || lui;
        }]
    },
    {
        name: 'deux Josias : je demande lequel avant tout envoi, même après un redémarrage ; un nom inconnu bloque tout l\'envoi',
        lives: [async (t) => {
            await start(t, [{ id: JOSIAS2, name: 'Josias Taxi' }]);
            await mine(t, 'P1');
            const list = await says(t, '.bot envoie mon dernier statut à Awa et Josias');
            return /1\. .*Josias/.test(list) && /2\. .*Josias/.test(list) && !others(t).length || list;
        }, async (t) => {
            const answer = await says(t, '2');
            if (answer !== '✅ Envoyé à Awa et Josias Taxi' || others(t).map((s) => s.to).join() !== [AWA, JOSIAS2].join()) return `${answer} ${others(t).map((s) => s.to)}`;
            const unknown = await says(t, '.bot envoie mon dernier statut à Awa et Zblorg');
            return /Zblorg/.test(unknown) && others(t).length === 2 || unknown;
        }]
    },
    {
        name: '✅ seulement si WhatsApp confirme : refus, silence, numéro absent, expliqués',
        prepare: (world) => { world.nack = { [AWA]: '463', [PAUL]: 'silence' }; world.unknown = ['22890000077']; },
        lives: [async (t) => {
            await start(t);
            await mine(t, 'P1');
            const answer = await says(t, '.bot envoie mon statut à Josias, Awa et Paul');
            if (!/^✅ Envoyé à Josias$/m.test(answer) || !/❌ Pas envoyé à Awa : .*refusé.*463/.test(answer) || !/❓ Pas sûr pour Paul : .*pas confirmé/.test(answer)) return answer;
            const absent = await says(t, '.bot envoie mon statut au 22890000077');
            return /pas sur WhatsApp/.test(absent) && !absent.includes('✅') && !others(t).some((s) => s.to.startsWith('22890000077')) || absent;
        }]
    },
    {
        name: 'rien à envoyer : dit ; supprimé ou plus vieux que 24 h : plus envoyé',
        later: 25 * 60,
        lives: [async (t) => {
            await start(t);
            const none = await says(t, '.bot envoie mon dernier statut à Josias');
            if (none !== 'Je n\'ai pas de statut récent de toi.') return none;
            await mine(t, 'P1');
            await mine(t, 'P2');
            await t.receive({ protocolMessage: { type: 0, key: { remoteJid: STATUS, id: 'P2', fromMe: true } } }, OWN);
            await t.wait(100);
            if (t.sent.some((s) => /supprimé/i.test(words(s)))) return 'ma suppression m\'est annoncée';
            const answer = await says(t, '.bot envoie mon dernier statut à Josias');
            return answer === '✅ Envoyé à Josias' && others(t).at(-1).caption === 'légende P1' || answer;
        }, async (t) => {
            const old = await says(t, '.bot envoie mon dernier statut à Josias');
            return old === 'Je n\'ai pas de statut récent de toi.' && !others(t).length || old;
        }]
    },
    {
        name: 'refusés, rien ne part : le statut de Kevin à Josias, plus de 5 personnes, un groupe',
        lives: [async (t) => {
            await start(t);
            await mine(t, 'P1');
            await t.receive(image('G1', { caption: 'statut de Godwin' }), { ...statusOf(GODWIN), id: 'G1' });
            const other = await says(t, '.bot envoie le statut de Godwin à Josias');
            if (!/seulement TES statuts/.test(other)) return other;
            const quoted = await says(t, replying('.bot envoie ça à Josias', 'G1', GODWIN), GODWIN);
            if (!/seulement TES statuts/.test(quoted)) return quoted;
            const six = await says(t, '.bot envoie mon statut à Josias, Awa, Paul, Godwin, 22890000021 et 22890000022');
            if (!/5 personnes/.test(six)) return six;
            const group = await says(t, '.bot envoie mon statut au groupe Famille');
            return /groupe/.test(group) && !others(t).length || group;
        }]
    },
    {
        name: 'en réponse : à mon statut, et à la copie que « envoie-moi mes statuts » met dans ma discussion',
        lives: [async (t) => {
            await start(t);
            await mine(t, 'P1');
            await mine(t, 'P2');
            const direct = await says(t, replying('.bot envoie ça à Josias', 'P1'));
            if (direct !== '✅ Envoyé à Josias' || others(t).at(-1).caption !== 'légende P1') return direct;
            const copies = await says(t, '.bot envoie-moi mes statuts');
            if (!/dans ta discussion/.test(copies)) return copies;
            const copy = t.sent.find((s) => s.to === SELF && s.caption === 'légende P1');
            const answer = await says(t, replying('.bot envoie ça à Awa', copy.options.messageId));
            return answer === '✅ Envoyé à Awa' && others(t).at(-1).caption === 'légende P1' || answer;
        }]
    },
    {
        name: 'mes statuts ne se mélangent pas à ceux des autres, et chaque compte a les siens',
        both: true,
        lives: [async (t, u) => {
            await start(t);
            await t.mine('.statutsave on');
            await mine(t, 'P1');
            await t.receive(image('G1', { caption: 'statut de Godwin' }), { ...statusOf(GODWIN), id: 'G1' });
            await t.wait(400);
            if (t.sent.some((s) => /P1/.test(words(s)))) return '.statutsave m\'envoie mon propre statut';
            const all = await says(t, '.bot envoie-moi les statuts de tout le monde');
            if (t.sent.some((s) => /P1/.test(words(s)))) return `mon statut parmi ceux des autres : ${all}`;
            u.emit('contacts.upsert', PEOPLE);
            const from = u.sent.length;
            await u.mine('.bot envoie mon dernier statut à Josias', pn(B));
            return await u.until(() => u.sent.slice(from).some((s) => s.text === 'Je n\'ai pas de statut récent de toi.')) || 'mélangé entre comptes';
        }]
    },
    {
        name: 'arrêté pendant l\'envoi : dit au retour sans parler d\'arrêt, rien n\'est renvoyé tout seul',
        lives: [async (t) => {
            await start(t);
            await mine(t, 'P1');
            t.world.nack[AWA] = 'silence';
            await t.mine('.bot envoie mon dernier statut à Josias et Awa');
            return await t.until(() => others(t).some((s) => s.to === AWA)) || 'rien ne part';
        }, async (t) => {
            await t.until(() => t.sent.some((s) => /pas allé au bout/.test(s.text || '')));
            const said = t.sent.map(words).find((text) => /pas allé au bout/.test(text)) || 'rien n\'est dit';
            return /Josias/.test(said) && /Awa/.test(said) && !others(t).length || said;
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const test = TESTS[index];
    live({ step: `vie${step}`, later: step ? test.later : 0, prepare: test.prepare }, async ({ open, result }) => {
        const t = await open(A, true);
        const u = test.both && await open(B, false);
        result.verdict = await test.lives[step](t, u);
    });
} else main();

async function main() {
    const only = process.argv.slice(2).map((word) => word.toLowerCase());
    let failed = 0;
    for (const [title, list] of [['phrases', GOOD], ['pièges « de » / « à »', TRAPS]]) {
        const wrong = list.map(([phrase, want]) => [phrase, want, read(phrase)]).filter(([, want, got]) => want !== got);
        if (wrong.length) failed++;
        console.log(`${wrong.length ? 'ÉCHEC ' : 'OK    '} ${title} : ${list.length - wrong.length}/${list.length}${wrong.map(([phrase, want, got]) => `\n   « ${phrase} »\n      attendu : ${want}\n      obtenu  : ${got}`).join('')}`);
    }
    const { slot, life } = bench(__filename);
    await Promise.all(TESTS.map((test, index) => (only.length && !only.some((word) => test.name.toLowerCase().includes(word)) ? null : slot(async (accounts) => {
        for (let step = 0; step < test.lives.length; step++) {
            const { verdict, crash, logs } = await life(accounts, { index, step });
            if (verdict === true) continue;
            failed++;
            console.log(`ÉCHEC  ${test.name} (vie ${step + 1}) : ${verdict || crash || ''} ${JSON.stringify(logs)}`.slice(0, 900));
            return;
        }
        console.log(`OK     ${test.name}`);
    }))));
    console.log(`\ntotal : ${TESTS.length + 2 - failed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
