// Les images du Wrapped (commands/wrapped.js) : 1080 × 1920, chacune son style et ses couleurs. Les briques communes (police,
// photos, emojis, noms qui tiennent) viennent de lib/cartes.js. Une donnée absente : le bloc disparaît, rien n'est inventé.
//   chaque fonction reçoit ses chiffres et { sombre } ; elle renvoie le dessin, à donner à cartes.render()
const cartes = require('./cartes');

const { nombre, pluriel, largeur, tient, coupe, nomVisible, propre } = cartes;
const L = 1080, H = 1920, M = 72, W = L - 2 * M;
const BLANC = '#FFFFFF';

// En noir : le fond devient noir, les couleurs vives restent
const couleurs = (jour, nuit, sombre) => (sombre ? { ...jour, ...nuit } : jour);
const halo = (p, id, cx, cy, r, coul, force = 0.9) => {
    p.def(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}"><stop offset="0" stop-color="${coul}" stop-opacity="${force}"/><stop offset="0.5" stop-color="${coul}" stop-opacity="${force * 0.4}"/><stop offset="1" stop-color="${coul}" stop-opacity="0"/></radialGradient>`);
    return `<rect width="${L}" height="${H}" fill="url(#${id})"/>`;
};
const rond = (p, x, y, r, coul, op = 1) => p.brut(`<circle cx="${x}" cy="${y}" r="${r}" fill="${coul}" fill-opacity="${op}"/>`);
const bloc = (p, x, y, w, h, coul, { r = 44, op = 1 } = {}) => p.brut(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${coul}" fill-opacity="${op}"/>`);
// La plus grande taille qui tient dans la largeur
const taille = (texte, max, place, ls = 0) => Math.min(max, Math.floor(max * place / Math.max(1, largeur(texte, max, ls))));
function titre(p, ligne1, ligne2, sous, coul, { x = M, a = 'start' } = {}) {
    p.t(x, 150, taille(ligne1, 104, W, -5), 800, coul, ligne1, { ls: -4.5, a });
    p.t(x, 254, taille(ligne2, 104, W, -5), 800, coul, ligne2, { ls: -4.5, a, op: 0.55 });
    p.t(x + (a === 'start' ? 4 : 0), 312, 31, 600, coul, sous, { ls: -0.4, a, op: 0.7 });
}
const rang = (nom, i, masque, quoi) => (quoi && (masque || !cartes.nomLisible(nom)) ? `${quoi} ${i + 1}` : nomVisible(nom, i, masque));

// 1. La couverture : { titre, periode, total, envoyes, recus, parJour, personnes, groupes, qui }
function couverture(d, { sombre } = {}) {
    const c = couleurs({ fond: '#F0441F', gris: BLANC }, { fond: '#0A0A0B' }, sombre), p = cartes.page(c);
    const dessous = halo(p, 'a', 60, 1800, 1300, '#FF9A1F', sombre ? 0.55 : 0.95) + halo(p, 'b', 1080, 120, 1250, '#C4125F', sombre ? 0.6 : 1) + halo(p, 'c', 1000, 1900, 900, '#6A1B9A', sombre ? 0.6 : 0.95)
        + [760, 620, 480].map((r) => `<circle cx="1010" cy="560" r="${r}" fill="none" stroke="#FFFFFF" stroke-opacity="0.13" stroke-width="54"/>`).join('');
    p.t(M, 150, 34, 700, BLANC, 'WRAPPED', { ls: 8 });
    if (d.qui) p.avatar(L - M - 58, 138, 58, 0, d.qui);
    p.t(M, 420, taille(d.titre, 190, W, -9), 800, BLANC, d.titre, { ls: -8 });
    p.t(M, 545, 104, 800, BLANC, 'sur WhatsApp.', { ls: -5, op: 0.7 });
    p.t(M + 4, 612, 34, 600, BLANC, d.periode, { ls: -0.5, op: 0.85 });
    const total = nombre(d.total), grand = taille(total, 380, W, -16);
    p.t(M - 6, 1190, grand, 800, BLANC, total, { ls: -14 });
    p.t(M + 4, 1262, 50, 700, BLANC, d.total > 1 ? 'messages' : 'message', { ls: -1.2 });
    const part = d.total ? d.envoyes / d.total : 0.5;
    bloc(p, M, 1330, W, 18, BLANC, { r: 9, op: 0.28 });
    bloc(p, M, 1330, Math.round(W * Math.max(0.02, Math.min(1, part))), 18, BLANC, { r: 9 });
    p.t(M, 1404, 34, 600, BLANC, pluriel(d.envoyes, 'envoyé'), { ls: -0.5 });
    p.t(L - M, 1404, 34, 600, BLANC, pluriel(d.recus, 'reçu'), { a: 'end', ls: -0.5 });
    const cases = [[nombre(d.parJour), 'envoyés par', 'jour actif'], [nombre(d.personnes), d.personnes > 1 ? 'personnes' : 'personne', 'en privé'], [nombre(d.groupes), d.groupes > 1 ? 'groupes où' : 'groupe où', 'j\'ai écrit']];
    const w = (W - 2 * 24) / 3;
    cases.forEach(([valeur, un, deux], i) => {
        const x = M + i * (w + 24);
        bloc(p, x, 1500, w, 236, BLANC, { op: 0.16 });
        p.t(x + 32, 1604, taille(valeur, 84, w - 56, -3), 800, BLANC, valeur, { ls: -3 });
        p.t(x + 33, 1652, 28, 600, BLANC, un, { ls: -0.4, op: 0.9 });
        p.t(x + 33, 1690, 28, 600, BLANC, deux, { ls: -0.4, op: 0.9 });
    });
    return p.svg(1800, dessous);
}

// 2. Mes 10 contacts, en podium : { periode, liste: [{ nom, photo, total }], masque }
function contacts({ periode, liste, masque }, { sombre } = {}) {
    const c = couleurs({ fond: '#FFE8CC', gris: '#8A5A3C', encre: '#3B1208' }, { fond: '#120B07', gris: '#B08F7C', encre: '#FFE8CC' }, sombre), p = cartes.page(c);
    titre(p, liste.length > 1 ? `Mes ${liste.length} contacts` : 'Mon contact', 'et mon podium.', periode, c.encre);
    const marches = [['#FF9A1F', 300, 1], ['#F0441F', 400, 0], ['#C4125F', 230, 2]], w = 296, bas = 1030;
    marches.forEach(([coul, h, i], place) => {
        const un = liste[i];
        if (!un) return;
        const x = M + place * (w + 24), haut = bas - h, r = i ? 76 : 96, nom = rang(un.nom, i, masque);
        bloc(p, x, haut, w, h, coul);
        rond(p, x + w / 2, haut - 66 - r, r + 9, coul);
        p.avatar(x + w / 2, haut - 66 - r, r, i, { nom, photo: un.photo, masque });
        p.t(x + w / 2, haut - 18, 34, 700, c.encre, tient(coupe(nom, 20), 34, w), { a: 'middle', ls: -0.7 });
        p.t(x + w / 2, haut + 118, 120, 800, BLANC, String(i + 1), { a: 'middle', ls: -4 });
        p.t(x + w / 2, haut + 178, taille(nombre(un.total), 46, w - 40), 700, BLANC, nombre(un.total), { a: 'middle', ls: -1 });
        p.t(x + w / 2, haut + 210, 24, 600, BLANC, un.total > 1 ? 'messages' : 'message', { a: 'middle', op: 0.85 });
    });
    const max = liste[0].total;
    liste.slice(3).forEach((un, j) => {
        const i = j + 3, y = bas + 34 + j * 104, nom = rang(un.nom, i, masque);
        p.t(M + 22, y + 63, 36, 800, c.encre, String(i + 1), { a: 'middle', op: 0.45 });
        p.avatar(M + 100, y + 50, 38, i, { nom, photo: un.photo, masque });
        p.t(M + 160, y + 45, 36, 700, c.encre, tient(coupe(nom, 26), 36, 560), { ls: -0.8 });
        bloc(p, M + 160, y + 64, 560, 10, c.encre, { r: 5, op: 0.12 });
        bloc(p, M + 160, y + 64, Math.max(10, Math.round(560 * un.total / max)), 10, '#F0441F', { r: 5 });
        p.t(L - M, y + 63, 38, 700, c.encre, nombre(un.total), { a: 'end', ls: -1 });
    });
    return p.svg(bas + 34 + Math.max(0, liste.length - 3) * 104 + 14);
}

// 3. Mes 10 groupes, là où j'écris le plus : { periode, liste: [{ nom, photo, total, moi }], masque }
function groupes({ periode, liste, masque }, { sombre } = {}) {
    const c = couleurs({ fond: '#06301F', gris: '#8FBFA6' }, { fond: '#030806' }, sombre), p = cartes.page(c), vif = '#C8FF3D';
    const dessous = halo(p, 'a', 1000, 100, 900, '#0F8A55', sombre ? 0.4 : 0.8);
    titre(p, liste.length > 1 ? `Mes ${liste.length} groupes` : 'Mon groupe', 'où j\'écris le plus.', periode, vif);
    const max = Math.max(1, ...liste.map(({ moi }) => moi));
    liste.forEach((un, i) => {
        const y = 370 + i * 142, nom = rang(propre(un.nom), i, masque, 'Groupe'), place = 830;
        if (!i) bloc(p, M - 28, y - 4, W + 56, 136, vif, { op: 0.12, r: 40 });
        p.avatar(M + 46, y + 64, 46, i, { nom, photo: un.photo, masque, signe: String(i + 1) });
        const moi = `${nombre(un.moi)}`;
        p.t(L - M, y + 54, 46, 800, i ? BLANC : vif, moi, { a: 'end', ls: -1.4 });
        p.t(M + 116, y + 52, 37, 700, BLANC, tient(coupe(nom, 34), 37, W - 116 - largeur(moi, 46) - 30), { ls: -0.8 });
        bloc(p, M + 116, y + 72, place - 10, 12, BLANC, { r: 6, op: 0.14 });
        if (un.moi) bloc(p, M + 116, y + 72, Math.max(12, Math.round((place - 10) * un.moi / max)), 12, vif, { r: 6 });
        p.t(M + 117, y + 116, 25, 500, c.gris, `${un.moi > 1 ? 'mes messages' : un.moi ? 'mon message' : 'rien écrit'} sur ${nombre(un.total)} dans le groupe`, { ls: -0.3 });
    });
    return p.svg(370 + liste.length * 142 + 14, dessous);
}

// 4. Mon rythme : { periode, parHeure: [24], parJour: [7, lundi d'abord], record: { quand, n }, nuit (0 à 1), surnom }
function rythme({ periode, parHeure, parJour, record, nuit, surnom }, { sombre } = {}) {
    const c = couleurs({ fond: '#14104A', gris: '#A9A4E0' }, { fond: '#050409' }, sombre), p = cartes.page(c), vif = '#FFD84D';
    const dessous = halo(p, 'a', 540, 780, 760, '#5B3BFF', sombre ? 0.4 : 0.75) + halo(p, 'b', 1000, 1850, 700, '#E0247A', sombre ? 0.3 : 0.55);
    titre(p, 'Mon rythme.', surnom, periode, BLANC);
    const cx = L / 2, cy = 800, dedans = 196, max = Math.max(1, ...parHeure), pointe = parHeure.indexOf(Math.max(...parHeure));
    rond(p, cx, cy, dedans - 26, BLANC, 0.07);
    parHeure.forEach((n, h) => {
        const long = 16 + 176 * n / max;
        p.brut(`<rect x="${cx - 13}" y="${(cy - dedans - long).toFixed(1)}" width="26" height="${long.toFixed(1)}" rx="13" fill="${h === pointe ? vif : BLANC}" fill-opacity="${h === pointe ? 1 : 0.25 + 0.45 * n / max}" transform="rotate(${h * 15} ${cx} ${cy})"/>`);
    });
    p.t(cx, cy + 22, 118, 800, vif, `${pointe}\u00A0h`, { a: 'middle', ls: -5 });
    p.t(cx, cy + 68, 28, 600, BLANC, 'mon heure de pointe', { a: 'middle', ls: -0.4, op: 0.85 });
    [['0 h', cx, cy - 406], ['6 h', cx + 430, cy + 10], ['12 h', cx, cy + 432], ['18 h', cx - 430, cy + 10]].forEach(([mot, x, y]) => p.t(x, y, 26, 600, c.gris, mot, { a: 'middle' }));
    const y = 1284, haut = 250, plus = Math.max(1, ...parJour), jour = parJour.indexOf(Math.max(...parJour)), pas = (W - 80) / 7;
    bloc(p, M, y, W, haut, BLANC, { op: 0.1 });
    parJour.forEach((n, i) => {
        const x = M + 40 + i * pas, h = 10 + 130 * n / plus;
        bloc(p, x + 12, y + 186 - h, pas - 24, h, i === jour ? vif : BLANC, { r: 14, op: i === jour ? 1 : 0.35 });
        p.t(x + pas / 2, y + 224, 26, 700, i === jour ? vif : BLANC, 'LMMJVSD'[i], { a: 'middle', op: i === jour ? 1 : 0.7 });
    });
    const w = (W - 24) / 2;
    [[nombre(record.n), record.n > 1 ? 'messages, mon record' : 'message, mon record', `le ${record.quand}`], [`${Math.round(100 * nuit)}\u00A0%`, 'de mes messages', 'entre 22 h et 5 h']].forEach(([valeur, un, deux], i) => {
        const x = M + i * (w + 24);
        bloc(p, x, y + haut + 24, w, 222, BLANC, { op: 0.1 });
        p.t(x + 36, y + haut + 122, 84, 800, BLANC, valeur, { ls: -3 });
        p.t(x + 37, y + haut + 166, 28, 600, BLANC, un, { ls: -0.4, op: 0.85 });
        p.t(x + 37, y + haut + 204, 28, 700, vif, deux, { ls: -0.4 });
    });
    return p.svg(1800, dessous);
}

// 5. Mes émotions : { periode, emojis: [{ image, nombre }], faits: [{ valeur, texte, image }] }
function emotions({ periode, emojis, faits }, { sombre } = {}) {
    const c = couleurs({ fond: '#FFD60A', gris: '#7A6200', encre: '#1D1A05' }, { fond: '#0D0C05', gris: '#A89A4A', encre: '#FFD60A' }, sombre), p = cartes.page(c);
    titre(p, 'Mes émotions.', 'Sans filtre.', periode, c.encre);
    let y = 370;
    if (emojis.length) {
        const [un, ...autres] = emojis;
        rond(p, L / 2, y + 300, 300, c.encre, 0.08);
        rond(p, L / 2, y + 300, 236, c.encre, 0.08);
        p.image(un.image, L / 2 - 190, y + 80, 380);
        const mot = `${nombre(un.nombre)} fois`, w = largeur(mot, 54, -1.4) + 72;
        bloc(p, (L - w) / 2, y + 502, w, 92, c.encre, { r: 46 });
        p.t(L / 2, y + 567, 54, 800, c.fond, mot, { a: 'middle', ls: -1.4 });
        y += 640;
        const pas = W / 4;
        autres.forEach((one, i) => {
            const x = L / 2 + (i - (autres.length - 1) / 2) * pas;
            p.image(one.image, x - 66, y, 132);
            p.t(x, y + 184, 40, 800, c.encre, nombre(one.nombre), { a: 'middle', ls: -1 });
        });
        y += autres.length ? 232 : 0;
    }
    const w = (W - 24) / 2;
    faits.forEach(({ valeur, texte, image }, i) => {
        const seul = i === faits.length - 1 && faits.length % 2 === 1, x = M + (i % 2) * (w + 24), yy = y + Math.floor(i / 2) * 224, l = seul ? W : w;
        bloc(p, x, yy, l, 200, c.encre);
        p.t(x + 34, yy + 104, 76, 800, c.fond, valeur, { ls: -2.6 });
        p.t(x + 36, yy + 154, 28, 600, c.fond, texte, { ls: -0.4, op: 0.85 });
        p.image(image, x + l - 122, yy + 22, 96);
    });
    return p.svg(y + Math.ceil(faits.length / 2) * 224);
}

// 6. Mes gens, un titre chacun : { periode, liste: [{ role, nom, photo, fait, image }], masque }
function gens({ periode, liste, masque }, { sombre } = {}) {
    const c = couleurs({ fond: '#FF4D8D', gris: '#FFD3E3' }, { fond: '#0D0508' }, sombre), p = cartes.page(c);
    const dessous = halo(p, 'a', 0, 1900, 1200, '#7A2BFF', sombre ? 0.5 : 0.9) + halo(p, 'b', 1080, 0, 900, '#FF8A3D', sombre ? 0.35 : 0.8);
    titre(p, 'Mes gens.', 'Chacun son titre.', periode, BLANC);
    const w = (W - 24) / 2, h = 448;
    liste.forEach(({ role, nom, photo, fait, image, i }, k) => {
        const seul = k === liste.length - 1 && liste.length % 2 === 1, l = seul ? W : w;
        const x = M + (k % 2) * (w + 24), y = 370 + Math.floor(k / 2) * (h + 24), cx = x + l / 2, vu = rang(nom, i, masque);
        bloc(p, x, y, l, h, BLANC, { op: sombre ? 0.12 : 0.2, r: 52 });
        rond(p, cx, y + 132, 98, BLANC);
        p.avatar(cx, y + 132, 90, k, { nom: vu, photo, masque });
        p.image(image, cx + 40, y + 154, 84);
        p.t(cx, y + 292, taille(role, 32, l - 44), 700, BLANC, role, { a: 'middle', ls: -0.5, op: 0.85 });
        p.t(cx, y + 346, 46, 800, BLANC, tient(coupe(vu, 20), 46, l - 48), { a: 'middle', ls: -1.4 });
        p.t(cx, y + 396, taille(fait, 29, l - 44), 600, BLANC, fait, { a: 'middle', ls: -0.4 });
    });
    return p.svg(370 + Math.ceil(liste.length / 2) * (h + 24), dessous);
}

// 7. Mes statuts : { periode, statuts, vues, spectateurs, evolution, fans: [{ nom, photo, detail }], faits: [{ valeur, texte, detail }], bavards, masque, qui }
function statuts(d, { sombre } = {}) {
    const c = couleurs({ fond: '#00805F', gris: '#BFEFDF' }, { fond: '#030A08' }, sombre), p = cartes.page(c), vif = '#5CFFC1';
    const dessous = halo(p, 'a', 860, 600, 900, '#00D29A', sombre ? 0.35 : 0.65) + halo(p, 'b', 0, 1900, 1000, '#013A5E', sombre ? 0.5 : 0.95);
    titre(p, 'Mes statuts.', 'Et qui regarde.', d.periode, BLANC);
    // l'anneau de WhatsApp : un trait par statut
    const cx = M + 218, cy = 580, r = 196, n = Math.min(30, d.statuts), tour = 2 * Math.PI * r, vide = n > 1 ? Math.min(22, tour / n / 3) : 0;
    p.brut(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${vif}" stroke-width="20" ${n > 1 ? `stroke-dasharray="${(tour / n - vide).toFixed(2)} ${vide.toFixed(2)}"` : ''} transform="rotate(-90 ${cx} ${cy})"/>`);
    p.t(cx, cy + 34, taille(String(nombre(d.statuts)), 150, 280, -5), 800, BLANC, nombre(d.statuts), { a: 'middle', ls: -5 });
    p.t(cx, cy + 86, 32, 600, BLANC, d.statuts > 1 ? 'statuts' : 'statut', { a: 'middle', op: 0.85 });
    const x = M + 480, place = L - M - x;
    p.t(x, 560, taille(nombre(d.vues), 168, place, -7), 800, BLANC, nombre(d.vues), { ls: -6 });
    p.t(x + 4, 612, 38, 700, BLANC, d.vues > 1 ? 'vues' : 'vue', { ls: -0.8 });
    p.t(x + 4, 660, 30, 600, c.gris, `par ${pluriel(d.spectateurs, 'personne')}`, { ls: -0.4 });
    if (d.evolution) {
        const mot = d.evolution, w = largeur(mot, 27, -0.3) + 44;
        bloc(p, x, 690, Math.min(w, place + 30), 56, vif, { r: 28 });
        p.t(x + 22, 728, 27, 700, '#04382A', mot, { ls: -0.3 });
    }
    let y = 836;
    if (d.fans.length) {
        const h = 372, w = W / 3;
        bloc(p, M, y, W, h, BLANC, { op: 0.13, r: 52 });
        p.t(M + 40, y + 64, 34, 700, BLANC, d.fans.length > 1 ? 'Mes plus grands fans' : 'Mon plus grand fan', { ls: -0.7 });
        d.fans.forEach((un, i) => {
            const fx = L / 2 + (i - (d.fans.length - 1) / 2) * w, nom = rang(un.nom, i, d.masque);
            p.brut(`<circle cx="${fx}" cy="${y + 170}" r="70" fill="none" stroke="${i ? BLANC : vif}" stroke-width="8"/>`);
            p.avatar(fx, y + 170, 60, i, { nom, photo: un.photo, masque: d.masque });
            p.t(fx, y + 290, 35, 700, BLANC, tient(coupe(nom, 18), 35, w - 24), { a: 'middle', ls: -0.8 });
            p.t(fx, y + 330, 26, 600, i ? c.gris : vif, un.detail, { a: 'middle', ls: -0.3 });
        });
        y += h + 24;
    }
    const w = (W - 24) / 2;
    d.faits.forEach(({ valeur, texte, detail }, i) => {
        const seul = i === d.faits.length - 1 && d.faits.length % 2 === 1, l = seul ? W : w, fx = M + (i % 2) * (w + 24), fy = y + Math.floor(i / 2) * 218;
        bloc(p, fx, fy, l, 194, BLANC, { op: 0.13 });
        p.t(fx + 34, fy + 88, taille(valeur, 68, l - 64, -2), 800, BLANC, valeur, { ls: -2 });
        p.t(fx + 35, fy + 130, 27, 600, BLANC, tient(texte, 27, l - 64), { ls: -0.3, op: 0.85 });
        if (detail) p.t(fx + 35, fy + 166, 27, 700, vif, tient(detail, 27, l - 64), { ls: -0.3 });
    });
    y += Math.ceil(d.faits.length / 2) * 218;
    if (d.bavards) {
        bloc(p, M, y, W, 76, BLANC, { op: 0.13, r: 38 });
        p.t(L / 2, y + 49, taille(d.bavards, 29, W - 60), 600, BLANC, d.bavards, { a: 'middle', ls: -0.4 });
        y += 100;
    }
    return p.svg(y, dessous);
}

module.exports = { couverture, contacts, groupes, rythme, emotions, gens, statuts };
