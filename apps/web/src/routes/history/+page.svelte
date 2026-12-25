<script lang="ts">
  import { page } from '$app/state';
</script>

<!-- The right pane with no entry open (design/generated/web/screens/LogHistory.md → Layout). -->
<div class="hint">
  <p class="muted">Pick an entry to read it here, or <a href={`/history/new${page.url.search}`}>start a new one</a>.</p>
</div>

<style>
  .hint { display: grid; place-items: center; height: 100%; min-height: 50vh; padding: var(--space-6); }
</style>
