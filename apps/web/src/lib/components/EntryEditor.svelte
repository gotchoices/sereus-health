<script lang="ts">
  /**
   * One entry, in History's right pane (design/generated/web/screens/EditEntry.md).
   *
   * Save and Delete hand the change to the core's save queue (`entryEditor.submit`), which journals
   * it in this browser and writes it in the background, as on the phone; the pane then shows the
   * entry. On the fixtures nothing is saved, so Save stays disabled and the form says so.
   */
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { healthModel, type EditEntryMode, type HydratedItem, type StatRow } from '@serfab/health-core/model';
  import { BACKEND } from '$lib/model';
  import ItemPicker from '$lib/components/ItemPicker.svelte';
  import { getPendingChanges, onChangeCommitted, subscribePendingChanges } from '@serfab/health-core';

  let { mode, entryId }: { mode: EditEntryMode; entryId?: string } = $props();

  let status = $state<'loading' | 'ready' | 'error' | 'saving'>('loading');
  let types = $state<StatRow[]>([]);
  let typeName = $state('');
  let items = $state<HydratedItem[]>([]);
  let values = $state<Record<string, string>>({});
  let when = $state('');
  let comment = $state('');

  const search = $derived(page.url.search);
  const title = $derived(mode === 'new' ? 'New entry' : mode === 'clone' ? 'Clone of an entry' : 'Entry');
  let saving = $state(false);
  let saveError = $state<string | null>(null);

  // An entry may have no items when it carries a comment or a document (domain/logging.md).
  const typeId = $derived(types.find((t) => t.name === typeName)?.id ?? '');
  const canSave = $derived(
    BACKEND !== 'mock' && status === 'ready' && !saving && !!typeId && !!when && (items.length > 0 || !!comment.trim()),
  );

  /** A `datetime-local` value in the viewer's zone — the phone edits in the device's zone too. */
  function localInput(iso: string): string {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  async function load() {
    status = 'loading';
    try {
      const model = healthModel().entryEditor;
      const [stats, draft] = await Promise.all([model.typeStats(), model.load(mode, entryId)]);
      types = [...stats].sort((a, b) => b.usageCount - a.usageCount || a.name.localeCompare(b.name));
      typeName = draft.type || types[0]?.name || '';
      items = mode === 'new' ? [] : (draft.items ?? []);
      values = Object.fromEntries(
        items.flatMap((it) => it.quantifiers.filter((q) => q.value != null).map((q) => [`${it.id}|${q.id}`, String(q.value)])),
      );
      when = localInput(draft.timestamp);
      comment = draft.comment ?? '';
      status = 'ready';
    } catch (err) {
      console.warn('[EntryEditor] load failed:', err instanceof Error ? `${err.name}: ${err.message}` : err);
      // An entry whose save has not landed yet (just saved, or replayed after a reload) is not in the
      // database to open: wait for its write rather than calling it unopenable.
      const stillSaving = getPendingChanges().some(
        (c) => c.intent.kind !== 'other' && c.intent.entryId === entryId && c.state === 'saving',
      );
      status = stillSaving ? 'saving' : 'error';
    }
  }

  $effect(() => onChangeCommitted((c) => {
    if (status === 'saving' && c.entryId === entryId) load();
  }));

  // After a reload the save queue restores its journal in the background, so an entry it is about to
  // replay may only be known to be on its way a moment after the editor first looked.
  $effect(() => subscribePendingChanges(() => {
    if (status !== 'error') return;
    const saving = getPendingChanges().some((c) => c.intent.kind !== 'other' && c.intent.entryId === entryId && c.state === 'saving');
    if (saving) status = 'saving';
  }));

  $effect(() => {
    void mode;
    void entryId;
    void search;
    load();
  });

  function pickType(name: string) {
    if (name === typeName) return;
    // Single-type rule: an entry's items all belong to its type, so changing it clears them.
    if (items.length && !confirm('Changing the type removes the items you added. Continue?')) return;
    typeName = name;
    items = [];
  }

  function addItem(item: HydratedItem) {
    if (items.some((it) => it.id === item.id)) return;
    items = [...items, item];
  }

  function removeItem(id: string) {
    items = items.filter((it) => it.id !== id);
  }

  /** The quick nudges the phone offers (Now · −1h · Yesterday), relative to now. */
  function nudge(kind: 'now' | 'hour' | 'yesterday') {
    const d = new Date();
    if (kind === 'hour') d.setHours(d.getHours() - 1);
    if (kind === 'yesterday') d.setDate(d.getDate() - 1);
    when = localInput(d.toISOString());
  }

  async function save() {
    if (!canSave) return;
    saving = true;
    saveError = null;
    try {
      const id = mode === 'edit' && entryId ? entryId : crypto.randomUUID();
      const timestamp = new Date(when).toISOString(); // `when` is in this browser's zone
      const draft = {
        timestamp,
        typeId,
        comment: comment.trim() || null,
        items: items.map((it) => ({
          id: it.id,
          isBundle: it.isBundle,
          values: Object.fromEntries(
            it.quantifiers.flatMap((q) => {
              const raw = values[`${it.id}|${q.id}`];
              const v = Number(raw);
              return raw !== undefined && raw !== '' && Number.isFinite(v) ? [[q.id, v] as const] : [];
            }),
          ),
        })),
      };
      const preview = {
        id,
        timestamp,
        type: typeName,
        items: items.filter((it) => !it.isBundle).map((it) => it.name),
        comment: draft.comment ?? undefined,
      };
      await healthModel().entryEditor.submit(
        mode === 'edit' && entryId ? { kind: 'update', entryId: id, draft } : { kind: 'create', entryId: id, draft },
        preview,
      );
      await goto(`/history/${id}${search}`);
    } catch (err) {
      saveError = err instanceof Error ? err.message : String(err);
    } finally {
      saving = false;
    }
  }

  async function remove() {
    if (BACKEND === 'mock' || mode !== 'edit' || !entryId) return;
    if (!confirm('Delete this entry? This cannot be undone.')) return;
    try {
      await healthModel().entryEditor.submit({ kind: 'delete', entryId });
      await goto(`/history${search}`);
    } catch (err) {
      saveError = err instanceof Error ? err.message : String(err);
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') goto(`/history${search}`);
    else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      save();
    }
  }

  /** The comment field grows with what is typed. */
  function autogrow(node: HTMLTextAreaElement) {
    const fit = () => {
      node.style.height = 'auto';
      node.style.height = `${node.scrollHeight}px`;
    };
    node.addEventListener('input', fit);
    queueMicrotask(fit);
    return () => node.removeEventListener('input', fit);
  }
</script>

<svelte:window onkeydown={onKey} />

<article class="editor">
  <header>
    <a class="back" href={`/history${search}`}>← History</a>
    <h1>{title}</h1>
  </header>

  {#if status === 'loading'}
    <p class="muted">Loading…</p>
  {:else if status === 'saving'}
    <p class="muted">This entry is still being saved — it opens here as soon as it is written.</p>
  {:else if status === 'error'}
    <p>This entry could not be opened.</p>
    <p><a href={`/history${search}`}>Back to History</a></p>
  {:else}
    {#if BACKEND === 'mock'}
      <p class="banner">Sample data: changes here are not saved.</p>
    {/if}

    <section>
      <h2>Type</h2>
      <div class="chips" role="radiogroup" aria-label="Type">
        {#each types as t (t.id)}
          <button type="button" role="radio" aria-checked={t.name === typeName} class={{ chip: true, on: t.name === typeName }} onclick={() => pickType(t.name)}>
            {t.name}
          </button>
        {/each}
      </div>
    </section>

    <section>
      <h2>Items</h2>
      {#if items.length === 0}
        <p class="muted">No items. An entry can be just a comment or a document.</p>
      {:else}
        <ul class="items">
          {#each items as it (it.id)}
            <li>
              <div class="item-name">
                <strong>{#if it.isBundle}<span title="Bundle">📦</span> {/if}{it.name}</strong>
                {#if it.categoryName}<span class="muted">{it.categoryName}</span>{/if}
                <button class="remove" type="button" onclick={() => removeItem(it.id)} aria-label={`Remove ${it.name}`} title="Remove">×</button>
              </div>
              {#each it.quantifiers as q (q.id)}
                <label class="quantifier">
                  <span>{q.name}</span>
                  <input type="number" bind:value={values[`${it.id}|${q.id}`]} min={q.minValue ?? undefined} max={q.maxValue ?? undefined} />
                  {#if q.units}<span class="muted">{q.units}</span>{/if}
                </label>
              {/each}
            </li>
          {/each}
        </ul>
      {/if}
      {#if typeId}
        <div class="picker">
          <ItemPicker {typeId} {typeName} exclude={new Set(items.map((it) => it.id))} onadd={addItem} />
        </div>
      {/if}
    </section>

    <section>
      <h2><label for="when">When</label></h2>
      <div class="when">
        <input id="when" type="datetime-local" bind:value={when} />
        <button type="button" onclick={() => nudge('now')}>Now</button>
        <button type="button" onclick={() => nudge('hour')}>−1h</button>
        <button type="button" onclick={() => nudge('yesterday')}>Yesterday</button>
      </div>
    </section>

    <section>
      <h2><label for="comment">Comment</label></h2>
      <textarea id="comment" rows="3" placeholder="Add a note (optional)…" bind:value={comment} {@attach autogrow}></textarea>
    </section>

    <section>
      <h2>Documents</h2>
      <p class="muted">Attaching documents arrives with the document picker.</p>
    </section>

    <footer>
      <button class="primary" onclick={save} disabled={!canSave} title={BACKEND === 'mock' ? 'Nothing is saved on sample data' : 'Save (Ctrl+Enter)'}>{saving ? 'Saving…' : 'Save'}</button>
      <a href={`/history${search}`}>Cancel</a>
      {#if mode === 'edit' && BACKEND !== 'mock'}<button class="danger" onclick={remove}>Delete</button>{/if}
      <span class="muted small">Ctrl+Enter saves · Esc leaves</span>
    </footer>
    {#if saveError}<p class="error" role="alert">Not saved: {saveError}</p>{/if}
  {/if}
</article>

<style>
  .editor { padding: var(--space-4) var(--space-6) var(--space-6); max-width: 760px; }
  header { margin-bottom: var(--space-4); }
  h1 { margin: var(--space-1) 0 0; font-size: 1.4rem; }
  h2 { margin: 0 0 var(--space-2); font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--text-secondary); }
  section { margin-bottom: var(--space-5); }
  .back { display: none; text-decoration: none; }
  .banner {
    background: var(--surface-muted); border-left: 3px solid var(--accent-condition);
    padding: var(--space-2) var(--space-3); margin: 0 0 var(--space-4);
  }
  .chips { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  .chip { border-radius: 999px; }
  .chip.on { background: var(--accent-primary); border-color: var(--accent-primary); color: #fff; }
  .items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-2); }
  .items li { border: 1px solid var(--border); border-radius: 8px; padding: var(--space-3); }
  .item-name { display: flex; gap: var(--space-2); align-items: baseline; }
  .remove { margin-left: auto; border: none; background: none; font-size: 1.1rem; line-height: 1; padding: 0 var(--space-1); cursor: pointer; color: var(--text-secondary); }
  .picker { margin-top: var(--space-2); }
  .when { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; }
  .quantifier { display: flex; align-items: center; gap: var(--space-2); margin-top: var(--space-2); }
  .quantifier input { width: 7rem; }
  input, textarea {
    font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border);
    border-radius: 8px; padding: var(--space-2);
  }
  textarea { width: 100%; max-width: var(--reading-width); resize: none; overflow: hidden; }
  footer { display: flex; align-items: center; gap: var(--space-4); }
  .small { font-size: 0.85rem; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  .danger { margin-left: auto; color: #c62828; }
  .error { color: #c62828; }
  @media (max-width: 900px) { .back { display: inline; } }
</style>
