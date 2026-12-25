<script lang="ts">
  import '../app.css';
  import { page } from '$app/state';
  import { BACKEND, installModel } from '$lib/model';

  let { children } = $props();

  // Chosen once, before any screen reads (design/specs/web/STATUS.md, step 2).
  installModel();

  // design/specs/web/navigation.md → Sections. Guest-specific narrowing arrives with joining.
  const sections = [
    { href: '/history', label: 'History' },
    { href: '/graphs', label: 'Graphs' },
    { href: '/catalog', label: 'Catalog' },
    { href: '/settings', label: 'Settings' },
  ];

  // Keep ?variant= when moving between sections, so a fixture set survives navigation.
  const keep = $derived(page.url.searchParams.get('variant') ? `?variant=${page.url.searchParams.get('variant')}` : '');
  const active = (href: string) => page.url.pathname === href || page.url.pathname.startsWith(`${href}/`);
</script>

<div class="app">
  <nav class="rail" aria-label="Sections">
    <div class="whose">
      <strong>Your record</strong>
      {#if BACKEND === 'mock'}<span class="badge" title="Design fixtures, not a real record">Sample data</span>{/if}
    </div>
    {#each sections as s (s.href)}
      <a href={`${s.href}${keep}`} class={{ active: active(s.href) }} aria-current={active(s.href) ? 'page' : undefined}>{s.label}</a>
    {/each}
  </nav>
  <main>
    {@render children()}
  </main>
</div>

<style>
  .app { display: flex; min-height: 100vh; }
  .rail {
    width: var(--rail-width); flex: none; border-right: 1px solid var(--border);
    background: var(--surface-muted); padding: var(--space-4) var(--space-2);
    display: flex; flex-direction: column; gap: var(--space-1);
  }
  .whose { padding: var(--space-2) var(--space-3) var(--space-4); display: flex; flex-direction: column; gap: var(--space-1); }
  .badge {
    align-self: flex-start; font-size: 0.75rem; padding: 1px var(--space-2); border-radius: 999px;
    border: 1px solid var(--accent-condition); color: var(--accent-condition);
  }
  .rail a { padding: var(--space-2) var(--space-3); border-radius: 8px; color: var(--text-primary); text-decoration: none; }
  .rail a:hover { background: var(--surface); }
  .rail a.active { background: var(--surface); font-weight: 600; box-shadow: inset 3px 0 0 var(--accent-primary); }
  main { flex: 1; min-width: 0; }
  @media (max-width: 720px) {
    .app { flex-direction: column; }
    .rail { width: auto; flex-direction: row; flex-wrap: wrap; border-right: none; border-bottom: 1px solid var(--border); }
    .whose { padding: var(--space-2); }
  }
</style>
