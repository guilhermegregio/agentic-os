import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GRADER = resolve(HERE, '..', '..', 'nxt-lift-iniciante', 'scripts', 'grade_runs.py');
console.log(GRADER);
