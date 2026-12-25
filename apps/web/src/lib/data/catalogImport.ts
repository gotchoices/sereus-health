/**
 * Import sources for GettingStarted — the phone's `apps/mobile/src/data/catalogImport.ts`, with a
 * browser's file input in place of the OS picker.
 *
 * A file is whatever its contents say (`import-export.md`): a catalog, a backup, or a whole-record
 * archive, never decided by its name or by the screen it was given to. What it is, the preview and
 * the commit are the core's (`readImportFile`, `previewImportFile`, `commitImportFile`), so a backup
 * brings its entries and documents along rather than only its catalog.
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
  classifyImport,
  commitImportFile,
  previewImportFile,
  readImportFile,
  type ImportFile,
  type ImportSummary,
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

export type { ImportFile, ImportSummary };
export { previewImportFile, commitImportFile };

/** YAML, of which JSON is a subset: one parser reads every canonical file. */
const parse = (text: string): unknown => yaml.load(text);

/** The list of published catalogs (Minimal / Small / Medium / Large). */
export async function fetchCatalogIndex(): Promise<CatalogIndexEntry[]> {
  const res = await fetch(`${CATALOG_BASE_URL}/index.json`);
  if (!res.ok) throw new Error(`The catalog list could not be loaded (status ${res.status}).`);
  const data = (await res.json()) as { catalogs?: CatalogIndexEntry[] };
  return data.catalogs ?? [];
}

/** One published catalog, by its index `file`. */
export async function fetchCatalog(file: string): Promise<ImportFile> {
  const res = await fetch(`${CATALOG_BASE_URL}/${file}`);
  if (!res.ok) throw new Error(`The catalog could not be downloaded (status ${res.status}).`);
  return classifyImport(parse(await res.text()));
}

/**
 * A file the user chose or dropped, whatever it is. Read with random access, because an archive's
 * index is at its end and its documents are read one at a time rather than the file loaded whole.
 */
export function readChosenFile(file: File): Promise<ImportFile> {
  const read = async (offset: number, length: number) =>
    new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
  return readImportFile(read, file.size, parse);
}
