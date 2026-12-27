// Statut pour certaines personnes et listes (lot 3.1) : phrases, « oui » obligatoire, noms introuvables, réglages du
// téléphone, suppression, redémarrage, deux utilisateurs séparés. Aucun vrai statut : WhatsApp est faux.
//
//   node tests/statutcible.test.js            tout
//   node tests/statutcible.test.js liste      les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const { B, pn, SELF, GROUP, AWA, GODWIN, PAUL } = require('./banc');
const { asks, onlyMe, run } = require('./lot2');
const { posts, to, replying, photo, clip, people, privacy, statusFrom } = require('./statuts');

const send = (more) => ({ action: 'post_send', refused: undefined, ...more });
const only = (...names) => send({ only: names.map((name) => ({ name })), except: undefined });
const except = (...names) => send({ except: names.map((name) => ({ name })), only: undefined, everyone: true });
const PHRASES = [
    ['publie ça en statut seulement pour Awa et Paul', only('Awa', 'Paul')], ['publi sa en statu slmt pr Awa ac Paul', only('Awa', 'Paul')], ['poste ça juste pour Awa stp', only('Awa')],
    ['publie ça en statut à Awa', only('Awa')], ['partage ça en statut avec ma famille', only('famille')], ['mets ça en statut que pour Awa', only('Awa')], ['seulement pour Awa, publie ça en statut', only('Awa')],
    ['publie ça pour que seulement Awa voie', only('Awa')], ['publie ça en statut, visible seulement par Awa', only('Awa')], ['post this on my status only for Awa', only('Awa')],
    ['publie en statut pour Awa et Paul : on se voit ce soir', { ...only('Awa', 'Paul'), words: 'on se voit ce soir' }], ['publie seulement pour la liste clients : promo', send({ only: [{ name: 'clients', kind: 'list' }], words: 'promo' })],
    ['publie ça avec ma signature seulement pour Awa', { ...only('Awa'), signed: true }], ['publie ça uniquement pour +228 90 00 00 01', only('+228 90 00 00 01')],
    ['publie ça pour tout le monde sauf ma famille', except('famille')], ['poste sa tlm sof Paul', except('Paul')], ['mets ça en statut sauf Awa', except('Awa')], ['publie ça en statut sans Paul ni Awa', except('Paul', 'Awa')],
    ['publie ça en statut mais pas pour Paul', except('Paul')], ['publie ça en statut mais cache-le à Paul', except('Paul')], ['publie ça sans que Paul voie', except('Paul')], ['publie ça en statut, que Paul ne voie pas', except('Paul')],
    ['publie ça en statut mais Paul ne doit pas le voir', except('Paul')], ['publie ça pour mes contacts sauf Paul', except('Paul')],
    // « mes amis » n'est jamais tout le monde
    ['publie ça pour mes amis sauf Paul', send({ only: [{ name: 'amis' }], except: [{ name: 'Paul' }], everyone: undefined })],
    ['publie ça en statut sauf', send({ refused: 'who' })], ['publie ça en statut seulement', send({ refused: 'who' })], ['ne publie pas ça', null], ['ne publie pas ça pour Awa', null],
    ['crée la liste famille avec Awa, Paul et Godwin', { action: 'lists_create', list: 'famille', people: [{ name: 'Awa' }, { name: 'Paul' }, { name: 'Godwin' }] }], ['cree list clients avec Awa', { action: 'lists_create', list: 'clients' }],
    ['liste famille : Awa, Paul', { action: 'lists_create', list: 'famille', people: [{ name: 'Awa' }, { name: 'Paul' }] }], ['crée la liste famille', { action: 'lists_create', refused: 'people' }],
    ['ajoute Paul à la liste famille', { action: 'lists_add', list: 'famille', people: [{ name: 'Paul' }] }], ['mets Paul ds ma list famille', { action: 'lists_add', list: 'famille' }], ['enleve Paul de la liste famille', { action: 'lists_remove', list: 'famille' }],
    ['supprime la liste famille', { action: 'lists_erase', list: 'famille' }], ['mes listes', { action: 'lists_show', list: undefined }], ['qui est dans la liste famille ?', { action: 'lists_show', list: 'famille' }],
    // --- pièges : ces phrases sont à d'autres fonctions
    ['publie ça en statut', { action: 'command', name: 'signature' }], ['publie en statut : seulement pour vous ce soir', { action: 'command', name: 'signature' }], ['mets ça en statut avec mon nom', { proposed: 'command' }],
    ['partage mon dernier statut avec Awa', { action: 'status_send' }], ['republie le dernier statut de Paul', { action: 'repost' }], ['republie ce statut', { action: 'repost' }],
    ['montre la liste des admins', null], ['enregistre les statuts de tout le monde sauf Paul', { action: 'status_save' }], ['refuse les appels sauf ceux de Paul', { action: 'calls' }]
];

const ASK = /^Publier ce texte pour 2 personnes : (?:Awa et Godwin|Godwin et Awa) \?\n\nRéponds \*oui\* \(5 minutes\)\.$/;
const TESTS = [
    {
        name: 'seulement pour : rien sans « oui », même après un redémarrage, puis exactement ces personnes',
        lives: [async (t) => {
            await people(t);
            const question = await asks(t, replying('.bot publie ça en statut seulement pour Awa et Godwin', { conversation: 'Soirée chez moi' }));
            if (!ASK.test(question)) return question;
            // « ok », « oui Awa » ne sont pas un oui
            for (const words of ['ok', 'oui Awa', '👍']) await t.mine(words);
            await t.mine('oui', GROUP);
            return posts(t).length === 0 || 'publié sans oui';
        }, async (t) => {
            const done = await asks(t, 'oui');
            if (!/^✅ Statut publié pour 2 personnes : (?:Awa et Godwin|Godwin et Awa)\.$/.test(done)) return done;
            const [post] = posts(t);
            if (posts(t).length !== 1 || post.text !== 'Soirée chez moi' || !to(post, AWA, GODWIN)) return JSON.stringify(posts(t));
            await t.mine('oui');
            return posts(t).length === 1 && onlyMe(t) || 'publié deux fois';
        }]
    },
    {
        name: 'sauf : la personne exclue ne le reçoit jamais ; un nom introuvable ou ambigu ne publie rien',
        lives: [async (t) => {
            await people(t);
            const missing = await asks(t, '.bot publie en statut pour tout le monde sauf Zorblax : coucou');
            if (!/^❌ Rien publié\. Aucun contact trouvé pour « Zorblax »/.test(missing)) return missing;
            await t.mine('oui');
            const family = await asks(t, '.bot publie en statut pour tout le monde sauf ma famille : coucou');
            if (!/^❌ Rien publié\. Tu n'as pas de liste « famille »/.test(family)) return family;
            await t.mine('oui');
            const half = await asks(t, '.bot publie en statut pour Awa et Zorblax : coucou');
            if (!/^❌ Rien publié\. Aucun contact trouvé/.test(half)) return half;
            await t.mine('oui');
            if (posts(t).length) return 'publié malgré un nom introuvable';
            const two = await asks(t, '.bot publie en statut sauf Esi : coucou');
            if (!/^Plusieurs résultats pour « Esi »/.test(two)) return two;
            await t.mine('oui');
            if (posts(t).length) return 'publié malgré un nom ambigu';
            const at = /(\d)\. .*Esi Boutique/.exec(two)[1];
            const question = await asks(t, at);
            if (!/^Publier ce texte pour 5 personnes : .*, sauf Esi Boutique \?/.test(question) || /: [^?]*Esi Boutique[^?]*, sauf/.test(question)) return question;
            const done = await asks(t, 'oui');
            const [post] = posts(t);
            return /^✅ Statut publié pour 5 personnes/.test(done) && posts(t).length === 1 && !post.jids.includes(pn('22890000006')) && post.jids.length === 6 && onlyMe(t) || `${done} ${JSON.stringify(post)}`;
        }]
    },
    {
        name: 'nom introuvable : le bot demande qui c\'est, même après un redémarrage ; le bon nom reprend la demande, sans rien publier avant « oui »',
        lives: [async (t) => {
            await people(t);
            const missing = await asks(t, '.bot publie en statut seulement pour Awa et Zorblax : coucou');
            return /^❌ Rien publié\. Aucun contact trouvé pour « Zorblax »\.\n\nC'est qui \? Réponds avec son nom ou son numéro/.test(missing) || missing;
        }, async (t) => {
            await people(t); // le faux WhatsApp repart à vide
            const lost = await asks(t, 'Zorblix');
            if (!/^❌ Rien publié\. Aucun contact trouvé pour « Zorblix »/.test(lost)) return lost;
            const two = await asks(t, 'Esi');
            if (!/^Plusieurs résultats pour « Esi »/.test(two)) return two;
            const question = await asks(t, /(\d)\. .*Esi Boutique/.exec(two)[1]);
            if (!/^Publier ce texte pour 2 personnes : Awa et Esi Boutique \?/.test(question) || posts(t).length) return question;
            await asks(t, 'non');
            await asks(t, '.bot publie en statut sauf Zorblax : coucou');
            const kofi = await asks(t, 'Kofi');
            if (!/^Publier ce texte pour 5 personnes : .*, sauf Kofi \?/.test(kofi) || posts(t).length) return kofi;
            await asks(t, 'oui');
            const [post] = posts(t);
            return posts(t).length === 1 && post.jids.length === 6 && !post.jids.includes(pn('22890000004')) && onlyMe(t) || JSON.stringify(posts(t));
        }]
    },
    {
        name: 'réglages du téléphone : une personne exclue le reste, même demandée, même exclue entre la question et le « oui »',
        lives: [async (t) => {
            await people(t);
            await privacy(t, 1, AWA);
            const none = await asks(t, '.bot publie en statut seulement pour Awa : coucou');
            if (!/^❌ Rien publié : personne de ta demande ne peut le voir\.\n⚠️ Awa ne le verra pas : tes réglages de statut ne le permettent pas\.$/.test(none)) return none;
            const both = await asks(t, '.bot publie en statut seulement pour Awa et Godwin : coucou');
            if (!/^Publier ce texte pour 1 personne : Godwin \?\n⚠️ Awa ne le verra pas/.test(both)) return both;
            await privacy(t, 1, AWA, GODWIN);
            const changed = await asks(t, 'oui');
            if (!/^❌ Rien publié : personne/.test(changed) || posts(t).length) return changed;
            await privacy(t, 0, GODWIN);
            const allowed = await asks(t, '.bot publie en statut pour tout le monde sauf Awa : coucou');
            if (!/^Publier ce texte pour 1 personne : Godwin, sauf Awa \?/.test(allowed)) return allowed;
            await asks(t, 'oui');
            return posts(t).length === 1 && to(posts(t)[0], GODWIN) || JSON.stringify(posts(t));
        }]
    },
    {
        name: 'listes : créer, compléter, s\'en servir après un redémarrage, enlever, supprimer',
        lives: [async (t) => {
            await people(t);
            const made = await asks(t, '.bot crée la liste famille avec Awa et Godwin');
            if (!/^✅ Liste créée\.\n📋 \*famille\* \(2 personnes\) : Awa et Godwin\n/.test(made)) return made;
            const again = await asks(t, '.bot crée la liste Famille avec Awa');
            if (!/existe déjà : Awa et Godwin/.test(again)) return again;
            const added = await asks(t, '.bot ajoute Kofi à la liste famille');
            if (!/^✅ Ajouté : Kofi\.\n📋 \*famille\* \(3 personnes\)/.test(added)) return added;
            const lost = await asks(t, '.bot ajoute Zorblax à la liste famille');
            return /^Aucun contact trouvé/.test(lost) || lost;
        }, async (t) => {
            await people(t);
            // une faute dans le nom de la liste ; la question montre qui
            const question = await asks(t, '.bot publie en statut pour tout le monde sauf ma famile : surprise');
            if (!/^Publier ce texte pour 3 personnes : .*, sauf Awa, Godwin et Kofi \?/.test(question)) return question;
            await asks(t, 'oui');
            const [post] = posts(t);
            if (!to(post, PAUL, pn('22890000005'), pn('22890000006'))) return JSON.stringify(post);
            const gone = await asks(t, '.bot enlève Godwin de la liste famille');
            if (!/^✅ Enlevé : Godwin\.\n📋 \*famille\* \(2 personnes\) : Awa et Kofi$/.test(gone)) return gone;
            const only = await asks(t, '.bot publie en statut seulement pour ma famille : à table');
            if (!/^Publier ce texte pour 2 personnes : (?:Awa et Kofi|Kofi et Awa) \?/.test(only)) return only;
            const erased = await asks(t, '.bot supprime la liste famille');
            if (!/^🗑️ Liste « famille » supprimée\. Elle contenait : Awa et Kofi\.$/.test(erased)) return erased;
            const empty = await asks(t, '.bot mes listes');
            return /^Tu n'as pas encore de liste/.test(empty) && onlyMe(t) || empty;
        }]
    },
    ...[['texte', { conversation: 'mot doux' }], ['photo', photo('PH')], ['vidéo', clip('VI')]].map(([kind, content]) => ({
        name: `suppression (${kind}) : par phrase après un redémarrage, et depuis le téléphone, chez ceux qui l'ont reçu`,
        lives: [async (t) => {
            await people(t);
            for (const _ of [1, 2]) {
                const question = await asks(t, replying('.bot publie ça en statut seulement pour Awa', content));
                if (!/^Publier (?:ce texte|cette photo|cette vidéo) pour 1 personne : Awa \?/.test(question)) return question;
                const done = await asks(t, 'oui');
                if (done !== '✅ Statut publié pour 1 personne : Awa.') return done;
                t.advance(1);
            }
            if (posts(t).length !== 2 || posts(t).some((post) => !to(post, AWA))) return JSON.stringify(posts(t));
            t.keep(posts(t).map((post) => post.id));
            return true;
        }, async (t) => {
            const [first, second] = t.kept();
            const done = await asks(t, '.bot supprime mon dernier statut').catch((error) => error.message);
            const revoked = (id) => t.sent.filter((s) => s.to === 'status@broadcast' && s.delete?.id === id);
            if (revoked(second).length !== 1 || !to({ jids: revoked(second)[0].options.statusJidList }, AWA) || revoked(first).length) return `phrase : ${done}`;
            await t.revoke(first, { chat: 'status@broadcast', fromMe: true, participant: SELF });
            if (!await t.deletes(first)) return 'supprimé au téléphone, pas chez Awa';
            return to({ jids: revoked(first)[0].options.statusJidList }, AWA) || 'mauvaises personnes';
        }]
    })),
    {
        name: 'le statut de quelqu\'un d\'autre, republié pour une seule personne ; une vue unique, jamais',
        lives: [async (t) => {
            await people(t);
            const id = await statusFrom(t, GODWIN, { conversation: 'Citation du jour' });
            const question = await asks(t, replying('.bot republie ce statut seulement pour Awa', { conversation: 'Citation du jour' }, { id, from: GODWIN, status: true }));
            if (!/^Publier ce statut pour 1 personne : Awa \?/.test(question)) return question;
            const done = await asks(t, 'oui');
            if (done !== '✅ Statut publié pour 1 personne : Awa.' || !to(posts(t)[0], AWA)) return done;
            const secret = await asks(t, replying('.bot publie ça en statut seulement pour Awa', { viewOnceMessageV2: { message: photo('VO', { viewOnce: true }) } }));
            return /^❌ Rien publié : c'est une vue unique/.test(secret) && posts(t).length === 1 || secret;
        }]
    },
    {
        name: 'deux utilisateurs : chacun ses listes, sa question et ses statuts',
        both: true,
        lives: [async (t, u) => {
            await people(t);
            await people(u);
            await asks(t, '.bot crée la liste famille avec Awa');
            const other = await asks(u, '.bot mes listes', undefined, pn(B));
            if (!/^Tu n'as pas encore de liste/.test(other)) return other;
            const question = await asks(t, '.bot publie en statut seulement pour ma famille : à nous');
            if (!/pour 1 personne : Awa/.test(question)) return question;
            await u.mine('oui', pn(B));
            await t.wait(200);
            if (posts(t).length || posts(u).length) return 'le oui de l\'un a publié chez l\'autre';
            await asks(t, 'oui');
            return posts(t).length === 1 && !posts(u).length && onlyMe(t) && onlyMe(u, pn(B)) || 'mauvais compte';
        }]
    }
];

run(__filename, TESTS, PHRASES);
