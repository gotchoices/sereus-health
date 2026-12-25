import { redirect } from '@sveltejs/kit';

// On the fixtures there is always a record, so the app opens at History. Once the browser runs its
// own node, a browser with no record goes to Join instead (design/specs/web/navigation.md).
export function load({ url }) {
  redirect(307, `/history${url.search}`);
}
