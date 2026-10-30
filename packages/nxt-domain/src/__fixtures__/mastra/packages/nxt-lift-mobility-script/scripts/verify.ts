import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');
const FIXTURES = resolve(PKG, '..', '..', '..');
const GRADER = resolve(FIXTURES, 'agents', 'skills', 'nxt-lift-mobility', 'scripts', 'grade_runs.py');
console.log(GRADER);
