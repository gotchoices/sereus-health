// join-move-sync-repro.mjs — after an app joins another cadre with an owner grant and its closed
// strand moves along, do its writes reach the joined cadre's machine?
//
//   npm i @serfab/cadre-core @serfab/cadre-cli @optimystic/db-p2p @optimystic/db-p2p-storage-fs @libp2p/websockets
//   node join-move-sync-repro.mjs                 # MODE=move: found a strand, write, join, write
//   MODE=fresh node join-move-sync-repro.mjs      # control: join with no strand, then found one there
//
// The other cadre is a cadre-cli node that founded its own party (`cadre start --owner`) and mints
// the owner grant (`cadre enroll owner-grant`). The joining app is cadre-core's edge node (what
// `@serfab/cadre-rn`'s phone node is), WebSocket only and listening nowhere, as on a phone, with its
// strand in offline mode over a file journal.
//
// MODE=move: the edge node founds a closed strand in its own party and writes a row, joins the owner
// node's cadre with the grant (the strand moves), removes the cadre it left, opens the strand again
// with `foundStrand` (which adopts the moved row), writes a row, and waits WAIT_MS for the write to
// be held by the owner node (`strand:commit-held`), logging the offline queue's state meanwhile.
// MODE=fresh: the same join with nothing to move, then the strand is founded in the joined cadre.
//
// Seen in Sereus Health on a phone (sereus 2.5): after the move, writes stay queued with
// `waitingFor: "cohort"` and never reach the owner node, which reports the strand started.
//
// env: MODE=move|fresh  WAIT_MS=90000  CADRE=<cadre-cli bin>
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { randomUUID, randomBytes } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { InMemoryKeyStore, decodeOwnerGrant, generateStrandMemberKey } from '@serfab/cadre-core';
import { createEdgeNode } from '@serfab/cadre-core/edge-node';
import { memoryNodeStorage } from '@optimystic/db-p2p';
import { FileKVStore } from '@optimystic/db-p2p-storage-fs';
import { webSockets } from '@libp2p/websockets';

const HERE = new URL('.', import.meta.url).pathname;
const MODE = process.env.MODE === 'fresh' ? 'fresh' : 'move';
const WAIT_MS = Number(process.env.WAIT_MS ?? 90000);
const CADRE = process.env.CADRE ?? join(HERE, '..', 'node_modules/.bin/cadre');
const SAPP = { id: 'org.example.repro', version: '1', schemaVersion: 1, schema: 'table notes (id text primary key, body text null);', signature: '' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t00 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t00) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

// ---- the other cadre: a cadre-cli owner node --------------------------------------------------
const ownerDir = mkdtempSync(join(tmpdir(), 'join-owner-'));
const [tcpPort, wsPort, healthPort, metricsPort, adminPort] = await Promise.all([freePort(), freePort(), freePort(), freePort(), freePort()]);
execFileSync(CADRE, ['init', '--dir', ownerDir, '--port', String(tcpPort), '--ws-port', String(wsPort)], { stdio: 'ignore' });
const yamlPath = join(ownerDir, 'cadre.yaml');
const otherParty = randomUUID();
writeFileSync(yamlPath, readFileSync(yamlPath, 'utf8').replace('partyId: unclaimed', `partyId: ${otherParty}`).replace(/\nclaim:\n( {2}.*\n)+/, '\n'));
rmSync(join(ownerDir, 'claim.secret'), { force: true });
const token = randomBytes(16).toString('hex');
const ownerLog = [];
const owner = spawn(CADRE, ['start', '-c', 'cadre.yaml', '--owner', '--admin-port', String(adminPort), '--health-port', String(healthPort), '--metrics-port', String(metricsPort)], {
  cwd: ownerDir, env: { ...process.env, CADRE_STARTUP_TOKEN: token }, stdio: ['ignore', 'pipe', 'pipe'],
});
process.on('exit', () => owner.kill('SIGKILL'));
for (const s of [owner.stdout, owner.stderr]) s.on('data', (d) => { for (const line of String(d).split('\n')) if (line.trim()) { ownerLog.push(line); if (/✓|✗|⚠|rror/.test(line)) log(`  owner: ${line.trim()}`); } });
while (!ownerLog.some((l) => l.includes('Admin channel'))) await sleep(250);
log(`owner node founded party ${otherParty.slice(0, 8)}…`);

// ---- the joining app: an edge node -----------------------------------------------------------
const storages = new Map();
const journalDir = mkdtempSync(join(tmpdir(), 'join-journal-'));
const journals = new Map();
const local = new Map();
const edge = createEdgeNode({
  keyStore: new InMemoryKeyStore(),
  storage: {
    id: 'repro',
    nodeStorage: async (scope) => { if (!storages.has(scope)) storages.set(scope, memoryNodeStorage()); return storages.get(scope); },
    allotmentBytes: 2 ** 31,
    offlineJournal: async (scope) => { if (!journals.has(scope)) journals.set(scope, new FileKVStore(join(journalDir, scope))); return journals.get(scope); },
    destroyScope: async (scope) => { storages.delete(scope); },
    nodeLocal: () => ({
      get: async (k) => local.get(k),
      set: async (k, v) => { local.set(k, v); },
      delete: async (k) => { local.delete(k); },
      flush: async () => {},
    }),
    close: async () => {},
  },
  transports: () => [webSockets()],
  listenAddrs: () => [],
  allowPrivateDial: true,
  configure: (config) => ({ ...config, requireSignedSchemas: false, strandFilter: { mode: 'sAppId', sAppId: SAPP.id } }),
});

const strandId = randomUUID();
let held = 0;
let lastQueue = '';
edge.on('strand:commit-held', (e) => { if (e.strandId === strandId) { held += 1; log(`  commit held by the cadre (${held})`); } });
edge.on('strand:queue-state', (e) => {
  if (e.strandId !== strandId) return;
  const s = `depth=${e.state.depth} waitingFor=${e.state.waitingFor ?? '-'} draining=${e.state.draining}`;
  if (s !== lastQueue) { lastQueue = s; log(`  queue: ${s}`); }
});

async function openStrand(label) {
  const t = Date.now();
  const { instance, strandRow } = await edge.node.foundStrand({ strandId, type: 'c', memberPrivateKey: await generateStrandMemberKey(), sAppConfig: SAPP });
  log(`${label}: strand open in ${Date.now() - t} ms (founder row by ${strandRow.FounderPeerId?.slice(-8) ?? '-'})`);
  const db = instance.database.getDatabase();
  await db.exec("PRAGMA schema_path = 'app,main'");
  return db;
}

async function write(db, body) {
  await db.exec(`insert into notes (id, body) values ('${randomUUID()}', '${body}')`);
  log(`  wrote "${body}"`);
}

await edge.start({ partyId: randomUUID(), bootstrapAddrs: [], relayAddrs: [], strandOfflineMode: 'offline' });
log(`edge node started in its own party, owner: ${edge.status.owner}`);
if (MODE === 'move') {
  const db = await openStrand('own cadre');
  await write(db, 'before the join');
}

const grant = execFileSync(CADRE, ['enroll', 'owner-grant', '--ttl', '1h', '--admin-port', String(adminPort)], { cwd: ownerDir, env: { ...process.env, CADRE_STARTUP_TOKEN: token } }).toString().trim();
log('owner grant minted');
const joined = await edge.joinCadre(decodeOwnerGrant(grant), { onProgress: (p) => log(`  join: ${p.state}${p.reason ? ` (${p.reason})` : ''}`) });
log(`joined party ${edge.options.partyId.slice(0, 8)}…, asOwner=${joined.asOwner}, strandMove=${joined.strandMove ? joined.strandMove.state : 'none'}`);
if (joined.formerPartyId) {
  try { await edge.dissolveFormerParty(); log('old cadre removed'); } catch (err) { log(`old cadre not removed: ${err.name}: ${err.message}`); }
}

const db = await openStrand('joined cadre');
const before = held;
await write(db, 'after the join');
const end = Date.now() + WAIT_MS;
while (held === before && Date.now() < end) await sleep(500);
log(held > before
  ? `RESULT: the write after the join reached the cadre (${MODE})`
  : `RESULT: the write after the join was NOT held by the cadre within ${WAIT_MS / 1000} s (${MODE}); queue: ${lastQueue}`);
log(`owner node strand lines: ${ownerLog.filter((l) => /Strand/.test(l)).map((l) => l.trim()).join(' | ') || 'none'}`);
await edge.stop();
process.exit(0);
