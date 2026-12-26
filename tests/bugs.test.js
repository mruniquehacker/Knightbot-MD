// Un essai par bug signalé : il échoue avant la correction, et empêche le bug de revenir.
//
//   node tests/bugs.test.js              tous
//   node tests/bugs.test.js antilink     ceux dont le nom contient ce mot
//   DETAIL=1 node tests/bugs.test.js     montre ce que le bot a répondu
//
// Chaque essai a une ou plusieurs vies : entre deux vies, le bot est tué net puis redémarre.
// Une vie renvoie true si tout va bien. Rien de réel n'est touché (voir banc.js).
const fs = require('fs');
const {
    A, SELF, GROUP, GODWIN, AWA, PAUL, LIDS,
    image, viewOnce, tagging, statusOf, inGroup, live, bench
} = require('./banc');

const text = (words) => ({ conversation: words });
// Groupe où WhatsApp masque les numéros
const masked = (t, { phones = true, me = 'admin' } = {}) => {
    t.world.group.participants = [SELF, GODWIN, AWA, PAUL].map((jid) => ({
        id: LIDS[jid], admin: jid === SELF ? me : null, ...(phones ? { phoneNumber: jid } : {})
    }));
};
const admin = (t, jid) => { t.world.group.participants.find((p) => p.id === jid).admin = 'admin'; };
const deleted = (t, id) => t.sent.some((s) => s.delete?.id === id);
const removed = (t, jid) => t.calls.some(([name, , people, action]) => name === 'groupParticipantsUpdate' && action === 'remove' && people.includes(jid));
const say = async (t, words, from, id = t.id()) => { await t.receive(typeof words === 'string' ? text(words) : words, { ...inGroup(from), id }); return id; };
const damage = (file) => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(0, 25)); // écriture coupée au milieu

const BUGS = [
    // --- 1
    {
        name: 'antilink : une phrase sans espace n\'est pas un lien',
        lives: [async (t) => {
            await t.ask('.antilink on', GROUP);
            const innocent = [];
            for (const words of ['d\'accord.merci beaucoup', 'comme.ci comme ça', 'ok.me voilà', 'j\'ai 3.5 et 250.ml', 'mon mail : awa@gmail.com', 'ah bon...non']) {
                innocent.push([words, await say(t, words, GODWIN)]);
            }
            const links = [];
            for (const words of ['https://exemple.com/a', 'va sur www.exemple.tg', 'chat.whatsapp.com/AbCdEf123', 'exemple.com', 'wa.me/22890000009', 'youtu.be/abc']) {
                links.push([words, await say(t, words, GODWIN)]);
            }
            await t.until(() => links.every(([, id]) => deleted(t, id)));
            const wrong = innocent.filter(([, id]) => deleted(t, id)).map(([words]) => `puni à tort : ${words}`);
            const missed = links.filter(([, id]) => !deleted(t, id)).map(([words]) => `lien non vu : ${words}`);
            return !wrong.length && !missed.length || [...wrong, ...missed].join(' | ');
        }]
    },
    {
        name: 'antilink : un lien sous une photo est vu',
        lives: [async (t) => {
            await t.ask('.antilink on', GROUP);
            return t.deletes(await say(t, image('P', { caption: 'viens sur https://exemple.com' }), GODWIN));
        }]
    },
    {
        name: 'antilink : personne n\'est puni si WhatsApp ne donne pas la liste des admins',
        lives: [async (t) => {
            admin(t, GODWIN);
            await t.ask('.antilink set kick', GROUP);
            t.world.noMembers = true;
            const id = await say(t, 'https://exemple.com', GODWIN);
            await t.wait(700);
            t.world.noMembers = false;
            if (deleted(t, id) || removed(t, GODWIN)) return 'admin puni';
            await say(t, 'https://exemple.com', AWA);
            return t.until(() => removed(t, AWA));
        }]
    },
    // --- 2
    {
        name: 'antitag : ni moi ni les admins, seulement les membres',
        lives: [async (t) => {
            admin(t, GODWIN);
            await t.ask('.antitag set kick', GROUP);
            const everyone = tagging('tout le monde', SELF, GODWIN, AWA, PAUL);
            await t.mine(everyone, GROUP);
            await say(t, everyone, GODWIN);
            await say(t, everyone, AWA);
            await t.until(() => removed(t, AWA));
            if (removed(t, SELF)) return 'j\'ai été visé';
            if (removed(t, GODWIN)) return 'un admin a été visé';
            return removed(t, AWA);
        }]
    },
    // --- 3
    {
        name: 'mute : le groupe rouvre après une coupure de connexion',
        lives: [async (t) => {
            await t.mine('.mute 5', GROUP);
            await t.did('groupSettingUpdate', (chat, state) => state === 'announcement');
            await t.reconnect();
            t.advance(6);
            await t.reconnect();
            return t.did('groupSettingUpdate', (chat, state) => state === 'not_announcement');
        }]
    },
    {
        name: 'mute : .unmute, ou .mute sans durée, annule la réouverture prévue', later: 6,
        lives: [async (t) => {
            await t.ask('.mute 5', GROUP);
            await t.ask('.mute', GROUP);
            return true;
        }, async (t) => {
            await t.wait(500);
            return !t.calls.some(([name]) => name === 'groupSettingUpdate');
        }]
    },
    {
        name: 'mute : une durée trop longue est refusée au lieu de rouvrir tout de suite',
        lives: [async (t) => {
            await t.ask('.mute 99999999', GROUP);
            await t.wait(300);
            return !t.calls.some(([name]) => name === 'groupSettingUpdate') && !t.said(GROUP, /has been muted/);
        }]
    },
    {
        name: 'mute : si la réouverture est refusée, on me le dit', later: 6,
        lives: [async (t) => { await t.ask('.mute 5', GROUP); return true; }, async (t) => {
            return t.until(() => t.said(SELF, /rouvrir/));
        }],
        before: [null, (world) => { world.noGroupSetting = true; }]
    },
    // --- 4
    {
        name: 'fichier abîmé : les réglages des groupes sont repris de la copie',
        lives: [async (t) => {
            await t.ask('.antilink on', GROUP);
            await t.ask('.welcome on', GROUP);
            damage(t.file('userGroupData.json'));
            return true;
        }, async (t) => {
            await t.ask('.antitag on', GROUP);
            const data = t.json('userGroupData.json');
            if (!data.antilink?.[GROUP]) return 'antilink perdu';
            if (!data.antitag?.[GROUP]) return 'antitag non enregistré';
            return await t.until(() => t.said(SELF, /abîmé/)) || 'pas prévenu';
        }]
    },
    {
        name: 'fichier abîmé sans copie : gardé de côté, et je suis prévenu',
        lives: [async (t) => {
            await t.ask('.antilink on', GROUP);
            damage(t.file('userGroupData.json'));
            fs.rmSync(`${t.file('userGroupData.json')}.bak`, { force: true });
            return true;
        }, async (t) => {
            await t.ask('.antitag on', GROUP);
            const kept = fs.readdirSync(t.file('')).some((name) => name.startsWith('userGroupData.json.abime'));
            return kept && await t.until(() => t.said(SELF, /à refaire/)) || 'pas gardé ou pas prévenu';
        }]
    },
    {
        name: 'fiche du compte abîmée : le compte ne disparaît pas',
        lives: [async (t) => {
            fs.writeFileSync(t.file('../account.json'), '{"main": tr');
            return t.account.list().includes(A) && t.account.info(A).main === true || 'compte disparu';
        }]
    },
    {
        name: 'fiche abîmée sans copie : compte gardé, mais pas relancé tout seul',
        lives: [async (t) => {
            const other = '22890000055';
            t.account.prepare(other);
            const file = t.file(`../../${other}/account.json`);
            fs.writeFileSync(file, '{"main": tr');
            fs.rmSync(`${file}.bak`, { force: true });
            return t.account.list().includes(other) && !!t.account.info(other).disabled && t.account.info(other).main === false;
        }]
    },
    {
        name: 'compteur abîmé : rien n\'est écrit à mes contacts, et le mode reste le même',
        lives: [async (t) => {
            await t.ask('.mode public');
            await say(t, 'coucou', PAUL);
            fs.writeFileSync(t.file('messageCount.json'), '{"isPublic": tr');
            fs.rmSync(`${t.file('messageCount.json')}.bak`, { force: true });
            await t.receive(text('salut'), { chat: GODWIN });
            await t.wait(300);
            if (t.sent.some((s) => s.to === GODWIN)) return `écrit à Godwin : ${t.sent.find((s) => s.to === GODWIN).text}`;
            await t.receive(text('.ping'), { chat: GODWIN });
            return await t.until(() => t.said(GODWIN, /Pong/)) || 'mode public perdu';
        }]
    },
    {
        name: 'erreur sur un message ordinaire : rien n\'est écrit au contact',
        lives: [async (t) => {
            fs.rmSync(t.file('messageCount.json'), { force: true });
            fs.mkdirSync(t.file('messageCount.json')); // illisible et non inscriptible
            await t.receive(text('salut'), { chat: GODWIN });
            await t.wait(400);
            return !t.sent.some((s) => s.to === GODWIN);
        }]
    },
    {
        name: 'fichier abîmé : les personnes bannies le restent',
        lives: [async (t) => {
            await t.ask('.mode public');
            await t.ask(tagging('.ban @22890000003', PAUL), GROUP);
            damage(t.file('banned.json'));
            return true;
        }, async (t) => {
            await t.receive(text('.ping'), { chat: PAUL });
            await t.receive(text('.ping'), { chat: AWA });
            await t.until(() => t.said(AWA, /Pong/));
            return t.said(AWA, /Pong/) && !t.said(PAUL, /Pong/);
        }]
    },
    // --- 14
    {
        name: 'warnings : affiche le vrai nombre d\'avertissements, même donné sous l\'autre identifiant',
        lives: [async (t) => {
            await t.ask(tagging('.warn @22890000003', PAUL), GROUP);
            await t.until(() => t.said(GROUP, /1\/3/));
            await t.ask(tagging('.warn @903', LIDS[PAUL]), GROUP);
            return t.until(() => t.said(GROUP, /Warning Count.*1\/3|2\/3/));
        }, async (t) => {
            await t.ask(tagging('.warnings @22890000003', PAUL), GROUP);
            return await t.until(() => t.said(GROUP, /: 2 avertissement/)) || t.sent.map((s) => s.text).join(' | ');
        }]
    },
    // --- 6
    {
        name: 'ban : la modération s\'applique aussi à la personne bannie',
        lives: [async (t) => {
            await t.ask('.antilink on', GROUP);
            await t.ask('.antitag on', GROUP);
            await t.ask(tagging('.ban @22890000003', PAUL), GROUP);
            const link = await say(t, 'https://exemple.com', PAUL);
            const tag = await say(t, tagging('tous', SELF, GODWIN, AWA, PAUL), PAUL);
            return await t.deletes(link) && await t.deletes(tag);
        }]
    },
    {
        name: 'ban : mes commandes marchent dans la discussion de la personne bannie',
        lives: [async (t) => {
            await t.ask(tagging('.ban @22890000003', PAUL), GROUP);
            await t.mine('.ping', PAUL);
            return await t.until(() => t.said(PAUL, /Pong/)) && !t.said(PAUL, /banned|banni/);
        }]
    },
    {
        name: 'ban : reconnu par son numéro et par son identifiant masqué',
        lives: [async (t) => {
            masked(t);
            await t.ask('.mode public');
            await t.ask(tagging('.ban @903', LIDS[PAUL]), GROUP);
            await t.receive(text('.ping'), { chat: PAUL });
            await t.receive(text('.ping'), { chat: AWA });
            await t.until(() => t.said(AWA, /Pong/));
            return t.said(AWA, /Pong/) && !t.said(PAUL, /Pong/);
        }, async (t) => {
            await t.ask(tagging('.unban @22890000003', PAUL), GROUP);
            await t.receive(text('.ping'), { ...inGroup(LIDS[PAUL]) });
            return await t.until(() => t.said(GROUP, /Pong/)) || 'débanni à moitié';
        }]
    },
    {
        name: 'ban : je ne peux pas être banni de mon propre bot',
        lives: [async (t) => {
            masked(t);
            await t.ask(tagging('.ban @900', LIDS[SELF]), GROUP);
            return !t.json('banned.json').length;
        }]
    },
    // --- 7
    {
        name: 'mention : répond seulement quand c\'est moi',
        lives: [async (t) => {
            await t.ask('.mention on');
            await say(t, tagging('@22890000002 salut', AWA), GODWIN);
            await t.wait(300);
            if (t.said(GROUP, /^Hi$/)) return 'a répondu à la place d\'Awa';
            await say(t, tagging('@900 salut', LIDS[SELF]), GODWIN);
            return await t.until(() => t.said(GROUP, /^Hi$/)) || 'mention par identifiant masqué ignorée';
        }]
    },
    // --- 8
    ...[true, false].map((phones) => ({
        name: `groupe masqué${phones ? '' : ', sans aucun numéro'} : antibadword, antilink et resetlink marchent`,
        lives: [async (t) => {
            masked(t, { phones });
            await t.ask('.antibadword on', GROUP);
            await t.ask('.antilink on', GROUP);
            const word = await say(t, 'you idiot', LIDS[GODWIN]);
            const link = await say(t, 'https://exemple.com', LIDS[GODWIN]);
            if (!await t.deletes(word)) return 'gros mot laissé';
            if (!await t.deletes(link)) return 'lien laissé';
            await t.receive(text('.resetlink'), { chat: GROUP, participant: LIDS[SELF], fromMe: true });
            return await t.until(() => t.said(GROUP, /NOUVEAULIEN/)) || 'resetlink refusé';
        }]
    })),
    {
        name: 'groupe masqué : je peux régler .welcome sans être admin',
        lives: [async (t) => {
            masked(t, { me: null });
            await t.receive(text('.welcome on'), { chat: GROUP, participant: LIDS[SELF], fromMe: true });
            return t.until(() => !!t.json('userGroupData.json').welcome[GROUP]);
        }]
    },
    // --- 9
    {
        name: 'exclusion refusée par WhatsApp : le bot le dit (kick, promote, demote)',
        lives: [async (t) => {
            t.world.refused = { [PAUL]: '406' };
            for (const command of ['kick', 'promote', 'demote']) {
                const from = t.sent.length;
                await t.mine(tagging(`.${command} @22890000003`, PAUL), GROUP);
                await t.until(() => t.sent.length > from);
                await t.wait(200);
                const reply = t.sent.slice(from).map((s) => s.text).join(' | ');
                if (/success|PROMOTION|DEMOTION/.test(reply) || !/refus/i.test(reply)) return `${command} : ${reply}`;
            }
            const from = t.sent.length;
            await t.mine(tagging('.kick @22890000002 @22890000003', AWA, PAUL), GROUP);
            await t.until(() => t.sent.length > from);
            await t.wait(200);
            const reply = t.sent.slice(from).map((s) => s.text).join('\n');
            return /@22890000002[^\n]*(exclu|kicked)/.test(reply) && /refus[^\n]*@22890000003|@22890000003[^\n]*refus/i.test(reply) || reply;
        }]
    },
    {
        name: 'exclusion automatique refusée : le bot ne dit pas « exclu » (antilink, antibadword, antitag, warn)',
        lives: [async (t) => {
            t.world.refused = { [PAUL]: '403' };
            await t.ask('.antilink set kick', GROUP);
            await t.ask(text('.antibadword set kick'), GROUP);
            await t.ask('.antitag set kick', GROUP);
            const from = t.sent.length;
            for (const words of ['https://exemple.com', 'you idiot', tagging('tous', SELF, GODWIN, AWA, PAUL)]) await say(t, words, PAUL);
            for (let i = 0; i < 3; i++) await t.ask(tagging('.warn @22890000003', PAUL), GROUP);
            await t.until(() => t.calls.filter(([name]) => name === 'groupParticipantsUpdate').length >= 4);
            await t.wait(300);
            const reply = t.sent.slice(from).map((s) => s.text).join('\n');
            if (/has been (kicked|removed)|a été exclu/.test(reply)) return reply;
            return (reply.match(/pas pu exclure/g) || []).length >= 4 || reply;
        }]
    },
    {
        name: 'exclusion refusée après 3 avertissements : le compte des avertissements reste',
        lives: [async (t) => {
            t.world.refused = { [PAUL]: '403' };
            await t.ask('.antilink set warn', GROUP);
            for (let i = 0; i < 3; i++) await say(t, 'https://exemple.com', PAUL);
            await t.until(() => t.said(GROUP, /pas pu exclure/));
            t.world.refused = {};
            await say(t, 'https://exemple.com', PAUL);
            return t.until(() => t.said(GROUP, /a été exclu/));
        }]
    },
    // --- 10
    {
        name: '.vv coupé : la vue unique est gardée, pas envoyée, et .vv en réponse la retrouve',
        lives: [async (t) => {
            await t.ask('.vv off');
            await t.receive(viewOnce('GARDEE'), { chat: GODWIN, id: 'GARDEE' });
            await t.wait(300);
            await t.ask('.vv on');
            return !t.sent.some((s) => s.file.includes('MEDIA-GARDEE')) || 'envoyée malgré .vv off';
        }, async (t) => {
            await t.wait(300);
            if (t.sent.some((s) => s.file.includes('MEDIA-GARDEE'))) return 'envoyée au redémarrage';
            t.world.noMedia = true; // le média de WhatsApp a expiré : seule la copie gardée peut servir
            await t.mine({ extendedTextMessage: { text: '.vv', contextInfo: { stanzaId: 'GARDEE', participant: GODWIN, quotedMessage: viewOnce('GARDEE') } } }, GODWIN);
            return await t.gets(GODWIN, 'GARDEE') || 'pas retrouvée';
        }]
    },
    {
        name: '.vv coupé : un téléchargement interrompu est repris au redémarrage',
        lives: [async (t) => {
            await t.ask('.vv off');
            t.world.noMedia = true;
            await t.receive(viewOnce('GARDEE'), { chat: GODWIN, id: 'GARDEE' });
            await t.wait(200);
            return true;
        }, async (t) => {
            await t.wait(400);
            t.world.noMedia = true;
            await t.mine({ extendedTextMessage: { text: '.vv', contextInfo: { stanzaId: 'GARDEE', participant: GODWIN, quotedMessage: viewOnce('GARDEE') } } }, GODWIN);
            return await t.gets(GODWIN, 'GARDEE') && !t.sent.some((s) => s.to === SELF && s.file);
        }]
    },
    {
        name: '.sup coupé : rien n\'est envoyé quand un message est supprimé',
        lives: [async (t) => {
            await t.ask('.sup off');
            await t.receive(image('M1'), { chat: GODWIN, id: 'M1' });
            await t.revoke('M1', { chat: GODWIN });
            await t.wait(400);
            return !t.sent.some((s) => s.file.includes('MEDIA-M1'));
        }]
    },
    // --- Appels et mentions (26/12/2026)
    // --- 16 : rien d'important seulement en mémoire
    {
        name: 'morpion : la partie continue après chaque redémarrage, jusqu\'à la victoire',
        lives: [async (t) => {
            await t.ask('.mode public');
            await say(t, '.ttt', GODWIN);
            await t.until(() => t.said(GROUP, /Waiting for opponent/));
            return true;
        }, async (t) => {
            await say(t, '.ttt', AWA);
            if (!await t.until(() => t.said(GROUP, /Game Started/))) return 'salle d\'attente perdue';
            for (const [who, cell] of [[GODWIN, '1'], [AWA, '4'], [GODWIN, '2']]) { await say(t, cell, who); await t.wait(80); }
            return true;
        }, async (t) => {
            await say(t, '2', AWA);
            if (!await t.until(() => t.said(GROUP, /already taken/))) return 'cases perdues';
            await say(t, '5', AWA);
            await t.wait(80);
            await say(t, '3', GODWIN);
            if (!await t.until(() => t.said(GROUP, /@22890000001 wins/))) return t.sent.at(-1)?.text;
            const from = t.sent.length;
            await say(t, '.ttt', GODWIN);
            return await t.until(() => t.said(GROUP, /Waiting for opponent/, from)) || 'partie finie mais pas effacée';
        }, async (t) => {
            // une salle d'attente ne bloque personne pour toujours
            await say(t, 'surrender', GODWIN);
            await t.wait(200);
            const from = t.sent.length;
            await say(t, '.ttt', GODWIN);
            return await t.until(() => t.said(GROUP, /Waiting for opponent/, from)) || 'impossible de quitter la salle d\'attente';
        }, async (t) => {
            t.advance(25 * 60);
            await say(t, '.ttt', GODWIN);
            return await t.until(() => t.said(GROUP, /Waiting for opponent/)) || 'une partie abandonnée depuis un jour bloque encore';
        }]
    },
    {
        name: 'pendu : mot, lettres et erreurs gardés après un redémarrage, puis partie effacée à la fin',
        lives: [async (t) => {
            await t.ask('.hangman', GROUP);
            await t.ask('.guess z', GROUP); // dans aucun des mots
            return true;
        }, async (t) => {
            const from = t.sent.length;
            await t.ask('.guess z', GROUP);
            if (!t.said(GROUP, /already guessed "z"/, from)) return `lettre oubliée : ${t.sent.at(-1).text}`;
            await t.ask('.guess q', GROUP);
            if (!t.said(GROUP, /4 tries left/, from)) return `erreurs oubliées : ${t.sent.at(-1).text}`;
            for (const letter of 'abcdehijmnoprstvw') await t.ask(`.guess ${letter}`, GROUP);
            return t.said(GROUP, /Congratulations/, from) || t.said(GROUP, /Game over/, from) || 'partie jamais finie';
        }, async (t) => {
            await t.ask('.guess a', GROUP);
            return t.said(GROUP, /No game in progress/) || 'la partie finie est revenue';
        }]
    },
    {
        name: 'questions .bot : chaque sorte de question attend sa réponse après un redémarrage, une seule fois, et 5 minutes au plus',
        lives: [async (t) => {
            await t.knows();
            t.emit('contacts.upsert', [{ id: PAUL, name: 'Awa Coiffure' }]);
            await t.wait(1300);
            for (const [id, jid] of [['G1', GODWIN], ['G2', GODWIN], ['A1', AWA]]) await t.receive(image(id, { caption: `statut ${id}` }), { ...statusOf(jid), id });
            await t.mine('.bot refuse les appels sauf ceux de Awa'); // deux contacts : une liste
            await t.until(() => t.said(SELF, /Plusieurs résultats/));
            await t.mine('.bot envoie-moi les 2 derniers statuts', GROUP); // une question, dans une autre discussion
            return await t.until(() => t.said(GROUP, /De qui/)) || t.sent.at(-1)?.text;
        }, async (t) => {
            await t.mine('Godwin', GROUP);
            if (!await t.gets(SELF, 'G1') || !await t.gets(SELF, 'G2')) return `question « de qui » perdue : ${t.sent.at(-1)?.text}`;
            const list = await t.mine('9');
            if (!await t.until(() => t.said(SELF, /pas dans la liste/))) return 'liste perdue';
            await t.mine('1');
            return await t.until(() => t.said(SELF, /Je refuse les appels, sauf ceux de Awa/)) || t.sent.at(-1)?.text;
        }, async (t) => {
            const from = t.sent.length;
            await t.mine('1'); // déjà répondu : ne recommence pas
            await t.mine('Godwin', GROUP);
            await t.wait(500);
            if (t.sent.length !== from) return `refait : ${t.sent.at(-1).text}`;
            await t.mine('.bot republie les statuts de Godwin');
            return await t.until(() => t.said(SELF, /Combien/)) || t.sent.at(-1)?.text;
        }, async (t) => {
            t.advance(6);
            const from = t.sent.length;
            await t.mine('1');
            await t.wait(600);
            return t.sent.length === from && !t.calls.some(([name]) => name === 'relayMessage') || 'répond à une question de plus de 5 minutes';
        }]
    },
    {
        name: 'mention : coupée au départ ; une seule réponse par personne et par heure, même après un redémarrage',
        lives: [async (t) => {
            const hi = () => t.sent.filter((s) => s.text === 'Hi').length;
            const call = async (from) => { await t.receive(tagging(`@${A} salut`, SELF), typeof from === 'string' ? inGroup(from) : from); await t.wait(300); };
            await call(GODWIN);
            if (hi()) return 'répond sans avoir été activée';
            await t.ask('.mention on');
            // deux mentions en même temps, puis une autre sous son identifiant masqué dans un autre groupe
            await Promise.all([call(GODWIN), call(GODWIN)]);
            await call({ chat: '1203630000002@g.us', participant: LIDS[GODWIN] });
            if (hi() !== 1) return `${hi()} réponses à la même personne`;
            await call(AWA);
            return hi() === 2 || 'pas de réponse à une autre personne';
        }, async (t) => {
            const hi = () => t.sent.filter((s) => s.text === 'Hi').length;
            const call = async (from) => { await t.receive(tagging(`@${A} salut`, SELF), inGroup(from)); await t.wait(300); };
            await call(GODWIN);
            if (hi()) return 'répond encore après un redémarrage';
            t.advance(61);
            await call(GODWIN);
            return hi() === 1 || 'ne répond plus une heure après';
        }]
    },
    {
        name: 'anticall : coupé au départ',
        lives: [async (t) => {
            t.emit('call', [{ id: 'C1', from: GODWIN, chatId: GODWIN, status: 'offer', date: new Date() }]);
            await t.wait(600);
            return !t.calls.some(([name]) => name === 'rejectCall') || 'appel refusé sans demande';
        }]
    },
    {
        name: 'anticall : refuse seulement, sans blocage ni message, et me prévient une seule fois avec le nom et l\'heure',
        lives: [async (t) => {
            await t.knows();
            await t.ask('.anticall on');
            const from = t.sent.length;
            // en @lid, comme WhatsApp l'envoie souvent ; puis les autres signaux du même appel
            for (const status of ['offer', 'ringing', 'terminate']) {
                t.emit('call', [{ id: 'C1', from: LIDS[GODWIN], callerPn: GODWIN, chatId: LIDS[GODWIN], status, date: new Date('2026-12-26T14:32:10Z') }]);
            }
            if (!await t.until(() => t.said(SELF, /^📵 Appel refusé de Godwin à 14h32$/, from))) return `pas prévenu : ${JSON.stringify(t.sent.slice(from))}`;
            // un appel déjà fini quand le bot revient, et un appel que je passe moi-même
            t.emit('call', [{ id: 'C2', from: AWA, chatId: AWA, status: 'offer', offline: true, date: new Date() }]);
            t.emit('call', [{ id: 'C3', from: SELF, chatId: SELF, status: 'offer', date: new Date() }]);
            await t.wait(800);
            const refused = t.calls.filter(([name]) => name === 'rejectCall').map(([, id]) => id).join();
            if (refused !== 'C1') return `appels refusés : ${refused}`;
            if (t.sent.length !== from + 1) return `trop de messages : ${JSON.stringify(t.sent.slice(from).map((s) => [s.to, s.text]))}`;
            return !t.calls.some(([name]) => name === 'updateBlockStatus') || 'quelqu\'un a été bloqué';
        }]
    },
    {
        name: 'anticall : si WhatsApp ne confirme pas le refus, je le sais',
        lives: [async (t) => {
            await t.ask('.anticall on');
            t.fakeSocket().rejectCall = async () => { throw new Error('Timed Out'); };
            const from = t.sent.length;
            t.emit('call', [{ id: 'C1', from: PAUL, chatId: PAUL, status: 'offer', date: new Date('2026-12-26T08:05:00Z') }]);
            await t.until(() => t.sent.length > from);
            const said = t.sent.slice(from).map((s) => s.text).join('\n');
            return /\+22890000003 à 08h05/.test(said) && /pas confirmé/.test(said) && !/Appel refusé/.test(said) || said || 'aucun message';
        }]
    },
    {
        name: 'anticall : « refuse les appels sauf ceux de … », puis « accepte de nouveau les appels », même après un redémarrage',
        lives: [async (t) => {
            await t.knows();
            await t.mine('.bot refuse les appels sauf ceux de awa');
            return await t.until(() => t.said(SELF, /refuse les appels, sauf ceux de Awa/i)) || JSON.stringify(t.sent.at(-1)?.text);
        }, async (t) => {
            const call = (id, from) => t.emit('call', [{ id, from, chatId: from, status: 'offer', date: new Date() }]);
            const refused = () => t.calls.filter(([name]) => name === 'rejectCall').map(([, id]) => id).join();
            call('C1', LIDS[AWA]);
            call('C2', GODWIN);
            await t.until(() => refused());
            await t.wait(300);
            if (refused() !== 'C2') return `refusés : ${refused()}`;
            const from = t.sent.length;
            await t.mine('.bot accepte de nouveau les appels');
            if (!await t.until(() => t.said(SELF, /J'accepte de nouveau les appels/, from))) return JSON.stringify(t.sent.slice(from).map((s) => s.text));
            call('C3', GODWIN);
            await t.wait(600);
            if (refused() !== 'C2') return 'refusé alors que je les accepte';
            await t.mine('.bot refuse mes appels');
            await t.until(() => t.said(SELF, /Je refuse les appels[\s\S]*Toujours acceptés : Awa/, from));
            call('C4', GODWIN);
            return await t.until(() => refused() === 'C2,C4') || `à la fin : ${refused()} ${t.sent.at(-1).text}`;
        }]
    },
    {
        name: 'anticall : une personne introuvable, rien n\'est changé et je le sais',
        lives: [async (t) => {
            await t.knows();
            await t.mine('.bot refuse les appels sauf ceux de maman');
            if (!await t.until(() => t.said(SELF, /Aucun contact trouvé pour « maman »/))) return t.sent.at(-1)?.text;
            t.emit('call', [{ id: 'C1', from: GODWIN, chatId: GODWIN, status: 'offer', date: new Date() }]);
            await t.wait(600);
            return !t.calls.some(([name]) => name === 'rejectCall') || 'appel refusé quand même';
        }]
    }
];

if (process.argv[2] === '--phase') {
    const { index, step } = JSON.parse(process.argv[3]);
    const bug = BUGS[index];
    live({ step: `vie${step}`, later: step ? bug.later : 0, prepare: bug.before?.[step] }, async ({ open, result }) => {
        const t = await open(A, true);
        result.verdict = await bug.lives[step](t);
        result.sent = t.sent.slice(-6).map((s) => `${s.to} ${s.text || s.caption || (s.file ? '(média)' : JSON.stringify(s.delete || {}))}`.slice(0, 250));
    });
} else main();

async function main() {
    const words = process.argv.slice(2).map((word) => word.toLowerCase());
    const { slot, life } = bench(__filename);
    let passed = 0, failed = 0;
    await Promise.all(BUGS.map((bug, index) => (words.length && !words.some((word) => bug.name.toLowerCase().includes(word)) ? null : slot(async (accounts) => {
        for (let step = 0; step < bug.lives.length; step++) {
            const { verdict, crash, sent, logs } = await life(accounts, { index, step });
            if (verdict === true) continue;
            failed++;
            console.log(`ÉCHEC  ${bug.name}${typeof verdict === 'string' ? ` : ${verdict.slice(0, 300)}` : ''}`);
            if (process.env.DETAIL || crash) console.log(JSON.stringify({ vie: step + 1, crash, sent, logs }, null, 1));
            return;
        }
        passed++;
        console.log(`OK     ${bug.name}`);
    }))));
    console.log(`\ntotal : ${passed} réussis, ${failed} échecs`);
    process.exit(failed ? 1 : 0);
}
