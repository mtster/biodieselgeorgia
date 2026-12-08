import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { Warehouse, City, District, Direction } from '../types';
import { logAuditEvent, diffAuditFields } from './historyService';
import { 
  KEY_WAREHOUSES, KEY_CITIES, KEY_DISTRICTS, KEY_DIRECTIONS,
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

export function normalizeCityCodePrefix(prefix?: string | null): string {
  if (!prefix) return '';
  const clean = prefix.trim().toLowerCase().replace(/\s+/g, '').replace(/-+$/, '');
  return clean ? `${clean}-` : '';
}

export function resolveCityCodePrefix(cityIdOrName?: string, citiesList?: City[]): string {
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
  return normalizeCityCodePrefix(matched?.code_prefix);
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

// 1. Warehouses
export async function getWarehouses(): Promise<Warehouse[]> {
  const cached = appCache.get<Warehouse[]>('warehouses_cache');
  if (cached && cached.length > 0) return cached;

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
    if (isSupabaseConfigured && supabase) {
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
    notifyDbChange('warehouses', 'CREATE', finalWh.id);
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
    notifyDbChange('warehouses', 'UPDATE', finalWh.id);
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

  const list = getLocal<Warehouse[]>(KEY_WAREHOUSES, DEFAULT_WAREHOUSES);
  setLocal(KEY_WAREHOUSES, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'warehouse',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('warehouses', 'DELETE', id);
  return true;
}

// 2. Cities
export async function getCities(): Promise<City[]> {
  const cached = appCache.get<City[]>('cities_cache');
  if (cached && cached.length > 0) return cached;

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
}

export async function saveCity(
  city: City,
  _loggerName: string,
  currentUserId?: string,
  options?: { skipAudit?: boolean }
): Promise<City> {
  const isNew = !city.id;
  const createdBy = cleanUserUuid(isNew ? (currentUserId || city.created_by) : (city.created_by || currentUserId));
  const normalizedPrefix = normalizeCityCodePrefix(city.code_prefix);
  const finalCity: City = {
    ...city,
    id: isNew ? 'city-' + Math.random().toString(36).substring(2, 9) : city.id,
    code_prefix: normalizedPrefix || null,
    created_by: createdBy || city.created_by
  };

  let prevRow: Record<string, any> | null = null;
  if (!isNew && !options?.skipAudit) {
    if (isSupabaseConfigured && supabase) {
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

  appCache.clear('cities');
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
    notifyDbChange('cities', 'CREATE', finalCity.id);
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
    notifyDbChange('cities', 'UPDATE', finalCity.id);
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

  appCache.clear('cities');
  const list = getLocal<City[]>(KEY_CITIES, DEFAULT_CITIES);
  setLocal(KEY_CITIES, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'city',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('cities', 'DELETE', id);
  return true;
}

// 3. Districts
export async function getDistricts(): Promise<District[]> {
  const cached = appCache.get<District[]>('districts_cache');
  if (cached && cached.length > 0) return cached;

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
    if (isSupabaseConfigured && supabase) {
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
    notifyDbChange('districts', 'CREATE', finalDist.id);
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
    notifyDbChange('districts', 'UPDATE', finalDist.id);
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

  const list = getLocal<District[]>(KEY_DISTRICTS, DEFAULT_DISTRICTS);
  setLocal(KEY_DISTRICTS, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'district',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('districts', 'DELETE', id);
  return true;
}

// 4. Directions
export async function getDirections(): Promise<Direction[]> {
  const cached = appCache.get<Direction[]>('directions_cache');
  if (cached && cached.length > 0) return cached;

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
}

export async function saveDirection(
  dir: Direction,
  _loggerName: string,
  currentUserId?: string,
  options?: { skipAudit?: boolean }
): Promise<Direction> {
  const isNew = !dir.id;
  const createdBy = cleanUserUuid(isNew ? (currentUserId || dir.created_by) : (dir.created_by || currentUserId));
  const finalDir = {
    ...dir,
    id: isNew ? 'dir-' + Math.random().toString(36).substring(2, 9) : dir.id,
    created_by: createdBy || dir.created_by
  };

  let prevRow: Record<string, any> | null = null;
  if (!isNew && !options?.skipAudit) {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase.from('directions').select('name').eq('id', finalDir.id).maybeSingle();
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
    notifyDbChange('directions', 'CREATE', finalDir.id);
  } else {
    setLocal(KEY_DIRECTIONS, list.map(item => item.id === finalDir.id ? finalDir : item));
    if (!options?.skipAudit) {
      const diffs = diffAuditFields(prevRow, finalDir, ['name']);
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
    notifyDbChange('directions', 'UPDATE', finalDir.id);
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

  const list = getLocal<Direction[]>(KEY_DIRECTIONS, DEFAULT_DIRECTIONS);
  setLocal(KEY_DIRECTIONS, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'direction',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('directions', 'DELETE', id);
  return true;
}
