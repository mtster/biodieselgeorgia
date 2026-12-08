import { QueryClient } from '@tanstack/react-query';
import { supabase, isSupabaseConfigured } from './supabase';
import { User, Vendor, Communication, Order } from '../types';
import { appCache } from '../utils/cache';
import { defaultPermissions } from '../components/users/UserForm';

// Relational dependency map: maps updated DB table to all dependent Query Keys
export const DB_DEPENDENCY_MAP: Record<string, string[]> = {
  profiles: ['users', 'orders', 'vendors', 'communications', 'contacts', 'trucks', 'change_history'],
  vendors: ['vendors', 'contacts', 'communications', 'orders', 'change_history', 'overdue_vendors_report'],
  orders: ['orders', 'change_history', 'overdue_vendors_report'],
  vendor_contacts: ['contacts', 'vendors', 'change_history'],
  communications: ['communications', 'change_history'],
  vendor_communications: ['communications', 'change_history'],
  warehouses: ['warehouses', 'change_history'],
  cities: ['cities', 'change_history'],
  districts: ['districts', 'change_history'],
  directions: ['directions', 'change_history'],
  vehicles: ['trucks', 'orders', 'change_history'],
  change_history: ['change_history'],
};

const CHANNEL_NAME = 'biodiesel_app_live_updates';

let realtimeChannel: any = null;
let globalQueryClient: QueryClient | null = null;
export interface RealtimeChangeMeta {
  affectsActiveOrderCount?: boolean;
}

const changeListeners = new Set<(table: string, action?: string, recordId?: string, meta?: RealtimeChangeMeta) => void>();

export function onRealtimeDbChange(listener: (table: string, action?: string, recordId?: string, meta?: RealtimeChangeMeta) => void) {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

// Tracks recent local single-record mutations so postgres_changes self-echoes don't cause redundant refetches
const recentLocalRecordUpdates = new Map<string, number>();
const LOCAL_ECHO_WINDOW_MS = 2500;

function markLocalRecordUpdate(table: string, recordId?: string) {
  if (!table || !recordId) return;
  const now = Date.now();
  recentLocalRecordUpdates.set(`${table.toLowerCase()}:${recordId}`, now);
  // Prune old entries occasionally
  if (recentLocalRecordUpdates.size > 50) {
    for (const [k, ts] of recentLocalRecordUpdates.entries()) {
      if (now - ts > LOCAL_ECHO_WINDOW_MS) {
        recentLocalRecordUpdates.delete(k);
      }
    }
  }
}

function isRecentLocalRecordEcho(table: string, recordId?: string): boolean {
  if (!table || !recordId) return false;
  const key = `${table.toLowerCase()}:${recordId}`;
  const ts = recentLocalRecordUpdates.get(key);
  if (!ts) return false;
  if (Date.now() - ts <= LOCAL_ECHO_WINDOW_MS) {
    return true;
  }
  recentLocalRecordUpdates.delete(key);
  return false;
}

const pendingInvalidationKeys = new Set<string>();
let invalidationTimer: any = null;

export function debouncedInvalidateQueries(keys: string[]) {
  keys.forEach(k => pendingInvalidationKeys.add(k));
  if (invalidationTimer) {
    clearTimeout(invalidationTimer);
  }
  invalidationTimer = setTimeout(() => {
    if (globalQueryClient && pendingInvalidationKeys.size > 0) {
      const keysToRun = Array.from(pendingInvalidationKeys);
      pendingInvalidationKeys.clear();
      keysToRun.forEach(key => {
        globalQueryClient?.invalidateQueries({ queryKey: [key] });
      });
    }
  }, 100);
}

const localClientId = typeof window !== 'undefined' 
  ? (window as any).__biodiesel_client_id || ((window as any).__biodiesel_client_id = Math.random().toString(36).substring(2) + Date.now().toString(36))
  : 'server';

export function ensureRealtimeConnected() {
  if (!isSupabaseConfigured || !supabase) return;
  if (!realtimeChannel || realtimeChannel.state === 'closed' || realtimeChannel.state === 'errored') {
    if (globalQueryClient) {
      initRealtimeBroadcast(globalQueryClient);
    }
  }
}

// Auto-reconnect realtime when mobile device wakes up, unlocks, or restores internet
if (typeof window !== 'undefined') {
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      ensureRealtimeConnected();
    }
  });
  window.addEventListener('online', () => {
    ensureRealtimeConnected();
  });
}

const realtimeSuppressionUntil: Record<string, number> = {};

export function suppressRealtimeForTable(table: string, durationMs = 6000) {
  realtimeSuppressionUntil[table.toLowerCase()] = Date.now() + durationMs;
}

export function isRealtimeSuppressed(table: string): boolean {
  const until = realtimeSuppressionUntil[table.toLowerCase()];
  return Boolean(until && Date.now() < until);
}

export function initRealtimeBroadcast(queryClient: QueryClient) {
  globalQueryClient = queryClient;
  if (!isSupabaseConfigured || !supabase) return;

  const handleTableUpdate = (table: string, action?: string, recordId?: string, sourceClientId?: string) => {
    if (!table) return;

    // Check if table updates are temporarily suppressed for local batch/reordering operations
    if (isRealtimeSuppressed(table)) {
      return;
    }

    // Ignore self-echoes from our own local notifications (broadcast or postgres_changes)
    if (sourceClientId && sourceClientId === localClientId) {
      return;
    }
    if (!sourceClientId && recordId && isRecentLocalRecordEcho(table, recordId)) {
      return;
    }

    // Targeted cache eviction: only invalidate in-memory cache entries for this specific table
    appCache.clear(table);
    if (table !== 'change_history') {
      appCache.clear('audit_label_');
    }
    appCache.clear('history_');

    const dependentKeys = DB_DEPENDENCY_MAP[table] || [table];
    debouncedInvalidateQueries(dependentKeys);

    changeListeners.forEach((listener) => {
      try {
        listener(table, action, recordId);
      } catch (e) {
        console.warn('Realtime listener callback error:', e);
      }
    });
  };

  try {
    if (realtimeChannel) {
      try {
        supabase.removeChannel(realtimeChannel);
      } catch {}
    }

    realtimeChannel = supabase.channel(CHANNEL_NAME, {
      config: {
        broadcast: { self: false },
      },
    });

    realtimeChannel
      .on('broadcast', { event: 'db_change' }, (payload: { payload?: { table: string; action?: string; recordId?: string; clientId?: string } }) => {
        handleTableUpdate(payload?.payload?.table, payload?.payload?.action, payload?.payload?.recordId, payload?.payload?.clientId);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, (payload: any) => {
        handleTableUpdate('orders', payload?.eventType, payload?.new?.id || payload?.old?.id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vehicles' }, (payload: any) => {
        handleTableUpdate('vehicles', payload?.eventType, payload?.new?.id || payload?.old?.id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (payload: any) => {
        handleTableUpdate('profiles', payload?.eventType, payload?.new?.id || payload?.old?.id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vendors' }, (payload: any) => {
        handleTableUpdate('vendors', payload?.eventType, payload?.new?.id || payload?.old?.id);
      })
      .on('postgres_changes', { event: '*', schema: 'public' }, (payload: any) => {
        handleTableUpdate(payload?.table, payload?.eventType, payload?.new?.id || payload?.old?.id);
      })
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          console.debug('Realtime sync connected successfully');
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          console.warn('Realtime sync channel disconnected. Status:', status);
        }
      });
  } catch (err) {
    console.warn('Realtime channel initialization warning:', err);
  }
}

/**
 * Patches an updated vendor directly into active TanStack Query `['vendors', ...]` caches
 * when the changed fields do not affect server-side sorting (`trade_name`) or any active filter.
 * Returns flags indicating which query caches can safely skip a full network refetch.
 */
export function patchVendorInQueryCaches(
  updatedVendor: Vendor,
  changedFields: Set<string>
): { vendorsPatched: boolean; contactsAffected: boolean; ordersOrCommsAffected: boolean } {
  const contactsAffected =
    changedFields.has('contacts') ||
    changedFields.has('trade_name') ||
    changedFields.has('company_name') ||
    changedFields.has('company_code') ||
    changedFields.has('id_code');

  const ordersOrCommsAffected = [
    'trade_name',
    'company_name',
    'company_code',
    'id_code',
    'address',
    'city',
    'district',
    'price_per_liter',
    'direction_id',
    'warehouse_id',
    'manager_id',
    'operator_id',
  ].some(k => changedFields.has(k));

  if (!globalQueryClient || !updatedVendor?.id) {
    return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
  }

  // Changing trade_name can move a vendor across pages because the table is ordered by trade_name ASC
  if (changedFields.has('trade_name')) {
    return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
  }

  const vendorQueries = globalQueryClient.getQueriesData<{ vendors: Vendor[]; totalCount: number }>({
    queryKey: ['vendors'],
  });

  // Check if any cached query has an active filter whose column was modified
  for (const [queryKey] of vendorQueries) {
    const filterKeyStr = typeof queryKey[2] === 'string' ? queryKey[2] : '';
    if (!filterKeyStr) continue;
    try {
      const f = JSON.parse(filterKeyStr);
      if (f.city && changedFields.has('city')) return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
      if (f.district && changedFields.has('district')) return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
      if (f.managerId && changedFields.has('manager_id')) return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
      if (f.operatorId && changedFields.has('operator_id')) return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
      if (f.directionId && changedFields.has('direction_id')) return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
      if (f.hasBankAccount && changedFields.has('bank_account')) return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
      if (
        f.searchTerm &&
        (changedFields.has('company_name') ||
          changedFields.has('id_code') ||
          changedFields.has('company_code') ||
          changedFields.has('address') ||
          changedFields.has('contacts'))
      ) {
        return { vendorsPatched: false, contactsAffected, ordersOrCommsAffected };
      }
    } catch {
      // ignore unparseable key
    }
  }

  // Safe to patch all cached vendor pages in-place without refetching
  const contactsChanged = changedFields.has('contacts');
  for (const [queryKey, oldData] of vendorQueries) {
    if (!oldData || !Array.isArray(oldData.vendors)) continue;
    const idx = oldData.vendors.findIndex(v => v.id === updatedVendor.id);
    if (idx === -1) continue;

    const existing = oldData.vendors[idx];
    const merged: Vendor = {
      ...existing,
      ...updatedVendor,
      // Preserve loaded communications and contacts unless contacts were explicitly changed
      communications: existing.communications,
      contacts: contactsChanged ? (updatedVendor.contacts || []) : (existing.contacts || updatedVendor.contacts || []),
    };

    const nextVendors = [...oldData.vendors];
    nextVendors[idx] = merged;
    globalQueryClient.setQueryData(queryKey, {
      ...oldData,
      vendors: nextVendors,
    });
  }

  return { vendorsPatched: true, contactsAffected, ordersOrCommsAffected };
}

/**
 * Updates a vendor's cached communications array inside active `['vendors', ...]` queries
 * when a communication is added or edited from inside VendorForm.
 */
export function patchVendorCommunicationInQueryCaches(vendorId: string, savedComm: Communication): void {
  if (!globalQueryClient || !vendorId || !savedComm?.id) return;
  const vendorQueries = globalQueryClient.getQueriesData<{ vendors: Vendor[]; totalCount: number }>({
    queryKey: ['vendors'],
  });
  for (const [queryKey, oldData] of vendorQueries) {
    if (!oldData || !Array.isArray(oldData.vendors)) continue;
    const idx = oldData.vendors.findIndex(v => v.id === vendorId);
    if (idx === -1) continue;

    const existing = oldData.vendors[idx];
    const prevComms = existing.communications || [];
    const existsIdx = prevComms.findIndex(c => c.id === savedComm.id);
    const nextComms =
      existsIdx >= 0
        ? prevComms.map(c => (c.id === savedComm.id ? savedComm : c))
        : [savedComm, ...prevComms];
    nextComms.sort((a, b) => new Date(b.date_time || 0).getTime() - new Date(a.date_time || 0).getTime());

    const nextVendors = [...oldData.vendors];
    nextVendors[idx] = { ...existing, communications: nextComms };
    globalQueryClient.setQueryData(queryKey, { ...oldData, vendors: nextVendors });
  }
}

/**
 * Patches an updated order directly into active TanStack Query `['orders', ...]` caches
 * when the modified fields do not affect server-side sorting (`order_date`), relational vendor
 * hydration (`vendor_id`), or any active filter on cached order queries.
 * Returns `true` when all cached order queries were safely patched in-place and a network refetch can be skipped.
 */
export function patchOrderInQueryCaches(
  updatedOrder: Order,
  changedFields: Set<string>
): boolean {
  if (!globalQueryClient || !updatedOrder?.id) {
    return false;
  }

  // Vendor changes require fresh embedded `vendors` relation and re-evaluating vendor-based filters;
  // order_date changes affect server-side sorting and date-range filters.
  if (changedFields.has('vendor_id') || changedFields.has('order_date')) {
    return false;
  }

  // If contact_id changed to a non-empty ID and we don't have hydrated contact details in payload or cache, refetch
  let resolvedContact = updatedOrder.contact;
  if (changedFields.has('contact_id')) {
    if (updatedOrder.contact_id) {
      if (!resolvedContact) {
        resolvedContact = appCache.get<any>(`vendor_contact_item_${updatedOrder.contact_id}`) || undefined;
      }
      if (!resolvedContact) {
        return false;
      }
    } else {
      resolvedContact = undefined;
    }
  }

  const orderQueries = globalQueryClient.getQueriesData<{ orders: Order[]; totalCount: number }>({
    queryKey: ['orders'],
  });

  // Check if any cached query has an active filter whose column was modified
  for (const [queryKey] of orderQueries) {
    const filterKeyStr = typeof queryKey[2] === 'string' ? queryKey[2] : '';
    if (!filterKeyStr) continue;
    try {
      const f = JSON.parse(filterKeyStr);
      if (f.status && changedFields.has('status')) return false;
      if ((f.vehicle || f.vehicleId) && (changedFields.has('vehicle_id') || changedFields.has('truck_plate'))) return false;
      if (f.driverId && changedFields.has('driver_id')) return false;
      if ((f.managerId || f.salesManagerId) && (changedFields.has('created_by') || changedFields.has('operator_id'))) return false;
      if (f.searchTerm && changedFields.has('doc_number')) return false;
    } catch {
      // ignore unparseable key
    }
  }

  const contactChanged = changedFields.has('contact_id');
  const vehicleChanged = changedFields.has('vehicle_id') || changedFields.has('truck_plate');

  for (const [queryKey, oldData] of orderQueries) {
    if (!oldData || !Array.isArray(oldData.orders)) continue;
    const idx = oldData.orders.findIndex(o => o.id === updatedOrder.id);
    if (idx === -1) continue;

    const existing = oldData.orders[idx] as any;
    const merged: any = {
      ...existing,
      ...updatedOrder,
      // Preserve hydrated vendor relation fields (vendor_id did not change)
      vendor: existing.vendor,
      vendors: existing.vendors,
      vendor_name: existing.vendor_name || updatedOrder.vendor_name,
      address: existing.address || updatedOrder.address,
      city: existing.city || updatedOrder.city,
      district: existing.district || updatedOrder.district,
      direction_id: existing.direction_id || updatedOrder.direction_id,
      truck_plate: vehicleChanged ? (updatedOrder.truck_plate || '') : (existing.truck_plate || updatedOrder.truck_plate || ''),
      contact: contactChanged ? resolvedContact : existing.contact,
      contact_name: contactChanged ? (resolvedContact?.name || '') : (existing.contact_name ?? updatedOrder.contact_name),
      contact_phone: contactChanged ? (resolvedContact?.phone || '') : (existing.contact_phone ?? updatedOrder.contact_phone),
    };

    const nextOrders = [...oldData.orders];
    nextOrders[idx] = merged;
    globalQueryClient.setQueryData(queryKey, {
      ...oldData,
      orders: nextOrders,
    });
  }

  return true;
}

/**
 * Patches an updated communication directly into active TanStack Query `['communications', ...]` caches
 * when the modified fields do not affect server-side sorting (`reminder_time` when filtered to reminders),
 * relational vendor hydration (`vendor_id`), or any active filter on cached queries.
 * Returns `true` when all cached communication queries were safely patched in-place.
 */
export function patchCommunicationInQueryCaches(
  updatedComm: Communication,
  changedFields: Set<string>
): boolean {
  if (!globalQueryClient || !updatedComm?.id) {
    return false;
  }

  // Vendor changes require fresh vendor hydration and re-evaluating vendor/search filters
  if (changedFields.has('vendor_id')) {
    return false;
  }

  const commQueries = globalQueryClient.getQueriesData<{ communications: Communication[]; totalCount: number }>({
    queryKey: ['communications'],
  });

  for (const [queryKey] of commQueries) {
    const filterKeyStr = typeof queryKey[2] === 'string' ? queryKey[2] : '';
    if (!filterKeyStr) continue;
    try {
      const f = JSON.parse(filterKeyStr);
      if (f.type && changedFields.has('type')) return false;
      if (f.type === 'reminder' && changedFields.has('reminder_time')) return false;
      if ((f.userId || f.taskResponsible) && (changedFields.has('responsible_user_id') || changedFields.has('created_by'))) return false;
      if (f.taskStatus && changedFields.has('is_completed')) return false;
      if (f.searchTerm && changedFields.has('comment')) return false;
    } catch {
      // ignore unparseable key
    }
  }

  for (const [queryKey, oldData] of commQueries) {
    if (!oldData || !Array.isArray(oldData.communications)) continue;
    const idx = oldData.communications.findIndex(c => c.id === updatedComm.id);
    if (idx === -1) continue;

    const existing = oldData.communications[idx] as any;
    const merged: any = {
      ...existing,
      ...updatedComm,
      vendor: existing.vendor || (updatedComm as any).vendor || null,
      vendor_name: existing.vendor_name || updatedComm.vendor_name || '',
      created_at: existing.created_at || updatedComm.created_at,
      created_by: existing.created_by || updatedComm.created_by,
    };

    const nextComms = [...oldData.communications];
    nextComms[idx] = merged;
    globalQueryClient.setQueryData(queryKey, {
      ...oldData,
      communications: nextComms,
    });
  }

  return true;
}

/**
 * Prepends a newly created communication directly into active page-1 `['communications', 1, ...]` caches
 * when filters/sorting allow safe in-place insertion and removes stale inactive higher pages.
 * Returns `true` when refetching `['communications']` can be safely skipped.
 */
export function prependCommunicationInQueryCaches(createdComm: Communication): boolean {
  if (!globalQueryClient || !createdComm?.id) {
    return false;
  }

  // Require attached vendor metadata so table columns (address, company_name, id_code) render without refetching
  if (!(createdComm as any).vendor) {
    return false;
  }

  const allCommQueries = globalQueryClient.getQueryCache().findAll({ queryKey: ['communications'] });
  if (allCommQueries.length === 0) {
    return true;
  }

  // Pass 1: verify no active query requires a server refetch
  for (const q of allCommQueries) {
    const isActive = q.getObserversCount() > 0;
    const page = typeof q.queryKey[1] === 'number' ? q.queryKey[1] : 1;
    if (isActive && page > 1) {
      return false;
    }
    const filterKeyStr = typeof q.queryKey[2] === 'string' ? q.queryKey[2] : '';
    if (isActive && filterKeyStr) {
      try {
        const f = JSON.parse(filterKeyStr);
        if (f.type === 'reminder' || f.searchTerm || f.taskStatus) {
          return false;
        }
      } catch {
        return false;
      }
    }
  }

  const createdDateStr = (() => {
    const raw = createdComm.created_at || createdComm.date_time || new Date().toISOString();
    const d = new Date(raw);
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return String(raw).split('T')[0];
  })();

  // Pass 2: remove stale cached higher pages and update page-1 caches in-place
  for (const q of allCommQueries) {
    const page = typeof q.queryKey[1] === 'number' ? q.queryKey[1] : 1;
    if (page > 1) {
      globalQueryClient.removeQueries({ queryKey: q.queryKey, exact: true });
      continue;
    }

    const oldData = q.state.data as { communications: Communication[]; totalCount: number } | undefined;
    if (!oldData || !Array.isArray(oldData.communications)) continue;

    let matchesFilters = true;
    const filterKeyStr = typeof q.queryKey[2] === 'string' ? q.queryKey[2] : '';
    if (filterKeyStr) {
      try {
        const f = JSON.parse(filterKeyStr);
        if (f.type && createdComm.type !== f.type) matchesFilters = false;
        if (f.vendorId && createdComm.vendor_id !== f.vendorId) matchesFilters = false;
        if (f.userId) {
          const resp = createdComm.responsible_user_id || createdComm.user_id || createdComm.created_by;
          if (resp !== f.userId) matchesFilters = false;
        }
        if (f.taskResponsible && createdComm.responsible_user_id !== f.taskResponsible) matchesFilters = false;
        if (f.startDate && createdDateStr < String(f.startDate).split('T')[0]) matchesFilters = false;
        if (f.endDate && createdDateStr > String(f.endDate).split('T')[0]) matchesFilters = false;
      } catch {
        matchesFilters = false;
      }
    }

    if (!matchesFilters) continue;

    const alreadyPresent = oldData.communications.some(c => c.id === createdComm.id);
    const nextList = [createdComm, ...oldData.communications.filter(c => c.id !== createdComm.id)].slice(0, 12);
    globalQueryClient.setQueryData(q.queryKey, {
      ...oldData,
      communications: nextList,
      totalCount: alreadyPresent ? oldData.totalCount : (oldData.totalCount || 0) + 1,
    });
  }

  return true;
}

export function notifyDbChange(
  table: string,
  action: 'CREATE' | 'UPDATE' | 'DELETE' = 'UPDATE',
  recordId?: string,
  options?: {
    skipLocalKeys?: string[];
    affectsActiveOrderCount?: boolean;
    skipLocalListeners?: boolean;
    skipCacheClear?: boolean;
  }
) {
  markLocalRecordUpdate(table, recordId);

  // Clear in-memory query cache only for the target table unless already updated in-place
  if (!options?.skipCacheClear) {
    appCache.clear(table);
  }
  if (table !== 'change_history') {
    appCache.clear('audit_label_');
  }
  appCache.clear('history_');

  // Invalidate TanStack Query cache locally for active components of the acting user
  if (globalQueryClient) {
    const skipSet = new Set(options?.skipLocalKeys || []);
    const dependentKeys = (DB_DEPENDENCY_MAP[table] || [table]).filter(k => !skipSet.has(k));
    if (dependentKeys.length > 0) {
      debouncedInvalidateQueries(dependentKeys);
    }
  }

  if (!options?.skipLocalListeners) {
    const meta: RealtimeChangeMeta | undefined =
      options?.affectsActiveOrderCount !== undefined
        ? { affectsActiveOrderCount: options.affectsActiveOrderCount }
        : undefined;

    changeListeners.forEach((listener) => {
      try {
        listener(table, action, recordId, meta);
      } catch (e) {
        console.warn('Local notify listener error:', e);
      }
    });
  }

  if (realtimeChannel && isSupabaseConfigured) {
    try {
      realtimeChannel.send({
        type: 'broadcast',
        event: 'db_change',
        payload: { table, action, recordId, clientId: localClientId, timestamp: Date.now() },
      });
    } catch (err) {
      console.warn('Failed to broadcast DB change:', err);
    }
  }
}

/**
 * Check if current user has permission to view a specific module/page.
 * Returns false if permission was revoked in JWT/session metadata, preventing database queries.
 */
export function hasModuleViewPermission(currentUser: User | null, moduleName: string): boolean {
  if (!currentUser) return false;
  if (currentUser.role === 'admin') return true;
  if (currentUser.role === 'driver' || currentUser.role === 'driver_assistant') {
    return moduleName === 'orders' || moduleName === 'logistics' || moduleName === 'directions';
  }
  if (currentUser.role === 'vendor') {
    return moduleName === 'orders' || moduleName === 'vendors' || moduleName === 'suppliers';
  }
  const userPerms = (currentUser.permissions && Object.keys(currentUser.permissions).length > 0)
    ? (currentUser.permissions as Record<string, any>)
    : ((defaultPermissions[currentUser.role] || {}) as Record<string, any>);
  let modulePerms = userPerms[moduleName];
  if (modulePerms === undefined) {
    if (moduleName === 'users') modulePerms = userPerms['employees'];
    else if (moduleName === 'employees') modulePerms = userPerms['users'];
    else if (moduleName === 'suppliers') modulePerms = userPerms['vendors'];
    else if (moduleName === 'vendors') modulePerms = userPerms['suppliers'];
    else if (moduleName === 'vehicles') modulePerms = userPerms['transports'] ?? userPerms['trucks'];
    else if (moduleName === 'transports' || moduleName === 'trucks') modulePerms = userPerms['vehicles'];
  }
  if (!modulePerms) return false;
  if (Array.isArray(modulePerms)) {
    return modulePerms.includes('view');
  }
  if (typeof modulePerms === 'object' && modulePerms !== null) {
    return !!(modulePerms as any).view;
  }
  return !!modulePerms;
}
