// Contrôle statique sans dépendance (node tests/lint.mjs) :
// - syntaxe de chaque fichier JavaScript et de chaque <script> intégré aux pages ;
// - identifiants HTML en double dans le balisage statique ;
// - fichiers locaux référencés (src/href) réellement présents ;
// - feuille de style commune : accolades équilibrées.
import { readFile, readdir, access } from 'node:fs/promises';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const files = await readdir(root);
const problems = [];

for (const file of files.filter(f => f.endsWith('.js'))) {
  try { new vm.Script(await readFile(new URL(file, root), 'utf8'), { filename: file }); }
  catch (error) { problems.push(`${file} : ${error.message}`); }
}

for (const page of files.filter(f => f.endsWith('.html'))) {
  const html = await readFile(new URL(page, root), 'utf8');
  [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].forEach((match, index) => {
    try { new vm.Script(match[1], { filename: `${page} (script ${index + 1})` }); }
    catch (error) { problems.push(`${page} script ${index + 1} : ${error.message}`); }
  });
  const ids = [...html.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  const duplicates = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (duplicates.length) problems.push(`${page} : identifiants en double ${duplicates.join(', ')}`);
  const local = [...html.replace(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g, '').matchAll(/\s(?:src|href)="([^"#:${}]+)(?:[?#][^"]*)?"/g)].map(m => m[1]).filter(u => u && !u.startsWith('//'));
  for (const url of new Set(local)) {
    try { await access(new URL(url.replace(/^\.\//, ''), root)); } catch { problems.push(`${page} : fichier introuvable ${url}`); }
  }
}

const css = await readFile(new URL('fampro-design.css', root), 'utf8');
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"]*"/g, '');
if ((stripped.match(/{/g) || []).length !== (stripped.match(/}/g) || []).length) problems.push('fampro-design.css : accolades non équilibrées');

if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`Lint : OK (${files.filter(f => f.endsWith('.js')).length} fichiers JS, ${files.filter(f => f.endsWith('.html')).length} pages HTML, feuille de design)`);
