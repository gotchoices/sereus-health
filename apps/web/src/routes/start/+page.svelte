<script lang="ts">
  /**
   * GettingStarted (design/generated/mobile/screens/GettingStarted.md; for the web,
   * design/specs/web/screens/index.md): the three ways to a first catalog — a published starter
   * catalog, a file, or by hand. Every import is previewed before it is committed, as
   * design/specs/domain/import-export.md requires, and is idempotent.
   */
  import { goto } from '$app/navigation';
  import { BACKEND } from '$lib/model';
  import {
    commitCatalogImport,
    fetchCatalog,
    fetchCatalogIndex,
    previewCatalogImport,
    readCatalogFile,
    type CanonicalCatalog,
    type CatalogImportResult,
    type CatalogIndexEntry,
  } from '$lib/data/catalogImport';

  type View =
    | { kind: 'home' }
    | { kind: 'online'; status: 'loading' | 'ready' | 'error'; catalogs: CatalogIndexEntry[]; error?: string }
    | { kind: 'preview'; name: string; catalog: CanonicalCatalog; result: CatalogImportResult }
    | { kind: 'importing'; name: string }
    | { kind: 'done'; name: string; result: CatalogImportResult };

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

  async function preview(name: string, load: () => Promise<CanonicalCatalog>) {
    error = null;
    try {
      const catalog = await load();
      view = { kind: 'preview', name, catalog, result: await previewCatalogImport(catalog) };
    } catch (err) {
      error = message(err);
    }
  }

  async function commit() {
    if (view.kind !== 'preview') return;
    const { name, catalog } = view;
    view = { kind: 'importing', name };
    try {
      view = { kind: 'done', name, result: await commitCatalogImport(catalog) };
    } catch (err) {
      error = `The catalog was not imported: ${message(err)}`;
      view = { kind: 'home' };
    }
  }

  function pickFile(files: FileList | null | undefined) {
    const file = files?.[0];
    if (file) preview(file.name, () => readCatalogFile(file));
  }

  // What the preview would add; set only on the preview view.
  const r = $derived(view.kind === 'preview' ? view.result : null);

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
        <span class="muted">A catalog in YAML or JSON. You can also drop one on this page.</span>
      </button>
      <a class="card" href="/catalog">
        <strong>Start from scratch</strong>
        <span class="muted">Build your catalog by hand.</span>
      </a>
    </div>
    <input bind:this={fileInput} type="file" accept=".yaml,.yml,.json,application/json,text/yaml" hidden onchange={(e) => pickFile(e.currentTarget.files)} />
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
    <ul class="counts">
      <li>Add {plural(r.typesAdd, 'type')}, {plural(r.categoriesAdd, 'category', 'categories')}, {plural(r.itemsAdd, 'item')}</li>
      {#if r.quantifiersAdd}<li>Add {plural(r.quantifiersAdd, 'quantifier')}</li>{/if}
      {#if r.bundlesAdd}<li>Add {plural(r.bundlesAdd, 'bundle')}</li>{/if}
      {#if r.itemsSkip || r.bundlesSkip}<li class="muted">Already present, skipped: {plural(r.itemsSkip, 'item')}{r.bundlesSkip ? `, ${plural(r.bundlesSkip, 'bundle')}` : ''}</li>{/if}
    </ul>
    {#if r.warnings.length}
      <details><summary>{plural(r.warnings.length, 'warning')}</summary><ul>{#each r.warnings as w}<li>{w}</li>{/each}</ul></details>
    {/if}
    <p class="actions">
      <button class="primary" onclick={commit}>Import</button>
      <button onclick={() => (view = { kind: 'home' })}>Cancel</button>
    </p>
  {:else if view.kind === 'importing'}
    <p class="muted">Importing “{view.name}”…</p>
  {:else}
    <h2>Catalog imported</h2>
    <p>
      “{view.name}” added {plural(view.result.typesAdd, 'type')}, {plural(view.result.categoriesAdd, 'category', 'categories')}
      and {plural(view.result.itemsAdd, 'item')}.
    </p>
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
