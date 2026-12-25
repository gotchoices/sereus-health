<script lang="ts">
  /**
   * GettingStarted (design/generated/web/screens/GettingStarted.md): the ways to a first record — a
   * published starter catalog, a file, or by hand. A file is whatever its contents say: a catalog, or
   * a backup whose entries and documents come in with it (design/specs/domain/import-export.md). The
   * preview names which, and everything that will be added, before anything is written.
   */
  import { goto } from '$app/navigation';
  import { BACKEND } from '$lib/model';
  import {
    commitImportFile,
    fetchCatalog,
    fetchCatalogIndex,
    previewImportFile,
    readChosenFile,
    type CatalogIndexEntry,
    type ImportFile,
    type ImportSummary,
  } from '$lib/data/catalogImport';

  type View =
    | { kind: 'home' }
    | { kind: 'online'; status: 'loading' | 'ready' | 'error'; catalogs: CatalogIndexEntry[]; error?: string }
    | { kind: 'preview'; name: string; file: ImportFile; result: ImportSummary }
    | { kind: 'importing'; name: string }
    | { kind: 'done'; name: string; result: ImportSummary };

  let view = $state<View>({ kind: 'home' });
  let error = $state<string | null>(null);
  let dragging = $state(false);
  let fileInput = $state<HTMLInputElement>();

  async function showOnline() {
    error = null;
    view = { kind: 'online', status: 'loading', catalogs: [] };
    try {
      view = { kind: 'online', status: 'ready', catalogs: await fetchCatalogIndex() };
    } catch (err) {
      view = { kind: 'online', status: 'error', catalogs: [], error: message(err) };
    }
  }

  async function preview(name: string, load: () => Promise<ImportFile>) {
    error = null;
    try {
      const file = await load();
      view = { kind: 'preview', name, file, result: await previewImportFile(file) };
    } catch (err) {
      error = message(err);
    }
  }

  async function commit() {
    if (view.kind !== 'preview') return;
    const { name, file } = view;
    view = { kind: 'importing', name };
    try {
      view = { kind: 'done', name, result: await commitImportFile(file) };
    } catch (err) {
      error = `Nothing was imported: ${message(err)}`;
      view = { kind: 'home' };
    }
  }

  function pickFile(files: FileList | null | undefined) {
    const file = files?.[0];
    if (file) preview(file.name, () => readChosenFile(file));
  }

  // What the preview would add; set only on the preview view.
  const r = $derived(view.kind === 'preview' ? view.result : null);
  const previewFile = $derived(view.kind === 'preview' ? view.file : null);

  /** What the file is, in a sentence — so the user knows before importing whether history comes too. */
  function describe(f: ImportFile): string {
    if (f.kind === 'catalog') return 'A catalog: types, categories, items and bundles. It holds no history.';
    const made = f.backup.exportedAtUtc ? `, made ${new Date(f.backup.exportedAtUtc).toLocaleDateString()}` : '';
    return f.scope === 'whole-record'
      ? `A backup of a whole record${made}: its catalog, its history and the documents attached to it.`
      : `A backup of a log history${made}: its catalog and its entries, without documents.`;
  }

  /** Everything the import adds, as list lines. */
  function lines(s: ImportSummary): string[] {
    const out: string[] = [];
    if (s.kind === 'catalog') {
      out.push(`${plural(s.typesAdd ?? 0, 'type')}, ${plural(s.categoriesAdd ?? 0, 'category', 'categories')}, ${plural(s.itemsAdd, 'item')}`);
    } else {
      out.push(`${plural(s.itemsAdd, 'catalog item')}`);
      out.push(`${plural(s.entriesAdd, 'log entry', 'log entries')}`);
      if (s.documents) out.push(`${plural(s.documents, 'document')}`);
    }
    if (s.bundlesAdd) out.push(plural(s.bundlesAdd, 'bundle'));
    return out;
  }
  const skipped = (s: ImportSummary) =>
    [s.itemsSkip && plural(s.itemsSkip, 'item'), s.entriesSkip && plural(s.entriesSkip, 'entry', 'entries'), s.documentsSkipped && plural(s.documentsSkipped, 'document')]
      .filter(Boolean)
      .join(', ');

  const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
</script>

<section
  class={["start", dragging && "dragging"]}
  ondragover={(e) => { e.preventDefault(); dragging = true; }}
  ondragleave={() => (dragging = false)}
  ondrop={(e) => { e.preventDefault(); dragging = false; pickFile(e.dataTransfer?.files); }}
  aria-label="Getting started"
>
  <h1>Getting started</h1>

  {#if BACKEND === 'mock'}
    <p class="banner">Sample data: importing is not available on the fixtures.</p>
  {/if}

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if view.kind === 'home'}
    <p>Your record needs a catalog — the kinds of things you log, such as foods, activities and how you feel. Choose how to begin.</p>
    <div class="cards">
      <button class="card" onclick={showOnline} disabled={BACKEND === 'mock'}>
        <strong>Import a starter catalog</strong>
        <span class="muted">Minimal, Small, Medium or Large, published by Sereus.</span>
      </button>
      <button class="card" onclick={() => fileInput?.click()} disabled={BACKEND === 'mock'}>
        <strong>Import from a file</strong>
        <span class="muted">A catalog, or a backup of your record — everything in it comes in. You can also drop one on this page.</span>
      </button>
      <a class="card" href="/catalog">
        <strong>Start from scratch</strong>
        <span class="muted">Build your catalog by hand.</span>
      </a>
    </div>
    <input bind:this={fileInput} type="file" accept=".yaml,.yml,.json,.zip,application/json,text/yaml,application/zip" hidden onchange={(e) => pickFile(e.currentTarget.files)} />
  {:else if view.kind === 'online'}
    <p><button class="link" onclick={() => (view = { kind: 'home' })}>← Back</button></p>
    {#if view.status === 'loading'}
      <p class="muted">Loading the catalogs…</p>
    {:else if view.status === 'error'}
      <p>{view.error}</p>
      <p><button onclick={showOnline}>Try again</button> <span class="muted">— or import from a file, or start from scratch.</span></p>
    {:else}
      <ul class="catalogs">
        {#each view.catalogs as c (c.id)}
          <li>
            <button class="card" onclick={() => preview(c.name, () => fetchCatalog(c.file))}>
              <strong>{c.name}</strong>
              <span>{c.description}</span>
              <span class="muted small">
                {plural(c.categories, 'category', 'categories')} · {plural(c.items, 'item')} · {kb(c.bytes)}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  {:else if view.kind === 'preview' && r}
    <h2>Import “{view.name}”?</h2>
    {#if previewFile}<p>{describe(previewFile)}</p>{/if}
    <p>This adds:</p>
    <ul class="counts">
      {#each lines(r) as line}<li>{line}</li>{/each}
      {#if skipped(r)}<li class="muted">Already here, skipped: {skipped(r)}</li>{/if}
    </ul>
    {#if r.errors.length}
      <details open><summary>{plural(r.errors.length, 'problem')} — these will not come in</summary><ul>{#each r.errors as e}<li>{e}</li>{/each}</ul></details>
    {/if}
    {#if r.warnings.length}
      <details open={r.warnings.length <= 3}><summary>{plural(r.warnings.length, 'warning')}</summary><ul>{#each r.warnings as w}<li>{w}</li>{/each}</ul></details>
    {/if}
    <p class="actions">
      <button class="primary" onclick={commit}>Import</button>
      <button onclick={() => (view = { kind: 'home' })}>Cancel</button>
    </p>
  {:else if view.kind === 'importing'}
    <p class="muted">Importing “{view.name}”…</p>
  {:else}
    <h2>{view.result.kind === 'catalog' ? 'Catalog imported' : 'Backup restored'}</h2>
    <p>“{view.name}” added:</p>
    <ul class="counts">{#each lines(view.result) as line}<li>{line}</li>{/each}</ul>
    {#if view.result.errors.length}
      <details open><summary>{plural(view.result.errors.length, 'problem')}</summary><ul>{#each view.result.errors as e}<li>{e}</li>{/each}</ul></details>
    {/if}
    <p class="actions"><button class="primary" onclick={() => goto('/history')}>Go to History</button> <a href="/catalog">See the catalog</a></p>
  {/if}
</section>

<style>
  .start { padding: var(--space-6); max-width: 860px; min-height: 100%; }
  .start.dragging { outline: 2px dashed var(--accent-primary); outline-offset: -8px; }
  h1 { margin: 0 0 var(--space-3); font-size: 1.5rem; }
  h2 { font-size: 1.15rem; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--space-3); margin-top: var(--space-4); }
  .card {
    display: flex; flex-direction: column; gap: var(--space-1); text-align: left; padding: var(--space-4);
    border: 1px solid var(--border); border-radius: 12px; background: var(--surface); color: var(--text-primary);
    text-decoration: none; font: inherit; cursor: pointer; width: 100%;
  }
  .card:hover:not(:disabled) { border-color: var(--accent-primary); }
  .card:disabled { opacity: 0.5; cursor: not-allowed; }
  .catalogs { list-style: none; padding: 0; display: grid; gap: var(--space-3); }
  .counts { line-height: 1.6; }
  .actions { display: flex; gap: var(--space-3); align-items: center; }
  .link { background: none; border: none; padding: 0; color: var(--accent-primary); cursor: pointer; font: inherit; }
  .small { font-size: 0.85rem; }
  .error { color: #c62828; }
  .banner { background: var(--surface-muted); border-left: 3px solid var(--accent-condition); padding: var(--space-2) var(--space-3); }
</style>
