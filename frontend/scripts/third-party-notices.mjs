// Writes dist/third-party-notices/frontend.txt: the name, version, licence and licence files
// of every production npm package (the ones that can end up in the bundle), so the MIT, ISC
// and BSD notices those licences require ship with the build. `npm run build` runs it after
// `vite build`; the server serves it at /third-party-notices/frontend.txt.
// Which licences are allowed is checked separately by scripts/check_licenses.py in CI.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'third-party-notices', 'frontend.txt');
const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyrightnotice)/i;

const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const packages = Object.entries(lock.packages ?? {})
  .filter(([path, entry]) => path && !entry.dev && !entry.devOptional && !entry.link)
  .map(([path, entry]) => ({
    path,
    name: entry.name ?? path.split('node_modules/').pop(),
    version: entry.version ?? '?',
    license: typeof entry.license === 'string' ? entry.license : 'UNKNOWN',
    optional: Boolean(entry.optional),
  }))
  // An optional package for another platform is not installed, so it is not in this build.
  .filter((pkg) => !pkg.optional || existsSync(join(root, pkg.path)))
  .sort((a, b) => a.name.localeCompare(b.name));

const lines = [
  'Third-party notices: npm packages in the Traitorous web app',
  '',
  'Traitorous is licensed under the GNU Affero General Public License v3.0; its source',
  'and ATTRIBUTION.md are at https://github.com/mjyousif/traitorous. The packages below',
  'are distributed with it under their own licences, reproduced here as they require.',
  '',
];
for (const pkg of packages) {
  const rule = '='.repeat(78);
  lines.push(rule, `${pkg.name} ${pkg.version}`, `License: ${pkg.license}`, rule);
  const dir = join(root, pkg.path);
  if (!existsSync(dir)) {
    throw new Error(`${pkg.path} is not installed; run npm ci before building.`);
  }
  const files = readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f))
    .sort();
  for (const file of files) {
    lines.push('', `--- ${file} ---`, readFileSync(join(dir, file), 'utf8').trimEnd(), '');
  }
  if (files.length === 0) lines.push('', '(This package ships no licence file.)', '');
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${lines.join('\n')}\n`);
console.log(`Wrote notices for ${packages.length} npm packages to dist/third-party-notices/frontend.txt`);
