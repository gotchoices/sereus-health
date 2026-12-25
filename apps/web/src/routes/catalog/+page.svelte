<script lang="ts">
  /** The catalog, by type (design/generated/web/screens/ConfigureCatalog.md). Read-only on the fixtures. */
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { healthModel, type CatalogOverview, type CategoryRow } from '@serfab/health-core/model';

  type View = 'items' | 'categories' | 'bundles';
  const VIEWS: Array<{ id: View; label: string }> = [
    { id: 'items', label: 'Items' },
    { id: 'categories', label: 'Categories' },
    { id: 'bundles', label: 'Bundles' },
  ];

  let overview = $state<CatalogOverview | null>(null);
  let categories = $state<CategoryRow[]>([]);
  let status = $state<'loading' | 'ready' | 'error'>('loading');
  let query = $state('');

  const variant = $derived(page.url.searchParams.get('variant'));
  const view = $derived((VIEWS.find((v) => v.id === page.url.searchParams.get('view'))?.id ?? 'items') as View);
  const type = $derived(page.url.searchParams.get('type') ?? overview?.types[0] ?? '');

  /** Type and view live in the address, so Back and reload return here; ?variant= rides along. */
  function href(next: { type?: string; view?: View }): string {
    const q = new URLSearchParams();
    if (variant) q.set('variant', variant);
    q.set('type', next.type ?? type);
    q.set('view', next.view ?? view);
    return `/catalog?${q}`;
  }
  const keep = $derived(variant ? `variant=${variant}&` : '');

  async function load() {
    status = 'loading';
    try {
      overview = await healthModel().catalog.overview();
      status = 'ready';
    } catch {
      status = 'error';
    }
  }

  $effect(() => {
    void variant;
    load();
  });

  $effect(() => {
    if (view !== 'categories' || !type) return;
    healthModel().catalog.categories(type).then((rows) => (categories = rows)).catch(() => (categories = []));
  });

  const q = $derived(query.trim().toLowerCase());
  const items = $derived(
    (overview?.items ?? [])
      .filter((i) => i.type === type)
      .filter((i) => !q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)),
  );
  const byCategory = $derived.by(() => {
    const m = new Map<string, typeof items>();
    for (const i of [...items].sort((a, b) => a.name.localeCompare(b.name))) {
      m.set(i.category, [...(m.get(i.category) ?? []), i]);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  });
  const bundles = $derived(
    (overview?.bundles ?? []).filter((b) => b.type === type).filter((b) => !q || b.name.toLowerCase().includes(q)),
  );
  const shownCategories = $derived(categories.filter((c) => !q || c.name.toLowerCase().includes(q)));

  const addHref = $derived(
    view === 'bundles'
      ? `/catalog/bundles/new?${keep}type=${encodeURIComponent(type)}`
      : `/catalog/items/new?${keep}type=${encodeURIComponent(type)}`,
  );
</script>

<section class="catalog">
  <header>
    <h1>Catalog</h1>
    <input type="search" placeholder="Filter…" bind:value={query} aria-label="Filter the catalog" />
    {#if view !== 'categories'}<a class="button primary" href={addHref}>Add {view === 'bundles' ? 'bundle' : 'item'}</a>{/if}
  </header>

  {#if status === 'loading'}
    <p class="muted">Loading…</p>
  {:else if status === 'error'}
    <p>The catalog could not be loaded.</p>
    <button onclick={load}>Try again</button>
  {:else if overview && overview.types.length === 0}
    <div class="empty">
      <p><strong>No catalog yet.</strong></p>
      <p class="muted">Start from a starter catalog, a file, or by hand.</p>
      <a class="button primary" href={`/start${variant ? `?variant=${variant}` : ''}`}>Get started</a>
    </div>
  {:else if overview}
    <nav class="types" aria-label="Type">
      {#each overview.types as t (t)}
        <a class={{ chip: true, on: t === type }} href={href({ type: t })} aria-current={t === type ? 'true' : undefined}>{t}</a>
      {/each}
    </nav>
    <nav class="views" aria-label="View">
      {#each VIEWS as v (v.id)}
        <a class={{ on: v.id === view }} href={href({ view: v.id })} aria-current={v.id === view ? 'true' : undefined}>{v.label}</a>
      {/each}
    </nav>

    {#if view === 'items'}
      {#if byCategory.length === 0}
        <p class="muted">{q ? 'Nothing matches.' : `No ${type} items yet.`}</p>
      {:else}
        {#each byCategory as [category, rows] (category)}
          <h2>{category}</h2>
          <ul>
            {#each rows as i (i.id)}
              <li>
                <a href={`/catalog/items/${i.id}?${keep}`}>
                  <span>{i.name}</span>
                  {#if i.hasQuantifiers}<span class="muted small" title="Has quantifiers">#</span>{/if}
                </a>
              </li>
            {/each}
          </ul>
        {/each}
      {/if}
    {:else if view === 'categories'}
      {#if shownCategories.length === 0}
        <p class="muted">{q ? 'Nothing matches.' : `No ${type} categories yet.`}</p>
      {:else}
        <ul>
          {#each shownCategories as c (c.id)}
            <li class={{ retired: c.retired }}>
              <span class="row">
                <span>{c.name}{#if c.retired} <span class="muted small">(retired)</span>{/if}</span>
                <span class="muted small">{c.itemCount} {c.itemCount === 1 ? 'item' : 'items'}</span>
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    {:else if bundles.length === 0}
      <p class="muted">{q ? 'Nothing matches.' : `No ${type} bundles yet.`}</p>
    {:else}
      <ul>
        {#each bundles as b (b.id)}
          <li>
            <a href={`/catalog/bundles/${b.id}?${keep}`}>
              <span>{b.name}</span>
              <span class="muted small">{b.itemCount} {b.itemCount === 1 ? 'item' : 'items'}</span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<svelte:window
  onkeydown={(e) => {
    // "/" focuses the filter, as on most desktop lists.
    if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      document.querySelector<HTMLInputElement>('.catalog input[type=search]')?.focus();
    }
  }}
/>

<style>
  .catalog { padding: var(--space-4) var(--space-6) var(--space-6); max-width: 900px; }
  header { display: flex; align-items: center; gap: var(--space-4); margin-bottom: var(--space-4); }
  h1 { margin: 0; font-size: 1.4rem; }
  header input { flex: 1; max-width: 320px; }
  input {
    font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border);
    border-radius: 8px; padding: var(--space-2);
  }
  .types, .views { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-3); }
  .chip, .views a {
    padding: var(--space-1) var(--space-3); border-radius: 999px; border: 1px solid var(--border);
    color: var(--text-primary); text-decoration: none;
  }
  .chip.on { background: var(--accent-primary); border-color: var(--accent-primary); color: #fff; }
  .views { border-bottom: 1px solid var(--border); padding-bottom: var(--space-3); }
  .views a { border: none; border-radius: 8px; }
  .views a.on { background: var(--surface-muted); font-weight: 600; }
  h2 { margin: var(--space-4) 0 var(--space-1); font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--text-secondary); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { border-bottom: 1px solid var(--border); }
  li a, .row {
    display: flex; justify-content: space-between; gap: var(--space-3); padding: var(--space-2) var(--space-2);
    color: var(--text-primary); text-decoration: none;
  }
  li a:hover { background: var(--surface-muted); }
  li.retired { opacity: 0.6; }
  .small { font-size: 0.85rem; }
  .empty { padding: var(--space-6) 0; }
  .button {
    display: inline-block; padding: var(--space-2) var(--space-3); border-radius: 8px; text-decoration: none;
    border: 1px solid var(--border); color: var(--text-primary); white-space: nowrap;
  }
  .button.primary { background: var(--accent-primary); border-color: var(--accent-primary); color: #fff; }
</style>
