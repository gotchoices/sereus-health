<script lang="ts">
  /**
   * The only screen of a browser with no record (design/specs/web/screens/join.md): start a new
   * record here, or join one that exists elsewhere. Joining arrives with step 4 of
   * design/specs/web/STATUS.md; until then that half explains where an invitation comes from and says
   * this browser cannot redeem one yet, rather than offering a field that does nothing.
   */
  import { goto } from '$app/navigation';
  import { startNewRecord } from '$lib/session.svelte';

  let starting = $state(false);
  let error = $state<string | null>(null);

  async function start() {
    starting = true;
    error = null;
    try {
      await startNewRecord();
      await goto('/start');
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      starting = false;
    }
  }
</script>

<section class="join">
  <h1>Sereus Health</h1>
  <p>This browser has no health record yet.</p>

  <div class="choices">
    <article>
      <h2>Start a new record here</h2>
      <p>
        Your record is kept on this computer, in this browser. Until you add a second machine — your
        phone, or an always-on node — this browser is the only place it is kept, so clearing this site's
        data would erase it.
      </p>
      <button class="primary" onclick={start} disabled={starting}>{starting ? 'Starting…' : 'Start a new record'}</button>
      {#if error}<p class="error" role="alert">The record could not be started: {error}</p>{/if}
    </article>

    <article>
      <h2>Join a record you already have</h2>
      <p>
        <strong>Your own record:</strong> on a phone or computer that already holds it, ask for an
        invitation for a new device (Settings → Sereus Connections), then bring it here.
      </p>
      <p><strong>Someone else's record:</strong> its owner sends you an invitation.</p>
      <p class="muted">
        An invitation comes as a QR code or a link. This browser cannot redeem one yet — joining arrives
        in a later version.
      </p>
    </article>
  </div>
</section>

<style>
  .join { padding: var(--space-6); max-width: 960px; margin: 0 auto; }
  h1 { margin: 0 0 var(--space-2); font-size: 1.6rem; }
  .choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--space-4); margin-top: var(--space-5); }
  article { border: 1px solid var(--border); border-radius: 12px; padding: var(--space-5); background: var(--surface); }
  h2 { margin: 0 0 var(--space-3); font-size: 1.1rem; }
  p { line-height: 1.45; }
  .error { color: #c62828; }
  button:disabled { opacity: 0.6; cursor: progress; }
</style>
