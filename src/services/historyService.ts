import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  AuditActionType,
  AuditEntityType,
  AuditFieldDiff,
  ChangeHistory,
  ResolvedAuditFieldDiff,
  User,
  Vendor,
  Order,
  Vehicle,
  Warehouse,
  City,
  District,
  VendorContact,
} from '../types';
import { KEY_CHANGE_HISTORY, getLocal, setLocal } from './localStorage';
import { appCache } from '../utils/cache';
import { sanitizePostgrestSearchTerm } from '../utils/sanitize';
import {
  getFieldLabel,
  getUniversalActionSummary,
  inferLegacyEntityAndAction,
  translateAuditScalar,
  AUDIT_ENUM_VALUES,
  WEEKDAY_NUMBER_LABELS,
} from '../utils/historyLabels';
import { notifyDbChange } from '../lib/realtime';

// Revert operation imports
import { deleteUser } from './userService';
import { deleteVendor } from './vendorService';
import { deleteOrder } from './orderService';
import { deleteVehicle } from './vehicleService';
import { deleteWarehouse, deleteCity, deleteDistrict } from './lookupService';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LOCAL_HISTORY = 100;
const MAX_TEXT_LENGTH = 200;

let cachedActorId: string | null = null;
let cachedNonProfileActorName: string | null = null;
let hasWarnedMissingMigration = false;
let authListenerInitialized = false;

export function isValidAuditUuid(val?: string | null): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

function getNonProfileSessionLabel(user: any): string | null {
  if (!user) return null;
  const uMeta = user.user_metadata || {};
  const aMeta = user.app_metadata || {};
  const isVehicle =
    uMeta.vehicle_role === 'vehicle' ||
    aMeta.vehicle_role === 'vehicle' ||
    Boolean(uMeta.plate_number);
  if (isVehicle) {
    return (uMeta.plate_number || uMeta.name || user.email || 'ავტომობილი').toString().trim();
  }
  const isSupplier =
    uMeta.supplier_role === 'supplier' ||
    aMeta.supplier_role === 'supplier' ||
    uMeta.role === 'supplier' ||
    aMeta.role === 'supplier';
  if (isSupplier) {
    return (uMeta.trade_name || uMeta.company_name || uMeta.name || user.email || 'მომწოდებელი').toString().trim();
  }
  return null;
}

export function setCurrentAuditActorId(actorId?: string | null): void {
  cachedActorId = isValidAuditUuid(actorId) ? actorId.trim() : null;
}

function syncActorFromSessionUser(user: any): void {
  const nonProfileLabel = getNonProfileSessionLabel(user);
  if (nonProfileLabel) {
    cachedActorId = null;
    cachedNonProfileActorName = nonProfileLabel;
    return;
  }
  cachedNonProfileActorName = null;
  const uid = user?.id;
  cachedActorId = isValidAuditUuid(uid) ? uid : null;
}

function initAuthActorSync(): void {
  if (authListenerInitialized || !isSupabaseConfigured || !supabase) return;
  authListenerInitialized = true;
  try {
    supabase.auth.getSession().then(({ data }) => {
      if (data?.session?.user) {
        syncActorFromSessionUser(data.session.user);
      }
    }).catch(() => {});

    supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        syncActorFromSessionUser(session.user);
      } else {
        cachedActorId = null;
        cachedNonProfileActorName = null;
      }
    });
  } catch {
    // Ignore in non-browser/SSR environments
  }
}

initAuthActorSync();

async function resolveCurrentActorContext(
  explicitActorId?: string | null
): Promise<{ actorId: string | null; fallbackName: string | null }> {
  if (explicitActorId === null) {
    return { actorId: null, fallbackName: null }; // Explicitly system / automated
  }

  // Check active auth session first so vehicle/supplier auth UIDs never violate profiles FK
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const sessionUser = data?.session?.user;
      if (sessionUser) {
        const nonProfileLabel = getNonProfileSessionLabel(sessionUser);
        if (nonProfileLabel) {
          cachedActorId = null;
          cachedNonProfileActorName = nonProfileLabel;
          if (!explicitActorId || explicitActorId.trim() === sessionUser.id) {
            return { actorId: null, fallbackName: nonProfileLabel };
          }
        } else if (isValidAuditUuid(sessionUser.id)) {
          cachedNonProfileActorName = null;
          cachedActorId = sessionUser.id;
        }
      }
    } catch {
      // Ignore
    }
  }

  if (cachedNonProfileActorName && !cachedActorId) {
    return { actorId: null, fallbackName: cachedNonProfileActorName };
  }
  if (isValidAuditUuid(explicitActorId)) {
    return { actorId: explicitActorId.trim(), fallbackName: null };
  }
  if (isValidAuditUuid(cachedActorId)) {
    return { actorId: cachedActorId, fallbackName: null };
  }
  return { actorId: null, fallbackName: cachedNonProfileActorName };
}

export function truncateAuditText(val: any, maxLen: number = MAX_TEXT_LENGTH): any {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return trimmed.slice(0, maxLen - 1) + '…';
}

function normalizeDateComparable(val: any): string | null {
  if (val === null || val === undefined || val === '') return null;
  const str = String(val).trim();
  if (!str) return null;
  const d = new Date(str);
  if (isNaN(d.getTime())) return str;
  // Normalize to Tbilisi YYYY-MM-DD HH:mm so format differences don't trigger false diffs
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tbilisi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find(p => p.type === t)?.value || '00';
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
  } catch {
    return str.slice(0, 16);
  }
}

function normalizeComparableValue(field: string, val: any): any {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string') {
    const t = val.trim();
    if (!t) return null;
    if (field === 'order_date' || field === 'reminder_time') {
      return normalizeDateComparable(t);
    }
    if (
      field === 'price_per_liter' ||
      field === 'qty_requested' ||
      field === 'fact_qty' ||
      field === 'tanks_to_bring' ||
      field === 'tanks_to_leave' ||
      field === 'fact_tank_pickup' ||
      field === 'fact_tank_dropoff' ||
      field === 'barrels_amount' ||
      field === 'overdue_threshold_days'
    ) {
      const n = Number(t);
      return isNaN(n) ? t : n;
    }
    return t;
  }
  if (typeof val === 'number') {
    return isNaN(val) ? null : val;
  }
  if (typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    const cleaned = val.map(v => (typeof v === 'string' ? v.trim() : v)).filter(v => v !== '' && v !== null && v !== undefined);
    if (cleaned.length === 0) return null;
    return [...cleaned].sort();
  }
  return val;
}

function areNormalizedEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => v === b[i]);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Compares only allowlisted business fields between `before` and `after` records.
 * Returns null if nothing meaningful changed so zero-change saves produce 0 history rows.
 */
export function diffAuditFields(
  before: Record<string, any> | null | undefined,
  after: Record<string, any> | null | undefined,
  allowlist: string[]
): Record<string, AuditFieldDiff> | null {
  if (!before || !after) return null;
  const diffs: Record<string, AuditFieldDiff> = {};

  for (const field of allowlist) {
    const oldNorm = normalizeComparableValue(field, before[field]);
    const newNorm = normalizeComparableValue(field, after[field]);
    if (!areNormalizedEqual(oldNorm, newNorm)) {
      diffs[field] = {
        old: truncateAuditText(oldNorm),
        new: truncateAuditText(newNorm),
      };
    }
  }

  return Object.keys(diffs).length > 0 ? diffs : null;
}

/**
 * Summarizes user permissions diff cleanly by listing only changed module names (no huge JSON dumps).
 */
export function diffUserPermissions(
  beforePerms: Record<string, string[]> | null | undefined,
  afterPerms: Record<string, string[]> | null | undefined
): AuditFieldDiff | null {
  const b = beforePerms || {};
  const a = afterPerms || {};
  const allKeys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
  const changedModules: string[] = [];

  for (const key of allKeys) {
    const oldArr = Array.isArray(b[key]) ? [...b[key]].sort() : [];
    const newArr = Array.isArray(a[key]) ? [...a[key]].sort() : [];
    if (JSON.stringify(oldArr) !== JSON.stringify(newArr)) {
      changedModules.push(key);
    }
  }

  if (changedModules.length === 0) return null;
  return {
    old: null,
    new: changedModules,
  };
}

/**
 * Compares notes/comments JSON arrays and returns a compact diff when items are added/removed/edited.
 */
export function diffNotesOrComments(
  beforeList: any[] | null | undefined,
  afterList: any[] | null | undefined
): AuditFieldDiff | null {
  const oldTexts = (Array.isArray(beforeList) ? beforeList : [])
    .map(item => (typeof item === 'string' ? item : item?.comment || '').trim())
    .filter(Boolean);
  const newTexts = (Array.isArray(afterList) ? afterList : [])
    .map(item => (typeof item === 'string' ? item : item?.comment || '').trim())
    .filter(Boolean);

  if (JSON.stringify(oldTexts) === JSON.stringify(newTexts)) return null;

  const added = newTexts.filter(txt => !oldTexts.includes(txt));
  const removed = oldTexts.filter(txt => !newTexts.includes(txt));

  if (added.length > 0 && removed.length === 0) {
    return { old: null, new: truncateAuditText(added[0], 120) };
  }
  if (removed.length > 0 && added.length === 0) {
    return { old: truncateAuditText(removed[0], 120), new: null };
  }
  return {
    old: truncateAuditText(removed[0] || `${oldTexts.length}`, 100),
    new: truncateAuditText(added[0] || `${newTexts.length}`, 100),
  };
}

/**
 * Compares supplier contacts before/after save and returns a compact Georgian summary diff (or null if unchanged).
 */
export function diffVendorContacts(
  beforeContacts: Partial<VendorContact>[] | null | undefined,
  afterContacts: Partial<VendorContact>[] | null | undefined
): AuditFieldDiff | null {
  const clean = (list: Partial<VendorContact>[] | null | undefined) =>
    (Array.isArray(list) ? list : []).filter(c => c && c.name !== '__DYNAMIC_CUSTOM_FIELDS__');

  const prev = clean(beforeContacts);
  const next = clean(afterContacts);

  const prevById = new Map(prev.map(c => [c.id, c]));
  const nextById = new Map(next.map(c => [c.id, c]));

  const added: string[] = [];
  const removed: string[] = [];
  const modified: string[] = [];

  for (const c of next) {
    const label = [c.name?.trim(), c.phone?.trim()].filter(Boolean).join(' ') || 'კონტაქტი';
    const old = c.id ? prevById.get(c.id) : undefined;
    if (!old) {
      added.push(label);
    } else {
      const changed =
        (old.name || '').trim() !== (c.name || '').trim() ||
        (old.phone || '').trim() !== (c.phone || '').trim() ||
        (old.position || 'other') !== (c.position || 'other') ||
        Boolean(old.is_default) !== Boolean(c.is_default) ||
        (old.is_active !== false) !== (c.is_active !== false) ||
        (old.note || '').trim() !== (c.note || '').trim();
      if (changed) {
        modified.push(label);
      }
    }
  }

  for (const c of prev) {
    if (c.id && !nextById.has(c.id)) {
      const label = [c.name?.trim(), c.phone?.trim()].filter(Boolean).join(' ') || 'კონტაქტი';
      removed.push(label);
    }
  }

  if (added.length === 0 && removed.length === 0 && modified.length === 0) return null;

  const newParts: string[] = [];
  if (added.length > 0) newParts.push(`დაემატა: ${added.slice(0, 3).join(', ')}${added.length > 3 ? ` (+${added.length - 3})` : ''}`);
  if (modified.length > 0) newParts.push(`შეიცვალა: ${modified.slice(0, 3).join(', ')}${modified.length > 3 ? ` (+${modified.length - 3})` : ''}`);

  const oldParts: string[] = [];
  if (removed.length > 0) oldParts.push(`წაიშალა: ${removed.slice(0, 3).join(', ')}${removed.length > 3 ? ` (+${removed.length - 3})` : ''}`);

  return {
    old: oldParts.length > 0 ? truncateAuditText(oldParts.join(' · '), 180) : null,
    new: newParts.length > 0 ? truncateAuditText(newParts.join(' · '), 180) : null,
  };
}

export interface LogAuditEventParams {
  entityType: AuditEntityType;
  entityId?: string | null;
  action: AuditActionType;
  actorId?: string | null; // Explicit null for automated/system actions; omit to auto-use logged-in user
  changes?: Record<string, AuditFieldDiff> | null;
  metadata?: Record<string, any> | null;
  summary?: string | null;
}

/**
 * Non-blocking structured audit logger.
 * - Never stores stale actor name snapshots (uses actor_id FK -> profiles.id).
 * - Never blocks the UI or form save flow.
 * - Never bloats localStorage when Supabase is configured.
 */
export function logAuditEvent(params: LogAuditEventParams): void {
  const { entityType, entityId, action, actorId, changes, metadata, summary } = params;

  // Never log empty updates
  if (action === 'update' && (!changes || Object.keys(changes).length === 0) && !summary) {
    return;
  }

  appCache.clear('history_');
  if (action === 'update' || action === 'delete' || action === 'restore') {
    const labelPrefix = entityType === 'user' ? 'profile' : entityType === 'communication' ? 'comm' : entityType;
    appCache.clear(`audit_label_${labelPrefix}`);
  }

  const logId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'ch-' + Math.random().toString(36).substring(2, 10) + '-' + Date.now().toString(36);
  const nowIso = new Date().toISOString();

  if (isSupabaseConfigured && supabase) {
    void (async () => {
      try {
        const { actorId: resolvedActor, fallbackName } = await resolveCurrentActorContext(actorId);
        const structuredPayload: Record<string, any> = {
          id: logId,
          date_time: nowIso,
          actor_id: resolvedActor,
          ...(fallbackName ? { employee_name: truncateAuditText(fallbackName, 120) } : {}),
          entity_type: entityType,
          entity_id: entityId ? String(entityId).trim() : null,
          action,
          operation: `${entityType}.${action}`,
          changes: changes && Object.keys(changes).length > 0 ? changes : null,
          metadata: metadata || null,
          summary: summary ? truncateAuditText(summary, 250) : null,
        };

        let { error } = await supabase.from('change_history').insert([structuredPayload]);

        // Safety net: if actor_id is a valid Auth UUID without a row in public.profiles,
        // retry once with actor_id = null so audit logging never violates change_history_actor_id_fkey.
        if (error && error.code === '23503' && structuredPayload.actor_id) {
          const retryPayload: Record<string, any> = {
            ...structuredPayload,
            actor_id: null,
            employee_name:
              structuredPayload.employee_name ||
              cachedNonProfileActorName ||
              undefined,
          };
          if (!retryPayload.employee_name) delete retryPayload.employee_name;
          const retryRes = await supabase.from('change_history').insert([retryPayload]);
          error = retryRes.error;
        }

        if (error) {
          const isSchemaMismatch =
            error.code === 'PGRST204' ||
            error.code === '42703' ||
            error.code === '23502' ||
            (error.message || '').toLowerCase().includes('column');
          if (isSchemaMismatch && !hasWarnedMissingMigration) {
            hasWarnedMissingMigration = true;
            console.warn(
              'change_history structured columns not yet migrated in Supabase. Run supabase-change-history-migration.sql.',
              error.message
            );
          } else if (!isSchemaMismatch) {
            console.warn('Supabase logAuditEvent insert warning:', error.message);
          }
          return;
        }
        notifyDbChange('change_history', 'CREATE', logId);
      } catch (err) {
        console.warn('logAuditEvent failed (non-blocking):', err);
      }
    })();
    return;
  }

  // Offline / local fallback only (strictly capped to prevent localStorage bloat)
  const localLog: ChangeHistory = {
    id: logId,
    date_time: nowIso,
    actor_id: isValidAuditUuid(actorId) ? actorId : cachedActorId,
    entity_type: entityType,
    entity_id: entityId || null,
    action,
    operation: `${entityType}.${action}`,
    changes: changes || null,
    metadata: metadata || null,
    summary: summary || null,
  };
  const logs = getLocal<ChangeHistory[]>(KEY_CHANGE_HISTORY, []);
  setLocal(KEY_CHANGE_HISTORY, [localLog, ...logs].slice(0, MAX_LOCAL_HISTORY));
}

/**
 * Legacy compatibility shim — routes any legacy call into the non-blocking structured logger.
 */
export async function trackChange(
  _employeeName: string,
  operation: string,
  fieldName?: string,
  oldValue?: string,
  newValue?: string
) {
  const inferred = inferLegacyEntityAndAction(operation);
  const entityType: AuditEntityType = inferred.entityType || 'order';
  const action: AuditActionType = inferred.action || 'update';
  const changes: Record<string, AuditFieldDiff> | null =
    fieldName && (oldValue || newValue)
      ? { [fieldName]: { old: oldValue || null, new: newValue || null } }
      : null;

  logAuditEvent({
    entityType,
    action,
    changes,
  });
}

// ============================================================================
// Live Foreign-Key & Entity Reference Resolution (Cached per ID, Invalidated on Updates)
// ============================================================================

const PROFILE_FK_FIELDS = new Set(['driver_id', 'companion_id', 'manager_id', 'operator_id', 'responsible_user_id']);
const VENDOR_FK_FIELDS = new Set(['vendor_id']);
const VEHICLE_FK_FIELDS = new Set(['vehicle_id']);
const CITY_FK_FIELDS = new Set(['city', 'city_id']);
const DISTRICT_FK_FIELDS = new Set(['district']);
const DIRECTION_FK_FIELDS = new Set(['direction_id']);
const WAREHOUSE_FK_FIELDS = new Set(['warehouse_id']);
const CONTACT_FK_FIELDS = new Set(['contact_id', 'vendor_contact_id']);

interface LiveLabelMaps {
  profiles: Map<string, string>;
  vendors: Map<string, string>;
  orders: Map<string, { doc_number: string; vendor_id?: string | null }>;
  vehicles: Map<string, string>;
  cities: Map<string, string>;
  districts: Map<string, string>;
  directions: Map<string, string>;
  warehouses: Map<string, string>;
  contacts: Map<string, { name: string; vendor_id?: string | null }>;
  communications: Map<string, { vendor_id?: string | null; type?: string | null; comment?: string | null }>;
}

function getCachedLabel<T>(prefix: string, id: string): T | null {
  return appCache.get<T>(`audit_label_${prefix}_${id}`);
}

function setCachedLabel<T>(prefix: string, id: string, value: T): void {
  appCache.set(`audit_label_${prefix}_${id}`, value);
}

function collectId(target: Set<string>, val: any): void {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed) target.add(trimmed);
  }
}

async function resolveLiveLabelMaps(rows: ChangeHistory[]): Promise<LiveLabelMaps> {
  const maps: LiveLabelMaps = {
    profiles: new Map(),
    vendors: new Map(),
    orders: new Map(),
    vehicles: new Map(),
    cities: new Map(),
    districts: new Map(),
    directions: new Map(),
    warehouses: new Map(),
    contacts: new Map(),
    communications: new Map(),
  };

  if (rows.length === 0) return maps;

  const needProfiles = new Set<string>();
  const needVendors = new Set<string>();
  const needOrders = new Set<string>();
  const needVehicles = new Set<string>();
  const needCities = new Set<string>();
  const needDistricts = new Set<string>();
  const needDirections = new Set<string>();
  const needWarehouses = new Set<string>();
  const needContacts = new Set<string>();
  const needComms = new Set<string>();

  const addFkValue = (field: string, val: any) => {
    if (typeof val !== 'string' || !val.trim()) return;
    if (PROFILE_FK_FIELDS.has(field)) collectId(needProfiles, val);
    else if (VENDOR_FK_FIELDS.has(field)) collectId(needVendors, val);
    else if (VEHICLE_FK_FIELDS.has(field)) collectId(needVehicles, val);
    else if (CITY_FK_FIELDS.has(field)) collectId(needCities, val);
    else if (DISTRICT_FK_FIELDS.has(field)) collectId(needDistricts, val);
    else if (DIRECTION_FK_FIELDS.has(field)) collectId(needDirections, val);
    else if (WAREHOUSE_FK_FIELDS.has(field)) collectId(needWarehouses, val);
    else if (CONTACT_FK_FIELDS.has(field)) collectId(needContacts, val);
  };

  for (const row of rows) {
    // Embedded actor join from Supabase (if present)
    const embeddedActor = (row as any).actor;
    if (embeddedActor?.id && embeddedActor?.name) {
      maps.profiles.set(embeddedActor.id, embeddedActor.name);
      setCachedLabel('profile', embeddedActor.id, embeddedActor.name);
    } else if (row.actor_id) {
      collectId(needProfiles, row.actor_id);
    }

    // Entity reference
    if (row.entity_type && row.entity_id) {
      switch (row.entity_type) {
        case 'order': collectId(needOrders, row.entity_id); break;
        case 'vendor': collectId(needVendors, row.entity_id); break;
        case 'vendor_contact': collectId(needContacts, row.entity_id); break;
        case 'vehicle': collectId(needVehicles, row.entity_id); break;
        case 'user': collectId(needProfiles, row.entity_id); break;
        case 'communication': collectId(needComms, row.entity_id); break;
        case 'city': collectId(needCities, row.entity_id); break;
        case 'district': collectId(needDistricts, row.entity_id); break;
        case 'direction': collectId(needDirections, row.entity_id); break;
        case 'warehouse': collectId(needWarehouses, row.entity_id); break;
      }
    }

    // Field diffs
    if (row.changes && typeof row.changes === 'object') {
      for (const [field, diff] of Object.entries(row.changes)) {
        if (diff) {
          addFkValue(field, diff.old);
          addFkValue(field, diff.new);
        }
      }
    }

    // Metadata references (e.g. bulk_assign vehicle/driver/companion, comm vendor_id)
    if (row.metadata && typeof row.metadata === 'object') {
      const meta = row.metadata;
      if (meta.vendor_id) collectId(needVendors, meta.vendor_id);
      if (meta.vehicle_id) collectId(needVehicles, meta.vehicle_id);
      if (meta.driver_id) collectId(needProfiles, meta.driver_id);
      if (meta.companion_id) collectId(needProfiles, meta.companion_id);
    }
  }

  // Hydrate from appCache first before making any DB requests
  const pullFromCache = <T,>(
    ids: Set<string>,
    prefix: string,
    targetMap: Map<string, T>
  ): string[] => {
    const missing: string[] = [];
    ids.forEach(id => {
      if (targetMap.has(id)) return;
      const cached = getCachedLabel<T>(prefix, id);
      if (cached !== null && cached !== undefined) {
        targetMap.set(id, cached);
      } else {
        missing.push(id);
      }
    });
    return missing;
  };

  // Seed small lookup maps from existing app caches if already loaded
  const cachedCities = appCache.get<City[]>('cities_cache');
  cachedCities?.forEach(c => { if (c?.id && c?.name) { maps.cities.set(c.id, c.name); setCachedLabel('city', c.id, c.name); } });
  const cachedDistricts = appCache.get<District[]>('districts_cache');
  cachedDistricts?.forEach(d => { if (d?.id && d?.name) { maps.districts.set(d.id, d.name); setCachedLabel('district', d.id, d.name); } });
  const cachedDirections = appCache.get<any[]>('directions_cache');
  cachedDirections?.forEach(d => { if (d?.id && d?.name) { maps.directions.set(d.id, d.name); setCachedLabel('direction', d.id, d.name); } });
  const cachedWarehouses = appCache.get<Warehouse[]>('warehouses_cache');
  cachedWarehouses?.forEach(w => { if (w?.id && w?.name) { maps.warehouses.set(w.id, w.name); setCachedLabel('warehouse', w.id, w.name); } });

  const missProfiles = pullFromCache(needProfiles, 'profile', maps.profiles).filter(isValidAuditUuid);
  const missVendors = pullFromCache(needVendors, 'vendor', maps.vendors);
  const missOrders = pullFromCache(needOrders, 'order', maps.orders);
  const missVehicles = pullFromCache(needVehicles, 'vehicle', maps.vehicles);
  const missCities = pullFromCache(needCities, 'city', maps.cities);
  const missDistricts = pullFromCache(needDistricts, 'district', maps.districts);
  const missDirections = pullFromCache(needDirections, 'direction', maps.directions);
  const missWarehouses = pullFromCache(needWarehouses, 'warehouse', maps.warehouses);
  const missContacts = pullFromCache(needContacts, 'contact', maps.contacts);
  const missComms = pullFromCache(needComms, 'comm', maps.communications);

  if (!isSupabaseConfigured || !supabase) {
    return maps;
  }

  // Batched parallel lookups (NO is_deleted filter — soft-deleted records still exist in DB and resolve live!)
  const tasks: Promise<void>[] = [];

  if (missProfiles.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('profiles').select('id, name').in('id', missProfiles);
      data?.forEach((p: any) => {
        if (p?.id && p?.name) {
          maps.profiles.set(p.id, p.name);
          setCachedLabel('profile', p.id, p.name);
        }
      });
    })());
  }

  if (missVendors.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('vendors').select('id, trade_name, company_name').in('id', missVendors);
      data?.forEach((v: any) => {
        const label = v?.trade_name || v?.company_name || '';
        if (v?.id && label) {
          maps.vendors.set(v.id, label);
          setCachedLabel('vendor', v.id, label);
        }
      });
    })());
  }

  const secondaryVendorIds = new Set<string>();

  if (missOrders.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('orders').select('id, doc_number, vendor_id').in('id', missOrders);
      data?.forEach((o: any) => {
        if (o?.id) {
          const val = { doc_number: o.doc_number || o.id, vendor_id: o.vendor_id || null };
          maps.orders.set(o.id, val);
          setCachedLabel('order', o.id, val);
          if (o.vendor_id && !maps.vendors.has(o.vendor_id)) secondaryVendorIds.add(o.vendor_id);
        }
      });
    })());
  }

  if (missVehicles.length > 0) {
    const uuidVehicles = missVehicles.filter(isValidAuditUuid);
    const plateVehicles = missVehicles.filter(id => !isValidAuditUuid(id));
    if (uuidVehicles.length > 0) {
      tasks.push((async () => {
        const { data } = await supabase.from('vehicles').select('id, plate_number, model').in('id', uuidVehicles);
        data?.forEach((v: any) => {
          if (v?.id) {
            const label = v.plate_number || v.model || v.id;
            maps.vehicles.set(v.id, label);
            setCachedLabel('vehicle', v.id, label);
          }
        });
      })());
    }
    if (plateVehicles.length > 0) {
      tasks.push((async () => {
        const { data } = await supabase.from('vehicles').select('id, plate_number, model').in('plate_number', plateVehicles);
        data?.forEach((v: any) => {
          if (v?.plate_number) {
            maps.vehicles.set(v.plate_number, v.plate_number);
            setCachedLabel('vehicle', v.plate_number, v.plate_number);
          }
        });
      })());
    }
  }

  if (missCities.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('cities').select('id, name').in('id', missCities);
      data?.forEach((c: any) => {
        if (c?.id && c?.name) {
          maps.cities.set(c.id, c.name);
          setCachedLabel('city', c.id, c.name);
        }
      });
    })());
  }

  if (missDistricts.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('districts').select('id, name').in('id', missDistricts);
      data?.forEach((d: any) => {
        if (d?.id && d?.name) {
          maps.districts.set(d.id, d.name);
          setCachedLabel('district', d.id, d.name);
        }
      });
    })());
  }

  if (missDirections.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('directions').select('id, name').in('id', missDirections);
      data?.forEach((d: any) => {
        if (d?.id && d?.name) {
          maps.directions.set(d.id, d.name);
          setCachedLabel('direction', d.id, d.name);
        }
      });
    })());
  }

  if (missWarehouses.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('warehouses').select('id, name').in('id', missWarehouses);
      data?.forEach((w: any) => {
        if (w?.id && w?.name) {
          maps.warehouses.set(w.id, w.name);
          setCachedLabel('warehouse', w.id, w.name);
        }
      });
    })());
  }

  if (missContacts.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('vendor_contacts').select('id, name, vendor_id').in('id', missContacts);
      data?.forEach((c: any) => {
        if (c?.id) {
          const val = { name: c.name || 'კონტაქტი', vendor_id: c.vendor_id || null };
          maps.contacts.set(c.id, val);
          setCachedLabel('contact', c.id, val);
          if (c.vendor_id && !maps.vendors.has(c.vendor_id)) secondaryVendorIds.add(c.vendor_id);
        }
      });
    })());
  }

  if (missComms.length > 0) {
    tasks.push((async () => {
      const { data } = await supabase.from('communications').select('id, vendor_id, type, comment').in('id', missComms);
      data?.forEach((c: any) => {
        if (c?.id) {
          const val = { vendor_id: c.vendor_id || null, type: c.type || null, comment: c.comment || null };
          maps.communications.set(c.id, val);
          setCachedLabel('comm', c.id, val);
          if (c.vendor_id && !maps.vendors.has(c.vendor_id)) secondaryVendorIds.add(c.vendor_id);
        }
      });
    })());
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }

  // Also check any cached orders/comms/contacts whose vendor_id wasn't fetched yet
  maps.orders.forEach(o => { if (o.vendor_id && !maps.vendors.has(o.vendor_id)) secondaryVendorIds.add(o.vendor_id); });
  maps.communications.forEach(c => { if (c.vendor_id && !maps.vendors.has(c.vendor_id)) secondaryVendorIds.add(c.vendor_id); });
  maps.contacts.forEach(c => { if (c.vendor_id && !maps.vendors.has(c.vendor_id)) secondaryVendorIds.add(c.vendor_id); });

  const missingSecondaryVendors = pullFromCache(secondaryVendorIds, 'vendor', maps.vendors);
  if (missingSecondaryVendors.length > 0) {
    try {
      const { data } = await supabase.from('vendors').select('id, trade_name, company_name').in('id', missingSecondaryVendors);
      data?.forEach((v: any) => {
        const label = v?.trade_name || v?.company_name || '';
        if (v?.id && label) {
          maps.vendors.set(v.id, label);
          setCachedLabel('vendor', v.id, label);
        }
      });
    } catch {
      // Non-critical
    }
  }

  return maps;
}

function formatFieldDisplayValue(field: string, value: any, maps: LiveLabelMaps): string {
  if (value === null || value === undefined || value === '') return '';

  if (field === 'planned_weekday') {
    const list = Array.isArray(value) ? value : [value];
    return list
      .map(v => WEEKDAY_NUMBER_LABELS[String(v).trim()] || translateAuditScalar(v))
      .filter(Boolean)
      .join(', ');
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (PROFILE_FK_FIELDS.has(field)) return maps.profiles.get(trimmed) || trimmed;
    if (VENDOR_FK_FIELDS.has(field)) return maps.vendors.get(trimmed) || trimmed;
    if (VEHICLE_FK_FIELDS.has(field)) return maps.vehicles.get(trimmed) || trimmed;
    if (CITY_FK_FIELDS.has(field)) return maps.cities.get(trimmed) || trimmed;
    if (DISTRICT_FK_FIELDS.has(field)) return maps.districts.get(trimmed) || trimmed;
    if (DIRECTION_FK_FIELDS.has(field)) return maps.directions.get(trimmed) || trimmed;
    if (WAREHOUSE_FK_FIELDS.has(field)) return maps.warehouses.get(trimmed) || trimmed;
    if (CONTACT_FK_FIELDS.has(field)) return maps.contacts.get(trimmed)?.name || trimmed;
  }

  if (field === 'price_per_liter' && typeof value === 'number') {
    return `${value} ₾`;
  }

  return translateAuditScalar(value);
}

const LEGACY_IDENTITY_FIELDS = new Set([
  'Document #',
  'doc_number',
  'Trade Name',
  'trade_name',
  'Plate Number',
  'plate_number',
  'Name',
  'name',
  'ID',
]);

function buildResolvedEntityLabel(row: ChangeHistory, maps: LiveLabelMaps): string {
  const entityType = row.entity_type || inferLegacyEntityAndAction(row.operation).entityType;
  const entityId = row.entity_id;

  if (entityType && entityId) {
    switch (entityType) {
      case 'order': {
        const o = maps.orders.get(entityId);
        if (o) {
          const vName = o.vendor_id ? maps.vendors.get(o.vendor_id) : '';
          return vName ? `${o.doc_number} · ${vName}` : o.doc_number;
        }
        const metaVendor = row.metadata?.vendor_id ? maps.vendors.get(row.metadata.vendor_id) : '';
        return metaVendor || (isValidAuditUuid(entityId) ? '-' : entityId);
      }
      case 'vendor':
        return maps.vendors.get(entityId) || (isValidAuditUuid(entityId) ? '-' : entityId);
      case 'vendor_contact': {
        const c = maps.contacts.get(entityId);
        if (c) {
          const vName = c.vendor_id ? maps.vendors.get(c.vendor_id) : '';
          return vName ? `${c.name} (${vName})` : c.name;
        }
        return isValidAuditUuid(entityId) ? '-' : entityId;
      }
      case 'vehicle':
        return maps.vehicles.get(entityId) || (isValidAuditUuid(entityId) ? '-' : entityId);
      case 'user':
        return maps.profiles.get(entityId) || (isValidAuditUuid(entityId) ? '-' : entityId);
      case 'communication': {
        const comm = maps.communications.get(entityId);
        const vendorId = comm?.vendor_id || row.metadata?.vendor_id;
        const vName = vendorId ? maps.vendors.get(vendorId) : '';
        return vName || '-';
      }
      case 'city':
        return maps.cities.get(entityId) || entityId;
      case 'district':
        return maps.districts.get(entityId) || entityId;
      case 'direction':
        return maps.directions.get(entityId) || entityId;
      case 'warehouse':
        return maps.warehouses.get(entityId) || entityId;
    }
  }

  // Communication fallback via metadata.vendor_id even if entity_id wasn't stored
  if (entityType === 'communication' && row.metadata?.vendor_id) {
    const vName = maps.vendors.get(row.metadata.vendor_id);
    if (vName) return vName;
  }

  // Bulk / summary entities
  if (row.metadata?.count) {
    const count = Number(row.metadata.count);
    if (entityType === 'order') return `${count} შეკვეთა`;
    if (entityType === 'vendor') return `${count} მომწოდებელი`;
    return `${count} ჩანაწერი`;
  }

  // Legacy pre-migration fallback: ONLY use old_value/new_value as object label if field_name is an identifying field
  // (never put Status like "შესრულებული" or a Price into the Object column)
  if (row.field_name && LEGACY_IDENTITY_FIELDS.has(row.field_name)) {
    if (row.new_value && !isValidAuditUuid(row.new_value)) return translateAuditScalar(row.new_value) || '-';
    if (row.old_value && !isValidAuditUuid(row.old_value)) return translateAuditScalar(row.old_value) || '-';
  }

  return '-';
}

function buildResolvedSummary(row: ChangeHistory, maps: LiveLabelMaps): string {
  const meta = row.metadata || {};
  const inferred = inferLegacyEntityAndAction(row.operation);
  const entityType = row.entity_type || inferred.entityType;
  const action = row.action || inferred.action;

  if (action === 'bulk_assign') {
    const count = meta.count || 0;
    const plate = meta.vehicle_id ? (maps.vehicles.get(meta.vehicle_id) || '') : '';
    const driver = meta.driver_id ? (maps.profiles.get(meta.driver_id) || '') : '';
    const companion = meta.companion_id ? (maps.profiles.get(meta.companion_id) || '') : '';
    const crewParts: string[] = [];
    if (plate) crewParts.push(plate);
    if (driver) crewParts.push(`მძღოლი: ${driver}`);
    if (companion) crewParts.push(`დამხმარე: ${companion}`);
    return `${count} შეკვეთა${crewParts.length > 0 ? ` → ${crewParts.join(', ')}` : ''}`;
  }

  if (action === 'bulk_unassign') {
    return `${meta.count || 0} შეკვეთაზე ეკიპაჟი მოიხსნა`;
  }

  if (action === 'bulk_delete') {
    const count = meta.count || 0;
    if (entityType === 'vendor') return `${count} მომწოდებლის წაშლა`;
    return `${count} შეკვეთის წაშლა`;
  }

  if (action === 'import') {
    const vCount = meta.count || 0;
    if (meta.mode === 'price_bank_fix') {
      return `ფასის და საბანკო ანგარიშის გასწორება (${vCount} მომწოდებელი)`;
    }
    const cCount = meta.contacts_count || 0;
    return cCount > 0
      ? `მომწოდებლების იმპორტი (${vCount} მომწოდებელი, ${cCount} კონტაქტი)`
      : `მომწოდებლების იმპორტი (${vCount} მომწოდებელი)`;
  }

  if (action === 'scheduled_create') {
    const count = meta.count || 0;
    const weekday = meta.weekday ? (AUDIT_ENUM_VALUES[meta.weekday] || meta.weekday) : '';
    return weekday ? `გეგმიური შეკვეთების დამატება (${count}, ${weekday})` : `გეგმიური შეკვეთების დამატება (${count})`;
  }

  if (action === 'shift_finish') {
    return 'დღის ცვლის დასრულება';
  }

  // Universal clean phrasing for create / delete / restore
  if (action === 'create' || action === 'delete' || action === 'restore') {
    const basePhrase = getUniversalActionSummary(entityType, action);
    if (entityType === 'communication') {
      const comm = row.entity_id ? maps.communications.get(row.entity_id) : undefined;
      const rawType = comm?.type || meta.type;
      const typeLabel = rawType ? translateAuditScalar(rawType) : '';
      const rawComment = action === 'create' ? (comm?.comment || '') : '';
      const snippet = rawComment ? String(truncateAuditText(rawComment, 70)) : '';
      if (typeLabel && snippet) return `${basePhrase} (${typeLabel}): ${snippet}`;
      if (typeLabel) return `${basePhrase} (${typeLabel})`;
      if (snippet) return `${basePhrase}: ${snippet}`;
    }
    return basePhrase || row.summary || '';
  }

  return row.summary || '';
}

const DIFF_DISPLAY_ACTIONS = new Set(['update', 'account_update']);

async function hydrateAuditLogs(rows: ChangeHistory[]): Promise<ChangeHistory[]> {
  if (!rows || rows.length === 0) return [];
  const maps = await resolveLiveLabelMaps(rows);

  return rows.map(row => {
    const embeddedActor = (row as any).actor;
    let resolvedActorName = 'სისტემა';
    if (embeddedActor?.name) {
      resolvedActorName = embeddedActor.name;
    } else if (row.actor_id && maps.profiles.has(row.actor_id)) {
      resolvedActorName = maps.profiles.get(row.actor_id)!;
    } else if (row.employee_name) {
      // Legacy pre-migration row fallback
      const empLower = row.employee_name.trim().toLowerCase();
      if (empLower === 'system' || empLower === 'import' || empLower === 'გეგმიური') {
        resolvedActorName = empLower === 'გეგმიური' ? 'სისტემა (გეგმიური)' : 'სისტემა';
      } else {
        resolvedActorName = row.employee_name;
      }
    }

    const inferred = inferLegacyEntityAndAction(row.operation);
    const resolvedEntityType = row.entity_type || inferred.entityType || null;
    const resolvedAction = row.action || inferred.action || null;

    // Only display field-by-field diffs for update & account_update actions.
    // Create / delete / restore / bulk actions use the clean universal summary instead.
    const resolvedChanges: ResolvedAuditFieldDiff[] = [];
    if (resolvedAction && DIFF_DISPLAY_ACTIONS.has(resolvedAction)) {
      if (row.changes && typeof row.changes === 'object') {
        for (const [field, diff] of Object.entries(row.changes)) {
          if (!diff) continue;
          const oldDisplay = formatFieldDisplayValue(field, diff.old, maps);
          const newDisplay = formatFieldDisplayValue(field, diff.new, maps);
          if (oldDisplay || newDisplay) {
            resolvedChanges.push({
              field,
              label: getFieldLabel(field),
              oldDisplay,
              newDisplay,
            });
          }
        }
      } else if (row.field_name && (row.old_value || row.new_value)) {
        // Legacy row single-field diff
        const oldClean = row.old_value && !isValidAuditUuid(row.old_value) ? translateAuditScalar(row.old_value) : '';
        const newClean = row.new_value && !isValidAuditUuid(row.new_value) ? translateAuditScalar(row.new_value) : '';
        if (oldClean || newClean) {
          resolvedChanges.push({
            field: row.field_name,
            label: getFieldLabel(row.field_name),
            oldDisplay: oldClean,
            newDisplay: newClean,
          });
        }
      }
    }

    const normalizedRow: ChangeHistory = {
      ...row,
      entity_type: resolvedEntityType,
      action: resolvedAction,
    };

    const resolvedSummary = buildResolvedSummary(normalizedRow, maps);

    return {
      ...normalizedRow,
      resolved_actor_name: resolvedActorName,
      resolved_entity_label: buildResolvedEntityLabel(normalizedRow, maps),
      resolved_changes: resolvedChanges,
      resolved_summary: resolvedSummary || (resolvedChanges.length === 0 ? getUniversalActionSummary(resolvedEntityType, resolvedAction) : ''),
    };
  });
}

// ============================================================================
// Paginated Queries
// ============================================================================

export async function getChangeHistory(limit: number = 50, offset: number = 0): Promise<ChangeHistory[]> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('change_history')
        .select('*')
        .order('date_time', { ascending: false })
        .range(offset, offset + limit - 1);
      if (!error && data) return hydrateAuditLogs(data as ChangeHistory[]);
    } catch (e) {
      console.warn('Supabase getChangeHistory failed', e);
    }
  }
  return hydrateAuditLogs(getLocal<ChangeHistory[]>(KEY_CHANGE_HISTORY, []).slice(offset, offset + limit));
}

export interface PaginatedHistoryResult {
  logs: ChangeHistory[];
  totalCount: number;
}

export interface HistoryQueryFilters {
  startDate?: string;
  endDate?: string;
  searchTerm?: string;
  actorId?: string;
  entityType?: string;
  action?: string;
}

export async function getChangeHistoryPaginated(
  limit: number = 12,
  offset: number = 0,
  filtersOrStartDate?: HistoryQueryFilters | string,
  endDateArg?: string,
  searchTermArg?: string,
  selectedUserArg?: string,
  selectedOperationArg?: string,
  selectedFieldArg?: string
): Promise<PaginatedHistoryResult> {
  const filters: HistoryQueryFilters =
    typeof filtersOrStartDate === 'object' && filtersOrStartDate !== null
      ? filtersOrStartDate
      : {
          startDate: typeof filtersOrStartDate === 'string' ? filtersOrStartDate : undefined,
          endDate: endDateArg,
          searchTerm: searchTermArg,
          actorId: selectedUserArg,
          action: selectedOperationArg,
          entityType: selectedFieldArg,
        };

  const cacheKey = `history_paginated_${limit}_${offset}_${JSON.stringify(filters)}`;
  const cached = appCache.get<PaginatedHistoryResult>(cacheKey);
  if (cached) return cached;

  if (isSupabaseConfigured && supabase) {
    try {
      // Build live search matching IDs across core tables (so searching by current renamed name works!)
      const safeTerm = sanitizePostgrestSearchTerm(filters.searchTerm);
      let matchedActorIds: string[] = [];
      let matchedEntityIds: string[] = [];

      if (safeTerm) {
        const pattern = `%${safeTerm}%`;
        const [pRes, vRes, oRes, vhRes] = await Promise.all([
          supabase.from('profiles').select('id').ilike('name', pattern).limit(30),
          supabase.from('vendors').select('id').or(`trade_name.ilike.${pattern},company_name.ilike.${pattern}`).limit(35),
          supabase.from('orders').select('id').ilike('doc_number', pattern).limit(35),
          supabase.from('vehicles').select('id, plate_number').or(`plate_number.ilike.${pattern},model.ilike.${pattern}`).limit(30),
        ]);
        matchedActorIds = (pRes.data || []).map((r: any) => r.id).filter(Boolean);
        matchedEntityIds = Array.from(
          new Set([
            ...matchedActorIds,
            ...(vRes.data || []).map((r: any) => r.id),
            ...(oRes.data || []).map((r: any) => r.id),
            ...(vhRes.data || []).map((r: any) => r.id),
            ...(vhRes.data || []).map((r: any) => r.plate_number),
          ].filter(Boolean))
        ).slice(0, 80);
      }

      const executeQuery = async (withActorJoin: boolean) => {
        const selectStr = withActorJoin
          ? '*, actor:profiles!change_history_actor_id_fkey(id, name)'
          : '*';

        let query = supabase
          .from('change_history')
          .select(selectStr, { count: 'exact' });

        if (filters.startDate) {
          query = query.gte('date_time', `${filters.startDate}T00:00:00+04:00`);
        }
        if (filters.endDate) {
          query = query.lte('date_time', `${filters.endDate}T23:59:59.999+04:00`);
        }

        if (filters.actorId) {
          if (filters.actorId === '__system__') {
            query = query.is('actor_id', null);
          } else if (isValidAuditUuid(filters.actorId)) {
            query = query.eq('actor_id', filters.actorId);
          } else {
            query = query.eq('employee_name', filters.actorId);
          }
        }

        if (filters.entityType) {
          query = query.eq('entity_type', filters.entityType);
        }

        if (filters.action) {
          query = query.eq('action', filters.action);
        }

        if (safeTerm) {
          const term = `%${safeTerm}%`;
          const orParts: string[] = [
            `summary.ilike.${term}`,
            `operation.ilike.${term}`,
            `old_value.ilike.${term}`,
            `new_value.ilike.${term}`,
            `employee_name.ilike.${term}`,
          ];
          if (matchedActorIds.length > 0) {
            orParts.push(`actor_id.in.(${matchedActorIds.join(',')})`);
          }
          if (matchedEntityIds.length > 0) {
            orParts.push(`entity_id.in.(${matchedEntityIds.join(',')})`);
          }
          query = query.or(orParts.join(','));
        }

        return query
          .order('date_time', { ascending: false })
          .range(offset, offset + limit - 1);
      };

      let { data, count, error } = await executeQuery(true);

      // Fallback without FK join if migration hasn't been executed yet in Supabase
      if (error && (error.code === 'PGRST200' || error.code === '42703' || error.code === 'PGRST204')) {
        let fallbackQuery = supabase
          .from('change_history')
          .select('*', { count: 'exact' });
        if (filters.startDate) fallbackQuery = fallbackQuery.gte('date_time', `${filters.startDate}T00:00:00+04:00`);
        if (filters.endDate) fallbackQuery = fallbackQuery.lte('date_time', `${filters.endDate}T23:59:59.999+04:00`);
        if (safeTerm) {
          const term = `%${safeTerm}%`;
          fallbackQuery = fallbackQuery.or(`employee_name.ilike.${term},operation.ilike.${term},field_name.ilike.${term},old_value.ilike.${term},new_value.ilike.${term}`);
        }
        const fbRes = await fallbackQuery.order('date_time', { ascending: false }).range(offset, offset + limit - 1);
        data = fbRes.data;
        count = fbRes.count;
        error = fbRes.error;
      }

      if (!error && data) {
        const hydrated = await hydrateAuditLogs(data as unknown as ChangeHistory[]);
        const result: PaginatedHistoryResult = {
          logs: hydrated,
          totalCount: count || 0,
        };
        appCache.set(cacheKey, result);
        return result;
      } else if (error) {
        console.error('Supabase getChangeHistoryPaginated error', error);
      }
    } catch (e) {
      console.warn('Supabase getChangeHistoryPaginated failed', e);
    }
  }

  // Local fallback
  const allLogs = await hydrateAuditLogs(getLocal<ChangeHistory[]>(KEY_CHANGE_HISTORY, []));
  const filtered = allLogs.filter(log => {
    if (filters.startDate) {
      const start = new Date(`${filters.startDate}T00:00:00+04:00`);
      if (new Date(log.date_time) < start) return false;
    }
    if (filters.endDate) {
      const end = new Date(`${filters.endDate}T23:59:59.999+04:00`);
      if (new Date(log.date_time) > end) return false;
    }
    if (filters.actorId) {
      if (filters.actorId === '__system__') {
        if (log.actor_id) return false;
      } else if (log.actor_id !== filters.actorId && log.employee_name !== filters.actorId) {
        return false;
      }
    }
    if (filters.entityType && log.entity_type !== filters.entityType) return false;
    if (filters.action && log.action !== filters.action) return false;

    if (filters.searchTerm?.trim()) {
      const term = filters.searchTerm.trim().toLowerCase();
      const haystack = [
        log.resolved_actor_name,
        log.resolved_entity_label,
        log.resolved_summary,
        log.operation,
        ...(log.resolved_changes || []).flatMap(c => [c.label, c.oldDisplay, c.newDisplay]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(term)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => new Date(b.date_time).getTime() - new Date(a.date_time).getTime());

  const result: PaginatedHistoryResult = {
    logs: filtered.slice(offset, offset + limit),
    totalCount: filtered.length,
  };
  appCache.set(cacheKey, result);
  return result;
}

// ============================================================================
// Revert Support (Kept for SettingsView / useAppDataMutations compatibility)
// ============================================================================

export async function revertChange(log: ChangeHistory, loggerName: string): Promise<boolean> {
  appCache.clear('history_');
  const op = (log.action || log.operation || '').toLowerCase();
  const entityType = log.entity_type || inferLegacyEntityAndAction(log.operation).entityType;

  try {
    if (entityType === 'user') {
      const { KEY_USERS, DEFAULT_USERS } = await import('./userService');
      const list = getLocal<User[]>(KEY_USERS, DEFAULT_USERS);
      if (op === 'create' || op.includes('added') || op.includes('created')) {
        const user = list.find(u => (log.entity_id ? u.id === log.entity_id : u.name === log.new_value) && !u.is_deleted);
        if (user) await deleteUser(user.id, user.name, loggerName);
      } else if (op === 'delete' || op.includes('deleted')) {
        const targetId = log.entity_id || list.find(u => u.name === log.old_value && u.is_deleted)?.id;
        if (targetId && isSupabaseConfigured && supabase) {
          await supabase.from('profiles').update({ is_deleted: false, is_blocked: false }).eq('id', targetId);
          logAuditEvent({ entityType: 'user', entityId: targetId, action: 'restore' });
        }
      }
    } else if (entityType === 'vendor') {
      const { KEY_VENDORS } = await import('./vendorService');
      const list = getLocal<Vendor[]>(KEY_VENDORS, []);
      if (op === 'create' || op.includes('added') || op.includes('created')) {
        const vendor = list.find(v => (log.entity_id ? v.id === log.entity_id : v.trade_name === log.new_value) && !v.is_deleted);
        if (vendor) await deleteVendor(vendor.id, vendor.trade_name, loggerName);
      } else if (op === 'delete' || op.includes('deleted')) {
        const targetId = log.entity_id || list.find(v => v.trade_name === log.old_value && v.is_deleted)?.id;
        if (targetId && isSupabaseConfigured && supabase) {
          await supabase.from('vendors').update({ is_deleted: false }).eq('id', targetId);
          logAuditEvent({ entityType: 'vendor', entityId: targetId, action: 'restore' });
        }
      }
    } else if (entityType === 'order') {
      const { KEY_ORDERS } = await import('./orderService');
      const list = getLocal<Order[]>(KEY_ORDERS, []);
      if (op === 'create' || op.includes('added') || op.includes('created')) {
        const order = list.find(o => (log.entity_id ? o.id === log.entity_id : o.doc_number === log.new_value) && !o.is_deleted);
        if (order) await deleteOrder(order.id, order.doc_number, loggerName);
      } else if (op === 'delete' || op.includes('deleted')) {
        const targetId = log.entity_id || list.find(o => o.doc_number === log.old_value && o.is_deleted)?.id;
        if (targetId && isSupabaseConfigured && supabase) {
          await supabase.from('orders').update({ is_deleted: false }).eq('id', targetId);
          logAuditEvent({ entityType: 'order', entityId: targetId, action: 'restore' });
        }
      }
    } else if (entityType === 'vehicle') {
      const { KEY_VEHICLES } = await import('./vehicleService');
      const list = getLocal<Vehicle[]>(KEY_VEHICLES, []);
      if (op === 'create' || op.includes('added') || op.includes('created')) {
        const vehicle = list.find(v => (log.entity_id ? v.id === log.entity_id || v.plate_number === log.entity_id : v.plate_number === log.new_value) && !v.is_deleted);
        if (vehicle) await deleteVehicle(vehicle.plate_number, loggerName);
      } else if (op === 'delete' || op.includes('deleted')) {
        const targetKey = log.entity_id || log.old_value;
        if (targetKey && isSupabaseConfigured && supabase) {
          if (isValidAuditUuid(targetKey)) {
            await supabase.from('vehicles').update({ is_deleted: false }).eq('id', targetKey);
          } else {
            await supabase.from('vehicles').update({ is_deleted: false }).eq('plate_number', targetKey);
          }
          logAuditEvent({ entityType: 'vehicle', entityId: targetKey, action: 'restore' });
        }
      }
    } else if (entityType === 'warehouse' && (op === 'create' || op.includes('added'))) {
      const { KEY_WAREHOUSES, DEFAULT_WAREHOUSES } = await import('./lookupService');
      const entry = getLocal<Warehouse[]>(KEY_WAREHOUSES, DEFAULT_WAREHOUSES).find(w => w.id === log.entity_id || w.name === log.new_value);
      if (entry) await deleteWarehouse(entry.id, entry.name, loggerName);
    } else if (entityType === 'city' && (op === 'create' || op.includes('added'))) {
      const { KEY_CITIES, DEFAULT_CITIES } = await import('./lookupService');
      const entry = getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES).find(c => c.id === log.entity_id || c.name === log.new_value);
      if (entry) await deleteCity(entry.id, entry.name, loggerName);
    } else if (entityType === 'district' && (op === 'create' || op.includes('added'))) {
      const { KEY_DISTRICTS, DEFAULT_DISTRICTS } = await import('./lookupService');
      const entry = getLocal<District[]>(KEY_DISTRICTS, DEFAULT_DISTRICTS).find(d => d.id === log.entity_id || d.name === log.new_value);
      if (entry) await deleteDistrict(entry.id, entry.name, loggerName);
    }

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.from('change_history').update({ is_reverted: true }).eq('id', log.id);
      } catch {
        // Ignore if column not yet present
      }
    }
  } catch (e) {
    console.error('Failed to revert change:', e);
    return false;
  }
  return true;
}

export interface UniqueFiltersResult {
  users: string[];
  operations: string[];
  fields: string[];
}

export async function getUniqueHistoryFilters(): Promise<UniqueFiltersResult> {
  return { users: [], operations: [], fields: [] };
}
