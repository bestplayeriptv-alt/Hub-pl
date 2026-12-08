import type { HubCategory, HubPlatform } from '../types/hub';

export interface FilterPlatformsOptions {
  searchQuery: string;
  categoryId: string | 'all';
  includeInactive?: boolean;
}

export function filterPlatforms(
  platforms: HubPlatform[],
  options: FilterPlatformsOptions
): HubPlatform[] {
  const query = options.searchQuery.trim().toLowerCase();
  const includeInactive = options.includeInactive ?? false;

  return platforms
    .filter((platform) => {
      if (!includeInactive && platform.status !== 'ACTIVE') {
        return false;
      }
      if (options.categoryId !== 'all' && platform.categoryId !== options.categoryId) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        platform.name.toLowerCase().includes(query) ||
        platform.domain.toLowerCase().includes(query) ||
        platform.description.toLowerCase().includes(query)
      );
    })
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export function extractFavoritePlatforms(
  platforms: HubPlatform[],
  favoriteOrder: Array<{ platformId: string; sortOrder: number }>
): HubPlatform[] {
  const orderMap = new Map<string, number>();
  for (const item of favoriteOrder) {
    orderMap.set(item.platformId, item.sortOrder);
  }

  return platforms
    .filter((p) => p.isFavorite && p.status === 'ACTIVE')
    .slice()
    .sort((a, b) => {
      const orderA = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const orderB = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return orderA - orderB || a.sortOrder - b.sortOrder;
    });
}

export interface CategoryGroup {
  category: HubCategory | null;
  platforms: HubPlatform[];
}

export function groupPlatformsByCategory(
  platforms: HubPlatform[],
  categories: HubCategory[]
): CategoryGroup[] {
  const sortedCategories = categories
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  const byCategory = new Map<string, HubPlatform[]>();
  const uncategorized: HubPlatform[] = [];

  for (const platform of platforms) {
    if (!platform.categoryId) {
      uncategorized.push(platform);
      continue;
    }
    const list = byCategory.get(platform.categoryId) ?? [];
    list.push(platform);
    byCategory.set(platform.categoryId, list);
  }

  const groups: CategoryGroup[] = [];
  for (const category of sortedCategories) {
    const items = byCategory.get(category.id) ?? [];
    if (items.length > 0) {
      groups.push({ category, platforms: items });
    }
  }

  if (uncategorized.length > 0) {
    groups.push({ category: null, platforms: uncategorized });
  }

  return groups;
}

export function moveIdInList(ids: string[], targetId: string, direction: 'up' | 'down'): string[] {
  const index = ids.indexOf(targetId);
  if (index === -1) return ids;

  const swapIndex = direction === 'up' ? index - 1 : index + 1;
  if (swapIndex < 0 || swapIndex >= ids.length) return ids;

  const copy = ids.slice();
  const temp = copy[index];
  copy[index] = copy[swapIndex];
  copy[swapIndex] = temp;
  return copy;
}
