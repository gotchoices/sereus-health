/**
 * What a whole-record backup would cost before it is started.
 *
 * A device can only put a document in an archive if it has the bytes, and it does not necessarily
 * hold every document in the record — it keeps the ones it added or opened. So a whole-record
 * backup collects what it is missing first, and that collecting is the slow part.
 *
 * `import-export.md` · Running a whole-record backup requires the app to **say what it will cost
 * before starting** and then **never refuse**: the advice is advice, and the user chooses. This is
 * the number behind that sentence.
 */
import { getDatabase, newSchemaState, strandBlobs } from '../sereus/host';
import type { BlobRef } from '@serfab/cadre-core';

export interface DocumentCollectionPlan {
  /** Documents in the record. */
  total: number;
  /** Of those, the ones whose bytes this device already holds. */
  here: number;
  /** The ones that would have to be fetched first. */
  toCollect: number;
  /** How many bytes those are, from the sizes the rows record. */
  bytesToCollect: number;
}

/**
 * What a whole-record backup would have to collect on this device.
 *
 * With no strand — a test, a target with no node — nothing can be fetched and nothing needs to be:
 * every document is reported as here, which is the truthful answer for a database that is all
 * there is. The caller shows no advice, which is correct.
 */
export async function planDocumentCollection(): Promise<DocumentCollectionPlan> {
  // No table, so no documents to collect — and nothing to advise about.
  if (newSchemaState() !== 'ready') {
    return { total: 0, here: 0, toCollect: 0, bytesToCollect: 0 };
  }
  const db = await getDatabase();
  const rows: Array<{ content: string; size: number }> = [];
  for await (const r of db.eval(
    'SELECT content, size FROM log_entry_documents WHERE content IS NOT NULL',
  )) {
    rows.push({ content: r.content as string, size: Number(r.size ?? 0) });
  }

  // One entry per distinct reference: the same document on two entries is collected once.
  const byRef = new Map<string, number>();
  for (const r of rows) if (!byRef.has(r.content)) byRef.set(r.content, r.size);

  const blobs = strandBlobs();
  if (!blobs) {
    return { total: byRef.size, here: byRef.size, toCollect: 0, bytesToCollect: 0 };
  }

  let here = 0;
  let toCollect = 0;
  let bytesToCollect = 0;
  for (const [ref, size] of byRef) {
    try {
      // The reference goes to `stat` as it was stored, without being validated here first. The
      // blob service parses it and throws on anything malformed, which the catch below already
      // handles — and validating would mean importing cadre-core at RUNTIME for the sake of a
      // check the next line performs anyway. Type-only, so nothing is pulled in.
      //
      // `stat` without `probe`: what this machine already knows. The advice precedes a decision the
      // user is about to make and must not itself wait on the network.
      const stat = await blobs.stat(ref as BlobRef);
      if (stat.locality === 'here') here += 1;
      else { toCollect += 1; bytesToCollect += size; }
    } catch {
      // A reference that cannot be read counts as "would have to collect": the advice should err
      // toward warning, never toward a surprise part-way through a long collect.
      toCollect += 1;
      bytesToCollect += size;
    }
  }
  return { total: byRef.size, here, toCollect, bytesToCollect };
}
