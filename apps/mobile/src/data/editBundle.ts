/**
 * The bundle editor, through the app model.
 *
 * It had no mock/live split of its own even before this: it composed on `getConfigureCatalog()`,
 * so the catalog's choice of implementation already decided its answers. The only genuine branch
 * was in `saveBundle`, which is now a catalog mutation like any other. Building the editor state
 * is `buildBundleEditor` in the core — pure, and unit-tested without a database.
 */
import {
  healthModel,
  type AvailableItem,
  type BundleEdit,
  type BundleMemberEdit,
  type CatalogType,
} from '@serfab/health-core/model';

export type { AvailableItem, BundleEdit, BundleMemberEdit };

export const getEditBundle = (params: { bundleId?: string; type?: CatalogType }): Promise<{
  bundle: BundleEdit;
  availableItems: AvailableItem[];
}> => healthModel().catalog.bundleEditor(params);

export const saveBundle = async (bundle: BundleEdit): Promise<{ success: true; id: string }> => {
  const { id } = await healthModel().catalog.saveBundle(bundle);
  return { success: true, id };
};
