// « le 30 », « vendredi », « demain à 18h », « dans 3 jours », « fin du mois » : un jour à venir. Heures en GMT+0.
// Pour les jours passés : lib/periode.js.
//   takeDay(mots, now)    { day (début du jour, en ms), time (minutes, si l'heure est dite), rest } ou null
//                         { bad: 'past' | 'none', said } : jour déjà passé, ou qui n'existe pas (31 février)
//   takeTime(mots)        { time, rest } ou null : « à 7h », « 7h30 », « 7 heures », « midi »
// mots : ceux de lib/mots.js
const { distance } = require('./nameSearch');
const { written, textOf } = require('./mots');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const COUNTS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15 };

const startOfDay = (ms) => Math.floor(ms / DAY) * DAY;
const month = (now, shift, day = 1) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + shift, day); };

// « vandredi », « decenbre » : une faute dans un mot assez long
const NAMES = [...WEEKDAYS, ...MONTHS, 'demain', 'prochain', 'semaine'].filter((word) => word.length >= 5);
const known = (c) => (c.length < 5 || NAMES.includes(c) ? c : NAMES.find((word) => word[0] === c[0] && Math.abs(word.length - c.length) <= 1 && distance(word, c) <= 1) || c);

function dayOfMonth(now, day, wanted, year) {
    const today = startOfDay(now);
    for (let i = 0; i < 13; i++) {
        const start = new Date(month(now, i));
        if (wanted !== undefined && start.getUTCMonth() !== wanted) continue;
        const date = Date.UTC(year ?? start.getUTCFullYear(), start.getUTCMonth(), day);
        if (new Date(date).getUTCDate() !== day) { if (wanted !== undefined) return { bad: 'none' }; continue; }
        if (year !== undefined) return date < today ? { bad: 'past' } : date;
        if (date >= today) return date;
    }
    // le jour de ce mois est déjà passé : l'an prochain
    if (wanted !== undefined) return Date.UTC(new Date(now).getUTCFullYear() + 1, wanted, day);
    return { bad: 'none' };
}

const NUM = `(\\d+|${Object.keys(COUNTS).join('|')})`;
const M = MONTHS.join('|');
const LEAD = '(?:(?:pour|avant|d ici|au plus tard|vers|a partir de|a) )?';
const RULES = [
    [`${LEAD}(?:le |au )?(?:${WEEKDAYS.join('|')} )?(?:le )?(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?`, ([, d, m, y], now) => (m > 12 || m < 1 ? { bad: 'none' } : dayOfMonth(now, +d, m - 1, y ? Number(y.length === 2 ? `20${y}` : y) : undefined))],
    [`${LEAD}(?:le |au )?(?:${WEEKDAYS.join('|')} )?(?:le )?(1er|\\d{1,2}) (${M})(?: (20\\d\\d))?`, ([, d, m, y], now) => dayOfMonth(now, parseInt(d, 10), MONTHS.indexOf(m), y && Number(y))],
    [`${LEAD}(?:le |au )(1er|\\d{1,2}) du mois prochaine?`, ([, d], now) => { const at = month(now, 1, parseInt(d, 10)); return new Date(at).getUTCDate() === parseInt(d, 10) ? at : { bad: 'none' }; }],
    [`${LEAD}(?:le |au )(1er|\\d{1,2})(?: (?:du|de ce) mois(?: ci)?)?(?! \\d*(?:f|fcfa|cfa|francs?|euros?|mille)(?: |$))`, ([, d], now) => dayOfMonth(now, parseInt(d, 10))],
    [`${LEAD}(?:l )?apres demain`, (m, now, today) => today + 2 * DAY],
    [`${LEAD}demain(?: (matin|midi|soir))?`, ([, part], now, today) => ({ day: today + DAY, time: { matin: 8 * 60, midi: 12 * 60, soir: 18 * 60 }[part] })],
    [`${LEAD}aujourd hui`, (m, now, today) => today],
    [`${LEAD}ce soir`, (m, now, today) => ({ day: today, time: 18 * 60 })],
    [`${LEAD}ce matin`, (m, now, today) => today],
    [`${LEAD}(?:a la |la |en )?fin (?:du |de |de ce )?mois`, (m, now) => month(now, 1, 0)],
    [`${LEAD}(?:a la |la |en )?fin (?:de |de la |de cette )?semaine`, (m, now, today) => today + ((5 - new Date(now).getUTCDay() + 7) % 7) * DAY],
    [`${LEAD}(?:ce |le )?week end(?: prochaine?)?`, (m, now, today) => today + ((6 - new Date(now).getUTCDay() + 7) % 7) * DAY],
    [`${LEAD}(?:la )?semaine (?:prochaine?|qui vient)`, (m, now, today) => today + ((8 - new Date(now).getUTCDay()) % 7 || 7) * DAY],
    [`${LEAD}(?:le )?mois (?:prochaine?|qui vient)`, (m, now) => month(now, 1)],
    [`dans ${NUM} (jours?|semaines?|mois)`, ([, n, unit], now, today) => (/^m/.test(unit) ? month(now, Number(n) || COUNTS[n], new Date(now).getUTCDate()) : today + (Number(n) || COUNTS[n]) * (/^s/.test(unit) ? 7 : 1) * DAY)],
    // un vendredi, « vendredi » veut dire le suivant : la réponse donne toujours la date entière
    [`${LEAD}(?:le |ce )?(${WEEKDAYS.join('|')})(?: prochaine?| qui vient)?(?: (matin|midi|soir))?`, ([, day, part], now, today) => ({
        day: today + ((WEEKDAYS.indexOf(day) - new Date(now).getUTCDay() + 7) % 7 || 7) * DAY, time: { matin: 8 * 60, midi: 12 * 60, soir: 18 * 60 }[part]
    })]
].map(([source, make]) => [new RegExp(`^(?:${source})(?= |$)`), make]);

const TIME = /^(?:(?:a|vers|pour) )?(?:(\d{1,2})(?:h|:|heures?)(\d{2})?(?:min)?|(\d{1,2}) (?:h|heures?|heure)(?: (\d{2}))?|(midi)|(minuit))(?: (?:du |de l )?(matin|soir|apres midi))?(?: pile)?(?= |$)/;
function timeAt(list, i) {
    const found = TIME.exec(textOf(list.slice(i)));
    if (!found) return null;
    const [text, h1, m1, h2, m2, noon, midnight, part] = found;
    let hour = noon ? 12 : midnight ? 0 : Number(h1 ?? h2);
    const minutes = Number(m1 ?? m2 ?? 0);
    if (hour < 12 && /soir|apres/.test(part || '')) hour += 12;
    if (hour > 23 || minutes > 59) return null;
    return { time: hour * 60 + minutes, length: text.split(' ').length };
}
function takeTime(list) {
    for (let i = 0; i < list.length; i++) {
        const found = timeAt(list, i);
        if (found) return { time: found.time, rest: [...list.slice(0, i), ...list.slice(i + found.length)] };
    }
    return null;
}

function takeDay(list, now) {
    const fixed = list.map((word) => ({ ...word, c: known(word.c) }));
    for (let i = 0; i < fixed.length; i++) {
        if (fixed[i].c === 'depuis') return null; // « depuis lundi » n'est pas une échéance
        const text = textOf(fixed.slice(i));
        for (const [pattern, make] of RULES) {
            const match = pattern.exec(text);
            const made = match && make(match, now, startOfDay(now));
            if (!made && made !== 0) continue;
            let length = match[0].split(' ').length;
            if (made.bad) return { bad: made.bad, said: written(list.slice(i, i + length)) };
            const result = typeof made === 'object' ? { ...made } : { day: made };
            const clock = timeAt(fixed, i + length);
            if (clock) { result.time = clock.time; length += clock.length; }
            if (result.time === undefined) delete result.time;
            return { ...result, rest: [...list.slice(0, i), ...list.slice(i + length)] };
        }
    }
    return null;
}

const two = (n) => String(n).padStart(2, '0');
// « vendredi 1/01 » ; « aujourd'hui », « demain » si c'est tout près
function sayDay(day, now) {
    const gap = (startOfDay(day) - startOfDay(now)) / DAY;
    const d = new Date(day);
    const date = `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}`;
    return gap === 0 ? 'aujourd\'hui' : gap === 1 ? `demain ${date}` : gap === -1 ? `hier ${date}` : `${WEEKDAYS[d.getUTCDay()]} ${date}`;
}
const sayTime = (time) => `${Math.floor(time / 60)} h${time % 60 ? ` ${two(time % 60)}` : ''}`;

module.exports = { takeDay, takeTime, sayDay, sayTime, startOfDay, DAY };
