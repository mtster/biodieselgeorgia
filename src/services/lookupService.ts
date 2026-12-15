import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { Warehouse, City, District, Direction } from '../types';
import { logAuditEvent, diffAuditFields } from './historyService';
import { 
  KEY_WAREHOUSES, KEY_CITIES, KEY_DISTRICTS, KEY_DIRECTIONS, KEY_VENDORS,
  getLocal, setLocal 
} from './localStorage';
import { notifyDbChange } from '../lib/realtime';
import { appCache } from '../utils/cache';

export { KEY_WAREHOUSES, KEY_CITIES, KEY_DISTRICTS, KEY_DIRECTIONS };

export const DEFAULT_WAREHOUSES: Warehouse[] = [];
export const DEFAULT_CITIES: City[] = [];
export const DEFAULT_DISTRICTS: District[] = [];
export const DEFAULT_DIRECTIONS: Direction[] = [];

const isRawId = (val: string) => {
  if (!val) return false;
  if (val.startsWith('city-') || val.startsWith('dist-') || val.startsWith('dir-')) return true;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
};

export function isUnprefixedDefaultCity(cityName?: string | null): boolean {
  if (!cityName) return false;
  const normalized = cityName.trim().toLowerCase();
  return normalized === 'თბილისი' || normalized === 'tbilisi';
}

export function cleanCityCodePrefix(prefix?: string | null): string {
  if (!prefix) return '';
  return prefix.trim().toLowerCase().replace(/[\s-]+/g, '');
}

export function normalizeCityCodePrefix(prefix?: string | null): string {
  const clean = cleanCityCodePrefix(prefix);
  return clean ? `${clean}-` : '';
}

export function resolveCityCodePrefix(cityIdOrName?: string, citiesList?: City[]): string {
  if (!cityIdOrName || !cityIdOrName.trim()) return '';
  const val = cityIdOrName.trim();
  const valLower = val.toLowerCase();
  if (isUnprefixedDefaultCity(val)) return '';
  let list = citiesList;
  if (!list || list.length === 0) {
    list = appCache.get<City[]>('cities_cache') || getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES);
  }
  const matched = list.find(
    c =>
      c &&
      !c.is_deleted &&
      (c.id === val ||
        String(c.id).toLowerCase() === valLower ||
        (c.name || '').trim().toLowerCase() === valLower)
  );
  if (isUnprefixedDefaultCity(matched?.name)) return '';
  return normalizeCityCodePrefix(matched?.code_prefix);
}

function extractPrefixFromCompanyCode(rawCode?: string | null): string | null {
  if (!rawCode) return null;
  const clean = String(rawCode).trim().toLowerCase();
  if (!clean || clean.startsWith('deleted-') || /^cc-[0-9a-f]{6,12}$/.test(clean)) {
    return null;
  }
  if (/^\d{1,12}$/.test(clean)) {
    return '';
  }
  const match = clean.match(/^([a-zა-ჰ]{1,8})-?(\d{1,12})$/);
  if (match) {
    return normalizeCityCodePrefix(match[1]);
  }
  return null;
}

function inferDominantPrefixFromCodes(codes: Array<string | null | undefined>): string | null {
  const counts = new Map<string, number>();
  for (const code of codes) {
    const extracted = extractPrefixFromCompanyCode(code);
    if (extracted === null) continue;
    counts.set(extracted, (counts.get(extracted) || 0) + 1);
  }
  if (counts.size === 0) return null;

  let bestPrefix = '';
  let bestCount = -1;
  for (const [pref, count] of counts.entries()) {
    if (count > bestCount || (count === bestCount && pref !== '' && bestPrefix === '')) {
      bestPrefix = pref;
      bestCount = count;
    }
  }
  return bestPrefix;
}

/**
 * Resolves the effective company_code prefix for a city:
 * 1. Uses the explicit `city.code_prefix` if configured on the City.
 * 2. Otherwise auto-detects the dominant prefix from existing active vendors assigned to that city
 *    (e.g. `b-1, b-2` -> `b-`) and caches the result in `appCache` (invalidated automatically when cities change).
 */
export async function resolveEffectiveCityCodePrefix(
  cityIdOrName?: string,
  citiesList?: City[],
  cachedVendors?: Array<{ city?: string; company_code?: string; is_deleted?: boolean }>
): Promise<string> {
  if (!cityIdOrName || !cityIdOrName.trim()) return '';

  const explicitPrefix = resolveCityCodePrefix(cityIdOrName, citiesList);
  if (explicitPrefix) return explicitPrefix;

  const val = cityIdOrName.trim();
  const valLower = val.toLowerCase();
  let list = citiesList;
  if (!list || list.length === 0) {
    list = appCache.get<City[]>('cities_cache') || getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES);
  }
  const matched = list.find(
    c =>
      c &&
      !c.is_deleted &&
      (c.id === val ||
        String(c.id).toLowerCase() === valLower ||
        (c.name || '').trim().toLowerCase() === valLower)
  );

  if (isUnprefixedDefaultCity(val) || isUnprefixedDefaultCity(matched?.name)) {
    return '';
  }

  const cacheKey = `cities_inferred_prefix_${(matched?.id || valLower).toLowerCase()}`;
  const cachedInferred = appCache.get<string>(cacheKey);
  if (cachedInferred !== null) {
    return cachedInferred;
  }

  const cityVariants = Array.from(
    new Set(
      [val, matched?.id, matched?.name]
        .filter((x): x is string => Boolean(x && x.trim()))
        .map(x => x.trim())
    )
  );
  const cityVariantsLower = new Set(cityVariants.map(x => x.toLowerCase()));

  // 1. Check Supabase with a lightweight indexed sample of active vendors in this city
  if (isSupabaseConfigured && supabase && cityVariants.length > 0) {
    try {
      const { data, error } = await supabase
        .from('vendors')
        .select('company_code')
        .eq('is_deleted', false)
        .in('city', cityVariants)
        .not('company_code', 'is', null)
        .limit(25);

      if (!error && data && data.length > 0) {
        const inferred = inferDominantPrefixFromCodes(data.map((r: any) => r.company_code));
        if (inferred !== null) {
          appCache.set(cacheKey, inferred);
          return inferred;
        }
      }
    } catch (e) {
      console.warn('Failed to infer city code prefix from Supabase:', e);
    }
  }

  // 2. Fallback to in-memory vendors if available
  if (cachedVendors && cachedVendors.length > 0) {
    const cityCodes = cachedVendors
      .filter(v => !v.is_deleted && v.city && cityVariantsLower.has(v.city.trim().toLowerCase()))
      .map(v => v.company_code);
    const inferred = inferDominantPrefixFromCodes(cityCodes);
    if (inferred !== null) {
      appCache.set(cacheKey, inferred);
      return inferred;
    }
  }

  appCache.set(cacheKey, '');
  return '';
}

export interface PrefixedCityVendorMatch {
  id: string;
  company_code: string;
  numberPart: string;
}

/**
 * Finds all active vendors belonging to `city` whose `company_code` matches `<oldPrefix>-<digits>`.
 */
export async function findCityVendorsWithPrefix(
  city: City,
  oldPrefixRaw: string,
  fallbackVendors?: Array<{ id?: string; city?: string; company_code?: string; is_deleted?: boolean }>
): Promise<PrefixedCityVendorMatch[]> {
  const cleanOld = cleanCityCodePrefix(oldPrefixRaw);
  if (!cleanOld || !city) return [];

  const normalizedOld = `${cleanOld}-`;
  const cityVariants = Array.from(
    new Set([city.id, city.name].filter((x): x is string => Boolean(x && x.trim())).map(x => x.trim()))
  );
  const cityVariantsLower = new Set(cityVariants.map(x => x.toLowerCase()));

  const extractMatch = (id?: string, rawCode?: string | null): PrefixedCityVendorMatch | null => {
    if (!id || !rawCode) return null;
    const codeLower = String(rawCode).trim().toLowerCase();
    if (!codeLower.startsWith(normalizedOld)) return null;
    const suffix = codeLower.slice(normalizedOld.length);
    if (!/^\d{1,12}$/.test(suffix)) return null;
    return {
      id,
      company_code: String(rawCode).trim(),
      numberPart: suffix
    };
  };

  if (isSupabaseConfigured && supabase && cityVariants.length > 0) {
    try {
      const escapedLike = normalizedOld.replace(/[\\%_]/g, '\\$&') + '%';
      const { data, error } = await supabase
        .from('vendors')
        .select('id, company_code')
        .eq('is_deleted', false)
        .in('city', cityVariants)
        .ilike('company_code', escapedLike);

      if (!error && data) {
        const matches: PrefixedCityVendorMatch[] = [];
        for (const row of data) {
          const m = extractMatch(row.id, row.company_code);
          if (m) matches.push(m);
        }
        return matches;
      }
    } catch (e) {
      console.warn('Supabase findCityVendorsWithPrefix query warning:', e);
    }
  }

  const sourceList =
    fallbackVendors && fallbackVendors.length > 0
      ? fallbackVendors
      : getLocal<any[]>(KEY_VENDORS, []);

  const matches: PrefixedCityVendorMatch[] = [];
  for (const v of sourceList) {
    if (!v || v.is_deleted) continue;
    const vCity = String(v.city || '').trim().toLowerCase();
    if (!cityVariantsLower.has(vCity)) continue;
    const m = extractMatch(v.id, v.company_code);
    if (m) matches.push(m);
  }
  return matches;
}

/**
 * Checks whether any active vendor already has a `company_code` matching `<targetPrefix>-<digits>`.
 * Optionally ignores vendors belonging to `excludeCity` (used when explicitly persisting a city's own inferred prefix).
 */
export async function hasActiveVendorsWithPrefix(
  targetPrefixRaw: string,
  options?: {
    excludeCity?: City | null;
    fallbackVendors?: Array<{ id?: string; city?: string; company_code?: string; is_deleted?: boolean }>;
  }
): Promise<boolean> {
  const cleanTarget = cleanCityCodePrefix(targetPrefixRaw);
  if (!cleanTarget) return false;

  const normalizedTarget = `${cleanTarget}-`;
  const excludeVariantsLower = new Set(
    options?.excludeCity
      ? [options.excludeCity.id, options.excludeCity.name]
          .filter((x): x is string => Boolean(x && x.trim()))
          .map(x => x.trim().toLowerCase())
      : []
  );

  const isMatchingConflict = (rawCode?: string | null, cityVal?: string | null): boolean => {
    if (!rawCode) return false;
    const codeLower = String(rawCode).trim().toLowerCase();
    if (!codeLower.startsWith(normalizedTarget)) return false;
    const suffix = codeLower.slice(normalizedTarget.length);
    if (!/^\d{1,12}$/.test(suffix)) return false;
    if (excludeVariantsLower.size > 0 && cityVal) {
      if (excludeVariantsLower.has(String(cityVal).trim().toLowerCase())) {
        return false;
      }
    }
    return true;
  };

  if (isSupabaseConfigured && supabase) {
    try {
      const escapedLike = normalizedTarget.replace(/[\\%_]/g, '\\$&') + '%';
      const { data, error } = await supabase
        .from('vendors')
        .select('company_code, city')
        .eq('is_deleted', false)
        .ilike('company_code', escapedLike)
        .limit(50);

      if (!error && data) {
        return data.some((row: any) => isMatchingConflict(row.company_code, row.city));
      }
    } catch (e) {
      console.warn('Supabase hasActiveVendorsWithPrefix query warning:', e);
    }
  }

  const sourceList =
    options?.fallbackVendors && options.fallbackVendors.length > 0
      ? options.fallbackVendors
      : getLocal<any[]>(KEY_VENDORS, []);

  return sourceList.some(v => v && !v.is_deleted && isMatchingConflict(v.company_code, v.city));
}

/**
 * Bulk-rewrites all active vendor codes in `city` from `<oldPrefix>-<num>` to `<newPrefix>-<num>` (or `<num>` if newPrefix is empty).
 * Uses the single-statement PostgreSQL RPC `replace_city_vendor_code_prefix` when available,
 * with a batched client-side fallback that also frees any colliding soft-deleted codes.
 */
export async function replaceCityVendorCodePrefix(
  city: City,
  oldPrefixRaw: string,
  newPrefixRaw: string,
  matchedVendors: PrefixedCityVendorMatch[]
): Promise<number> {
  const cleanOld = cleanCityCodePrefix(oldPrefixRaw);
  const cleanNew = cleanCityCodePrefix(newPrefixRaw);
  if (!cleanOld || cleanOld === cleanNew || matchedVendors.length === 0) {
    return 0;
  }

  const normalizedNew = normalizeCityCodePrefix(cleanNew);
  const updates = matchedVendors.map(v => ({
    id: v.id,
    oldCode: v.company_code,
    newCode: `${normalizedNew}${v.numberPart}`
  }));

  if (isSupabaseConfigured && supabase) {
    let handledByRpc = false;
    try {
      const { data: rpcCount, error: rpcError } = await supabase.rpc('replace_city_vendor_code_prefix', {
        p_city_id: city.id || '',
        p_city_name: city.name || '',
        p_old_prefix: cleanOld,
        p_new_prefix: cleanNew
      });

      if (!rpcError && typeof rpcCount === 'number') {
        handledByRpc = true;
      }
    } catch (_) {
      // Fallback to direct batched updates below if RPC isn't installed in Supabase yet
    }

    if (!handledByRpc) {
      try {
        // 1. Archive any colliding soft-deleted vendor codes first to respect the unique company_code constraint
        const targetNewCodes = updates.map(u => u.newCode);
        const CHUNK_SIZE = 200;
        for (let i = 0; i < targetNewCodes.length; i += CHUNK_SIZE) {
          const slice = targetNewCodes.slice(i, i + CHUNK_SIZE);
          const { data: collidingDeleted } = await supabase
            .from('vendors')
            .select('id, company_code')
            .eq('is_deleted', true)
            .in('company_code', slice);

          if (collidingDeleted && collidingDeleted.length > 0) {
            await Promise.all(
              collidingDeleted.map(row =>
                supabase!
                  .from('vendors')
                  .update({
                    company_code: `deleted-${Math.random().toString(36).substring(2, 8)}`
                  })
                  .eq('id', row.id)
                  .eq('is_deleted', true)
              )
            );
          }
        }

        // 2. Rewrite active vendors in parallel batches of 25
        const CONCURRENCY = 25;
        for (let i = 0; i < updates.length; i += CONCURRENCY) {
          const batch = updates.slice(i, i + CONCURRENCY);
          await Promise.all(
            batch.map(u =>
              supabase!
                .from('vendors')
                .update({ company_code: u.newCode })
                .eq('id', u.id)
                .eq('is_deleted', false)
            )
          );
        }
      } catch (e) {
        console.error('Supabase replaceCityVendorCodePrefix fallback error:', e);
      }
    }
  }

  // Update local storage and invalidate caches so UI tables reflect new codes immediately
  const updateMap = new Map<string, string>(updates.map(u => [u.id, u.newCode]));
  const localVendors = getLocal<any[]>(KEY_VENDORS, []);
  if (localVendors.length > 0) {
    const nextLocal = localVendors.map(v =>
      v && updateMap.has(v.id) ? { ...v, company_code: updateMap.get(v.id) } : v
    );
    setLocal(KEY_VENDORS, nextLocal);
  }

  appCache.clear('vendors');
  appCache.clear('cities');
  notifyDbChange('vendors', 'UPDATE', city.id);

  return updates.length;
}

export function resolveCityName(cityIdOrName?: string, citiesList?: City[]): string {
  if (!cityIdOrName || !cityIdOrName.trim()) return '';
  const val = cityIdOrName.trim();
  let list = citiesList;
  if (!list || list.length === 0) {
    list = appCache.get<City[]>('cities_cache') || getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES);
  }
  const matched = list.find(c => c && (c.id === val || String(c.id).toLowerCase() === val.toLowerCase()));
  if (matched && matched.name) return matched.name;
  return isRawId(val) ? '' : val;
}

export function resolveDistrictName(districtIdOrName?: string, districtsList?: District[]): string {
  if (!districtIdOrName || !districtIdOrName.trim()) return '';
  const val = districtIdOrName.trim();
  let list = districtsList;
  if (!list || list.length === 0) {
    list = appCache.get<District[]>('districts_cache') || getLocal<District[]>(KEY_DISTRICTS, DEFAULT_DISTRICTS);
  }
  const matched = list.find(d => d && (d.id === val || String(d.id).toLowerCase() === val.toLowerCase()));
  if (matched && matched.name) return matched.name;
  return isRawId(val) ? '' : val;
}

export function resolveCityId(cityIdOrName?: string | null, citiesList?: City[]): string {
  if (!cityIdOrName || !cityIdOrName.trim()) return '';
  const val = cityIdOrName.trim();
  const valLower = val.toLowerCase();
  let list = citiesList;
  if (!list || list.length === 0) {
    list = appCache.get<City[]>('cities_cache') || getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES);
  }
  const matched = list.find(
    c =>
      c &&
      !c.is_deleted &&
      (c.id === val ||
        String(c.id).toLowerCase() === valLower ||
        (c.name || '').trim().toLowerCase() === valLower)
  );
  return matched ? matched.id : val;
}

/**
 * Returns active directions filtered by city when a city is selected (supports either city ID or city name).
 * When no city is selected, returns all active directions.
 * Optionally preserves `includeDirectionId` so editing a legacy record with a mismatched/unbound direction does not blank its current value.
 */
export function filterDirectionsByCity(
  directions: Direction[],
  cityIdOrName?: string | null,
  citiesList?: City[],
  includeDirectionId?: string | null
): Direction[] {
  const active = directions.filter(d => d && !d.is_deleted);
  if (!cityIdOrName || !cityIdOrName.trim()) {
    return active;
  }
  const resolvedCityId = resolveCityId(cityIdOrName, citiesList);
  const resolvedLower = resolvedCityId.toLowerCase();
  const rawLower = cityIdOrName.trim().toLowerCase();

  return active.filter(d => {
    if (includeDirectionId && d.id === includeDirectionId) return true;
    if (!d.city_id) return false;
    const dirCity = String(d.city_id).trim();
    return (
      dirCity === resolvedCityId ||
      dirCity.toLowerCase() === resolvedLower ||
      dirCity.toLowerCase() === rawLower
    );
  });
}

const cleanUserUuid = (val: string | null | undefined): string | null => {
  if (!val) return null;
  if (val === 'import') return 'import';
  if (val === 'user-admin') return '00000000-0000-4000-a000-000000000000';
  if (val.startsWith('user-')) {
    const suffix = val.substring(5).padEnd(11, '0').slice(0, 11);
    return `00000000-0000-4000-b000-${suffix}`.toLowerCase();
  }
  return val;
};

// In-flight deduplication promises so concurrent callers never fire duplicate SELECTs
let inFlightWarehouses: Promise<Warehouse[]> | null = null;
let inFlightCities: Promise<City[]> | null = null;
let inFlightDistricts: Promise<District[]> | null = null;
let inFlightDirections: Promise<Direction[]> | null = null;

const sortLookupByName = <T extends { name: string }>(arr: T[]): T[] =>
  [...arr].sort((a, b) => (a.name || '').localeCompare(b.name || ''));

// 1. Warehouses
export async function getWarehouses(): Promise<Warehouse[]> {
  const cached = appCache.get<Warehouse[]>('warehouses_cache');
  if (cached && cached.length > 0) return cached;
  if (inFlightWarehouses) return inFlightWarehouses;

  inFlightWarehouses = (async () => {
    try {
      if (isSupabaseConfigured && supabase) {
        try {
          const { data, error } = await supabase.from('warehouses').select('*').order('name');
          if (!error && data) {
            const filtered = data.filter((w: any) => !w.is_deleted);
            appCache.set('warehouses_cache', filtered);
            const map = new Map<string, string>();
            filtered.forEach((w: any) => map.set(w.id, w.name));
            appCache.set('warehouses_map', map);
            return filtered;
          }
        } catch (e) {
          console.warn('Supabase getWarehouses failed', e);
        }
      }
      return getLocal<Warehouse[]>(KEY_WAREHOUSES, DEFAULT_WAREHOUSES).filter(w => !w.is_deleted);
    } finally {
      inFlightWarehouses = null;
    }
  })();

  return inFlightWarehouses;
}

export async function saveWarehouse(
  wh: Warehouse,
  _loggerName: string,
  currentUserId?: string,
  options?: { skipAudit?: boolean }
): Promise<Warehouse> {
  const isNew = !wh.id;
  const createdBy = cleanUserUuid(isNew ? (currentUserId || wh.created_by) : (wh.created_by || currentUserId));
  const finalWh = {
    ...wh,
    id: isNew ? 'wh-' + Math.random().toString(36).substring(2, 9) : wh.id,
    created_by: createdBy || wh.created_by
  };

  let prevRow: Record<string, any> | null = null;
  if (!isNew && !options?.skipAudit) {
    const cachedList = appCache.get<Warehouse[]>('warehouses_cache');
    const cachedMatch = cachedList?.find(item => item.id === finalWh.id);
    if (cachedMatch) {
      prevRow = cachedMatch;
    } else if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase.from('warehouses').select('name').eq('id', finalWh.id).maybeSingle();
        prevRow = data || null;
      } catch {
        prevRow = null;
      }
    } else {
      prevRow = getLocal<Warehouse[]>(KEY_WAREHOUSES, DEFAULT_WAREHOUSES).find(item => item.id === finalWh.id) || null;
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      if (isNew) {
        await supabase.from('warehouses').insert([finalWh]);
      } else {
        await supabase.from('warehouses').update(finalWh).eq('id', finalWh.id);
      }
    } catch (e) {
      console.error('Supabase saveWarehouse failed', e);
    }
  }

  const cachedWarehouses = appCache.get<Warehouse[]>('warehouses_cache');
  if (cachedWarehouses) {
    const nextCache = sortLookupByName(
      isNew
        ? [...cachedWarehouses.filter(item => item.id !== finalWh.id), finalWh]
        : cachedWarehouses.map(item => item.id === finalWh.id ? finalWh : item)
    );
    appCache.set('warehouses_cache', nextCache);
    const map = new Map<string, string>();
    nextCache.forEach(w => map.set(w.id, w.name));
    appCache.set('warehouses_map', map);
  }

  const list = getLocal<Warehouse[]>(KEY_WAREHOUSES, DEFAULT_WAREHOUSES);
  if (isNew) {
    setLocal(KEY_WAREHOUSES, [...list, finalWh]);
    if (!options?.skipAudit) {
      logAuditEvent({
        entityType: 'warehouse',
        entityId: finalWh.id,
        action: 'create',
        actorId: currentUserId,
      });
    }
    notifyDbChange('warehouses', 'CREATE', finalWh.id, { skipLocalListeners: true, skipCacheClear: true });
  } else {
    setLocal(KEY_WAREHOUSES, list.map(item => item.id === finalWh.id ? finalWh : item));
    if (!options?.skipAudit) {
      const diffs = diffAuditFields(prevRow, finalWh, ['name']);
      if (diffs) {
        logAuditEvent({
          entityType: 'warehouse',
          entityId: finalWh.id,
          action: 'update',
          actorId: currentUserId,
          changes: diffs,
        });
      }
    }
    notifyDbChange('warehouses', 'UPDATE', finalWh.id, { skipLocalListeners: true, skipCacheClear: true });
  }
  return finalWh;
}

export async function deleteWarehouse(id: string, _name: string, _loggerName: string, currentUserId?: string): Promise<boolean> {
  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('warehouses').update({ is_deleted: true }).eq('id', id);
    } catch (e) {
      console.error('Supabase deleteWarehouse failed', e);
    }
  }

  const cachedWarehouses = appCache.get<Warehouse[]>('warehouses_cache');
  if (cachedWarehouses) {
    const nextCache = cachedWarehouses.filter(item => item.id !== id);
    appCache.set('warehouses_cache', nextCache);
    const map = new Map<string, string>();
    nextCache.forEach(w => map.set(w.id, w.name));
    appCache.set('warehouses_map', map);
  }

  const list = getLocal<Warehouse[]>(KEY_WAREHOUSES, DEFAULT_WAREHOUSES);
  setLocal(KEY_WAREHOUSES, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'warehouse',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('warehouses', 'DELETE', id, { skipLocalListeners: true, skipCacheClear: true });
  return true;
}

// 2. Cities
export async function getCities(): Promise<City[]> {
  const cached = appCache.get<City[]>('cities_cache');
  if (cached && cached.length > 0) return cached;
  if (inFlightCities) return inFlightCities;

  inFlightCities = (async () => {
    try {
      if (isSupabaseConfigured && supabase) {
        try {
          const { data, error } = await supabase.from('cities').select('*').order('name');
          if (!error && data) {
            const filtered = data.filter((c: any) => !c.is_deleted);
            appCache.set('cities_cache', filtered);
            return filtered;
          }
        } catch (e) {
          console.warn('Supabase getCities failed', e);
        }
      }
      return getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES).filter(item => !item.is_deleted);
    } finally {
      inFlightCities = null;
    }
  })();

  return inFlightCities;
}

export async function saveCity(
  city: City,
  _loggerName: string,
  currentUserId?: string,
  options?: { skipAudit?: boolean }
): Promise<City> {
  const isNew = !city.id;
  const createdBy = cleanUserUuid(isNew ? (currentUserId || city.created_by) : (city.created_by || currentUserId));
  const cleanPrefix = isUnprefixedDefaultCity(city.name) ? '' : cleanCityCodePrefix(city.code_prefix);
  const finalCity: City = {
    ...city,
    id: isNew ? 'city-' + Math.random().toString(36).substring(2, 9) : city.id,
    code_prefix: cleanPrefix || null,
    created_by: createdBy || city.created_by
  };

  let prevRow: Record<string, any> | null = null;
  if (!isNew && !options?.skipAudit) {
    const cachedList = appCache.get<City[]>('cities_cache');
    const cachedMatch = cachedList?.find(item => item.id === finalCity.id);
    if (cachedMatch) {
      prevRow = cachedMatch;
    } else if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase.from('cities').select('name, code_prefix').eq('id', finalCity.id).maybeSingle();
        prevRow = data || null;
      } catch {
        prevRow = null;
      }
    } else {
      prevRow = getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES).find(item => item.id === finalCity.id) || null;
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      if (isNew) {
        const { error } = await supabase.from('cities').insert([finalCity]);
        if (error) console.error('Supabase saveCity insert failed', error);
      } else {
        const { error } = await supabase.from('cities').update(finalCity).eq('id', finalCity.id);
        if (error) console.error('Supabase saveCity update failed', error);
      }
    } catch (e) {
      console.error('Supabase saveCity failed', e);
    }
  }

  appCache.clear('cities_inferred_prefix_');
  const cachedCities = appCache.get<City[]>('cities_cache');
  if (cachedCities) {
    const nextCache = sortLookupByName(
      isNew
        ? [...cachedCities.filter(item => item.id !== finalCity.id), finalCity]
        : cachedCities.map(item => item.id === finalCity.id ? finalCity : item)
    );
    appCache.set('cities_cache', nextCache);
  }

  const list = getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES);
  if (isNew) {
    setLocal(KEY_CITIES, [...list, finalCity]);
    if (!options?.skipAudit) {
      logAuditEvent({
        entityType: 'city',
        entityId: finalCity.id,
        action: 'create',
        actorId: currentUserId,
      });
    }
    notifyDbChange('cities', 'CREATE', finalCity.id, { skipLocalListeners: true, skipCacheClear: true });
  } else {
    setLocal(KEY_CITIES, list.map(item => item.id === finalCity.id ? finalCity : item));
    if (!options?.skipAudit) {
      const diffs = diffAuditFields(prevRow, finalCity, ['name', 'code_prefix']);
      if (diffs) {
        logAuditEvent({
          entityType: 'city',
          entityId: finalCity.id,
          action: 'update',
          actorId: currentUserId,
          changes: diffs,
        });
      }
    }
    notifyDbChange('cities', 'UPDATE', finalCity.id, { skipLocalListeners: true, skipCacheClear: true });
  }
  return finalCity;
}

export async function deleteCity(id: string, _name: string, _loggerName: string, currentUserId?: string): Promise<boolean> {
  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('cities').update({ is_deleted: true }).eq('id', id);
    } catch (e) {
      console.error('Supabase deleteCity failed', e);
    }
  }

  appCache.clear('cities_inferred_prefix_');
  const cachedCities = appCache.get<City[]>('cities_cache');
  if (cachedCities) {
    appCache.set('cities_cache', cachedCities.filter(item => item.id !== id));
  }

  const list = getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES);
  setLocal(KEY_CITIES, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'city',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('cities', 'DELETE', id, { skipLocalListeners: true, skipCacheClear: true });
  return true;
}

// 3. Districts
export async function getDistricts(): Promise<District[]> {
  const cached = appCache.get<District[]>('districts_cache');
  if (cached && cached.length > 0) return cached;
  if (inFlightDistricts) return inFlightDistricts;

  inFlightDistricts = (async () => {
    try {
      if (isSupabaseConfigured && supabase) {
        try {
          const { data, error } = await supabase.from('districts').select('*').order('name');
          if (!error && data) {
            appCache.set('districts_cache', data);
            return data;
          }
        } catch (e) {
          console.warn('Supabase getDistricts failed', e);
        }
      }
      return getLocal<District[]>(KEY_DISTRICTS, DEFAULT_DISTRICTS);
    } finally {
      inFlightDistricts = null;
    }
  })();

  return inFlightDistricts;
}

export async function saveDistrict(
  dist: District,
  _loggerName: string,
  currentUserId?: string,
  options?: { skipAudit?: boolean }
): Promise<District> {
  const isNew = !dist.id;
  const createdBy = cleanUserUuid(isNew ? (currentUserId || dist.created_by) : (dist.created_by || currentUserId));
  const finalDist = {
    ...dist,
    id: isNew ? 'dist-' + Math.random().toString(36).substring(2, 9) : dist.id,
    created_by: createdBy || dist.created_by
  };

  let prevRow: Record<string, any> | null = null;
  if (!isNew && !options?.skipAudit) {
    const cachedList = appCache.get<District[]>('districts_cache');
    const cachedMatch = cachedList?.find(item => item.id === finalDist.id);
    if (cachedMatch) {
      prevRow = cachedMatch;
    } else if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase.from('districts').select('name, city_id').eq('id', finalDist.id).maybeSingle();
        prevRow = data || null;
      } catch {
        prevRow = null;
      }
    } else {
      prevRow = getLocal<District[]>(KEY_DISTRICTS, DEFAULT_DISTRICTS).find(item => item.id === finalDist.id) || null;
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      if (isNew) {
        await supabase.from('districts').insert([finalDist]);
      } else {
        await supabase.from('districts').update(finalDist).eq('id', finalDist.id);
      }
    } catch (e) {
      console.error('Supabase saveDistrict failed', e);
    }
  }

  const cachedDistricts = appCache.get<District[]>('districts_cache');
  if (cachedDistricts) {
    const nextCache = sortLookupByName(
      isNew
        ? [...cachedDistricts.filter(item => item.id !== finalDist.id), finalDist]
        : cachedDistricts.map(item => item.id === finalDist.id ? finalDist : item)
    );
    appCache.set('districts_cache', nextCache);
  }

  const list = getLocal<District[]>(KEY_DISTRICTS, DEFAULT_DISTRICTS);
  if (isNew) {
    setLocal(KEY_DISTRICTS, [...list, finalDist]);
    if (!options?.skipAudit) {
      logAuditEvent({
        entityType: 'district',
        entityId: finalDist.id,
        action: 'create',
        actorId: currentUserId,
      });
    }
    notifyDbChange('districts', 'CREATE', finalDist.id, { skipLocalListeners: true, skipCacheClear: true });
  } else {
    setLocal(KEY_DISTRICTS, list.map(item => item.id === finalDist.id ? finalDist : item));
    if (!options?.skipAudit) {
      const diffs = diffAuditFields(prevRow, finalDist, ['name', 'city_id']);
      if (diffs) {
        logAuditEvent({
          entityType: 'district',
          entityId: finalDist.id,
          action: 'update',
          actorId: currentUserId,
          changes: diffs,
        });
      }
    }
    notifyDbChange('districts', 'UPDATE', finalDist.id, { skipLocalListeners: true, skipCacheClear: true });
  }
  return finalDist;
}

export async function deleteDistrict(id: string, _name: string, _loggerName: string, currentUserId?: string): Promise<boolean> {
  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('districts').update({ is_deleted: true }).eq('id', id);
    } catch (e) {
      console.error('Supabase deleteDistrict failed', e);
    }
  }

  const cachedDistricts = appCache.get<District[]>('districts_cache');
  if (cachedDistricts) {
    appCache.set(
      'districts_cache',
      cachedDistricts.map(item => item.id === id ? { ...item, is_deleted: true } : item)
    );
  }

  const list = getLocal<District[]>(KEY_DISTRICTS, DEFAULT_DISTRICTS);
  setLocal(KEY_DISTRICTS, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'district',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('districts', 'DELETE', id, { skipLocalListeners: true, skipCacheClear: true });
  return true;
}

// 4. Directions
export async function getDirections(): Promise<Direction[]> {
  const cached = appCache.get<Direction[]>('directions_cache');
  if (cached && cached.length > 0) return cached;
  if (inFlightDirections) return inFlightDirections;

  inFlightDirections = (async () => {
    try {
      if (isSupabaseConfigured && supabase) {
        try {
          const { data, error } = await supabase.from('directions').select('*').order('name');
          if (!error && data) {
            const filtered = data.filter((d: any) => !d.is_deleted);
            appCache.set('directions_cache', filtered);
            return filtered;
          }
        } catch (e) {
          console.warn('Supabase getDirections failed', e);
        }
      }
      return getLocal<Direction[]>(KEY_DIRECTIONS, DEFAULT_DIRECTIONS).filter(item => !item.is_deleted);
    } finally {
      inFlightDirections = null;
    }
  })();

  return inFlightDirections;
}

export async function saveDirection(
  dir: Direction,
  _loggerName: string,
  currentUserId?: string,
  options?: { skipAudit?: boolean }
): Promise<Direction> {
  const isNew = !dir.id;
  const createdBy = cleanUserUuid(isNew ? (currentUserId || dir.created_by) : (dir.created_by || currentUserId));
  const finalDir: Direction = {
    ...dir,
    id: isNew ? 'dir-' + Math.random().toString(36).substring(2, 9) : dir.id,
    city_id: dir.city_id ? String(dir.city_id).trim() : null,
    created_by: createdBy || dir.created_by
  };

  let prevRow: Record<string, any> | null = null;
  if (!isNew && !options?.skipAudit) {
    const cachedList = appCache.get<Direction[]>('directions_cache');
    const cachedMatch = cachedList?.find(item => item.id === finalDir.id);
    if (cachedMatch) {
      prevRow = cachedMatch;
    } else if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase.from('directions').select('name, city_id').eq('id', finalDir.id).maybeSingle();
        prevRow = data || null;
      } catch {
        prevRow = null;
      }
    } else {
      prevRow = getLocal<Direction[]>(KEY_DIRECTIONS, DEFAULT_DIRECTIONS).find(item => item.id === finalDir.id) || null;
    }
  }

  if (isSupabaseConfigured && supabase) {
    try {
      if (isNew) {
        await supabase.from('directions').insert([finalDir]);
      } else {
        await supabase.from('directions').update(finalDir).eq('id', finalDir.id);
      }
    } catch (e) {
      console.error('Supabase saveDirection failed', e);
    }
  }

  const cachedDirections = appCache.get<Direction[]>('directions_cache');
  if (cachedDirections) {
    const nextCache = sortLookupByName(
      isNew
        ? [...cachedDirections.filter(item => item.id !== finalDir.id), finalDir]
        : cachedDirections.map(item => item.id === finalDir.id ? finalDir : item)
    );
    appCache.set('directions_cache', nextCache);
  }

  const list = getLocal<Direction[]>(KEY_DIRECTIONS, DEFAULT_DIRECTIONS);
  if (isNew) {
    setLocal(KEY_DIRECTIONS, [...list, finalDir]);
    if (!options?.skipAudit) {
      logAuditEvent({
        entityType: 'direction',
        entityId: finalDir.id,
        action: 'create',
        actorId: currentUserId,
      });
    }
    notifyDbChange('directions', 'CREATE', finalDir.id, { skipLocalListeners: true, skipCacheClear: true });
  } else {
    setLocal(KEY_DIRECTIONS, list.map(item => item.id === finalDir.id ? finalDir : item));
    if (!options?.skipAudit) {
      const diffs = diffAuditFields(prevRow, finalDir, ['name', 'city_id']);
      if (diffs) {
        logAuditEvent({
          entityType: 'direction',
          entityId: finalDir.id,
          action: 'update',
          actorId: currentUserId,
          changes: diffs,
        });
      }
    }
    notifyDbChange('directions', 'UPDATE', finalDir.id, { skipLocalListeners: true, skipCacheClear: true });
  }
  return finalDir;
}

export async function deleteDirection(id: string, _name: string, _loggerName: string, currentUserId?: string): Promise<boolean> {
  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('directions').update({ is_deleted: true }).eq('id', id);
    } catch (e) {
      console.error('Supabase deleteDirection failed', e);
    }
  }

  const cachedDirections = appCache.get<Direction[]>('directions_cache');
  if (cachedDirections) {
    appCache.set('directions_cache', cachedDirections.filter(item => item.id !== id));
  }

  const list = getLocal<Direction[]>(KEY_DIRECTIONS, DEFAULT_DIRECTIONS);
  setLocal(KEY_DIRECTIONS, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'direction',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('directions', 'DELETE', id, { skipLocalListeners: true, skipCacheClear: true });
  return true;
}
