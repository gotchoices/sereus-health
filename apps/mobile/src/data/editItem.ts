/**
 * The item editor, through the app model.
 *
 * The mock/live branch is now two implementations of `CatalogModel.itemEditor` / `.saveItem`.
 * Moving it also removed an `if (__DEV__)` log — a React Native global the core's `types: []`
 * would have refused, the second one this restructure has turned up.
 */
import {
  healthModel,
  type CatalogType,
  type CategoryOption,
  type ItemEdit,
  type QuantifierEdit,
} from '@serfab/health-core/model';

export type { CategoryOption, ItemEdit, QuantifierEdit };

export const getEditItem = (params: { itemId?: string; type?: CatalogType }): Promise<{
  item: ItemEdit;
  categories: CategoryOption[];
}> => healthModel().catalog.itemEditor(params);

export const saveItem = async (item: ItemEdit): Promise<{ success: true; id: string }> => {
  const { id } = await healthModel().catalog.saveItem(item);
  return { success: true, id };
};
