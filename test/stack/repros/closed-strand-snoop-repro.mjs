// closed-strand-snoop-repro.mjs — can a party that was never invited read a CLOSED strand?
//
//   npm i @serfab/cadre-core @serfab/cadre-cli @serfab/quereus-plugin-sereus @quereus/quereus \
//         @optimystic/db-p2p @libp2p/crypto @libp2p/websockets
//   node closed-strand-snoop-repro.mjs
//
// 1. A phone-like CadreNode (WebSocket only, no listen addresses) founds a closed strand ('c', with a
//    member key from generateStrandMemberKey) and writes three private rows.
// 2. It claims one local cadre-cli node, which starts the strand and copies it.
// 3. The phone stops, so only the node serves the strand.
// 4. A stranger: a fresh Quereus Database with connectToStrand, no party, no keys, no invitation, only
//    the strand id and the node's strand address, tries to read the rows.
//
// The strand id and an address are what a stranger needs. Both can leak: a strand id travels in
// every invitation, and a node's address is on the open network.
//
// env: WRITE=1 (the stranger also tries to insert a row)
//      TYPE=c|o (c: closed, the case; o: open, the control that shows the stranger's method works)
//      CADRE=<cadre-cli bin>  WAIT_MS=30000 (replication wait)  READ_MS=90000 (stranger's budget)
import { mkdtempSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '@quereus/quereus';
import { CadreNode, ed25519KeyPairFromLibp2p, encodeNodeClaimPayload, decodeNodeClaimPayload, generateStrandMemberKey } from '@serfab/cadre-core';
import { connectToStrand } from '@serfab/quereus-plugin-sereus';
import { memoryNodeStorage } from '@optimystic/db-p2p';
import { generateKeyPair } from '@libp2p/crypto/keys';
import { webSockets } from '@libp2p/websockets';

const HERE = new URL('.', import.meta.url).pathname;
const CADRE = process.env.CADRE ?? join(HERE, '..', 'node_modules/.bin/cadre');
const WAIT_MS = Number(process.env.WAIT_MS ?? 30000);
const READ_MS = Number(process.env.READ_MS ?? 90000);
const TYPE = process.env.TYPE === 'o' ? 'o' : 'c';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t00 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t00) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const within = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(`${what}: no answer in ${ms} ms`); })]);

const SCHEMA = 'table secret (id text primary key, note text);';
const SAPP = { id: 'org.example.snoop', version: '1', schemaVersion: 1, schema: SCHEMA, signature: '' };

// ---- the owner: phone + one claimed node ----
const identity = await generateKeyPair('Ed25519');
const owner = ed25519KeyPairFromLibp2p(identity);
const strandId = randomUUID();
const storages = new Map();
const phone = new CadreNode({
  privateKey: identity,
  controlNetwork: { partyId: randomUUID(), bootstrapNodes: [] },
  nodeClass: 'device',
  requireSignedSchemas: false,
  strandFilter: { mode: 'sAppId', sAppId: SAPP.id },
  storage: { open: async (scope) => { if (!storages.has(scope)) storages.set(scope, memoryNodeStorage()); return storages.get(scope); } },
  network: { listenAddrs: [], transports: [webSockets()], connectionGater: { denyDialMultiaddr: () => false } },
  hibernation: { enabled: false },
});
await phone.start();
await phone.getControlDatabase().ensureOwnerKey(owner.publicKeyB64);
await phone.initializeSeedBootstrap(owner.privateKeyB64);
const memberKey = TYPE === 'c' ? await generateStrandMemberKey() : null;
await phone.publishStrand(strandId, TYPE, memberKey ?? undefined);
const strand = await phone.addStrand({
  strandRow: { Id: strandId, MemberPrivateKey: memberKey, Type: TYPE, FounderOwnerKey: owner.publicKeyB64, FounderPeerId: phone.peerId.toString() },
  sAppConfig: SAPP,
  founder: true,
});
const db = strand.database.getDatabase();
await db.exec("PRAGMA schema_path = 'app,main'");
for (let i = 1; i <= 3; i++) await db.exec('INSERT INTO secret (id, note) VALUES (?, ?)', [randomUUID(), `private note ${i}`]);
log(`owner founded ${TYPE === 'c' ? 'closed' : 'OPEN (control)'} strand ${strandId.slice(0, 8)}… and wrote 3 rows`);

const procs = [];
process.on('exit', () => { for (const p of procs) p.kill('SIGKILL'); });
const dir = mkdtempSync(join(tmpdir(), 'snoop-node-'));
const ws = 46412, tcp = 46411;
execFileSync(CADRE, ['init', '--dir', dir, '--port', String(tcp), '--ws-port', String(ws)], { stdio: 'ignore' });
let out = '';
const proc = spawn(CADRE, ['start', '-c', join(dir, 'cadre.yaml'), '--no-health-server'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
proc.stdout.on('data', (d) => { out += d; }); proc.stderr.on('data', (d) => { out += d; });
procs.push(proc);
const waitFor = async (re, ms, what) => { const end = Date.now() + ms; while (!re.test(out)) { if (Date.now() > end) throw new Error(`node: timed out waiting for ${what}\n${out.slice(-1500)}`); await sleep(250); } };
await waitFor(/Awaiting claim/, 60000, 'awaiting claim');
const nodePeerId = readFileSync(join(dir, 'cadre-peer.id'), 'utf8').trim();
const secret = readFileSync(join(dir, 'claim.secret'), 'utf8').trim();
await phone.claimNode(decodeNodeClaimPayload(encodeNodeClaimPayload({ peerId: nodePeerId, multiaddrs: [`/ip4/127.0.0.1/tcp/${ws}/ws/p2p/${nodePeerId}`], secret })));
await waitFor(/Strand started/, 180000, 'strand started');
log(`owner claimed a cadre-cli node (${nodePeerId.slice(-6)}); its strand started`);

// The node's strand address, as the owner's strand node is connected to it.
let nodeStrandAddr = null;
const end = Date.now() + 120000;
while (!nodeStrandAddr && Date.now() < end) {
  const c = (strand.libp2pNode?.getConnections() ?? [])[0];
  if (c) nodeStrandAddr = `${c.remoteAddr.toString().split('/p2p/')[0]}/p2p/${c.remotePeer.toString()}`;
  else await sleep(1000);
}
if (!nodeStrandAddr) { log('RESULT: inconclusive (the owner never connected to the node\'s strand)'); process.exit(2); }
// Every port the node's process listens on besides its control ports: the strand's TCP and WS.
const strandPeer = nodeStrandAddr.split('/p2p/')[1];
const ports = execFileSync('lsof', ['-nP', '-a', '-p', String(proc.pid), '-iTCP', '-sTCP:LISTEN'], { encoding: 'utf8' })
  .split('\n').slice(1).map((l) => l.trim().split(/\s+/)[8]?.split(':').pop()).filter((x) => x && x !== String(tcp) && x !== String(ws));
const strangerAddrs = [...new Set(ports)].flatMap((port) => [`/ip4/127.0.0.1/tcp/${port}/p2p/${strandPeer}`, `/ip4/127.0.0.1/tcp/${port}/ws/p2p/${strandPeer}`]);
await db.exec('INSERT INTO secret (id, note) VALUES (?, ?)', [randomUUID(), 'private note 4 (written with the node connected)']);
await sleep(WAIT_MS);
log(`node's strand addresses offered to the stranger: ${strangerAddrs.map((x) => x.split('/p2p/')[0]).join(' ')}`);
await phone.stop();
log('owner phone stopped: only the node serves the strand now');

// ---- the stranger ----
const stranger = new Database();
const strangerStorage = memoryNodeStorage();
let rows = [];
let failure = null;
const readEnd = Date.now() + READ_MS;
let conn = null;
let attempts = 0;
while (!conn && Date.now() < readEnd) {
  attempts++;
  try { conn = await within(connectToStrand(stranger, { strandId, bootstrapNodes: strangerAddrs, storage: strangerStorage,
    // The app's schema is public: it ships inside the app.
    schema: SCHEMA, schemaVersion: SAPP.schemaVersion }), READ_MS, 'connectToStrand'); }
  catch (err) { failure = err; await sleep(3000); }
}
if (conn) log(`stranger's catalog: ${JSON.stringify(conn.hydrated ?? null)}; app schema: ${JSON.stringify(conn.appSchema?.state ?? conn.appSchemaState ?? null)}`);
log(conn ? `stranger connected after ${attempts} attempt(s) (no party, no keys, no invitation)` : `stranger could not connect in ${READ_MS} ms (${attempts} attempts)`);
try {
  while (conn && Date.now() < readEnd) {
    try {
      rows = [];
      for await (const r of stranger.eval('select note from app.secret order by note')) rows.push(r.note);
      if (rows.length) break;
    } catch (err) { failure = err; }
    await sleep(2000);
  }
} catch (err) { failure = err; }
// WRITE=1: the stranger also tries to insert a row, then reads it back (through its own connection).
let wrote = null;
if (process.env.WRITE === '1' && conn) {
  try {
    await stranger.exec("PRAGMA schema_path = 'app,main'").catch(() => {});
    await within(stranger.exec('INSERT INTO app.secret (id, note) VALUES (?, ?)', [randomUUID(), 'written by a stranger']), 60000, 'stranger insert');
    const back = [];
    for await (const r of stranger.eval("select note from app.secret where note = 'written by a stranger'")) back.push(r.note);
    wrote = back.length ? 'committed' : 'not visible after insert';
  } catch (err) { wrote = `refused: ${String(err.message ?? err).slice(0, 200)}`; }
  log(`stranger write: ${wrote}`);
  // A second, fresh stranger: does the node hold the first stranger's row?
  if (wrote === 'committed') {
    const second = new Database();
    try {
      const c2 = await within(connectToStrand(second, { strandId, bootstrapNodes: strangerAddrs, storage: memoryNodeStorage(), schema: SCHEMA, schemaVersion: SAPP.schemaVersion }), 60000, 'second connect');
      const seen = [];
      for await (const r of second.eval("select note from app.secret where note = 'written by a stranger'")) seen.push(r.note);
      log(`second stranger sees the stranger's row on the node: ${seen.length ? 'yes' : 'no'}`);
      await second.close().catch(() => {}); await c2.shutdown?.().catch(() => {});
    } catch (err) { log(`second stranger: ${String(err.message ?? err).slice(0, 160)}`); }
  }
}
if (rows.length) {
  log(`stranger read ${rows.length} row(s): ${rows.map((n) => JSON.stringify(n)).join(', ')}`);
  log(`RESULT: a party that was never invited READ the ${TYPE === 'c' ? 'closed' : 'open'} strand`);
} else {
  log(`RESULT: the stranger read nothing${failure ? ` (${String(failure.message ?? failure).slice(0, 200)})` : ''}`);
}
await stranger.close().catch(() => {});
await conn?.shutdown?.().catch(() => {});
process.exit(0);
