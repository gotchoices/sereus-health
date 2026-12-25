<script lang="ts">
  /**
   * History and the open entry, side by side (design/generated/web/screens/LogHistory.md).
   * The list lives in this layout so it stays put while entries open beside it; the right pane is
   * whichever child route is active — an entry, a new one, a clone, or the hint when none is open.
   */
  import { page } from '$app/state';
  import { healthModel, type LogCursor, type LogEntry } from '@serfab/health-core/model';
  import {
    dismissChange,
    getPendingChanges,
    onChangeCommitted,
    overlayHistory,
    subscribePendingChanges,
  } from '@serfab/health-core';
  import { entryTime, type EntryTime } from '$lib/time';

  let { children } = $props();

  let entries = $state<LogEntry[]>([]);
  let cursor = $state<LogCursor | null>(null);
  let counts = $state(new Map<string, number>());
  let status = $state<'loading' | 'ready' | 'error'>('loading');
  let loadingMore = $state(false);

  /** Carries ?variant= on every link, so a fixture set survives moving around. */
  const search = $derived(page.url.search);
  const selected = $derived(page.params.entry);
  const atRoot = $derived(page.url.pathname === '/history');

  async function load() {
    status = 'loading';
    try {
      const first = await healthModel().logHistory.page(null);
      entries = first.entries;
      cursor = first.nextCursor;
      counts = await healthModel().logHistory.documentCounts(first.entries.map((e) => e.id));
      status = 'ready';
    } catch {
      status = 'error';
    }
  }

  async function more() {
    if (!cursor || loadingMore) return;
    loadingMore = true;
    try {
      const next = await healthModel().logHistory.page(cursor);
      entries = [...entries, ...next.entries];
      cursor = next.nextCursor;
      const extra = await healthModel().logHistory.documentCounts(next.entries.map((e) => e.id));
      counts = new Map([...counts, ...extra]);
    } finally {
      loadingMore = false;
    }
  }

  // Reload when the fixture set changes; the variant is read by the model on each call.
  $effect(() => {
    void search;
    load();
  });

  // A save or delete lands in the background (the core's save queue): read the list again once it has.
  $effect(() => onChangeCommitted(() => load()));

  // Changes still on their way, merged in as the phone does (core sync/historyOverlay): a saved entry
  // shows at once and a deleted one goes, each marked until it is written; a refused one is reported.
  let pending = $state(getPendingChanges());
  $effect(() => subscribePendingChanges(() => (pending = [...getPendingChanges()])));
  const overlay = $derived(overlayHistory(entries, pending));
  const failed = $derived(pending.filter((c) => c.state === 'failed'));

  /** Load the next page when the end of the list comes into view. */
  function nearEnd(node: HTMLElement) {
    const io = new IntersectionObserver((seen) => {
      if (seen.some((s) => s.isIntersecting)) more();
    });
    io.observe(node);
    return () => io.disconnect();
  }

  type Row = { entry: LogEntry; when: EntryTime };
  const groups = $derived.by(() => {
    const out: Array<{ key: string; day: string; rows: Row[] }> = [];
    for (const entry of overlay.rows) {
      const when = entryTime(entry.timestamp, entry.eventUtcOffsetMinutes);
      const last = out[out.length - 1];
      if (last && last.key === when.dayKey) last.rows.push({ entry, when });
      else out.push({ key: when.dayKey, day: when.day, rows: [{ entry, when }] });
    }
    return out;
  });

  const MAX_ITEMS = 5;
  const itemLine = (items: string[]) =>
    items.length > MAX_ITEMS ? `${items.slice(0, MAX_ITEMS).join(', ')} +${items.length - MAX_ITEMS} more` : items.join(', ');
  const accent = (type: string) =>
    ({ activity: 'var(--accent-activity)', condition: 'var(--accent-condition)', outcome: 'var(--accent-outcome)' })[
      type.toLowerCase()
    ] ?? 'var(--text-secondary)';
</script>

<div class={["panes", atRoot && "at-root"]}>
  <section class="list" aria-label="History">
    <header>
      <h1>History</h1>
      <a class="button primary" href={`/history/new${search}`}>New entry</a>
    </header>

    {#if status === 'loading'}
      <p class="note muted">Loading…</p>
    {:else if status === 'error'}
      <div class="note">
        <p>History could not be loaded.</p>
        <button onclick={load}>Try again</button>
      </div>
    {/if}
    {#each failed as c (c.key)}
      <div class="failed" role="alert">
        <span>A change was not saved{c.error ? `: ${c.error}` : '.'}</span>
        <button onclick={() => dismissChange(c.key)}>Dismiss</button>
      </div>
    {/each}
    {#if status === 'ready' && overlay.rows.length === 0}
      <div class="note">
        <p>No entries yet.</p>
        <a class="button primary" href={`/history/new${search}`}>New entry</a>
      </div>
    {:else if status === 'ready'}
      {#each groups as g (g.key)}
        <h2 class="day">{g.day}</h2>
        <ul>
          {#each g.rows as { entry, when } (entry.id)}
            <li class={{ selected: entry.id === selected }}>
              <a class="row" href={`/history/${entry.id}${search}`} aria-current={entry.id === selected ? 'true' : undefined}>
                <span class="line1">
                  <span class="badge" style:--accent={accent(entry.type)}>{entry.type}</span>
                  <span class="time">{when.time}</span>
                  {#if when.zoneHint}<span class="zone muted">{when.zoneHint}</span>{/if}
                  {#if overlay.marks.get(entry.id) === 'saving'}<span class="mark muted" title="Saving">Saving…</span>
                  {:else if overlay.marks.get(entry.id) === 'local'}<span class="mark muted" title="Kept in this browser only, until another of your machines holds it">This browser only</span>{/if}
                </span>
                <span class="line2">
                  {#if counts.get(entry.id)}<span class="clip muted" title="Documents">📎 {counts.get(entry.id)}</span>{/if}
                  {#if entry.items.length}{itemLine(entry.items)}{:else}<span class="muted">No items</span>{/if}
                </span>
                {#if entry.comment}<span class="line3 muted">{entry.comment}</span>{/if}
              </a>
              <a class="clone muted" href={`/history/${entry.id}/clone${search}`} title="Clone this entry" aria-label="Clone this entry">⧉</a>
            </li>
          {/each}
        </ul>
      {/each}
      {#if cursor}<div {@attach nearEnd} class="note muted">{loadingMore ? 'Loading more…' : ''}</div>{/if}
    {/if}
  </section>

  <section class="detail">
    {@render children()}
  </section>
</div>

<style>
  .panes { display: grid; grid-template-columns: minmax(320px, 420px) 1fr; height: 100vh; }
  .list { border-right: 1px solid var(--border); overflow-y: auto; }
  .detail { overflow-y: auto; min-width: 0; }
  header {
    position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between;
    padding: var(--space-4); background: var(--background); border-bottom: 1px solid var(--border);
  }
  h1 { margin: 0; font-size: 1.4rem; }
  .day {
    margin: 0; padding: var(--space-3) var(--space-4) var(--space-1); font-size: 0.8rem;
    font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; color: var(--text-secondary);
  }
  ul { list-style: none; margin: 0; padding: 0; }
  li { position: relative; border-bottom: 1px solid var(--border); }
  li:hover { background: var(--surface-muted); }
  li.selected { background: var(--surface-muted); box-shadow: inset 3px 0 0 var(--accent-primary); }
  .row {
    display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-3) var(--space-6) var(--space-3) var(--space-4);
    color: var(--text-primary); text-decoration: none;
  }
  .line1 { display: flex; align-items: center; gap: var(--space-2); }
  .badge {
    font-size: 0.75rem; font-weight: 600; padding: 1px var(--space-2); border-radius: 999px;
    border: 1px solid var(--accent); color: var(--accent);
  }
  .time { font-variant-numeric: tabular-nums; }
  .zone { font-size: 0.8rem; }
  .mark { margin-left: auto; font-size: 0.75rem; }
  .failed {
    display: flex; gap: var(--space-3); align-items: center; justify-content: space-between;
    margin: var(--space-2) var(--space-4); padding: var(--space-2) var(--space-3);
    background: var(--banner-error); border-radius: 8px;
  }
  .line2 { display: flex; gap: var(--space-2); }
  .line3 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-style: italic; }
  .clone { position: absolute; top: var(--space-3); right: var(--space-3); text-decoration: none; padding: 0 var(--space-1); }
  .note { padding: var(--space-4); }
  .button {
    display: inline-block; padding: var(--space-2) var(--space-3); border-radius: 8px; text-decoration: none;
    border: 1px solid var(--border); color: var(--text-primary);
  }
  .button.primary { background: var(--accent-primary); border-color: var(--accent-primary); color: #fff; }
  @media (max-width: 900px) {
    .panes { grid-template-columns: 1fr; height: auto; }
    .panes.at-root .detail { display: none; }
    .panes:not(.at-root) .list { display: none; }
    .list { border-right: none; }
  }
</style>
