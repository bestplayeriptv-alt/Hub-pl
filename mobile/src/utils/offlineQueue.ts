import type {
  HubCategory,
  HubPlatform,
  SyncChangesResponse,
  SyncSnapshot,
} from '../types/hub';

export type OfflineMutationType =
  | 'CREATE_PLATFORM'
  | 'UPDATE_PLATFORM'
  | 'DELETE_PLATFORM'
  | 'REORDER_PLATFORMS'
  | 'ADD_FAVORITE'
  | 'REMOVE_FAVORITE'
  | 'REORDER_FAVORITES'
  | 'CREATE_CATEGORY'
  | 'UPDATE_CATEGORY'
  | 'DELETE_CATEGORY'
  | 'REORDER_CATEGORIES'
  | 'UPDATE_PREFERENCES';

export interface OfflineMutation {
  id: string;
  type: OfflineMutationType;
  entityId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface OfflineConflictState {
  mutation: OfflineMutation;
  message: string;
  currentServerRecord?: HubPlatform | HubCategory;
}

export interface MutationExecutionResult {
  conflict?: {
    message: string;
    currentServerRecord?: HubPlatform | HubCategory;
  };
  networkError?: boolean;
  permanentError?: string;
}

export interface ProcessQueueResult {
  remainingQueue: OfflineMutation[];
  syncedCount: number;
  droppedMutations: Array<{ mutation: OfflineMutation; reason: string }>;
  conflict: OfflineConflictState | null;
  networkFailed: boolean;
}

export function enqueueOfflineMutation(
  queue: OfflineMutation[],
  incoming: Omit<OfflineMutation, 'attempts' | 'createdAt'> & { createdAt?: string }
): OfflineMutation[] {
  const nextItem: OfflineMutation = {
    ...incoming,
    createdAt: incoming.createdAt ?? new Date().toISOString(),
    attempts: 0,
  };

  if (incoming.type === 'UPDATE_PREFERENCES') {
    const existingIdx = queue.findIndex((m) => m.type === 'UPDATE_PREFERENCES');
    if (existingIdx >= 0) {
      const updated = [...queue];
      updated[existingIdx] = {
        ...updated[existingIdx],
        payload: { ...updated[existingIdx].payload, ...incoming.payload },
        createdAt: nextItem.createdAt,
      };
      return updated;
    }
  }

  if (
    (incoming.type === 'UPDATE_PLATFORM' || incoming.type === 'UPDATE_CATEGORY') &&
    incoming.entityId
  ) {
    const existingIdx = queue.findIndex(
      (m) => m.type === incoming.type && m.entityId === incoming.entityId
    );
    if (existingIdx >= 0) {
      const prev = queue[existingIdx];
      const mergedPayload: Record<string, unknown> = {
        ...prev.payload,
        ...incoming.payload,
      };
      if (prev.payload.expectedVersion !== undefined) {
        mergedPayload.expectedVersion = prev.payload.expectedVersion;
      }
      const updated = [...queue];
      updated[existingIdx] = {
        ...prev,
        payload: mergedPayload,
        createdAt: nextItem.createdAt,
      };
      return updated;
    }
  }

  return [...queue, nextItem];
}

export async function processOfflineQueue(
  queue: OfflineMutation[],
  execute: (mutation: OfflineMutation) => Promise<MutationExecutionResult>
): Promise<ProcessQueueResult> {
  let syncedCount = 0;
  const droppedMutations: Array<{ mutation: OfflineMutation; reason: string }> = [];

  for (let i = 0; i < queue.length; i += 1) {
    const current = queue[i];
    const outcome = await execute(current);

    if (outcome.networkError) {
      const updatedCurrent: OfflineMutation = {
        ...current,
        attempts: current.attempts + 1,
        lastError: 'Falha de conexão ao reenviar alteração pendente.',
      };
      return {
        remainingQueue: [updatedCurrent, ...queue.slice(i + 1)],
        syncedCount,
        droppedMutations,
        conflict: null,
        networkFailed: true,
      };
    }

    if (outcome.conflict) {
      return {
        remainingQueue: queue.slice(i),
        syncedCount,
        droppedMutations,
        conflict: {
          mutation: current,
          message: outcome.conflict.message,
          currentServerRecord: outcome.conflict.currentServerRecord,
        },
        networkFailed: false,
      };
    }

    if (outcome.permanentError) {
      droppedMutations.push({
        mutation: current,
        reason: outcome.permanentError,
      });
      continue;
    }

    syncedCount += 1;
  }

  return {
    remainingQueue: [],
    syncedCount,
    droppedMutations,
    conflict: null,
    networkFailed: false,
  };
}

export function resolveHeadConflictInQueue(
  queue: OfflineMutation[],
  conflictMutationId: string,
  decision: 'reload' | 'overwrite'
): OfflineMutation[] {
  if (decision === 'reload') {
    return queue.filter((m) => m.id !== conflictMutationId);
  }

  return queue.map((m) =>
    m.id === conflictMutationId
      ? {
          ...m,
          payload: { ...m.payload, forceOverwrite: true },
        }
      : m
  );
}

export function mergeSyncChanges(
  snapshot: SyncSnapshot,
  changes: SyncChangesResponse
): SyncSnapshot {
  const deletedCategorySet = new Set(changes.categories.deletedIds);
  const categoryMap = new Map<string, HubCategory>();

  for (const cat of snapshot.categories) {
    if (!deletedCategorySet.has(cat.id)) {
      categoryMap.set(cat.id, cat);
    }
  }
  for (const upsertedCat of changes.categories.upserted) {
    categoryMap.set(upsertedCat.id, upsertedCat);
  }

  const nextCategories = Array.from(categoryMap.values()).sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  const favIds = new Set(changes.favorites.items.map((f) => f.platformId));
  const deletedPlatformSet = new Set(changes.platforms.deletedIds);
  const platformMap = new Map<string, HubPlatform>();

  for (const plat of snapshot.platforms) {
    if (!deletedPlatformSet.has(plat.id)) {
      platformMap.set(plat.id, {
        ...plat,
        isFavorite: favIds.has(plat.id),
      });
    }
  }
  for (const upsertedPlat of changes.platforms.upserted) {
    platformMap.set(upsertedPlat.id, {
      ...upsertedPlat,
      isFavorite: favIds.has(upsertedPlat.id),
    });
  }

  const nextPlatforms = Array.from(platformMap.values()).sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  return {
    syncVersion: changes.syncVersion,
    upToDate: true,
    conflictPolicy: changes.conflictPolicy,
    serverTimestamp: changes.serverTimestamp,
    lastCatalogChangeAt: changes.lastCatalogChangeAt,
    categories: nextCategories,
    platforms: nextPlatforms,
    favorites: changes.favorites.items,
    preferences: changes.preferences ?? snapshot.preferences,
    unreadNotificationsCount: changes.unreadNotificationsCount,
  };
}
