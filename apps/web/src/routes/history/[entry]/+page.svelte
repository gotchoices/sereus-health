<script lang="ts">
  import { page } from '$app/state';
  import EntryEditor from '$lib/components/EntryEditor.svelte';
</script>

<EntryEditor mode="edit" entryId={page.params.entry} />
