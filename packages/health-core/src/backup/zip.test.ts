/**
 * The zip writer, checked against the system `unzip`.
 *
 * A container format written by hand is only as good as something else's willingness to read it,
 * so these tests write real archives to a temp directory and run `unzip -t` and `unzip -p` over
 * them. A unit test that only re-read my own bytes would agree with my own mistakes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ArchiveTooLargeError, writeZip, type ZipEntry } from './zip';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

async function archive(entries: ZipEntry[]): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'health-zip-'));
  dirs.push(dir);
  const chunks: Uint8Array[] = [];
  for await (const chunk of writeZip(entries)) chunks.push(chunk);
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  const path = join(dir, 'backup.zip');
  writeFileSync(path, out);
  return path;
}

const bytesOf = (text: string): ZipEntry['bytes'] => [new TextEncoder().encode(text)];

describe('writeZip', () => {
  it('produces an archive the system unzip calls valid', async () => {
    const path = await archive([
      { name: 'backup.yaml', size: 5, bytes: bytesOf('hello') },
      { name: 'documents/bafkreiabc', size: 3, bytes: bytesOf('pdf') },
    ]);
    const out = execFileSync('unzip', ['-t', path], { encoding: 'utf8' });
    expect(out).toContain('No errors detected');
  });

  it('gives back exactly the bytes it was given', async () => {
    const payload = 'lab report éè — contents';
    const path = await archive([{ name: 'documents/x', size: new TextEncoder().encode(payload).length, bytes: bytesOf(payload) }]);
    const got = execFileSync('unzip', ['-p', path, 'documents/x'], { encoding: 'utf8' });
    expect(got).toBe(payload);
  });

  it('keeps entries in folders', async () => {
    const path = await archive([
      { name: 'backup.yaml', size: 1, bytes: bytesOf('y') },
      { name: 'documents/a', size: 1, bytes: bytesOf('a') },
      { name: 'documents/b', size: 1, bytes: bytesOf('b') },
    ]);
    const listing = execFileSync('unzip', ['-Z', '-1', path], { encoding: 'utf8' }).trim().split('\n');
    expect(listing).toEqual(['backup.yaml', 'documents/a', 'documents/b']);
  });

  it('writes a file delivered in several chunks', async () => {
    // A document is read from the blob service in pieces; the CRC and the length must come out the
    // same as if it had arrived whole.
    const parts = ['one', 'two', 'three'];
    const enc = new TextEncoder();
    const path = await archive([{
      name: 'documents/split',
      size: parts.join('').length,
      bytes: (async function* () { for (const p of parts) yield enc.encode(p); })(),
    }]);
    expect(execFileSync('unzip', ['-t', path], { encoding: 'utf8' })).toContain('No errors detected');
    expect(execFileSync('unzip', ['-p', path, 'documents/split'], { encoding: 'utf8' })).toBe('onetwothree');
  });

  it('writes a well-formed empty archive', async () => {
    // Checked against the format rather than against `unzip`, which exits non-zero on an empty
    // archive as a matter of opinion. An empty one cannot occur in practice — a whole-record
    // backup always carries its YAML — but the writer should still be correct for it.
    const path = await archive([]);
    const file = readFileSync(path);
    expect(file).toHaveLength(22); // the End Of Central Directory record, and nothing else
    expect(file.readUInt32LE(0)).toBe(0x06054b50);
    expect(file.readUInt16LE(10)).toBe(0); // entries in this archive
  });

  it('handles a zero-length entry', async () => {
    const path = await archive([{ name: 'documents/empty', size: 0, bytes: [] }]);
    expect(execFileSync('unzip', ['-t', path], { encoding: 'utf8' })).toContain('No errors detected');
  });

  it('is byte-for-byte reproducible', async () => {
    // Entries carry a fixed timestamp, not the clock, so the same backup written twice is the same
    // file — which is what lets a user tell that nothing changed.
    const make = () => archive([{ name: 'documents/a', size: 3, bytes: bytesOf('abc') }]);
    expect(readFileSync(await make())).toEqual(readFileSync(await make()));
  });

  it('refuses an entry whose bytes do not match its declared size', async () => {
    // The size comes from the document row and the bytes from the blob service; if they disagree,
    // something is wrong upstream and a silently truncated archive is the worst way to find out.
    await expect(archive([{ name: 'documents/x', size: 99, bytes: bytesOf('short') }]))
      .rejects.toThrow(/expected 99 bytes, read 5/);
  });

  it('names its limit rather than producing a broken archive', () => {
    expect(new ArchiveTooLargeError(5_000_000_000).message).toContain('log history');
  });
});
