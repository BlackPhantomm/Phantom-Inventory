// client.luau with a stand-in for the game: LUAU=<the luau program> node tests/client.test.mjs
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'inv-'));
const client = readFileSync(join(here, '../phantominventory/client.luau'), 'utf8');
writeFileSync(join(dir, 'all.luau'), readFileSync(join(here, 'client_cases.luau'), 'utf8').replace('--CLIENT--', () => `do\n${client}\nend`));
const r = spawnSync(process.env.LUAU || 'luau', [join(dir, 'all.luau')], { stdio: 'inherit' });
rmSync(dir, { recursive: true });
process.exit(r.status ?? 1);
