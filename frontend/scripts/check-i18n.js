// Verifies every language file has the same keys (and list lengths) as en.js.
// Usage: node scripts/check-i18n.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.join(__dirname, '..', 'src', 'i18n');
const load = f => {
  const src = fs.readFileSync(path.join(dir, f), 'utf8').replace(/export default \w+;?/, '');
  const ctx = {};
  vm.runInNewContext(src.replace(/^const (\w+) =/m, 'this.dict ='), ctx);
  return ctx.dict;
};

function diff(a, b, at, out) {
  if (Array.isArray(a)) {
    if (!Array.isArray(b)) return out.push(`${at}: expected a list`);
    if (a.length !== b.length) out.push(`${at}: list length ${b.length}, expected ${a.length}`);
    a.forEach((v, i) => b[i] !== undefined && diff(v, b[i], `${at}[${i}]`, out));
  } else if (a && typeof a === 'object') {
    if (!b || typeof b !== 'object') return out.push(`${at}: expected an object`);
    for (const k of Object.keys(a)) k in b ? diff(a[k], b[k], at ? `${at}.${k}` : k, out) : out.push(`${at ? at + '.' : ''}${k}: missing`);
    for (const k of Object.keys(b)) if (!(k in a)) out.push(`${at ? at + '.' : ''}${k}: extra (not in en.js)`);
  } else if (typeof b !== 'string') {
    out.push(`${at}: expected text`);
  } else {
    const vars = s => (s.match(/\{\w+\}/g) || []).sort().join();
    if (vars(a) !== vars(b)) out.push(`${at}: placeholders ${vars(b) || 'none'}, expected ${vars(a) || 'none'}`);
  }
  return out;
}

const en = load('en.js');
let failed = false;
for (const f of fs.readdirSync(dir).filter(f => /^[a-z]{2}\.js$/.test(f) && f !== 'en.js')) {
  const problems = diff(en, load(f), '', []);
  console.log(problems.length ? `✗ ${f}\n  ${problems.join('\n  ')}` : `✓ ${f} matches en.js`);
  failed ||= problems.length > 0;
}
process.exit(failed ? 1 : 0);
