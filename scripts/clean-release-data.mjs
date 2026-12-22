import { promises as fs } from 'node:fs';
import * as path from 'node:path';

// Runtime vault data must never ship inside release/ (or beside the packaged app), otherwise
// the portable executable would pick up a leftover test vault on first launch.
const DIRS = [path.join('release'), path.join('release', 'win-unpacked')];
const NAMES = [
  'securevault.pmv',
  'securevault.pmv.bak',
  'securevault.pmv.throttle',
  'securevault.pmv.tmp',
  'securevault.pmv.bak.tmp',
  'vault-data',
];

let removed = 0;
for (const dir of DIRS) {
  for (const name of NAMES) {
    const target = path.join(dir, name);
    try {
      await fs.access(target);
    } catch {
      continue;
    }
    await fs.rm(target, { recursive: true, force: true });
    removed++;
    console.log('removed runtime data:', target);
  }
}
console.log(removed === 0 ? 'release/ contains no vault runtime data' : `removed ${removed} runtime data path(s)`);
