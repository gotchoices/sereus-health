/**
 * Starter catalogs for GettingStarted — the phone's `apps/mobile/src/data/catalogImport.ts`, with a
 * browser's file input in place of the OS picker. Parse, preview and commit are the core's.
 *
 * **Where the published catalogs come from.** sereus.org sends no CORS header, so a browser can fetch
 * its catalogs only from a page served by sereus.org itself. This app therefore fetches them from its
 * own origin, at `catalogs/` beside the app: `vite.config.ts` serves `site/catalogs` there in
 * development and copies it into every build. Published under sereus.org/health that is the same
 * files; self-hosted, it is the copy the build was made with. `VITE_CATALOG_BASE_URL` overrides it.
 */
import yaml from 'js-yaml';
import { base } from '$app/paths';
import {
  importCanonicalCatalog,
  withBulkWrite,
  type CanonicalCatalog,
  type CatalogImportResult,
} from '@serfab/health-core';

export const CATALOG_BASE_URL: string = import.meta.env.VITE_CATALOG_BASE_URL ?? `${base}/catalogs`;

export interface CatalogIndexEntry {
  id: string;
  name: string;
  description: string;
  file: string;
  types: number;
  categories: number;
  items: number;
  bytes: number;
}

export type { CanonicalCatalog, CatalogImportResult };

/** Parse a canonical catalog from YAML or JSON text. */
export function parseCatalog(text: string, filename?: string): CanonicalCatalog {
  const looksJson = (filename ?? '').toLowerCase().endsWith('.json') || text.trimStart().startsWith('{');
  let data: unknown;
  try {
    data = looksJson ? JSON.parse(text) : yaml.load(text);
  } catch (e) {
    throw new Error(`Could not read the file (${e instanceof Error ? e.message : String(e)}).`);
  }
  if (!data || typeof data !== 'object' || !(data as CanonicalCatalog).catalog) {
    throw new Error('That file is not a Sereus Health catalog (missing "catalog").');
  }
  return data as CanonicalCatalog;
}

/** The list of published catalogs (Minimal / Small / Medium / Large). */
export async function fetchCatalogIndex(): Promise<CatalogIndexEntry[]> {
  const res = await fetch(`${CATALOG_BASE_URL}/index.json`);
  if (!res.ok) throw new Error(`The catalog list could not be loaded (status ${res.status}).`);
  const data = (await res.json()) as { catalogs?: CatalogIndexEntry[] };
  return data.catalogs ?? [];
}

/** One published catalog, by its index `file`. */
export async function fetchCatalog(file: string): Promise<CanonicalCatalog> {
  const res = await fetch(`${CATALOG_BASE_URL}/${file}`);
  if (!res.ok) throw new Error(`The catalog could not be downloaded (status ${res.status}).`);
  return parseCatalog(await res.text(), file);
}

/** A catalog from a file the user chose or dropped. */
export async function readCatalogFile(file: File): Promise<CanonicalCatalog> {
  return parseCatalog(await file.text(), file.name);
}

/** Dry run: what an import would add and skip, for the preview before committing. */
export function previewCatalogImport(cat: CanonicalCatalog): Promise<CatalogImportResult> {
  return importCanonicalCatalog(cat, { dryRun: true });
}

/** Commit the import, in one transaction, with the strand online for the duration (a bulk write). */
export function commitCatalogImport(cat: CanonicalCatalog): Promise<CatalogImportResult> {
  return withBulkWrite(() => importCanonicalCatalog(cat, { dryRun: false }));
}
