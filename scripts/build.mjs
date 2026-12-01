import { mkdir, readFile } from 'node:fs/promises';
import { formatError } from '@punyts/stateui-app/build';
import { COMPONENT_GROUPS } from '../dist/index.js';
import { buildComponents, packageProblems } from './buildComponents.mjs';

const SOURCE = 'components';
const OUT = 'dist/components';

for (const group of COMPONENT_GROUPS) await mkdir(`${SOURCE}/${group}`, { recursive: true });

const result = await buildComponents(SOURCE, OUT);
for (const error of result.errors) process.stderr.write(`${formatError(error)}\n`);
// Every component names its runtime package, and a composed one loads no earlier than what its tree uses
const problems = packageProblems(JSON.parse(await readFile(`${OUT}/catalog.json`, 'utf8')));
for (const problem of problems) process.stderr.write(`${problem}\n`);
const count = result.built.length;
process.stdout.write(`Built ${count} component${count === 1 ? '' : 's'} into ${OUT}\n`);
process.exit(problems.length > 0 || result.errors.some((error) => error.severity !== 'warning') ? 1 : 0);
