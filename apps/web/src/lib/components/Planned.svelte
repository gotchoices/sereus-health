<script lang="ts">
  /**
   * A screen whose address exists (design/specs/web/navigation.md) but whose implementation arrives in
   * a later step of design/specs/web/STATUS.md. Says so plainly instead of showing an empty page.
   */
  let { name, spec, step }: { name: string; spec: string; step: string } = $props();
</script>

<section class="planned">
  <h1>{name}</h1>
  <p class="muted">Not built yet — arrives with {step} of the web plan.</p>
  <p class="muted">Specified in <code>{spec}</code>.</p>
</section>

<style>
  .planned { padding: var(--space-6); max-width: var(--reading-width); }
  h1 { margin: 0 0 var(--space-3); font-size: 1.5rem; }
  code { font-size: 0.9em; }
</style>
