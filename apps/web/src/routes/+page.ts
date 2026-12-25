import { redirect } from '@sveltejs/kit';

// The app opens at History. A browser with no record is shown Join by the layout instead, at any
// address (design/specs/web/navigation.md).
export function load({ url }) {
  redirect(307, `/history${url.search}`);
}
