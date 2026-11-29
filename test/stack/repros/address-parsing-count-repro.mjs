// address-parsing-count-repro.mjs — how often one commit parses the cohort's addresses and peer ids.
//
//   npm i @serfab/cadre-core @serfab/cadre-cli @optimystic/db-p2p @optimystic/db-p2p-storage-fs @libp2p/crypto @libp2p/websockets
//   node address-parsing-count-repro.mjs
//
// A phone-like CadreNode (WebSocket only, offline mode with a file journal, closed strand) claims
// NODES local cadre-cli nodes and settles. Then V8 precise coverage (exact call counts) runs over
// COMMITS commits, each one entry row plus three child rows, spaced so each is held by every member
// before the next. Prints, per commit, the calls to the address-book helpers in
// @optimystic/db-p2p (peer-address-book.js), to `multiaddr()` and `peerIdFromString()`, and to
// libp2p's peer-store `merge`. The addresses do not change during the run, so every parse after
// the first per address is repeated work.
//
// env: NODES=2  COMMITS=5  SETTLE_MS=30000  CADRE=<cadre-cli bin>
import { mkdtempSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session } from 'node:inspector/promises';
import { CadreNode, ed25519KeyPairFromLibp2p, encodeNodeClaimPayload, decodeNodeClaimPayload, generateStrandMemberKey } from '@serfab/cadre-core';
import { memoryNodeStorage } from '@optimystic/db-p2p';
import { FileKVStore } from '@optimystic/db-p2p-storage-fs';
import { generateKeyPair } from '@libp2p/crypto/keys';
import { webSockets } from '@libp2p/websockets';

const HERE = new URL('.', import.meta.url).pathname;
const CADRE = process.env.CADRE ?? join(HERE, '..', 'node_modules/.bin/cadre');
const NODES = Number(process.env.NODES ?? 2);
const COMMITS = Number(process.env.COMMITS ?? 5);
const SETTLE_MS = Number(process.env.SETTLE_MS ?? 30000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t00 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t00) / 1000).toFixed(1).padStart(6)}s]`, ...a);

const SCHEMA = 'table entry (id text primary key, ts text, note text); table entry_item (entry_id text, item text, primary key (entry_id, item)); index entry_ts on entry (ts);';
const SAPP = { id: 'org.example.addrcount', version: '1', schemaVersion: 1, schema: SCHEMA, signature: '' };

const identity = await generateKeyPair('Ed25519');
const owner = ed25519KeyPairFromLibp2p(identity);
const strandId = randomUUID();
const storages = new Map();
const journalDir = mkdtempSync(join(tmpdir(), 'addrcount-journal-'));
const journals = new Map();
const held = new Set();
const phone = new CadreNode({
  privateKey: identity,
  controlNetwork: { partyId: randomUUID(), bootstrapNodes: [] },
  nodeClass: 'device',
  requireSignedSchemas: false,
  strandFilter: { mode: 'sAppId', sAppId: SAPP.id },
  storage: { open: async (scope) => { if (!storages.has(scope)) storages.set(scope, memoryNodeStorage()); return storages.get(scope); } },
  network: { listenAddrs: [], transports: [webSockets()], connectionGater: { denyDialMultiaddr: () => false } },
  hibernation: { enabled: false },
  strandOffline: {
    journal: (scope) => { if (!journals.has(scope)) journals.set(scope, new FileKVStore(join(journalDir, scope))); return journals.get(scope); },
    initialMode: 'offline',
  },
});
phone.on('strand:offline-status', ({ status }) => { if (status?.kind === 'committed') held.add(status.transactionId); });
await phone.start();
await phone.getControlDatabase().ensureOwnerKey(owner.publicKeyB64);
await phone.initializeSeedBootstrap(owner.privateKeyB64);
const memberKey = await generateStrandMemberKey();
await phone.publishStrand(strandId, 'c', memberKey);
const strand = await phone.addStrand({
  strandRow: { Id: strandId, MemberPrivateKey: memberKey, Type: 'c', FounderOwnerKey: owner.publicKeyB64, FounderPeerId: phone.peerId.toString() },
  sAppConfig: SAPP,
  founder: true,
});
const db = strand.database.getDatabase();
await db.exec("PRAGMA schema_path = 'app,main'");

const procs = [];
process.on('exit', () => { for (const p of procs) p.kill('SIGKILL'); });
for (let k = 1; k <= NODES; k++) {
  const dir = mkdtempSync(join(tmpdir(), `addrcount-node${k}-`));
  const ws = 46500 + k * 10 + 2, tcp = ws - 1;
  execFileSync(CADRE, ['init', '--dir', dir, '--port', String(tcp), '--ws-port', String(ws)], { stdio: 'ignore' });
  let out = '';
  const p = spawn(CADRE, ['start', '-c', join(dir, 'cadre.yaml'), '--no-health-server'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  procs.push(p);
  const waitFor = async (re, ms, what) => { const end = Date.now() + ms; while (!re.test(out)) { if (Date.now() > end) throw new Error(`node ${k}: timed out waiting for ${what}\n${out.slice(-1500)}`); await sleep(250); } };
  await waitFor(/Awaiting claim/, 60000, 'awaiting claim');
  const peerId = readFileSync(join(dir, 'cadre-peer.id'), 'utf8').trim();
  const secret = readFileSync(join(dir, 'claim.secret'), 'utf8').trim();
  await phone.claimNode(decodeNodeClaimPayload(encodeNodeClaimPayload({ peerId, multiaddrs: [`/ip4/127.0.0.1/tcp/${ws}/ws/p2p/${peerId}`], secret })));
  await waitFor(/Strand started/, 180000, 'strand started');
  log(`node ${k} claimed; its strand started`);
}
await sleep(SETTLE_MS);
log(`settled; phone strand connections: ${strand.libp2pNode?.getConnections().length ?? '?'}`);

async function commit(i) {
  const id = randomUUID();
  await db.exec('BEGIN');
  await db.exec('INSERT INTO entry (id, ts, note) VALUES (?, ?, ?)', [id, new Date().toISOString(), `entry ${i}`]);
  for (const it of ['a', 'b', 'c']) await db.exec('INSERT INTO entry_item (entry_id, item) VALUES (?, ?)', [id, it]);
  const tx = (await db.get('SELECT StampId() AS tx'))?.tx;
  await db.exec('COMMIT');
  const end = Date.now() + 30000;
  while (!held.has(tx) && Date.now() < end) await sleep(50);
  return held.has(tx);
}
await commit(0); // warm-up: first commit after settling, not counted

// ---- counted windows: the commits, then the same length idle (background), subtracted ----
const session = new Session();
session.connect();
await session.post('Profiler.enable');
async function counted(work) {
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  const t0 = Date.now();
  const out = await work();
  const { result } = await session.post('Profiler.takePreciseCoverage');
  await session.post('Profiler.stopPreciseCoverage');
  return { result, ms: Date.now() - t0, out };
}
const busy = await counted(async () => {
  let n = 0;
  for (let i = 1; i <= COMMITS; i++) { if (await commit(i)) n++; await sleep(1000); }
  return n;
});
const heldCount = busy.out;
const idle = await counted(() => sleep(busy.ms));
log(`commit window ${(busy.ms / 1000).toFixed(1)} s; idle window of the same length subtracted`);

const WATCH = [
  ['peer-address-book.js', 'mergeRecordPeerAddresses'],
  ['peer-address-book.js', 'mergePeerAddresses'],
  ['peer-address-book.js', 'validMultiaddrStrings'],
  ['@multiformats/multiaddr/dist/src/index.js', 'multiaddr'],
  ['@libp2p/peer-id/dist/src/index.js', 'peerIdFromString'],
  ['@libp2p/peer-store/dist/src/index.js', 'merge'],
];
const calls = (result, file, fn) => {
  let n = 0;
  for (const script of result) {
    if (!script.url.includes(file)) continue;
    for (const f of script.functions) if (f.functionName === fn) n += f.ranges[0]?.count ?? 0;
  }
  return n;
};
log(`${COMMITS} commits, ${heldCount} committed by the cadre; calls per commit (commit window minus idle):`);
for (const [file, fn] of WATCH) {
  const b = calls(busy.result, file, fn), i = calls(idle.result, file, fn);
  console.log(`  ${((b - i) / COMMITS).toFixed(1).padStart(8)}  ${fn}  (${file.split('/').slice(-2).join('/')})   [window ${b}, idle ${i}]`);
}
await phone.stop().catch(() => {});
process.exit(0);
