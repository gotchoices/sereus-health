<script lang="ts">
  /**
   * Add an item or bundle to the entry — the phone's add-item ComboField
   * (design/generated/mobile/screens/EditEntry.md → Items), for a keyboard: typing filters the Type's
   * items and bundles (most used first), ↑/↓ move, Enter adds, Esc closes. A name that does not exist
   * offers "Create", which opens an inline draft — category, and optionally one quantifier — and adds the
   * new item to the catalog (idempotent by category and name) and to the entry.
   */
  import { healthModel, type HydratedItem, type TypeItem } from '@serfab/health-core/model';
  import { BACKEND } from '$lib/model';

  let {
    typeId,
    typeName,
    exclude,
    onadd,
  }: { typeId: string; typeName: string; exclude: ReadonlySet<string>; onadd: (item: HydratedItem) => void } = $props();

  let all = $state<TypeItem[]>([]);
  let query = $state('');
  let open = $state(false);
  let active = $state(0);
  let input = $state<HTMLInputElement>();

  // The inline create draft.
  let draft = $state<{ name: string; category: string; qName: string; qMin: string; qMax: string; qUnits: string } | null>(null);
  let categories = $state<string[]>([]);
  let creating = $state(false);
  let createError = $state<string | null>(null);

  $effect(() => {
    if (!typeId) return;
    healthModel().entryEditor.itemsForType(typeId).then((rows) => (all = rows)).catch(() => (all = []));
  });

  const q = $derived(query.trim().toLowerCase());
  const shown = $derived(
    all.filter((i) => !exclude.has(i.id)).filter((i) => !q || i.name.toLowerCase().includes(q) || (i.categoryName ?? '').toLowerCase().includes(q)).slice(0, 50),
  );
  const exact = $derived(all.some((i) => i.name.toLowerCase() === q));
  const canCreate = $derived(!!q && !exact && BACKEND !== 'mock');
  // The options, with "Create" last when offered.
  const count = $derived(shown.length + (canCreate ? 1 : 0));

  $effect(() => {
    void q;
    active = 0;
  });

  async function pick(item: TypeItem) {
    const quantifiers = item.isBundle ? [] : await healthModel().entryEditor.itemQuantifiers(item.id);
    onadd({ id: item.id, name: item.name, categoryName: item.categoryName, isBundle: item.isBundle, sourceBundleId: null, quantifiers });
    query = '';
    open = false;
    input?.focus();
  }

  async function startCreate() {
    draft = { name: query.trim(), category: '', qName: '', qMin: '', qMax: '', qUnits: '' };
    open = false;
    createError = null;
    categories = (await healthModel().entryEditor.categoriesForTypeName(typeName)).map((c) => c.name);
  }

  async function create() {
    if (!draft || !draft.name.trim() || !draft.category.trim()) return;
    creating = true;
    createError = null;
    try {
      const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
      const quantifiers = draft.qName.trim()
        ? [{ name: draft.qName.trim(), minValue: num(draft.qMin), maxValue: num(draft.qMax), units: draft.qUnits.trim() || undefined }]
        : [];
      const made = await healthModel().entryEditor.createInlineItem({
        typeName,
        categoryName: draft.category.trim(),
        name: draft.name.trim(),
        quantifiers,
      });
      onadd({ id: made.id, name: draft.name.trim(), categoryName: draft.category.trim(), isBundle: false, sourceBundleId: null, quantifiers: made.quantifiers });
      all = await healthModel().entryEditor.itemsForType(typeId);
      draft = null;
      query = '';
      input?.focus();
    } catch (err) {
      createError = err instanceof Error ? err.message : String(err);
    } finally {
      creating = false;
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      open = true;
      active = Math.min(active + 1, count - 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(active - 1, 0);
    } else if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      if (active < shown.length) {
        if (shown[active]) pick(shown[active]);
      } else if (canCreate) startCreate();
    } else if (e.key === 'Escape' && open) {
      // Closes the list only; a second Esc leaves the editor.
      e.preventDefault();
      e.stopPropagation();
      open = false;
    }
  }

  function draftKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      create();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      draft = null;
      input?.focus();
    }
  }
</script>

{#if draft}
  <div class="draft" role="group" aria-label="New item">
    <label><span>Name</span><input bind:value={draft.name} onkeydown={draftKey} /></label>
    <label>
      <span>Category</span>
      <input bind:value={draft.category} list="picker-categories" placeholder="Pick or type a new one" onkeydown={draftKey} {@attach (n) => n.focus()} />
      <datalist id="picker-categories">{#each categories as c (c)}<option value={c}></option>{/each}</datalist>
    </label>
    <fieldset>
      <legend>Quantifier <span class="muted">(optional)</span></legend>
      <input bind:value={draft.qName} placeholder="Name, e.g. Intensity" onkeydown={draftKey} />
      <input class="num" bind:value={draft.qMin} type="number" placeholder="Min" onkeydown={draftKey} />
      <input class="num" bind:value={draft.qMax} type="number" placeholder="Max" onkeydown={draftKey} />
      <input class="units" bind:value={draft.qUnits} placeholder="Units" onkeydown={draftKey} />
    </fieldset>
    <div class="actions">
      <button class="primary" onclick={create} disabled={creating || !draft.name.trim() || !draft.category.trim()}>{creating ? 'Adding…' : 'Add'}</button>
      <button onclick={() => (draft = null)}>Cancel</button>
    </div>
    {#if createError}<p class="error" role="alert">{createError}</p>{/if}
  </div>
{:else}
  <div class="combo">
    <input
      bind:this={input}
      bind:value={query}
      type="text"
      role="combobox"
      aria-expanded={open && count > 0}
      aria-controls="picker-list"
      aria-autocomplete="list"
      aria-activedescendant={open && count ? `picker-opt-${active}` : undefined}
      placeholder={`Add a ${typeName.toLowerCase()} item…`}
      onfocus={() => (open = true)}
      oninput={() => (open = true)}
      onblur={() => setTimeout(() => (open = false), 150)}
      onkeydown={onKey}
    />
    {#if open && count > 0}
      <ul id="picker-list" role="listbox">
        {#each shown as item, i (item.id)}
          <li id={`picker-opt-${i}`} role="option" aria-selected={i === active} class={{ active: i === active }}>
            <button type="button" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={() => pick(item)}>
              <span>{#if item.isBundle}<span title="Bundle">📦</span> {/if}{item.name}</span>
              {#if item.categoryName}<span class="muted">{item.categoryName}</span>{/if}
            </button>
          </li>
        {/each}
        {#if canCreate}
          <li id={`picker-opt-${shown.length}`} role="option" aria-selected={active === shown.length} class={{ active: active === shown.length }}>
            <button type="button" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={startCreate}>
              <span>+ Create “{query.trim()}”</span>
            </button>
          </li>
        {/if}
      </ul>
    {/if}
  </div>
{/if}

<style>
  .combo { position: relative; max-width: 480px; }
  input {
    font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border);
    border-radius: 8px; padding: var(--space-2); width: 100%;
  }
  ul {
    position: absolute; z-index: 5; left: 0; right: 0; top: calc(100% + 4px); max-height: 320px; overflow-y: auto;
    list-style: none; margin: 0; padding: var(--space-1); background: var(--surface); border: 1px solid var(--border);
    border-radius: 8px; box-shadow: 0 6px 20px rgb(0 0 0 / 0.12);
  }
  li button {
    display: flex; justify-content: space-between; gap: var(--space-3); width: 100%; text-align: left;
    border: none; background: none; padding: var(--space-2); border-radius: 6px; font: inherit; color: inherit; cursor: pointer;
  }
  li.active button, li button:hover { background: var(--surface-muted); }
  .draft { border: 1px dashed var(--border); border-radius: 8px; padding: var(--space-3); display: grid; gap: var(--space-2); max-width: 560px; }
  .draft label { display: grid; gap: var(--space-1); }
  .draft label span { font-size: 0.85rem; color: var(--text-secondary); }
  fieldset { border: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: var(--space-2); }
  legend { font-size: 0.85rem; color: var(--text-secondary); margin-bottom: var(--space-1); }
  fieldset input { width: auto; flex: 1 1 10rem; }
  fieldset .num { flex: 0 1 6rem; }
  fieldset .units { flex: 0 1 7rem; }
  .actions { display: flex; gap: var(--space-2); }
  .error { color: #c62828; margin: 0; }
</style>
