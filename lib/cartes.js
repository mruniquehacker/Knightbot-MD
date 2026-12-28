// Les images du « miroir » (bilan, carte, amitié, flammes) : 1080 × 1920, fabriquées ici. Le modèle : tests/bilan-clair.png et
// tests/bilan-sombre.png, à garder à l'identique. Police : Inter (assets/polices) ; emojis : assets/emojis, et rien d'autre.
require('./polices'); // avant sharp
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const account = require('./account');
const settings = require('../settings');

const L = 1080, H = 1920, M = 56, G = 24, R = 52, W = L - 2 * M;
const THEMES = {
    clair: { fond: '#F2F2F4', carte: '#FFFFFF', texte: '#1D1D1F', gris: '#7A7A80', trait: '#E9E9ED', doux: '#E3E3E8' },
    sombre: { fond: '#000000', carte: '#1A1A1C', texte: '#F5F5F7', gris: '#98989F', trait: '#2E2E31', doux: '#3A3A3E' }
};
const AVATARS = [['#FF9F5A', '#F2541B'], ['#FF7A9C', '#E0245E'], ['#63B7FF', '#1677E8'], ['#5FD68B', '#1C9E55'], ['#B79BFF', '#7A4DF0']];
const VIF = '#F0441F';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nombre = (n) => Math.round(n || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
const pluriel = (n, un, plusieurs = `${un}s`) => `${nombre(n)} ${n > 1 ? plusieurs : un}`;
// La police n'a pas les emojis ni les alphabets décoratifs : « 𝔾𝕠𝕕𝕨𝕚𝕟 🔥 » -> « Godwin »
const propre = (s) => String(s || '').normalize('NFKC').replace(/[^\p{Script=Latin}\p{M}\p{N} .,'’&()\-_!?+]/gu, '').replace(/\s+/g, ' ').trim();
const coupe = (s, max) => { const t = [...s]; return t.length > max ? `${t.slice(0, max - 1).join('').trimEnd()}…` : s; };
const estNumero = (s) => /^\+?[\d\s().-]{7,}$/.test(s);
// '' : rien de lisible, ou un numéro ; il n'est jamais affiché
const nomLisible = (nom) => { const n = propre(nom); return estNumero(n) ? '' : n; };
const nomVisible = (nom, i, masque) => (!masque && nomLisible(nom)) || `Contact ${i + 1}`;
const initiales = (n) => { const m = n.split(/[\s\-_]+/).filter((x) => /[\p{L}]/u.test(x)); return ((m[0] || '?')[0] + (m.length > 1 ? m[1][0] : '')).toUpperCase(); };
const duree = (secondes) => { const m = Math.round(secondes / 60); return m >= 120 ? `${Math.floor(m / 60)}\u00A0h` : m ? `${m}\u00A0min` : `${Math.round(secondes)}\u00A0s`; };

// Largeur d'un texte, lue dans la police : un nom trop long est raccourci ou rétréci, jamais posé sur le reste
let largeurs = null;
function lireLargeurs() {
    const b = fs.readFileSync(path.join(__dirname, '..', 'assets', 'polices', 'Inter_700Bold.ttf')), tables = {}, map = new Map();
    for (let i = 0; i < b.readUInt16BE(4); i++) tables[b.toString('latin1', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16);
    const unites = b.readUInt16BE(tables.head + 18), nb = b.readUInt16BE(tables.hhea + 34);
    for (let i = 0; i < b.readUInt16BE(tables.cmap + 2); i++) {
        const at = tables.cmap + b.readUInt32BE(tables.cmap + 8 + i * 8);
        if (b.readUInt16BE(at) !== 4) continue;
        const half = b.readUInt16BE(at + 6);
        for (let s = 0; s < half; s += 2) {
            const fin = b.readUInt16BE(at + 14 + s), debut = b.readUInt16BE(at + 16 + half + s);
            const delta = b.readUInt16BE(at + 16 + 2 * half + s), ou = at + 16 + 3 * half + s, saut = b.readUInt16BE(ou);
            for (let c = debut; c <= fin && c < 0xffff; c++) {
                const g = saut ? b.readUInt16BE(ou + saut + 2 * (c - debut)) : c;
                if (g) map.set(c, b.readUInt16BE(tables.hmtx + 4 * Math.min((g + delta) & 0xffff, nb - 1)) / unites);
            }
        }
        break;
    }
    return map;
}
const largeur = (s, taille, ls = 0) => [...String(s)].reduce((somme, c) => somme + ((largeurs ||= lireLargeurs()).get(c.codePointAt(0)) ?? 0.7) * taille + ls, 0);
const tient = (s, taille, max) => { let t = s; while ([...t].length > 2 && largeur(t, taille) > max) t = `${[...t.replace(/…$/, '')].slice(0, -1).join('').trimEnd()}…`; return t; };

// ---------------------------------------------------------------------------
// Une page : p.titre, p.vedette, p.tuiles... renvoient la hauteur où continuer ; p.svg(y) la termine
// ---------------------------------------------------------------------------

function page(theme) {
    const c = THEMES[theme] || (typeof theme === 'object' ? theme : THEMES.clair); // ou des couleurs à elle : lib/affiches.js
    const out = [], defs = [];
    let numero = 0;
    const t = (x, y, taille, poids, coul, txt, { a = 'start', ls = 0, op = 1 } = {}) =>
        out.push(`<text x="${x}" y="${y}" font-size="${taille}" font-weight="${poids}" fill="${coul}" text-anchor="${a}" letter-spacing="${ls}" fill-opacity="${op}">${esc(txt)}</text>`);
    const carte = (x, y, w, h) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${R}" fill="${c.carte}"/>`);
    const trait = (x, y, w) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="1.5" fill="${c.trait}"/>`);
    const image = (href, x, y, cote) => href && out.push(`<image href="${href}" x="${x}" y="${y}" width="${cote}" height="${cote}"/>`);

    function titre(ligne1, ligne2, periode) {
        const taille = (s) => Math.min(108, Math.floor(108 * (W - 8) / largeur(s, 108, -5)));
        t(M + 4, 132, taille(ligne1), 700, c.texte, ligne1, { ls: -5 });
        t(M + 4, 238, taille(ligne2), 700, c.gris, ligne2, { ls: -5 });
        if (periode) t(M + 8, 298, 32, 500, c.gris, periode, { ls: -0.4 });
        return periode ? 340 : 290;
    }

    // La grande carte orange. part : de 0 à 1, la barre ; coin : une image à droite
    function vedette(hy, { chiffre, sous, part, gauche, droite, coin }) {
        const hh = 372;
        const halo = (id, cx, cy, r, coul) => defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}"><stop offset="0" stop-color="${coul}"/><stop offset="0.35" stop-color="${coul}" stop-opacity="0.72"/><stop offset="0.7" stop-color="${coul}" stop-opacity="0.2"/><stop offset="1" stop-color="${coul}" stop-opacity="0"/></radialGradient>`);
        halo('h1', 120, hy + hh, 560, '#FF9A1F'); halo('h2', 1000, hy, 640, '#C4125F'); halo('h3', 1040, hy + hh + 40, 420, '#6A1B9A');
        out.push(`<rect x="${M}" y="${hy}" width="${W}" height="${hh}" rx="${R}" fill="${VIF}"/>${['h1', 'h2', 'h3'].map((h) => `<rect x="${M}" y="${hy}" width="${W}" height="${hh}" rx="${R}" fill="url(#${h})"/>`).join('')}`);
        t(M + 40, hy + 200, chiffre.length > 7 ? 164 : 208, 800, '#FFFFFF', chiffre, { ls: chiffre.length > 7 ? -5 : -7 });
        t(M + 46, hy + 252, 36, 600, '#FFFFFF', coin ? tient(sous, 36, W - 320) : sous, { ls: -0.6 });
        image(coin, L - M - 46 - 200, hy + 40, 200);
        const bx = M + 46, bw = W - 92, by = hy + 284;
        out.push(`<rect x="${bx}" y="${by}" width="${bw}" height="12" rx="6" fill="#FFFFFF" fill-opacity="0.32"/><rect x="${bx}" y="${by}" width="${Math.round(bw * Math.max(0.02, Math.min(0.98, part)))}" height="12" rx="6" fill="#FFFFFF"/>`);
        t(bx, by + 54, 30, 600, '#FFFFFF', gauche, { ls: -0.4 });
        t(bx + bw, by + 54, 30, 600, '#FFFFFF', droite, { a: 'end', ls: -0.4 });
        return hy + hh + G;
    }

    // Un rond : la photo, sinon les initiales (« Contact 2 » : 2). signe : écrit à la place
    function avatar(cx, cy, r, i, { nom, photo, masque, signe }) {
        const id = numero++, [haut, bas] = AVATARS[i % AVATARS.length];
        defs.push(`<linearGradient id="a${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${haut}"/><stop offset="1" stop-color="${bas}"/></linearGradient>`);
        if (photo && !masque) {
            defs.push(`<clipPath id="p${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>`);
            out.push(`<image href="${photo}" x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" preserveAspectRatio="xMidYMid slice" clip-path="url(#p${id})"/>`);
            return;
        }
        out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#a${id})"/>`);
        t(cx, cy + 9.5 * r / 32, 27 * r / 32, 600, '#FFFFFF', signe || (masque || nom.startsWith('Contact ') ? String(i + 1) : initiales(nom)), { a: 'middle' });
    }

    // La liste des personnes : [{ nom, photo, valeur, detail }]
    function personnes(ty, entete, liste, masque) {
        const ligne = 84, th = 92 + liste.length * ligne + 14;
        carte(M, ty, W, th);
        t(M + 40, ty + 66, 34, 700, c.texte, entete, { ls: -0.8 });
        liste.forEach((p, i) => {
            const nom = nomVisible(p.nom, i, masque), ly = ty + 92 + i * ligne, cy = ly + ligne / 2, cx = M + 40 + 32;
            if (i) trait(cx + 56, ly, W - 40 - 88 - 40);
            avatar(cx, cy, 32, i, { nom, photo: p.photo, masque });
            t(cx + 56, cy + (p.detail ? 0 : 13), 37, 600, c.texte, tient(coupe(nom, 26), 37, 600), { ls: -0.8 });
            if (p.detail) t(cx + 57, cy + 30, 24, 500, c.gris, p.detail, { ls: -0.3 });
            t(L - M - 40, cy + 13, 37, i ? 500 : 700, i ? c.gris : c.texte, p.valeur, { a: 'end', ls: -0.8 });
        });
        return ty + th + G;
    }

    // Les petites cartes, deux par ligne ; la dernière prend toute la ligne si elle est seule. bloc : (x, y, largeur) => dessin
    function tuiles(y, blocs) {
        const demi = (W - G) / 2, bh = 226;
        blocs.forEach((bloc, i) => {
            const seul = i === blocs.length - 1 && blocs.length % 2 === 1;
            const x = i % 2 ? M + demi + G : M, yy = y + Math.floor(i / 2) * (bh + G), w = seul ? W : demi;
            carte(x, yy, w, bh);
            bloc(x, yy, w);
        });
        return y + Math.ceil(blocs.length / 2) * (bh + G);
    }
    // Le haut d'une petite carte : un chiffre, puis une ou deux lignes. fort : la deuxième en noir
    function chiffre(x, yy, valeur, ligne1, ligne2, { fort } = {}) {
        t(x + 36, yy + 98, 76, 700, c.texte, valeur, { ls: -2.2 });
        t(x + 38, yy + 142, 29, 500, c.gris, ligne1, { ls: -0.4 });
        if (ligne2) t(x + 38, yy + (fort ? 182 : 178), fort ? 31 : 29, fort ? 600 : 500, fort ? c.texte : c.gris, ligne2, { ls: fort ? -0.5 : -0.4 });
    }
    // Une ligne de petits faits, côte à côte : [{ valeur, texte }]
    function bandeau(y, faits) {
        const h = 148, w = (W - 60) / faits.length;
        carte(M, y, W, h);
        faits.forEach(({ valeur, texte }, i) => {
            const x = M + 30 + (i + 0.5) * w;
            if (i) out.push(`<rect x="${x - w / 2}" y="${y + 36}" width="1.5" height="${h - 72}" fill="${c.trait}"/>`);
            t(x, y + 74, 44, 700, c.texte, tient(valeur, 44, w - 24), { a: 'middle', ls: -1.2 });
            t(x, y + 114, 26, 500, c.gris, tient(texte, 26, w - 20), { a: 'middle', ls: -0.4 });
        });
        return y + h + G;
    }
    const ondes = (x, yy) => [10, 22, 34, 18, 28, 44, 30, 16, 36, 24, 12, 26, 40, 20, 10].forEach((v, i) => out.push(`<rect x="${x + 38 + i * 13}" y="${yy + 184 - v / 2}" width="6" height="${v}" rx="3" fill="${VIF}" fill-opacity="${i < 9 ? 1 : 0.3}"/>`));
    function heures(x, yy, w, liste) {
        const max = Math.max(...liste), p = liste.indexOf(max), pas = (w - 76) / 24;
        liste.forEach((n, i) => { const v = Math.max(6, (n / max) * 48); out.push(`<rect x="${(x + 38 + i * pas).toFixed(1)}" y="${(yy + 200 - v).toFixed(1)}" width="${(pas - 5).toFixed(1)}" height="${v.toFixed(1)}" rx="3" fill="${i === p ? VIF : c.doux}"/>`); });
    }

    // Contenu centré en hauteur, même quand il manque des blocs
    // dessous : ce qui reste derrière tout, sur l'image entière
    function svg(y, dessous = '') {
        t(L / 2, y + 30, 28, 600, c.gris, settings.botName, { a: 'middle', ls: -0.2 });
        const decalage = Math.max(0, Math.round((H - (y + 40) - 50) / 2));
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${H}" viewBox="0 0 ${L} ${H}" font-family="Inter"><defs>${defs.join('')}</defs><rect width="${L}" height="${H}" fill="${c.fond}"/>${dessous}<g transform="translate(0 ${decalage})">${out.join('\n')}</g></svg>`;
    }
    return { c, t, brut: (dessin) => out.push(dessin), def: (dessin) => defs.push(dessin), carte, trait, image, titre, vedette, avatar, personnes, tuiles, bandeau, chiffre, ondes, heures, svg };
}

// ---------------------------------------------------------------------------

// Emojis 3D brillants (Google Noto 3D, licence libre : assets/emojis/LICENCE-Noto-Emoji.txt). Les plus utilisés sont là ; un autre
// est téléchargé une seule fois, puis gardé avec les comptes : une nouvelle version du bot ne le perd pas. null : pas de dessin.
const SOURCE = 'https://raw.githubusercontent.com/googlefonts/noto-emoji/main/3D/png/512/';
async function emojiImage(caractere) {
    const codes = [...String(caractere || '')].map((x) => x.codePointAt(0).toString(16).padStart(4, '0')).filter((x) => x !== 'fe0f');
    if (!codes.length) return null;
    const gardes = path.join(account.root(), 'emojis');
    const sansTeint = codes.filter((x) => !/^1f3f[b-f]$/.test(x));
    const noms = [...new Set([codes, sansTeint].filter((x) => x.length).map((x) => `emoji_u${x.join('_')}.png`))];
    const lire = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
    for (const n of noms) for (const dossier of [path.join(__dirname, '..', 'assets', 'emojis'), gardes]) if (fs.existsSync(path.join(dossier, n))) return lire(path.join(dossier, n));
    for (const n of noms) {
        try {
            const r = await fetch(SOURCE + n, { signal: AbortSignal.timeout(8000) });
            if (!r.ok) continue;
            const image = Buffer.from(await r.arrayBuffer()), f = path.join(gardes, n);
            await sharp(image).metadata(); // une vraie image, pas une page d'erreur
            fs.mkdirSync(gardes, { recursive: true });
            fs.writeFileSync(`${f}.${process.pid}.tmp`, image);
            fs.renameSync(`${f}.${process.pid}.tmp`, f);
            return lire(f);
        } catch { /* pas de réseau : l'image se fait sans, et la légende écrit l'emoji */ }
    }
    return null;
}

const render = (svg) => sharp(Buffer.from(svg), { unlimited: true }).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer();

module.exports = { M, G, W, L, nombre, pluriel, largeur, propre, coupe, tient, nomLisible, nomVisible, duree, page, emojiImage, render };
