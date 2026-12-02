// Bundles the game into one self-contained HTML file: dist/game.html.
// No dependencies. It works because the source sticks to simple one-line
// `import { a, b } from './x.js'` / `import * as X from './x.js'` statements
// and `export function|const|class` or `export { a, b }` exports.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const order = [];
const seen = new Set();
const sources = {};

function visit(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const code = readFileSync(file, 'utf8');
  sources[file] = code;
  for (const m of code.matchAll(/^import (?:\{[^}]*\}|\* as \w+) from '(.+)';$/gm)) visit(resolve(dirname(file), m[1]));
  order.push(file);
}

function transform(file) {
  let code = sources[file];
  const names = [];
  code = code.replace(/^import \{([^}]+)\} from '(.+)';$/gm, (_, list, p) => `const {${list.replace(/ as /g, ': ')}} = __m[${JSON.stringify(id(resolve(dirname(file), p)))}];`);
  code = code.replace(/^import \* as (\w+) from '(.+)';$/gm, (_, n, p) => `const ${n} = __m[${JSON.stringify(id(resolve(dirname(file), p)))}];`);
  code = code.replace(/^export (async function|function|const|let|class) (\w+)/gm, (_, kw, n) => { names.push(n); return `${kw} ${n}`; });
  code = code.replace(/^export \{([^}]+)\};$/gm, (_, list) => {
    for (const n of list.split(',').map((x) => x.trim()).filter(Boolean)) names.push(n);
    return '';
  });
  if (/^\s*(import|export)\b/m.test(code)) throw new Error(`Unsupported import/export in ${id(file)}`);
  return `__m[${JSON.stringify(id(file))}] = (function () {\n${code}\nreturn { ${names.join(', ')} };\n})();\n`;
}

function id(file) {
  return relative(root, file).replace(/\\/g, '/');
}

visit(resolve(root, 'src/main.js'));
let commit = 'local';
try { commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); } catch { /* not a git checkout */ }
const build = `${commit} ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const bundle = `(function () {\n'use strict';\nglobalThis.GAME_BUILD = ${JSON.stringify(build)};\nconst __m = {};\n${order.map(transform).join('\n')}\n})();`;
const css = readFileSync(resolve(root, 'style.css'), 'utf8');
let html = readFileSync(resolve(root, 'index.html'), 'utf8');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${css}</style>`);
html = html.replace('<script type="module" src="src/main.js"></script>', () => `<script>\n${bundle}\n</script>`);
mkdirSync(resolve(root, 'dist'), { recursive: true });
writeFileSync(resolve(root, 'dist/game.html'), html);
console.log(`Wrote dist/game.html (${Math.round(html.length / 1024)} KB, ${order.length} modules)`);
