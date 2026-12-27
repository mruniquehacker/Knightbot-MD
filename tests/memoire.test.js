// La mémoire (lot 1) : archive des textes, messages modifiés, recherche, dossier des supprimés.
//
//   node tests/memoire.test.js              tous
//   node tests/memoire.test.js archive      ceux dont le nom contient ce mot
//   DETAIL=1 node tests/memoire.test.js     montre ce que le bot a répondu
//
// Entre deux vies, le bot est tué net puis redémarre. Rien de réel n'est touché (voir banc.js).
const fs = require('fs');
const path = require('path');
const { A, B, pn, SELF, GROUP, STATUS, GODWIN, AWA, PAUL, LIDS, image, viewOnce, statusOf, inGroup, live, bench } = require('./banc');

const DAY = 24 * 60;
const text = (words) => ({ conversation: words });
const says = (t, words, from, id = t.id()) => t.receive(text(words), { ...(typeof from === 'string' ? { chat: from } : from), id }).then(() => id);
const edits = (t, id, content, key, at) => t.edit(id, content, typeof key === 'string' ? { chat: key } : key, at);
// dernière réponse dans ma discussion après une phrase
const asks = async (t, words, chat = SELF) => {
    const from = t.sent.length;
    await t.mine(words, chat);
    await t.until(() => t.sent.length > from);
    await t.wait(150);
    return t.sent.slice(from).map((s) => s.text || s.caption || '').join('\n---\n');
};
const rows = (t, sql, number = A) => {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(t.account.dirOf(number), 'data', 'archive.db'), { readOnly: true });
    try { return db.prepare(sql).all().map((row) => ({ ...row })); } finally { db.close(); }
};
const accountFiles = (t, number = A) => fs.readdirSync(t.account.dirOf(number), { recursive: true })
    .map((name) => path.join(t.account.dirOf(number), name)).filter((file) => fs.statSync(file).isFile());
// le mot est-il encore écrit quelque part sur le disque du compte ?
const onDisk = (t, word) => accountFiles(t).filter((file) => fs.readFileSync(file).includes(word)).map((file) => path.basename(file));
const spy = () => { // tout ce que le bot écrit dans le terminal
    global.printed = [];
    for (const name of ['log', 'error', 'warn', 'info']) {
        const before = console[name];
        console[name] = (...args) => { global.printed.push(args.map((a) => a?.stack || String(a)).join(' ')); before(...args); };
    }
};

const TESTS = [
    // --- 1.0 -----------------------------------------------------------------
    {
        name: 'archive : auteur, discussion, heure, type, texte et réponse, gardés après un arrêt net',
        lives: [async (t) => {
            await says(t, 'le loyer est payé', AWA, 'M1');
            await t.receive({ extendedTextMessage: { text: 'bien reçu', contextInfo: { stanzaId: 'M1', participant: AWA } } }, { ...inGroup(GODWIN), id: 'M2' });
            await t.receive(image('P1', { caption: 'la photo du reçu' }), { chat: LIDS[PAUL], id: 'M3' });
            await t.mine('ok merci', AWA, 'M4');
            return true;
        }, async (t) => {
            const list = rows(t, 'SELECT msg_id, chat, chat_alt, author, author_alt, from_me, type, text, reply_to, time FROM messages ORDER BY id');
            if (list.length !== 4) return JSON.stringify(list);
            const [one, two, three, four] = list;
            if (one.chat !== AWA || one.author !== AWA || one.author_alt !== LIDS[AWA] || one.text !== 'le loyer est payé' || Math.abs(one.time - Date.now()) > 60000) return JSON.stringify(one);
            if (two.chat !== GROUP || two.author !== GODWIN || two.reply_to !== 'M1') return JSON.stringify(two);
            if (three.author !== PAUL || three.author_alt !== LIDS[PAUL] || three.type !== 'image' || three.text !== 'la photo du reçu') return JSON.stringify(three);
            return four.from_me === 1 && four.author === SELF && four.chat === AWA || JSON.stringify(four);
        }]
    },
    {
        name: 'archive : ni statuts, ni ma discussion, ni commandes, ni réponses du bot ; un message reçu deux fois compte une fois',
        lives: [async (t) => {
            await t.receive(text('un statut'), statusOf(GODWIN));
            await t.receive({ groupStatusMessageV2: { message: text('un statut de groupe') } }, inGroup(GODWIN));
            await t.mine('note pour moi');
            await t.mine('.ping', AWA);
            await says(t, 'bonjour', AWA, 'D1');
            await says(t, 'bonjour', AWA, 'D1');
            t.emit('messages.upsert', { type: 'append', messages: [{ key: { remoteJid: AWA, fromMe: true, id: 'BOT1' }, message: text('réponse du bot'), status: 1, messageTimestamp: Math.floor(Date.now() / 1000) }] });
            await t.wait(150);
            const list = rows(t, 'SELECT msg_id FROM messages');
            const counted = rows(t, 'SELECT SUM(n) AS n FROM counters')[0].n;
            return list.length === 1 && list[0].msg_id === 'D1' && counted === 1 || JSON.stringify({ list, counted });
        }]
    },
    {
        name: 'archive : une suppression et une modification sont notées, seulement si elles viennent de la bonne personne',
        lives: [async (t) => {
            await says(t, 'secret un', AWA, 'S1');
            await says(t, 'secret deux', AWA, 'S2');
            await says(t, 'du groupe', inGroup(GODWIN), 'G1');
            await t.revoke('S1', { chat: LIDS[AWA] }); // l'autre identifiant de la même personne
            await t.revoke('S2', { chat: GODWIN });    // quelqu'un d'autre
            await edits(t, 'S2', 'piraté', GODWIN);
            await edits(t, 'G1', 'piraté', inGroup(PAUL));
            await edits(t, 'S2', 'secret deux corrigé', AWA);
            await t.revoke('G1', inGroup(PAUL));       // un admin supprime
            const list = rows(t, 'SELECT msg_id, text, edited, deleted_at, deleted_by FROM messages ORDER BY id');
            const [s1, s2, g1] = list;
            return s1.deleted_at > 0 && s1.text === 'secret un' && !s2.deleted_at && s2.text === 'secret deux corrigé' && s2.edited === 1 &&
                g1.text === 'du groupe' && g1.deleted_by === PAUL || JSON.stringify(list);
        }]
    },
    {
        name: 'archive : illisible par les autres utilisateurs du serveur, exclue de git, et rien de privé dans le terminal',
        before: [spy],
        lives: [async (t) => {
            await says(t, 'motsecretun', AWA, 'L1');
            await edits(t, 'L1', 'motsecretdeux', AWA);
            await t.revoke('L1', { chat: AWA });
            await t.receive(text('.motsecrettrois à toi'), inGroup(GODWIN));
            await t.mine('.tag motsecretquatre', GROUP);
            await t.mine('.bot retrouve motsecretcinq');
            await t.wait(300);
            const leaked = global.printed.filter((line) => /motsecret/.test(line));
            if (leaked.length) return `terminal : ${leaked[0]}`;
            const open = accountFiles(t).filter((file) => /archive\.db/.test(file) && (fs.statSync(file).mode & 0o077));
            if (open.length) return `lisible : ${open.map((f) => path.basename(f)).join(', ')}`;
            if (!accountFiles(t).some((file) => /archive\.db$/.test(file))) return 'pas d\'archive';
            return true;
        }]
    },
    {
        name: 'archive : le texte s\'efface après 30 jours, vraiment ; les compteurs restent', later: 31 * DAY,
        lives: [async (t) => { await says(t, 'vieuxmotrare', AWA); await says(t, 'autre', AWA); return true; }, async (t) => {
            await says(t, 'nouveau', AWA);
            await t.wait(200);
            const list = rows(t, 'SELECT text FROM messages');
            const left = accountFiles(t).filter((f) => /archive\.db/.test(f) && fs.readFileSync(f).includes('vieuxmotrare'));
            const [{ n }] = rows(t, 'SELECT SUM(n) AS n FROM counters');
            return list.length === 1 && !left.length && n === 3 || JSON.stringify({ list, n, reste: left.length });
        }]
    },
    {
        name: 'archive : durée de 7, 30 ou 90 jours, gardée après un redémarrage ; raccourcir demande oui', later: 10 * DAY,
        lives: [async (t) => {
            await says(t, 'ancien', AWA);
            const no = await asks(t, '.bot garde mes messages 12 jours');
            if (!/7, 30 ou 90/.test(no)) return no;
            const yes = await asks(t, '.bot garde mes messages pendant 90 jours');
            return /90 jours/.test(yes) && /✅/.test(yes) || yes;
        }, async (t) => {
            const shown = await asks(t, '.bot qu\'est-ce que tu gardes sur moi ?');
            if (!/90 jours/.test(shown)) return shown;
            const question = await asks(t, '.bot garde mes messages 7 jours');
            if (!/oui/i.test(question) || rows(t, 'SELECT * FROM messages').length !== 1) return `effacé sans demander : ${question}`;
            const done = await asks(t, 'oui');
            return /✅[\s\S]*7 jours/.test(done) && !rows(t, 'SELECT * FROM messages').length || done;
        }]
    },
    {
        name: 'archive : « qu\'est-ce que tu gardes sur moi » dit les vrais nombres, dans ma discussion seulement',
        lives: [async (t) => {
            for (const words of ['un', 'deux', 'trois']) await says(t, words, AWA, words);
            await edits(t, 'deux', 'deux bis', AWA);
            await t.revoke('trois', { chat: AWA });
            const from = t.sent.length;
            const shown = await asks(t, '.bot qu\'est-ce que tu gardes sur moi ?', GROUP);
            if (t.sent.slice(from).some((s) => s.to !== SELF)) return 'répondu dans le groupe';
            return /3 messages/.test(shown) && /1 modifié/.test(shown) && /1 supprimé/.test(shown) && /30 jours/.test(shown) || shown;
        }]
    },
    {
        name: 'archive : « efface toutes mes données » demande oui, efface vraiment, et garde les réglages',
        lives: [async (t) => {
            await t.knows();
            await t.ask('.statutsup off');
            await says(t, 'effacemoiun', AWA, 'E1');
            await says(t, 'effacemoideux', inGroup(GODWIN));
            await edits(t, 'E1', 'effacemoitrois', AWA);
            await t.receive(image('E2', { caption: 'effacemoiquatre' }), { chat: AWA, id: 'E2' });
            await t.receive(image('E3', { caption: 'effacemoicinq' }), { ...statusOf(AWA), id: 'E3' });
            await t.wait(300);
            const question = await asks(t, '.bot efface toutes mes données');
            if (!/oui/i.test(question) || !onDisk(t, 'effacemoi').length) return `effacé sans demander : ${question}`;
            const no = await asks(t, 'non');
            if (!onDisk(t, 'effacemoi').length || !/rien/.test(no)) return `« non » a effacé : ${no}`;
            await t.mine('oui'); // trop tard : la demande est annulée
            await t.wait(200);
            if (!onDisk(t, 'effacemoi').length) return '« oui » seul a effacé';
            await asks(t, '.bot efface toutes mes données');
            return true;
        }, async (t) => { // la question attend sa réponse même après un redémarrage
            const done = await asks(t, 'oui');
            if (!/✅/.test(done)) return done;
            const left = onDisk(t, 'effacemoi');
            if (left.length) return `encore sur le disque : ${left.join(', ')}`;
            if (t.json('sup.json').statutsup.enabled !== false) return 'réglage perdu';
            if (!t.json('contacts.json').length) return 'contacts perdus';
            await says(t, 'après', AWA, 'E9');
            await t.revoke('E9', { chat: AWA });
            if (!await t.until(() => t.said(SELF, /après/))) return '.sup ne marche plus après';
            return rows(t, 'SELECT * FROM messages').length === 1 || 'n\'archive plus';
        }]
    },
    {
        name: 'archive : si l\'effacement rate, je le sais',
        lives: [async (t) => {
            await says(t, 'toujourslà', AWA);
            await asks(t, '.bot efface toutes mes données');
            const real = fs.rmSync;
            fs.rmSync = (file, ...rest) => { if (/archive\.db/.test(file)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); return real(file, ...rest); };
            const done = await asks(t, 'oui');
            fs.rmSync = real;
            return /❌/.test(done) && !/✅/.test(done) || done;
        }]
    },
    {
        name: 'archive : abîmée, elle est mise de côté, je suis prévenu, et .sup continue',
        lives: [async (t) => { await says(t, 'avant', AWA); return true; }, async (t) => {
            await says(t, 'après', AWA, 'C1');
            if (!await t.until(() => t.said(SELF, /archive[\s\S]*abîmée/))) return 'pas prévenu';
            await t.revoke('C1', { chat: AWA });
            return await t.until(() => t.said(SELF, /après/)) && rows(t, 'SELECT * FROM messages').length === 1;
        }],
        damage: (dir) => { for (const end of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, `archive.db${end}`), { force: true }); fs.writeFileSync(path.join(dir, 'archive.db'), 'n\'importe quoi'.repeat(500)); }
    },
    {
        name: 'archive : deux comptes, jamais les données de l\'autre', both: true,
        lives: [async (t, u) => {
            await says(t, 'pour le compte A', AWA);
            await u.receive(text('pour le compte B'), { chat: AWA, id: 'B1' });
            await t.wait(100);
            const mine = rows(t, 'SELECT text FROM messages').map((r) => r.text).join();
            const theirs = rows(t, 'SELECT text FROM messages', B).map((r) => r.text).join();
            if (mine !== 'pour le compte A' || theirs !== 'pour le compte B') return `${mine} / ${theirs}`;
            await asks(t, '.bot efface toutes mes données');
            await asks(t, 'oui');
            return rows(t, 'SELECT text FROM messages', B).length === 1 || 'a effacé chez B';
        }]
    },
    {
        name: 'archive : une phrase d\'un autre que moi ne montre ni n\'efface rien',
        lives: [async (t) => {
            await says(t, 'à garder', AWA);
            const from = t.sent.length;
            await t.receive(text('.bot efface toutes mes données'), { chat: AWA });
            await t.receive(text('oui'), { chat: AWA });
            await t.receive(text('.bot qu\'est-ce que tu gardes sur moi'), { chat: AWA });
            await t.wait(300);
            const said = t.sent.slice(from).map((s) => s.text || s.caption || '').join('\n');
            return !/messages? gardé|jours/.test(said) && rows(t, 'SELECT * FROM messages').some((r) => r.text === 'à garder') || said.slice(0, 200);
        }]
    },
    // --- 1.1 -----------------------------------------------------------------
    {
        name: 'modifiés : AVANT et APRÈS dans ma discussion, puis tout l\'historique',
        lives: [async (t) => {
            await t.knows();
            await says(t, 'je te rends 5000 vendredi', AWA, 'X1');
            const from = t.sent.length;
            await edits(t, 'X1', 'je te rends 500 vendredi', LIDS[AWA]);
            if (!await t.until(() => t.sent.length > from)) return 'rien reçu';
            const first = t.sent[from].text;
            if (t.sent[from].to !== SELF || !/Awa/.test(first) || !/AVANT[^]*5000 vendredi[^]*APRÈS[^]*500 vendredi/.test(first)) return first;
            await edits(t, 'X1', 'je te rends rien', AWA, Date.now() + 1000);
            await t.until(() => t.sent.length > from + 1);
            const second = t.sent[from + 1].text;
            if (!/AVANT[^]*500 vendredi[^]*APRÈS[^]*rends rien[^]*1\.[^]*5000[^]*2\.[^]*500[^]*3\.[^]*rien/.test(second)) return second;
            // la même modification reçue une seconde fois : une seule annonce
            await edits(t, 'X1', 'je te rends rien', AWA, Date.now() + 1000);
            await t.wait(300);
            return t.sent.length === from + 2 && t.sent.slice(from).every((s) => s.to === SELF);
        }]
    },
    {
        name: 'modifiés : le vrai Baileys annonce une modification comme le bot l\'attend',
        lives: [async (t) => {
            await says(t, 'version une', AWA, 'R1');
            const { default: processMessage } = await import('file://' + path.join(process.cwd(), 'node_modules/@whiskeysockets/baileys/lib/Utils/process-message.js'));
            const quiet = new Proxy({}, { get: () => () => { } });
            const message = { key: { remoteJid: AWA, fromMe: false, id: 'R2' }, messageTimestamp: Math.floor(Date.now() / 1000), message: { protocolMessage: { type: 14, key: { remoteJid: AWA, id: 'R1' }, editedMessage: text('version deux') } } };
            const sock = t.fakeSocket();
            const creds = { me: { id: `${A}:3@s.whatsapp.net` }, accountSettings: {} };
            await processMessage(message, { ev: sock.ev, creds, shouldProcessHistoryMsg: false, keyStore: {}, logger: quiet, signalRepository: sock.signalRepository, getMessage: async () => undefined, options: {} });
            return await t.until(() => t.said(SELF, /AVANT[^]*version une[^]*APRÈS[^]*version deux/)) || JSON.stringify(rows(t, 'SELECT text FROM messages'));
        }]
    },
    {
        name: 'modifiés : dans un groupe, la légende d\'une photo, et un message arrivé avant l\'archive',
        lives: [async (t) => {
            await t.receive(image('Y1', { caption: 'prix : 10' }), { ...inGroup(GODWIN), id: 'Y1' });
            await edits(t, 'Y1', { imageMessage: { caption: 'prix : 20' } }, inGroup(GODWIN));
            if (!await t.until(() => t.said(SELF, /Groupe[^]*AVANT[^]*prix : 10[^]*APRÈS[^]*prix : 20/))) return 'légende';
            await edits(t, 'INCONNU', 'nouvelle version', AWA);
            return await t.until(() => t.said(SELF, /AVANT[^]*je ne l'ai pas[^]*APRÈS[^]*nouvelle version/)) || t.sent.at(-1).text;
        }]
    },
    {
        name: 'modifiés : « coupe ici » ne coupe que ça, et tient après un redémarrage',
        lives: [async (t) => {
            await t.knows();
            const said = await asks(t, '.bot coupe les messages modifiés ici', AWA);
            return /Messages modifiés[^]*coupé/.test(said) || said;
        }, async (t) => {
            const change = async (id, who) => { await says(t, `avant ${id}`, who, id); await edits(t, id, `après ${id}`, who); await t.wait(200); };
            await change('Z1', AWA);
            await change('Z2', GODWIN);
            if (t.said(SELF, /après Z1/)) return 'pas coupé';
            if (!t.said(SELF, /après Z2/)) return 'coupé pour tout le monde';
            await t.revoke('Z1', { chat: AWA });
            if (!await t.until(() => t.said(SELF, /Message supprimé[^]*avant Z1/))) return '.sup coupé aussi';
            const list = await asks(t, '.bot montre-moi les messages modifiés de Awa'); // coupé : quand même gardé
            if (!/avant Z1[^]*après Z1|après Z1[^]*avant Z1/.test(list)) return list;
            await t.ask('.bot active les messages modifiés ici', AWA);
            await change('Z3', AWA);
            return t.said(SELF, /APRÈS[^]*après Z3/) || 'pas rallumé';
        }]
    },
    {
        name: 'modifiés : une annonce interrompue par une coupure part au redémarrage, une seule fois',
        lives: [async (t) => {
            await says(t, 'premier jet', AWA, 'W1');
            t.cut();
            await edits(t, 'W1', 'second jet', AWA);
            await t.wait(200);
            return true;
        }, async (t) => {
            if (!await t.until(() => t.said(SELF, /AVANT[^]*premier jet[^]*APRÈS[^]*second jet/))) return 'jamais envoyée';
            return true;
        }, async (t) => { await t.wait(400); return !t.said(SELF, /second jet/) || 'envoyée deux fois'; }]
    },
    {
        name: 'modifiés : la liste, par personne et par période, 5 à la fois, puis « suite » et « le 2 »',
        lives: [async (t) => {
            await t.knows();
            await t.ask('.bot coupe les messages modifiés');
            for (let i = 1; i <= 7; i++) { await says(t, `ancien${i}`, AWA, `N${i}`); await edits(t, `N${i}`, `nouveau${i}`, AWA); }
            await says(t, 'chez godwin', GODWIN, 'N8'); await edits(t, 'N8', 'godwin bis', GODWIN);
            const from = t.sent.length;
            const list = await asks(t, '.bot montre-moi les messages modifiés de Awa aujourd\'hui', GROUP);
            if (t.sent.slice(from).some((s) => s.to !== SELF)) return 'répondu dans le groupe';
            if (/godwin/.test(list) || (list.match(/ancien\d/g) || []).length !== 5 || !/suite/.test(list)) return list;
            return true;
        }, async (t) => { // la liste attend même après un redémarrage
            const more = await asks(t, 'suite');
            if ((more.match(/ancien\d/g) || []).length !== 2 || /suite/.test(more)) return more;
            const second = await asks(t, 'le 2');
            if (!/nouveau6/.test(second)) return second;
            const outside = await asks(t, 'le 12');
            if (!/n'est pas dans la liste/.test(outside)) return outside;
            const none = await asks(t, '.bot montre-moi les messages modifiés de Awa hier');
            return /Rien/.test(none) || none;
        }]
    },
    // --- 1.2 -----------------------------------------------------------------
    {
        name: 'recherche : accents et fautes tolérés, 5 meilleurs résultats, « suite », dans ma discussion',
        lives: [async (t) => {
            await t.knows();
            await says(t, 'Je n\'ai plus d\'argent en ce moment', GODWIN);
            await says(t, 'l’ARGENT arrive demain', GODWIN);
            await says(t, 'mon arjent est bloqué', GODWIN);
            await says(t, 'il fait beau', GODWIN);
            await says(t, 'argent chez Awa', AWA);
            for (let i = 1; i <= 4; i++) await says(t, `encore l'argent numéro ${i}`, inGroup(GODWIN));
            const from = t.sent.length;
            const first = await asks(t, '.bot qu\'est-ce que Godwin m\'a dit sur l\'argent ?', GROUP);
            if (t.sent.slice(from).some((s) => s.to !== SELF)) return 'répondu dans le groupe';
            if ((first.match(/^\*\d+\.\*/gm) || []).length !== 5 || /beau|chez Awa/.test(first) || !/groupe Groupe/.test(first) || !/\d\d\/\d\d à \d\d:\d\d/.test(first)) return first;
            const second = await asks(t, 'suite');
            return (first + second).includes('arjent') && (second.match(/^\*\d+\.\*/gm) || []).length === 2 || second;
        }]
    },
    {
        name: 'recherche : « le lien que Awa a envoyé hier »', later: DAY,
        lives: [async (t) => {
            await t.knows();
            await says(t, 'regarde https://exemple.com/robe', AWA);
            await says(t, 'pas de lien ici', AWA);
            await says(t, 'https://exemple.com/godwin', GODWIN);
            return true;
        }, async (t) => {
            await says(t, 'https://exemple.com/aujourdhui', AWA);
            const found = await asks(t, '.bot retrouve le lien que Awa a envoyé hier');
            return /exemple\.com\/robe/.test(found) && !/pas de lien|godwin|aujourdhui/.test(found) || found;
        }]
    },
    {
        name: 'recherche : ce que j\'ai dit, dans une discussion, et un nombre exact',
        lives: [async (t) => {
            await t.knows();
            await t.mine('je te dois 5000', AWA);
            await t.mine('je te dois 500', AWA);
            await t.mine('je dois 5000 à Godwin', GODWIN);
            await says(t, '5000 reçus', AWA);
            const found = await asks(t, '.bot qu\'est-ce que j\'ai dit à Awa sur 5000');
            return /te dois 5000/.test(found) && !/dois 500\b|à Godwin|reçus/.test(found) || found;
        }]
    },
    {
        name: 'recherche : rien trouvé, personne inconnue, deux contacts possibles',
        lives: [async (t) => {
            await t.knows();
            t.emit('contacts.upsert', [{ id: PAUL, name: 'Awa Boutique' }]);
            await t.wait(100);
            await says(t, 'le loyer', AWA);
            await says(t, 'le loyer de la boutique', PAUL);
            const none = await asks(t, '.bot cherche girafe');
            if (!/rien trouvé[^]*depuis le/i.test(none)) return none;
            const nobody = await asks(t, '.bot qu\'est-ce que Zorglub a dit sur le loyer', GROUP);
            if (!/Aucun contact trouvé pour « Zorglub »/.test(nobody) || t.sent.at(-1).to !== SELF) return nobody;
            const which = await asks(t, '.bot qu\'est-ce que Awa a dit sur le loyer', GROUP);
            if (!/1\..*Awa[^]*2\..*Awa/.test(which) || t.sent.at(-1).to !== SELF) return which;
            const line = which.split('\n').find((l) => /Boutique/.test(l))[0];
            const found = await asks(t, line);
            return /loyer de la boutique/.test(found) || found;
        }]
    },
    {
        name: 'mytho : tout, dans l\'ordre des dates, versions modifiées et supprimées comprises, sans accuser',
        lives: [async (t) => {
            await t.knows();
            await says(t, 'samedi je serai chez moi', AWA, 'K1');
            await says(t, 'samedi au marché', GODWIN, 'K2');
            await says(t, 'dimanche je dors', AWA, 'K3');
            await says(t, 'Samedi ? j\'étais au village', inGroup(AWA), 'K4');
            await says(t, 'je viens samedi', AWA, 'K5');
            await edits(t, 'K5', 'je viens peut-être', AWA); // le mot n'est plus que dans la première version
            await t.revoke('K1', { chat: AWA });
            await t.wait(200);
            const shown = await asks(t, '.bot détecteur de mytho sur Awa : samedi');
            if (/marché|dors/.test(shown)) return shown;
            if (!/chez moi[^]*supprimé[^]*village[^]*(viens samedi[^]*peut-être|peut-être[^]*viens samedi)/i.test(shown)) return shown;
            if (/ment(i|eur|euse|ir|songe)|mytho|contradiction/i.test(shown)) return `accuse : ${shown}`;
            const ask = await asks(t, '.bot détecteur de mytho sur Awa');
            if (!/Sur quel sujet/.test(ask)) return ask;
            const answer = await asks(t, 'le village');
            return /j'étais au village/.test(answer) || answer;
        }]
    },
    {
        alone: true,
        name: 'recherche : 40 000 messages, réponse en moins de 3 secondes, sans bloquer le bot',
        lives: [async (t) => {
            await t.knows();
            await says(t, 'le trésor est caché', AWA);
            const { DatabaseSync } = require('node:sqlite');
            const db = new DatabaseSync(t.file('archive.db'));
            db.exec('BEGIN');
            const add = db.prepare('INSERT INTO messages (msg_id, chat, author, from_me, time, type, text) VALUES (?, ?, ?, 0, ?, \'text\', ?)');
            for (let i = 0; i < 40000; i++) add.run(`B${i}`, AWA, AWA, Date.now() - i * 60000, `bonjour message${i} pour parler du temps${i % 977} et de la famille`);
            db.exec('COMMIT');
            db.close();
            require(path.join(process.cwd(), 'lib/langageProche')).understand('tu es là'); // le vrai bot l'a déjà fait en démarrant
            let worst = 0, last = performance.now();
            const beat = setInterval(() => { worst = Math.max(worst, performance.now() - last); last = performance.now(); }, 10);
            const from = performance.now();
            const found = await asks(t, '.bot cherche tresor');
            const took = performance.now() - from;
            clearInterval(beat);
            return /trésor est caché/.test(found) && took < 3000 && worst < 400 || `${Math.round(took)} ms, bloqué ${Math.round(worst)} ms : ${found.slice(0, 200)}`;
        }]
    },
    // --- 1.3 -----------------------------------------------------------------
    {
        name: 'dossier : la liste datée, modifiés compris, puis « le 3 » renvoie la photo, même après un redémarrage',
        lives: [async (t) => {
            await t.knows();
            await says(t, 'texte supprimé un', AWA, 'Q1');
            await t.receive(image('Q2', { caption: 'photo supprimée' }), { chat: AWA, id: 'Q2' });
            await says(t, 'prix 100', AWA, 'Q3');
            await says(t, 'jamais supprimé', AWA, 'Q4');
            await says(t, 'de godwin', GODWIN, 'Q5');
            await t.wait(200);
            await t.revoke('Q2', { chat: AWA });
            await t.gets(SELF, 'Q2');
            t.advance(1.1 / 60);
            await t.revoke('Q1', { chat: AWA });
            t.advance(1.1 / 60);
            await edits(t, 'Q3', 'prix 200', AWA);
            await t.revoke('Q5', { chat: GODWIN });
            await t.wait(200);
            const from = t.sent.length;
            const list = await asks(t, '.bot montre-moi tout ce que Awa a supprimé cette semaine', GROUP);
            if (t.sent.slice(from).some((s) => s.to !== SELF)) return 'répondu dans le groupe';
            if (/jamais|godwin/.test(list) || !/1\.[^]*prix 200[^]*prix 100[^]*2\.[^]*texte supprimé un[^]*supprimé le[^]*3\.[^]*\[Photo\][^]*photo supprimée/.test(list)) return list;
            return true;
        }, async (t) => {
            const from = t.sent.length;
            await t.mine('le 3');
            if (!await t.gets(SELF, 'Q2')) return `pas de photo : ${t.sent.slice(from).map((s) => s.text).join()}`;
            const text2 = await asks(t, '.bot le 2');
            return /texte supprimé un/.test(text2) || text2;
        }]
    },
    {
        name: 'dossier : .sup coupé, la photo est quand même dans le dossier',
        lives: [async (t) => {
            await t.knows();
            await t.ask('.sup off');
            await t.receive(image('C1'), { chat: AWA, id: 'C1' });
            await t.wait(200);
            await t.revoke('C1', { chat: AWA });
            await t.wait(300);
            if (t.sent.some((s) => /MEDIA-C1/.test(s.file))) return 'envoyée malgré .sup off';
            const list = await asks(t, '.bot montre-moi les messages supprimés de Awa');
            if (!/1\.[^]*\[Photo\]/.test(list)) return list;
            await t.mine('1');
            return t.gets(SELF, 'C1');
        }]
    },
    {
        name: 'dossier : après 3 jours, la liste reste mais la photo est annoncée perdue', later: 4 * DAY,
        lives: [async (t) => {
            await t.knows();
            await t.receive(image('C2', { caption: 'vieille photo' }), { chat: AWA, id: 'C2' });
            await t.wait(200);
            await t.revoke('C2', { chat: AWA });
            await t.gets(SELF, 'C2');
            await t.wait(200);
            return accountFiles(t).some((f) => /sup-store.deleted.*\.bin$/.test(f)) || 'photo pas gardée';
        }, async (t) => {
            const list = await asks(t, '.bot montre-moi ce que Awa a supprimé');
            if (!/vieille photo/.test(list)) return list;
            const from = t.sent.length;
            const answer = await asks(t, 'le 1');
            if (accountFiles(t).some((f) => /sup-store.deleted.*\.bin$/.test(f))) return 'photo encore sur le disque';
            return /vieille photo[^]*3 jours/.test(answer) && !t.sent.slice(from).some((s) => s.file) || answer;
        }]
    },
    {
        name: 'dossier : dans un groupe, celui qui a supprimé est nommé, et un album est complet',
        lives: [async (t) => {
            await t.knows();
            const part = (id) => ({ associatedChildMessage: { message: { ...image(id), messageContextInfo: { messageAssociation: { associationType: 1, parentMessageKey: { remoteJid: AWA, id: 'ALB' } } } } } });
            await t.receive({ albumMessage: { expectedImageCount: 2 } }, { chat: AWA, id: 'ALB' });
            await t.receive(part('ALB1'), { chat: AWA, id: 'ALB1' });
            await t.receive(part('ALB2'), { chat: AWA, id: 'ALB2' });
            await says(t, 'mot de godwin', inGroup(GODWIN), 'GR1');
            await t.wait(200);
            await t.revoke('ALB', { chat: AWA });
            await t.revoke('GR1', inGroup(AWA)); // Awa, admin, supprime le message de Godwin
            await t.wait(400);
            await says(t, 'mot de paul', inGroup(PAUL), 'GR2');
            await t.mine({ protocolMessage: { type: 0, key: { remoteJid: GROUP, id: 'GR2' } } }, GROUP); // moi, admin
            const mine = await asks(t, '.bot montre-moi les messages supprimés ici', GROUP);
            if (!/mot de paul[^]*supprimé le .* par toi/.test(mine)) return mine;
            const byGodwin = await asks(t, '.bot montre-moi ce que Godwin a supprimé');
            if (/mot de godwin/.test(byGodwin)) return `Godwin n'a rien supprimé : ${byGodwin}`;
            const byAwa = await asks(t, '.bot montre-moi ce que Awa a supprimé');
            return (byAwa.match(/\[Photo\]/g) || []).length === 2 && /Godwin[^]*mot de godwin[^]*supprimé le .* par Awa/.test(byAwa) || byAwa;
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const test = TESTS[index];
    if (step && test.damage) test.damage(path.join(process.env.ACCOUNTS_DIR, A, 'data'));
    live({ step: `vie${step}`, later: step ? test.later : 0, prepare: test.before?.[step] }, async ({ open, result }) => {
        const t = await open(A, true);
        const u = test.both && await open(B, false);
        result.verdict = await test.lives[step](t, u);
        result.sent = t.sent.slice(-6).map((s) => `${s.to} ${s.text || s.caption || (s.file ? '(média)' : JSON.stringify(s.delete || {}))}`.slice(0, 600));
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
    }, { alone: test.alone }))));
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
