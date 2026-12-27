// Le coffre (lot 3.3) : phrases, chaque type de contenu, limite de taille, jamais effacé tout seul, redémarrage, deux utilisateurs.
//
//   node tests/coffre.test.js            tout
//   node tests/coffre.test.js limite     les essais dont le nom contient ce mot ; DETAIL=1 : les réponses du bot
const fs = require('fs');
const path = require('path');
const { A, B, pn, SELF, GROUP, AWA, viewOnce } = require('./banc');
const { asks, replies, onlyMe, run } = require('./lot2');
const { photo, clip, replying, statusFrom } = require('./statuts');

const put = (args) => ({ action: 'vault_put', args, missing: undefined });
const get = (name) => ({ action: 'vault_get', name });
const PHRASES = [
    ['garde ça dans mon coffre sous le nom recettes', put('recettes')], ['gard sa dan mon cofre sou le nom Recettes de maman', put('Recettes de maman')], ['mets cette photo dans mon coffre comme papiers', put('papiers')],
    ['stp range ce statut au coffre sous le nom idées déco', put('idées déco')], ['garde ça sous le nom recettes', put('recettes')], ['garde ça dans mon coffre : recettes', put('recettes')],
    ['garde ça dans mon coffre', { action: 'vault_put', missing: 'words' }], ['mets sa o coffre', { action: 'vault_put', missing: 'words' }],
    ['ouvre mon coffre', { action: 'vault_list' }], ['ouvr mon cofre', { action: 'vault_list' }], ['ya koi ds mon coffre', { action: 'vault_list' }], ['montre-moi mon coffre stp', { action: 'vault_list' }], ['j\'ai quoi dans mon coffre', { action: 'vault_list' }],
    ['sors recettes', get('recettes')], ['sors les recettes', get('recettes')], ['donne-moi papiers voiture', get('papiers voiture')], ['envoie-moi recettes de mon coffre', get('recettes')], ['sors le code du portail du coffre', get('code du portail')],
    ['supprime recettes de mon coffre', { action: 'vault_drop', name: 'recettes' }], ['vide mon coffre', { action: 'vault_empty' }], ['efface tout de mon coffre', { action: 'vault_empty' }],
    // --- pièges : ces phrases sont à d'autres fonctions
    ['garde mes messages 30 jours', { action: 'data_keep' }], ['enregistre les statuts de Paul', { action: 'status_save' }], ['joue recettes', { action: 'play' }], ['publie ça en statut seulement pour Awa', { action: 'post_send' }],
    ['envoie recettes à Paul', null], ['mets ça en statut', null]
];

const items = (t, number = A) => { try { return JSON.parse(fs.readFileSync(path.join(t.account.dirOf(number), 'data', 'coffre.json'))).items; } catch (_) { return []; } };
const files = (t, number = A) => { try { return fs.readdirSync(path.join(t.account.dirOf(number), 'data', 'reserve')).filter((name) => name.startsWith('coffre-')); } catch (_) { return []; } };
const keep = (t, name, content, more) => asks(t, replying(`.bot garde ça dans mon coffre sous le nom ${name}`, content, more));
const DAY = 24 * 60;

const TESTS = [
    {
        name: 'photo, vidéo, vocal, document, sticker, texte et statut : gardés, puis ressortis 40 jours et un redémarrage plus tard',
        later: 40 * DAY,
        lives: [async (t) => {
            const wanted = [
                ['Recettes', photo('P1', { caption: 'Riz au gras' })], ['recettes', clip('V1')], ['vocal', { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true, directPath: 'A1', mediaKey: 'KEY', seconds: 3 } }],
                ['papiers', { documentMessage: { mimetype: 'application/pdf', fileName: 'carte.pdf', directPath: 'D1', mediaKey: 'KEY' } }], ['rire', { stickerMessage: { mimetype: 'image/webp', directPath: 'S1', mediaKey: 'KEY' } }], ['code', { conversation: 'Portail 4512' }]
            ];
            for (const [i, [name, content]] of wanted.entries()) {
                const told = await keep(t, name, content, { id: `M${i}` });
                if (!/^🔐 Gardé dans ton coffre sous le nom « .+ »/.test(told)) return told;
            }
            const id = await statusFrom(t, AWA, photo('ST', { caption: 'Pagne à vendre' }));
            const status = await keep(t, 'pagnes', photo('ST', { caption: 'Pagne à vendre' }), { id, status: true });
            if (!/« pagnes » \(photo\)/.test(status)) return status;
            const again = await keep(t, 'Recettes', photo('P1'), { id: 'M0' });
            return /^C'est déjà dans ton coffre, sous le nom « Recettes »/.test(again) && files(t).length === 6 || again;
        }, async (t) => {
            const list = await asks(t, '.bot ouvre mon coffre');
            if (!/^🔐 \*Mon coffre\* : 7 choses, .+ Mo sur 200 Mo\n\n• code : 1 texte\n• pagnes : 1 photo\n• papiers : 1 document\n• Recettes : 1 photo, 1 vidéo\n• rire : 1 sticker\n• vocal : 1 vocal\n/.test(list)) return list;
            const two = await replies(t, '.bot sors les recettes');
            if (two.length !== 2 || two[0].caption !== 'Riz au gras' || !two[0].image || !two[1].video) return JSON.stringify(two).slice(0, 500);
            const checks = [['vocal', (s) => s.audio && s.ptt], ['papiers', (s) => s.document && s.fileName === 'carte.pdf'], ['rire', (s) => s.sticker], ['code', (s) => s.text === 'Portail 4512'], ['pagne', (s) => s.image && s.caption === 'Pagne à vendre']];
            for (const [name, right] of checks) {
                const out = await replies(t, `.bot sors ${name} de mon coffre`);
                if (out.length !== 1 || !right(out[0])) return `${name} : ${JSON.stringify(out).slice(0, 400)}`;
            }
            return items(t).length === 7 && onlyMe(t);
        }]
    },
    {
        name: 'sans nom : je demande ; en légende d\'une photo ; depuis un groupe, rien n\'y est écrit',
        lives: [async (t) => {
            const what = await asks(t, replying('.bot garde ça dans mon coffre', { conversation: 'Bissap : 2 litres' }));
            if (!/^Sous quel nom/.test(what)) return what;
            const named = await asks(t, 'boissons');
            if (!/« boissons » \(texte\)/.test(named)) return named;
            const own = await asks(t, photo('LEG', { caption: '.bot garde ça dans mon coffre sous le nom papiers' }));
            if (!/« papiers » \(photo\)/.test(own) || items(t)[1].text) return own;
            const group = await asks(t, replying('.bot garde ça dans mon coffre sous le nom blague', { conversation: 'Toto' }), GROUP);
            if (!/« blague »/.test(group)) return group;
            const nothing = await asks(t, '.bot garde ça dans mon coffre sous le nom vide');
            if (!/^Réponds à une photo/.test(nothing)) return nothing;
            const once = await keep(t, 'secret', viewOnce('VU'), { id: 'VU' });
            if (!/^❌ Rien gardé : c'est une vue unique/.test(once)) return once;
            const none = await asks(t, '.bot sors chaussures de mon coffre');
            return /^Il n'y a rien sous le nom « chaussures » dans ton coffre\. Tes noms : blague, boissons, papiers\./.test(none) && items(t).length === 3 && onlyMe(t) || none;
        }]
    },
    {
        name: 'limite de taille : plein, il refuse et ne supprime rien ; un fichier annoncé trop lourd n\'est pas téléchargé',
        lives: [async (t) => {
            process.env.COFFRE_MAX_MB = '0.00005'; // une cinquantaine d'octets
            const first = await keep(t, 'un', { conversation: 'x'.repeat(40) }, { id: 'L1' });
            if (!/Gardé/.test(first)) return first;
            const second = await keep(t, 'deux', { conversation: 'y'.repeat(40) }, { id: 'L2' });
            if (!/^❌ Rien gardé : il n'y a plus assez de place dans ton coffre \(.+\)\. Fais de la place/.test(second)) return second;
            process.env.COFFRE_MAX_MB = '1';
            const heavy = await keep(t, 'film', { videoMessage: { ...clip('LOURD').videoMessage, fileLength: 5 * 1024 * 1024 } }, { id: 'L3' });
            return /plus assez de place .+ il faut 5 Mo/.test(heavy) && items(t).length === 1 && !files(t).length || heavy;
        }]
    },
    {
        name: 'effacer attend « oui », vise exactement ce qui a été montré, et enlève aussi les fichiers',
        lives: [async (t) => {
            await keep(t, 'recettes', photo('E1'), { id: 'E1' });
            await keep(t, 'papiers', photo('E2'), { id: 'E2' });
            const no = await asks(t, '.bot supprime recettes de mon coffre');
            if (!/^⚠️ Effacer « recettes » de ton coffre \(1 photo\) \?\nC'est pour toujours/.test(no)) return no;
            await asks(t, 'non');
            if (items(t).length !== 2) return 'effacé sans oui';
            await asks(t, '.bot supprime recettes de mon coffre');
            const done = await asks(t, 'oui');
            if (!/^🗑️ « recettes » est effacé de ton coffre\. Il reste 1 chose\./.test(done) || files(t).length !== 1) return done;
            const all = await asks(t, '.bot vide mon coffre');
            if (!/^⚠️ Vider ton coffre \(1 chose : 1 photo\) \?/.test(all)) return all;
            const empty = await asks(t, 'oui');
            return empty === '🗑️ Ton coffre est vide.' && !files(t).length && !items(t).length || empty;
        }]
    },
    {
        name: 'deux utilisateurs : chacun son coffre et sa place ; « efface toutes mes données » le garde et le dit',
        both: true,
        lives: [async (t, u) => {
            await keep(t, 'recettes', { conversation: 'secret de A' }, { id: 'U1' });
            const other = await asks(u, '.bot sors recettes de mon coffre', undefined, pn(B));
            if (!/^Il n'y a rien sous le nom « recettes » dans ton coffre\. Il est vide\./.test(other)) return other;
            const list = await asks(u, '.bot ouvre mon coffre', undefined, pn(B));
            if (!/^🔐 Ton coffre est vide/.test(list) || items(t, B).length) return list;
            const about = await asks(t, '.bot qu\'est-ce que tu gardes sur moi');
            if (!/🔐 Ton coffre : 1 chose /.test(about)) return about;
            const question = await asks(t, '.bot efface toutes mes données');
            if (!/Je garde : ton coffre \(pour le vider/.test(question)) return question;
            await asks(t, 'oui');
            const [still] = await replies(t, '.bot sors recettes');
            return still.text === 'secret de A' || still.text;
        }]
    }
];

run(__filename, TESTS, PHRASES);
