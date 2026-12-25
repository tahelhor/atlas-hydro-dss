// Numbers and texts in the active language. Text templates come from the Python project and keep its
// placeholders: {name}, {name:,.0f}, {name:+.1f}, {name:g}.
let current = 'en';
export const lang = () => current;
export const setLang = (l) => { current = l === 'fr' ? 'fr' : 'en'; };
/** Pick the active language from an [en, fr] pair. */
export const bi = (pair) => pair[current === 'fr' ? 1 : 0];
export const pick = (obj, field) => obj[`${field}_${current}`] || obj[`${field}_en`] || '';

const NB = '\u00a0', THIN = '\u202f';

function fixed(v, dec) { // exact halves go to the even digit, as in Python
  const s = v.toFixed(dec), long = v.toFixed(Math.min(dec + 20, 100)), cut = long.indexOf('.') + 1 + dec;
  if (/^50*$/.test(long.slice(cut)) && Number(s.at(-1)) % 2) return (Number(s) - 10 ** -dec).toFixed(dec);
  return s;
}

/** 2676.4 -> "2,676" / "2 676". `sign` adds a + to positive numbers. */
export function num(v, dec = 0, sign = false) {
  if (!Number.isFinite(v)) return '–';
  const [int, frac] = fixed(Math.abs(v), dec).split('.');
  const fr = current === 'fr';
  const body = int.replace(/\B(?=(\d{3})+$)/g, fr ? THIN : ',') + (frac ? (fr ? ',' : '.') + frac : '');
  const minus = v < 0 && (sign || /[1-9]/.test(body));
  return (minus ? '-' : sign ? '+' : '') + body;
}
export const pct = (v, dec = 0, sign = false) => num(v, dec, sign) + (current === 'fr' ? NB : '') + '%';
/** Thousands of people: 1234567 -> "1,235k". */
export const k = (v) => num(v / 1000) + (current === 'fr' ? NB : '') + 'k';
export const frenchSpaces = (s) => (current === 'fr' ? s.replace(/(\d) ?%/g, `$1${NB}%`).replace(/ ([:;?!»])/g, `${NB}$1`).replace(/« /g, `«${NB}`) : s);

export function fill(template, vars = {}) {
  return frenchSpaces(template.replace(/\{(\w+)(?::([^}]*))?\}/g, (all, name, spec) => {
    if (!(name in vars)) return all;
    const v = vars[name];
    if (typeof v !== 'number' || spec === undefined) return String(v);
    const m = /^(\+?),?(?:\.(\d)f)?$/.exec(spec);
    return m ? num(v, Number(m[2] ?? 0), m[1] === '+') : num(v, Number.isInteger(v) ? 0 : String(v).split('.')[1].length);
  }));
}
/** Slider formats of the levers, such as "+%d pts" and "%d%%". */
export const lever = (fmt, v) => frenchSpaces(fmt.replace('%d', num(v)).replace('%%', '%'));

const MONTHS = { en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'] };
export const day = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[current][Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
