// Sorties discrètes (lot 2.5) : phrases, liste, alertes, redémarrage, deux utilisateurs séparés.
//
//   node tests/sorties.test.js            tout
//   node tests/sorties.test.js alerte     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { B, pn, SELF, GROUP, AWA, GODWIN, PAUL } = require('./banc');
const { asks, onlyMe, run, arrives } = require('./lot2');

const LEFT = ['left'], ALL = ['left', 'admin', 'name', 'photo'];
const show = (moves, more) => ({ action: 'moves_show', moves, target: undefined, place: undefined, period: undefined, refused: undefined, ...more });
const add = (moves, more) => ({ action: 'radar_add', moves, target: undefined, place: undefined, refused: undefined, ...more });
const off = (moves, more) => ({ action: 'radar_off', moves, place: undefined, ...more });

const PHRASES = [
    ['qui a quitté le groupe ?', show(LEFT)], ['ki a kitté le groupe', show(LEFT)], ['qui est parti du groupe hier stp', show(LEFT, { period: 'hier' })], ['qui a quitté le groupe Famille cette semaine', show(LEFT, { place: 'Famille', period: 'cette semaine' })],
    ['c\'est qui qui s\'est barré du groupe', show(LEFT)], ['qui a été viré ici', show(LEFT, { place: 'here' })], ['qui a viré Paul du groupe', show(LEFT, { target: 'Paul' })], ['Awa a quitté le groupe ?', show(LEFT, { target: 'Awa' })],
    ['montre-moi les départs de ce groupe', show(LEFT, { place: 'here' })], ['qui a quitté mes groupes aujourd\'hui', show(LEFT, { place: 'all', period: 'aujourd\'hui' })],
    ['qui est devenu admin', show(['admin'])], ['les nouveaux admins du groupe', show(['admin'])], ['qui a changé le nom du groupe', show(['name'])], ['qui a changé la photo du groupe', show(['photo'])], ['qu\'est-ce qui a changé dans le groupe', show(ALL)],
    ['préviens-moi quand quelqu\'un part', add(LEFT)], ['previen moi kan kelkun kitte le groupe', add(LEFT)], ['préviens-moi quand quelqu\'un quitte le groupe Famille', add(LEFT, { place: 'Famille' })], ['quand quelqu\'un part préviens-moi', add(LEFT)],
    ['préviens-moi si quelqu\'un devient admin', add(['admin'])], ['préviens-moi si on change le nom du groupe', add(['name'])], ['préviens-moi si la photo du groupe change', add(['photo'])], ['préviens-moi de tout ce qui change dans ce groupe', add(ALL, { place: 'here' })],
    ['surveille le groupe Famille', add(ALL, { place: 'Famille' })], ['arrête de me prévenir quand quelqu\'un part', off(LEFT)], ['ne me préviens plus des départs', off(LEFT)], ['arrête de surveiller le groupe Famille', off(ALL, { place: 'Famille' })],
    ['qui a rejoint le groupe', { action: 'moves_show', refused: 'joined' }], ['préviens-moi quand quelqu\'un rejoint le groupe', { action: 'radar_add', refused: 'joined' }],
    // --- pièges : ces phrases sont à d'autres fonctions
    ['qui sont les admins', { action: 'command', name: 'staff' }], ['change le nom du groupe en Famille', { action: 'command', name: 'setgname' }], ['active le message d\'au revoir', { action: 'command', name: 'goodbye' }],
    ['quitte le groupe', { action: 'moves_show', refused: 'leave' }], ['exclus Paul', null], ['Paul est parti en voyage', null], ['qui a supprimé mon message', null],
    ['préviens-moi si quelqu\'un dit départ', { action: 'radar_add', word: 'départ', moves: undefined }], ['arrête de me prévenir', { action: 'radar_off', all: true }], ['mes alertes', { action: 'radar_list' }]
];

const GONE = 32, OUT = 28, ADMIN = 29, NAME = 21, PHOTO = 22;
const alerts = (t) => t.sent.filter((s) => /^(?:🚪|👑|✏️|🖼️)/u.test(s.text || ''));
const admin = (t, yes = true) => { t.world.group.participants[0].admin = yes ? 'superadmin' : null; };

const TESTS = [
    {
        name: 'la liste : départ, exclusion et par qui, admin, nom, photo ; seulement ce qui est demandé ; après un redémarrage aussi',
        lives: [async (t) => {
            await t.knows();
            const none = await asks(t, '.bot qui a quitté le groupe ?', GROUP);
            if (!/^Aucun départ dans Groupe\.\nJe note ces changements depuis le /.test(none)) return none;
            await t.moves(GONE, [PAUL], PAUL);
            t.advance(1);
            await t.moves(OUT, [GODWIN], AWA);
            await t.moves(ADMIN, [GODWIN], AWA);
            await t.moves(NAME, ['La Team'], AWA);
            await t.moves(PHOTO, ['123'], AWA);
            await t.moves(PHOTO, [], AWA);
            await t.wait(200);
            return alerts(t).length === 0 && onlyMe(t) || 'alerte sans demande';
        }, async (t) => {
            const left = await asks(t, '.bot qui a quitté le groupe ?', GROUP);
            if (!/^\*Départs dans Groupe\*\n\n🚪 .+ : Awa a retiré Godwin du groupe\n🚪 .+ : \S.* a quitté le groupe\n\nJe note/.test(left)) return left;
            if (/admin de ce|Team/.test(left)) return `trop : ${left}`;
            const who = await asks(t, '.bot qui a viré Godwin du groupe ?', GROUP);
            if (!/Awa a retiré Godwin/.test(who) || /a quitté/.test(who)) return who;
            const adm = await asks(t, '.bot qui est devenu admin ?', GROUP);
            if (!/👑 .+ : Awa a nommé Godwin admin/.test(adm)) return adm;
            const all = await asks(t, '.bot qu\'est-ce qui a changé dans mes groupes ?');
            if (!/a changé le nom de Groupe : « La Team »/.test(all) || !/a changé la photo de Groupe/.test(all) || !/a retiré la photo de Groupe/.test(all) || (all.match(/^(?:🚪|👑|✏️|🖼️)/gmu) || []).length !== 6) return all;
            admin(t, false);
            const note = await asks(t, '.bot qui a quitté le groupe ?', GROUP);
            if (!/Tu n'es pas admin de ce groupe : WhatsApp peut me cacher les départs volontaires/.test(note)) return note;
            const joined = await asks(t, '.bot qui a rejoint le groupe ?', GROUP);
            return /^Je note les départs, pas encore les arrivées/.test(joined) && onlyMe(t) || joined;
        }]
    },
    {
        name: 'l\'alerte : départs seulement si c\'est demandé, une fois, jamais les miens ; elle survit à un redémarrage, puis s\'arrête',
        lives: [async (t) => {
            await t.knows();
            await t.moves(GONE, [PAUL], PAUL, { id: 'AVANT' });
            const set = await asks(t, '.bot préviens-moi quand quelqu\'un part', GROUP);
            if (set !== '✅ Je te préviens ici pour les départs, dans Groupe.') return set;
            await t.wait(1100);
            await t.moves(GONE, [GODWIN], GODWIN, { id: 'L1' });
            const text = await arrives(t, /^🚪/);
            if (!/^🚪 Godwin a quitté Groupe, le .+\.$/.test(text)) return `alerte : ${text}`;
            await t.moves(GONE, [GODWIN], GODWIN, { id: 'L1' });   // annoncé deux fois
            await t.moves(OUT, [PAUL], SELF);                      // c'est moi
            await t.moves(ADMIN, [PAUL], AWA);                     // pas demandé
            await t.moves(GONE, [PAUL], PAUL, { chat: '1203630000002@g.us' }); // un autre groupe
            await t.wait(400);
            return alerts(t).length === 1 && onlyMe(t) || alerts(t).map((s) => s.text).join(' // ');
        }, async (t) => {
            await t.moves(OUT, [PAUL, GODWIN], AWA);
            const text = await arrives(t, /^🚪/);
            if (!/^🚪 Awa a retiré \S.* et Godwin de Groupe, le/.test(text)) return `alerte : ${text}`;
            const all = await asks(t, '.bot préviens-moi de tout ce qui change dans ce groupe', GROUP);
            if (!/les départs, les nouveaux admins, les changements de nom et les changements de photo, dans Groupe/.test(all)) return all;
            await t.wait(1100);
            await t.moves(ADMIN, [SELF], AWA);
            const mine = await arrives(t, /^👑/);
            if (!/^👑 Awa t'a nommé admin de Groupe/.test(mine)) return `admin : ${mine}`;
            const list = await asks(t, '.bot mes alertes');
            if (!/• les départs, dans Groupe/.test(list)) return list;
            const stop = await asks(t, '.bot arrête de me prévenir des départs', GROUP);
            if (!/^✅ Je ne surveille plus les départs, dans Groupe.* Il te reste 1 alerte\.$/.test(stop)) return stop;
            const before = alerts(t).length;
            await t.moves(GONE, [GODWIN], GODWIN);
            await t.moves(NAME, ['Encore'], AWA);
            await t.wait(400);
            const after = alerts(t).slice(before);
            return after.length === 1 && /« Encore »/.test(after[0].text) && onlyMe(t) || after.map((s) => s.text).join(' // ') || 'le nom n\'est plus surveillé';
        }]
    },
    {
        name: '.goodbye et le radar des mots marchent toujours, chacun de son côté',
        lives: [async (t) => {
            await t.knows();
            await asks(t, '.bot préviens-moi quand quelqu\'un part', GROUP);
            await asks(t, '.bot préviens-moi si quelqu\'un dit mawulabs');
            await t.wait(1100);
            t.emit('group-participants.update', { id: GROUP, participants: [PAUL], action: 'remove' });
            await t.moves(GONE, [PAUL], PAUL);
            await t.receive({ conversation: 'mawulabs' }, { chat: GROUP, participant: AWA });
            await t.wait(500);
            const words = t.sent.filter((s) => /^📡 .+a écrit/.test(s.text || '')).length;
            return alerts(t).length === 1 && words === 1 && onlyMe(t) || `${alerts(t).length} départs, ${words} mots ; ${onlyMe(t)}`;
        }]
    },
    {
        name: 'deux utilisateurs : ni la liste ni l\'alerte de l\'un chez l\'autre',
        both: true,
        lives: [async (t, u) => {
            const other = pn(B);
            await t.knows();
            await u.knows();
            await asks(t, '.bot préviens-moi quand quelqu\'un part');
            await t.wait(1100);
            await t.moves(GONE, [AWA], AWA);
            await u.moves(OUT, [GODWIN], PAUL);
            await t.wait(400);
            if (alerts(t).length !== 1 || alerts(u).length) return `A : ${alerts(t).length}, B : ${alerts(u).length}`;
            const theirs = await asks(u, '.bot qui a quitté mes groupes ?', other, other);
            if (/Awa/.test(theirs) || !/Godwin/.test(theirs)) return `B voit : ${theirs}`;
            const ours = await asks(t, '.bot qui a quitté mes groupes ?');
            if (!/Awa/.test(ours) || /Godwin/.test(ours)) return `A voit : ${ours}`;
            const list = await asks(u, '.bot mes alertes', other, other);
            return /Je ne surveille rien/.test(list) && onlyMe(t) === true ? onlyMe(u, other) : list;
        }]
    }
];

run(__filename, TESTS, PHRASES);
