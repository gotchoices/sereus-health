<script lang="ts">
  import '../app.css';
  import { page } from '$app/state';
  import { BACKEND } from '$lib/model';
  import { session, startSession } from '$lib/session.svelte';
  import JoinScreen from '$lib/components/JoinScreen.svelte';

  let { children } = $props();

  // The model is chosen once, before any screen reads; on the live backend this also learns whether
  // this browser holds a record.
  startSession();

  // A browser with no record shows only Join, whatever address was opened (navigation.md). `/start`
  // is GettingStarted, reached once a record exists.
  const noRecord = $derived(session.ready && session.record.state === 'none');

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

{#if !session.ready || session.record.state === 'opening'}
  <p class="status muted">{session.ready ? 'Opening your record…' : 'Loading…'}</p>
{:else if session.record.state === 'failed'}
  <section class="status">
    <h1>Your record could not be opened</h1>
    <p>{session.record.message}</p>
    <button onclick={() => location.reload()}>Try again</button>
  </section>
{:else if noRecord}
  <JoinScreen />
{:else}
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
{/if}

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
  .status { padding: var(--space-6); max-width: var(--reading-width); }
  @media (max-width: 720px) {
    .app { flex-direction: column; }
    .rail { width: auto; flex-direction: row; flex-wrap: wrap; border-right: none; border-bottom: 1px solid var(--border); }
    .whose { padding: var(--space-2); }
  }
</style>
