// Garde-fous de la modernisation du design (novembre 2026) : node tests/design-modernisation.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const pages = { 'index.html': 'fp-admin', 'client.html': 'fp-client', 'login.html': 'fp-login', 'confirmation-client.html': 'fp-confirm', 'location-tentes.html': 'fp-seo', 'location-mobilier.html': 'fp-seo', 'decoration-evenementielle.html': 'fp-seo' };
const [css, ux, worker, admin] = await Promise.all([read('fampro-design.css'), read('fampro-ux.js'), read('sw.js'), read('index.html')]);

for (const [page, scope] of Object.entries(pages)) {
  const html = await read(page);
  assert.match(html, new RegExp(`<html lang="fr" class="fp ${scope}">`), `${page} : portée de design`);
  assert.match(html, /<link id="fp-design" rel="stylesheet" href="fampro-design\.css\?v=\d+">/, `${page} : feuille de design`);
  assert.match(html, /<script src="fampro-ux\.js\?v=\d+"><\/script>\s*<\/body>/, `${page} : script d’ergonomie chargé en dernier`);
}

// Identité : rouge et blanc, plus de bleu sur la connexion.
assert.match(css, /--fp-red: #a50612/);
assert.doesNotMatch(await read('login.html'), /#1677c8|#102a43/);

// Accessibilité : focus visible, mouvements réduits, cibles tactiles, statuts lisibles.
assert.match(css, /:focus-visible \{\s*outline: 3px solid var\(--fp-red\)/);
assert.match(css, /prefers-reduced-motion: reduce/);
assert.match(css, /\.fp-client \.catalog-add \{[^}]*min-height: 40px/);
assert.match(ux, /setAttribute\('role', 'button'\)/);
assert.match(ux, /setAttribute\('aria-current', 'page'\)/);

// Action destructive jamais en bouton principal.
assert.match(css, /button\[onclick\^="deleteReservation"\] \{[^}]*background: #fff !important/);

// Performance : ExcelJS chargé à la demande, avec la même empreinte d’intégrité.
assert.doesNotMatch(admin, /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/exceljs/);
assert.match(ux, /exceljs@4\.4\.0\/dist\/exceljs\.min\.js/);
assert.match(ux, /sha384-Pqp51FUN2\/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf\+arZvACkLkirlPz/);

// Hors ligne : les nouveaux fichiers sont mis en cache, version du cache incrémentée.
assert.match(worker, /\.\/fampro-design\.css\?v=\d+/);
assert.match(worker, /\.\/fampro-ux\.js\?v=\d+/);
assert.match(worker, /client-auth-passwordless\.js\?v=158/);

// Le script d’ergonomie n’écrit aucune donnée et n’appelle aucun service.
assert.doesNotMatch(ux, /supabase|\.from\(|\.rpc\(|fetch\(|localStorage\.setItem/);

// Parcours client : cartes choisies, catalogue vide, validation, envoi en cours, espace client.
assert.match(ux, /dataset\.fpCount = `✓ \$\{count\} dans la demande`/);
assert.match(ux, /Le catalogue est en cours de mise à jour/);
assert.match(ux, /Complétez les champs obligatoires signalés par \*/);
assert.match(ux, /setAttribute\('aria-busy', 'true'\)/);
assert.match(ux, /retry\.textContent = 'Réessayer'/);
assert.match(css, /\.fp-client \.top \.phone \{[^}]*min-height: 44px/);
assert.match(css, /\.fp-client \.choice-step \{ min-width: 44px; min-height: 44px; \}/);
assert.match(css, /#form-message, #portal-message\)\.message\.success/);

console.log('Design et accessibilité : OK');
