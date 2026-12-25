/**
 * What the shell needs to know before it can show a screen: whether the model is installed and, on
 * the live backend, whether this browser holds a record (design/specs/web/navigation.md — a browser
 * with no record shows only `Join`).
 */
import type { RecordState } from '$lib/sereus/record';
import { BACKEND, installModel } from '$lib/model';

export const session = $state<{ ready: boolean; record: RecordState }>({
  ready: false,
  record: { state: 'opening' },
});

let started = false;

/** Install the model and follow the record's state. Once per page load. */
export async function startSession(): Promise<void> {
  if (started) return;
  started = true;
  try {
    await installModel();
    if (BACKEND === 'live') {
      const { browserRecord } = await import('$lib/sereus/record');
      browserRecord.onState((s) => (session.record = s));
    } else {
      session.record = { state: 'open', partyId: 'fixtures', strandId: 'fixtures' };
    }
  } catch (err) {
    session.record = { state: 'failed', message: err instanceof Error ? err.message : String(err) };
  }
  session.ready = true;
}

/** Start a new record in this browser (story 03); the state follows through `onState`. */
export async function startNewRecord(): Promise<void> {
  const { browserRecord } = await import('$lib/sereus/record');
  await browserRecord.startNew();
}
