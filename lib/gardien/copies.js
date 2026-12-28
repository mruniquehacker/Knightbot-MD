// Les copies du code. Le bot ne tourne jamais depuis le dossier de travail, mais depuis une copie de lui :
//   versions/<empreinte>/   le code, figé au moment du lancement. Même code, même empreinte.
// On peut donc écrire dans le dossier pendant que le bot tourne, et l'ancienne version reste prête à repartir.
// Jamais copiés : accounts/, session/, data/, .env. Ils restent à leur place, communs à toutes les versions.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const FOLDERS = ['commands', 'lib', 'data-langage', 'assets'];
const NAME = /^[0-9a-f]{12}$/;

function filesIn(dir, base = '') {
    return fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((entry) => {
        const name = path.join(base, entry.name);
        return entry.isDirectory() ? filesIn(dir, name) : entry.isFile() ? [name] : [];
    });
}
const codeFiles = (project) => [
    ...fs.readdirSync(project).filter((name) => name.endsWith('.js') || ['package.json', 'NOUVEAUTES.md'].includes(name)),
    ...FOLDERS.filter((name) => fs.existsSync(path.join(project, name))).flatMap((name) => filesIn(project, name))
].sort();

function copies(project, root = path.join(project, 'versions')) {
    const dirOf = (id) => path.join(root, id);
    const exists = (id) => !!id && NAME.test(id) && fs.existsSync(path.join(dirOf(id), 'index.js'));

    // Copie le code tel qu'il est maintenant. Renvoie son empreinte.
    function take() {
        const part = path.join(root, `.neuf-${process.pid}`);
        fs.rmSync(part, { recursive: true, force: true });
        const hash = crypto.createHash('sha256');
        for (const name of codeFiles(project)) {
            const bytes = fs.readFileSync(path.join(project, name));
            hash.update(`${name}\0${bytes.length}\0`).update(bytes);
            fs.mkdirSync(path.dirname(path.join(part, name)), { recursive: true });
            fs.writeFileSync(path.join(part, name), bytes);
        }
        for (const name of ['temp', 'tmp']) fs.mkdirSync(path.join(part, name), { recursive: true });
        const id = hash.digest('hex').slice(0, 12);
        if (exists(id)) fs.rmSync(part, { recursive: true, force: true });
        else {
            fs.rmSync(dirOf(id), { recursive: true, force: true });
            fs.renameSync(part, dirOf(id));
        }
        return id;
    }

    // Seulement les copies : rien d'autre n'est jamais effacé
    function prune(keep) {
        if (!fs.existsSync(root)) return;
        for (const name of fs.readdirSync(root)) {
            if ((NAME.test(name) && !keep.includes(name)) || name.startsWith('.neuf-')) fs.rmSync(path.join(root, name), { recursive: true, force: true });
        }
    }

    const git = (args, env) => execFileSync('git', args, {
        cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, env: { ...process.env, ...env }
    }).trim();

    // Le code du dossier, même pas encore enregistré, dans un commit que rien ne montre. Ni la branche en cours,
    // ni ce qui est préparé (git add) ne bougent. Renvoie null si git ne peut pas : le code reste de toute façon dans le dossier.
    function commit() {
        const index = path.join(root, `.index-${process.pid}`);
        const env = {
            GIT_INDEX_FILE: index,
            GIT_AUTHOR_NAME: 'MawuLabs Bot', GIT_AUTHOR_EMAIL: 'bot@localhost', GIT_COMMITTER_NAME: 'MawuLabs Bot', GIT_COMMITTER_EMAIL: 'bot@localhost'
        };
        try {
            fs.mkdirSync(root, { recursive: true });
            git(['read-tree', 'HEAD'], env);
            git(['add', '-u', '--', '.'], env);
            // les fichiers de code tout neufs, nommés un par un ; jamais « git add . »
            git(['add', '--', ...FOLDERS.concat('tests').filter((name) => fs.existsSync(path.join(project, name))), ...fs.readdirSync(project).filter((name) => name.endsWith('.js'))], env);
            const tree = git(['write-tree'], env);
            if (tree === git(['rev-parse', 'HEAD^{tree}'])) return git(['rev-parse', 'HEAD']);
            return git(['commit-tree', tree, '-p', 'HEAD', '-m', 'Code lancé par le bot, gardé par sécurité'], env);
        } catch (error) {
            console.error('[gardien] Code non gardé dans git :', String(error.stderr || error.message).trim().split('\n')[0]);
            return null;
        } finally {
            fs.rmSync(index, { force: true });
            fs.rmSync(`${index}.lock`, { force: true });
        }
    }

    // Une branche « secours/2026-12-27-14h32 » sur ce commit. Renvoie son nom, ou null.
    function branch(commitId, at = new Date()) {
        if (!commitId) return null;
        const two = (n) => String(n).padStart(2, '0');
        const base = `secours/${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}h${two(at.getMinutes())}`;
        for (const name of [base, `${base}-${two(at.getSeconds())}`, `${base}-${two(at.getSeconds())}-${at.getMilliseconds()}`]) {
            try {
                git(['branch', '--no-track', name, commitId]);
                return name;
            } catch (error) {
                if (!/already exists|existe déjà/.test(String(error.stderr))) {
                    console.error('[gardien] Branche de secours impossible :', String(error.stderr || error.message).trim().split('\n')[0]);
                    return null;
                }
            }
        }
        return null;
    }

    return { dirOf, exists, take, prune, commit, branch };
}

module.exports = { copies, filesIn };
