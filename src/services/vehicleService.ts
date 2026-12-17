import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { Vehicle, AuditFieldDiff } from '../types';
import { logAuditEvent, diffAuditFields } from './historyService';
import { KEY_TRUCKS as KEY_VEHICLES, getLocal, setLocal } from './localStorage';
import { notifyDbChange } from '../lib/realtime';
import { appCache } from '../utils/cache';
import { resolveCityId } from './lookupService';

export { KEY_VEHICLES };

const VEHICLE_AUDIT_FIELDS = [
  'plate_number',
  'model',
  'driver_id',
  'companion_id',
  'warehouse_id',
  'city',
  'direction_id',
];

export const DEFAULT_VEHICLES: Vehicle[] = [];

let inFlightVehicles: Promise<Vehicle[]> | null = null;

export function decodeVehicle(vehicle: any): Vehicle {
  if (!vehicle) return vehicle;
  let city = vehicle.city || '';
  let warehouse_id = vehicle.warehouse_id || '';

  if (city.includes('::wh_')) {
    const parts = city.split('::wh_');
    city = parts[0];
    warehouse_id = parts[1];
  }

  return {
    ...vehicle,
    city: city || undefined,
    warehouse_id: warehouse_id || undefined,
    last_shift_finished_at: vehicle.last_shift_finished_at ?? null
  };
}

export async function getVehicles(): Promise<Vehicle[]> {
  const cached = appCache.get<Vehicle[]>('vehicles_cache');
  if (cached && cached.length > 0) return cached;
  if (inFlightVehicles) return inFlightVehicles;

  inFlightVehicles = (async () => {
    try {
      let result: Vehicle[] = [];
      if (isSupabaseConfigured && supabase) {
        try {
          const { data, error } = await supabase.from('vehicles').select('*').eq('is_deleted', false).order('plate_number');
          if (!error && data) {
            result = data.map(v => decodeVehicle(v));
          } else {
            const { data: fallbackData, error: fallbackError } = await supabase.from('trucks').select('*').eq('is_deleted', false).order('plate_number');
            if (!fallbackError && fallbackData) result = fallbackData.map(v => decodeVehicle(v));
          }
        } catch (e) {
          console.warn('Supabase getVehicles failed, trying trucks table...', e);
          try {
            const { data, error } = await supabase.from('trucks').select('*').eq('is_deleted', false).order('plate_number');
            if (!error && data) result = data.map(v => decodeVehicle(v));
          } catch (err) {
            console.error('Unified getVehicles fallback failed', err);
          }
        }
      }

      if (result.length === 0) {
        result = getLocal<Vehicle[]>(KEY_VEHICLES, DEFAULT_VEHICLES).filter(item => !item.is_deleted).map(v => decodeVehicle(v));
      }

      if (result.length > 0) {
        appCache.set('vehicles_cache', result);
        const map = new Map<string, string>();
        result.forEach(v => {
          if (v?.id) map.set(v.id, v.plate_number);
        });
        appCache.set('vehicles_map', map);
      }

      return result;
    } finally {
      inFlightVehicles = null;
    }
  })();

  return inFlightVehicles;
}

export async function findDeletedVehicle(plate: string): Promise<Vehicle | null> {
  const cleanPlate = (plate || '').trim().toUpperCase();
  if (!cleanPlate) return null;

  // 1. Fast check in local cache (0ms)
  const list = getLocal<Vehicle[]>(KEY_VEHICLES, DEFAULT_VEHICLES);
  const localFound = list.find(t => (t.plate_number || '').trim().toUpperCase() === cleanPlate && t.is_deleted);
  if (localFound) {
    return decodeVehicle(localFound);
  }

  // 2. High-performance exact match query on vehicles table
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('vehicles')
        .select('*')
        .eq('plate_number', cleanPlate)
        .eq('is_deleted', true)
        .maybeSingle();

      if (!error && data) {
        return decodeVehicle(data);
      }
    } catch (e) {
      console.warn('Supabase findDeletedVehicle query:', e);
    }
  }

  return null;
}

export async function saveVehicle(
  vehicle: Vehicle & { password?: string; original_plate_number?: string },
  _loggerName: string,
  currentUserId?: string,
  options?: { skipAudit?: boolean }
): Promise<Vehicle> {
  const list = getLocal<Vehicle[]>(KEY_VEHICLES, DEFAULT_VEHICLES);
  const isValidUuid = (val: string | null | undefined): boolean => {
    if (!val) return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
  };

  const existsIndex = list.findIndex(t => 
    (isValidUuid(vehicle.id) && t.id === vehicle.id) ||
    (vehicle.original_plate_number && t.plate_number === vehicle.original_plate_number) ||
    t.plate_number === vehicle.plate_number
  );

  let authUserId = vehicle.auth_user_id;

  const cleanCurrentPlate = (vehicle.plate_number || '').trim().toUpperCase();
  const cleanOriginalPlate = (vehicle.original_plate_number || '').trim().toUpperCase();
  const plateChanged = Boolean(cleanOriginalPlate && cleanOriginalPlate !== cleanCurrentPlate);
  const hasPassword = Boolean(vehicle.password && vehicle.password.trim());

  // Require explicit password input by user when creating a new vehicle (NO default fallback)
  const isNewVehicle = !isValidUuid(vehicle.id) && !cleanOriginalPlate && existsIndex < 0;
  if (isNewVehicle && (!hasPassword || vehicle.password!.trim().length < 6)) {
    throw new Error('პაროლის შეყვანა (მინ. 6 სიმბოლო) სავალდებულოა ახალი ავტომობილის შესაქმნელად.');
  }

  let previousDbVehicle: Record<string, any> | null = null;
  let resolvedVehicleId: string | null = isValidUuid(vehicle.id) ? vehicle.id : null;
  const cachedVehiclesList = appCache.get<Vehicle[]>('vehicles_cache');
  const cachedVehicleMatch = cachedVehiclesList?.find(
    v =>
      (isValidUuid(vehicle.id) && v.id === vehicle.id) ||
      (cleanOriginalPlate && v.plate_number.toUpperCase() === cleanOriginalPlate) ||
      v.plate_number.toUpperCase() === cleanCurrentPlate
  );

  if (cachedVehicleMatch) {
    previousDbVehicle = cachedVehicleMatch;
    if (!resolvedVehicleId && isValidUuid(cachedVehicleMatch.id)) {
      resolvedVehicleId = cachedVehicleMatch.id;
    }
    if (!isValidUuid(authUserId) && isValidUuid(cachedVehicleMatch.auth_user_id)) {
      authUserId = cachedVehicleMatch.auth_user_id;
      vehicle.auth_user_id = cachedVehicleMatch.auth_user_id;
    }
  } else if (isSupabaseConfigured && supabase && !options?.skipAudit && !isNewVehicle) {
    try {
      if (isValidUuid(vehicle.id)) {
        const { data: prevRow } = await supabase
          .from('vehicles')
          .select('id, plate_number, model, driver_id, companion_id, warehouse_id, city, direction_id, is_deleted, auth_user_id')
          .eq('id', vehicle.id)
          .maybeSingle();
        if (prevRow) {
          previousDbVehicle = decodeVehicle(prevRow);
          resolvedVehicleId = prevRow.id;
          if (!isValidUuid(authUserId) && isValidUuid(prevRow.auth_user_id)) {
            authUserId = prevRow.auth_user_id;
            vehicle.auth_user_id = prevRow.auth_user_id;
          }
        }
      } else {
        const lookupPlate = cleanOriginalPlate || cleanCurrentPlate;
        if (lookupPlate) {
          const { data: prevRow } = await supabase
            .from('vehicles')
            .select('id, plate_number, model, driver_id, companion_id, warehouse_id, city, direction_id, is_deleted, auth_user_id')
            .eq('plate_number', lookupPlate)
            .maybeSingle();
          if (prevRow) {
            previousDbVehicle = decodeVehicle(prevRow);
            resolvedVehicleId = prevRow.id;
            if (!isValidUuid(authUserId) && isValidUuid(prevRow.auth_user_id)) {
              authUserId = prevRow.auth_user_id;
              vehicle.auth_user_id = prevRow.auth_user_id;
            }
          }
        }
      }
    } catch {
      previousDbVehicle = null;
    }
  }

  if (isSupabaseConfigured && supabase) {
    const needsAuthSync = isNewVehicle || hasPassword || plateChanged;

    // Only look up auth_user_id in DB when auth sync is actually required and it wasn't already resolved
    if (needsAuthSync && !isValidUuid(authUserId) && !isNewVehicle) {
      try {
        const queryPlates = [cleanCurrentPlate];
        if (cleanOriginalPlate) queryPlates.push(cleanOriginalPlate);
        const { data: vRows } = await supabase.from('vehicles').select('auth_user_id').in('plate_number', queryPlates);
        const found = vRows?.find(r => r.auth_user_id && isValidUuid(r.auth_user_id))?.auth_user_id;
        if (found) {
          authUserId = found;
          vehicle.auth_user_id = found;
        }
      } catch (_) {}
    }

    if (needsAuthSync) {
      try {
        const sessionRes = await supabase.auth.getSession();
        let token = sessionRes.data.session?.access_token;
        if (!token || (sessionRes.data.session?.expires_at && sessionRes.data.session.expires_at * 1000 < Date.now() + 60000)) {
          const { data: refData } = await supabase.auth.refreshSession().catch(() => ({ data: { session: null } }));
          if (refData.session?.access_token) {
            token = refData.session.access_token;
          }
        }

        const payload = {
          plate_number: cleanCurrentPlate,
          password: vehicle.password?.trim() || undefined,
          auth_user_id: isValidUuid(authUserId) ? authUserId : undefined,
          original_plate_number: cleanOriginalPlate || undefined,
          vehicle_id: isValidUuid(vehicle.id) ? vehicle.id : undefined,
          action: 'vehicle_create_or_update'
        };

        const tryEndpoints = [
          '/api/create-vehicle-account',
          '/create-vehicle-account'
        ];

        let synced = false;
        let syncErrorDetail = '';
        let edgeRespondedWithHttpStatus = false;

        // 1. Primary: Official Supabase Edge Function 'vehicle-user' via Supabase SDK
        try {
          const { data: edgeData, error: edgeErr } = await supabase.functions.invoke('vehicle-user', {
            body: payload,
            headers: token ? { 'Authorization': `Bearer ${token}` } : {}
          });

          if (!edgeErr && edgeData?.auth_user_id) {
            authUserId = edgeData.auth_user_id;
            vehicle.auth_user_id = edgeData.auth_user_id;
            synced = true;
          } else if (edgeErr) {
            console.warn('supabase.functions.invoke("vehicle-user") warning:', edgeErr);
            const status = edgeErr.context?.status;
            if (status && status !== 404) {
              edgeRespondedWithHttpStatus = true;
              syncErrorDetail = edgeErr.message || `Edge HTTP ${status}`;
            }
          }
        } catch (edgeCallErr: any) {
          console.warn('Edge function invoke error:', edgeCallErr);
        }

        // 2. Direct fallback to Supabase Edge Function URL (only if SDK invoke failed at transport level)
        if (!synced && !edgeRespondedWithHttpStatus && token) {
          try {
            const baseUrl = String((import.meta as any).env?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
            const supabaseAnonKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY || '';
            if (baseUrl) {
              const functionUrl = `${baseUrl}/functions/v1/vehicle-user`;
              const edgeRes = await fetch(functionUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'apikey': supabaseAnonKey,
                  'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(payload)
              });
              const edgeContentType = edgeRes.headers.get('content-type') || '';
              if (edgeRes.ok && edgeContentType.includes('application/json')) {
                const resData = await edgeRes.json();
                if (resData.auth_user_id) {
                  authUserId = resData.auth_user_id;
                  vehicle.auth_user_id = resData.auth_user_id;
                  synced = true;
                }
              } else if (edgeRes.status !== 404) {
                const errBody = await edgeRes.json().catch(() => ({}));
                syncErrorDetail = errBody?.error || `Edge HTTP ${edgeRes.status}`;
              }
            }
          } catch (edgeErr) {
            console.warn('Direct edge fetch warning:', edgeErr);
          }
        }

        // 3. Fallback to Express backend routes (in AI Studio preview / local Node server)
        if (!synced) {
          for (const ep of tryEndpoints) {
            try {
              const res = await fetch(ep, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                },
                body: JSON.stringify(payload)
              });

              const contentType = res.headers.get('content-type') || '';
              if (res.ok && contentType.includes('application/json')) {
                const resData = await res.json();
                if (resData.auth_user_id) {
                  authUserId = resData.auth_user_id;
                  vehicle.auth_user_id = resData.auth_user_id;
                  synced = true;
                  break;
                }
              } else if (res.status !== 404) {
                const errData = await res.json().catch(() => ({}));
                syncErrorDetail = errData?.error || `HTTP ${res.status}`;
                console.warn(`Vehicle auth endpoint ${ep} warning:`, res.status, errData);
                break;
              }
            } catch (netErr: any) {
              console.warn(`Endpoint ${ep} request error:`, netErr);
            }
          }
        }

        if (hasPassword && !synced) {
          throw new Error(
            syncErrorDetail ||
            'ავტომობილის პაროლის განახლება ვერ მოხერხდა: Supabase Edge Function (vehicle-user) ან სერვერის API მიუწვდომელია. გთხოვთ შეამოწმოთ ფუნქციის განთავსება Supabase Dashboard-ში.'
          );
        }
      } catch (err: any) {
        console.error('Failed to create/update vehicle auth account:', err);
        if (hasPassword) {
          throw err;
        }
      }
    }

    try {
      const cleanUserUuid = (val: string | null | undefined): string | null => {
        if (!val) return null;
        if (val === 'user-admin') return '00000000-0000-4000-a000-000000000000';
        if (val.startsWith('user-')) {
          const suffix = val.substring(5).padEnd(11, '0').slice(0, 11);
          return `00000000-0000-4000-b000-${suffix}`.toLowerCase();
        }
        if (isValidUuid(val)) return val;
        return null;
      };

      const rawCreatedBy = vehicle.created_by || currentUserId || null;
      const createdBy = cleanUserUuid(rawCreatedBy);
      const normalizedCityId = vehicle.city ? (resolveCityId(vehicle.city) || null) : null;

      const dbPayload: any = {
        ...(isValidUuid(vehicle.id) ? { id: vehicle.id } : {}),
        plate_number: cleanCurrentPlate,
        model: vehicle.model,
        driver_id: isValidUuid(vehicle.driver_id) ? vehicle.driver_id : null,
        companion_id: isValidUuid(vehicle.companion_id) ? vehicle.companion_id : null,
        city: normalizedCityId,
        direction_id: vehicle.direction_id || null,
        warehouse_id: vehicle.warehouse_id || null,
        created_by: createdBy,
        auth_user_id: isValidUuid(authUserId) ? authUserId : null,
        is_deleted: vehicle.is_deleted ?? false,
        ...(vehicle.last_shift_finished_at !== undefined ? { last_shift_finished_at: vehicle.last_shift_finished_at } : {})
      };

      const { id: _ignoreId, ...updateFields } = dbPayload;
      updateFields.is_deleted = vehicle.is_deleted ?? false;
      if (vehicle.last_shift_finished_at !== undefined) {
        updateFields.last_shift_finished_at = vehicle.last_shift_finished_at;
      }
      let success = false;

      // 1. If we have an existing record ID, perform an UPDATE by ID (checking if row was actually updated)
      if (isValidUuid(vehicle.id)) {
        const { data: upRows, error: updateErr } = await supabase
          .from('vehicles')
          .update(updateFields)
          .eq('id', vehicle.id)
          .select('id');

        if (!updateErr && upRows && upRows.length > 0) {
          success = true;
          resolvedVehicleId = upRows[0].id;
        } else if (updateErr) {
          console.warn('Update vehicle by ID failed, trying fallback:', updateErr);
        }
      }

      // 2. If ID update was not applicable or 0 rows updated, try by original plate
      if (!success && cleanOriginalPlate) {
        const { data: upRows, error: plateUpdateErr } = await supabase
          .from('vehicles')
          .update(updateFields)
          .eq('plate_number', cleanOriginalPlate)
          .select('id');

        if (!plateUpdateErr && upRows && upRows.length > 0) {
          success = true;
          resolvedVehicleId = upRows[0].id;
        }
      }

      // 3. Fallback / New vehicle -> UPSERT into database
      if (!success) {
        const { data: upsertedRows, error: upsertErr } = await supabase
          .from('vehicles')
          .upsert([dbPayload], { onConflict: 'plate_number' })
          .select('id');

        if (!upsertErr) {
          success = true;
          if (upsertedRows && upsertedRows[0]?.id) {
            resolvedVehicleId = upsertedRows[0].id;
          }
        } else {
          console.warn('Vehicle upsert failed, attempting schema fallback:', upsertErr);
          const fallbackCity = vehicle.city ? `${vehicle.city}::wh_${vehicle.warehouse_id || ''}` : `::wh_${vehicle.warehouse_id || ''}`;
          const fallbackPayload: any = {
            plate_number: cleanCurrentPlate,
            model: vehicle.model,
            driver_id: isValidUuid(vehicle.driver_id) ? vehicle.driver_id : null,
            companion_id: isValidUuid(vehicle.companion_id) ? vehicle.companion_id : null,
            city: fallbackCity,
            direction_id: vehicle.direction_id || null,
            is_deleted: vehicle.is_deleted ?? false,
            created_by: createdBy,
            auth_user_id: isValidUuid(authUserId) ? authUserId : null
          };

          const { error: fbErr } = await supabase.from('vehicles').upsert([fallbackPayload], { onConflict: 'plate_number' });
          if (!fbErr) success = true;
        }
      }

      // 6. Legacy trucks fallback only if trucks table actually exists
      if (!success) {
        try {
          const fallbackCity = vehicle.city ? `${vehicle.city}::wh_${vehicle.warehouse_id || ''}` : `::wh_${vehicle.warehouse_id || ''}`;
          const trucksPayload = {
            plate_number: vehicle.plate_number,
            model: vehicle.model,
            driver_id: isValidUuid(vehicle.driver_id) ? vehicle.driver_id : null,
            companion_id: isValidUuid(vehicle.companion_id) ? vehicle.companion_id : null,
            city: fallbackCity,
            is_deleted: vehicle.is_deleted ?? false
          };
          const { error: trErr } = await supabase.from('trucks').upsert([trucksPayload], { onConflict: 'plate_number' });
          if (trErr && trErr.code !== 'PGRST205' && trErr.code !== '42P01') {
            console.warn('Fallback trucks upsert result:', trErr);
          }
        } catch (_) {}
      }
    } catch (e) {
      console.warn('Supabase saveVehicle operation:', e);
    }
  }

  const savedVehicleId = resolvedVehicleId || (existsIndex >= 0 ? list[existsIndex].id : vehicle.id) || cleanCurrentPlate;
  const resolvedSavedCity = vehicle.city ? (resolveCityId(vehicle.city) || undefined) : undefined;
  const prevState = previousDbVehicle || (existsIndex >= 0 ? decodeVehicle(list[existsIndex]) : null);
  const nextState = {
    ...vehicle,
    id: savedVehicleId,
    plate_number: cleanCurrentPlate,
    city: resolvedSavedCity,
    is_deleted: vehicle.is_deleted ?? false,
  };

  if (existsIndex >= 0) {
    const updatedList = [...list];
    const prev = updatedList[existsIndex];
    updatedList[existsIndex] = { ...prev, ...nextState, id: prev.id || savedVehicleId };
    setLocal(KEY_VEHICLES, updatedList);
  } else {
    setLocal(KEY_VEHICLES, [...list, nextState]);
  }

  if (!options?.skipAudit) {
    const isRecovering = Boolean(prevState?.is_deleted && !(vehicle.is_deleted ?? false));
    if (isRecovering) {
      logAuditEvent({
        entityType: 'vehicle',
        entityId: savedVehicleId,
        action: 'restore',
        actorId: currentUserId,
      });
    } else if (!prevState) {
      logAuditEvent({
        entityType: 'vehicle',
        entityId: savedVehicleId,
        action: 'create',
        actorId: currentUserId,
      });
    } else {
      const diffs = diffAuditFields(prevState, nextState, VEHICLE_AUDIT_FIELDS) || {};
      if (hasPassword) {
        diffs.password = { old: null, new: '__changed__' };
      }
      if (Object.keys(diffs).length > 0) {
        logAuditEvent({
          entityType: 'vehicle',
          entityId: savedVehicleId,
          action: 'update',
          actorId: currentUserId,
          changes: diffs,
        });
      }
    }
  }

  const decodedNext = decodeVehicle(nextState);
  const currentVehiclesCache = appCache.get<Vehicle[]>('vehicles_cache');
  if (currentVehiclesCache) {
    const matchFn = (v: Vehicle) =>
      (savedVehicleId && v.id === savedVehicleId) ||
      (cleanOriginalPlate && v.plate_number.toUpperCase() === cleanOriginalPlate) ||
      v.plate_number.toUpperCase() === cleanCurrentPlate;
    const existsInCache = currentVehiclesCache.some(matchFn);
    const updatedCache = (
      existsInCache
        ? currentVehiclesCache.map(v => (matchFn(v) ? decodedNext : v))
        : [...currentVehiclesCache, decodedNext]
    )
      .filter(v => !v.is_deleted)
      .sort((a, b) => (a.plate_number || '').localeCompare(b.plate_number || ''));
    appCache.set('vehicles_cache', updatedCache);
    const map = new Map<string, string>();
    updatedCache.forEach(v => {
      if (v?.id) map.set(v.id, v.plate_number);
    });
    appCache.set('vehicles_map', map);
  }

  notifyDbChange('vehicles', prevState ? 'UPDATE' : 'CREATE', savedVehicleId, {
    skipLocalListeners: true,
    skipCacheClear: true
  });
  return decodedNext;
}

export async function deleteVehicle(plate: string, _loggerName: string, currentUserId?: string): Promise<boolean> {
  const cleanPlate = (plate || '').trim().toUpperCase();
  let deletedVehicleId: string | null = null;

  if (isSupabaseConfigured && supabase) {
    try {
      // Find id and auth_user_id from cache first before querying DB
      let authUserIdToDelete: string | null = null;
      const cachedMatch = appCache
        .get<Vehicle[]>('vehicles_cache')
        ?.find(v => (v.plate_number || '').trim().toUpperCase() === cleanPlate);
      if (cachedMatch) {
        if (cachedMatch.id) deletedVehicleId = cachedMatch.id;
        if (cachedMatch.auth_user_id) authUserIdToDelete = cachedMatch.auth_user_id;
      } else {
        try {
          const { data: vData } = await supabase.from('vehicles').select('id, auth_user_id').eq('plate_number', cleanPlate).maybeSingle();
          if (vData?.id) {
            deletedVehicleId = vData.id;
          }
          if (vData?.auth_user_id) {
            authUserIdToDelete = vData.auth_user_id;
          }
        } catch (_) {}
      }

      const { error } = await supabase.from('vehicles').update({ is_deleted: true }).eq('plate_number', cleanPlate);
      if (error) {
        await supabase.from('trucks').update({ is_deleted: true }).eq('plate_number', cleanPlate);
      }

      // Delete vehicle auth account so it doesn't leave orphaned redundant accounts
      try {
        const sessionRes = await supabase.auth.getSession();
        let token = sessionRes.data.session?.access_token;
        if (!token || (sessionRes.data.session?.expires_at && sessionRes.data.session.expires_at * 1000 < Date.now() + 60000)) {
          const { data: refData } = await supabase.auth.refreshSession().catch(() => ({ data: { session: null } }));
          if (refData.session?.access_token) {
            token = refData.session.access_token;
          }
        }
        if (token) {
          const deletePayload = {
            action: 'delete',
            plate_number: cleanPlate,
            auth_user_id: authUserIdToDelete
          };

          let delDone = false;
          try {
            const { error: fErr } = await supabase.functions.invoke('vehicle-user', {
              body: deletePayload,
              headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!fErr) delDone = true;
          } catch (_) {}

          if (!delDone) {
            const useProxy = typeof window !== 'undefined' && !window.location.hostname.includes('vercel.app');
            if (useProxy) {
              const delRes = await fetch('/api/delete-vehicle-account', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(deletePayload)
              });
              if (delRes.status === 404) {
                await fetch('/delete-vehicle-account', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                  },
                  body: JSON.stringify(deletePayload)
                });
              }
            }
          }
        }
      } catch (authErr) {
        console.warn('Failed to delete vehicle auth user:', authErr);
      }
    } catch (e) {
      try {
        await supabase.from('trucks').update({ is_deleted: true }).eq('plate_number', cleanPlate);
      } catch (err) {
        console.error('Supabase deleteVehicle fallback failed', err);
      }
    }
  }

  const list = getLocal<Vehicle[]>(KEY_VEHICLES, DEFAULT_VEHICLES);
  const localMatch = list.find(item => item.plate_number === cleanPlate);
  setLocal(KEY_VEHICLES, list.map(item => item.plate_number === cleanPlate ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'vehicle',
    entityId: deletedVehicleId || localMatch?.id || cleanPlate,
    action: 'delete',
    actorId: currentUserId,
  });

  const currentVehiclesCache = appCache.get<Vehicle[]>('vehicles_cache');
  if (currentVehiclesCache) {
    const updatedCache = currentVehiclesCache.filter(v => (v.plate_number || '').trim().toUpperCase() !== cleanPlate);
    appCache.set('vehicles_cache', updatedCache);
    const map = new Map<string, string>();
    updatedCache.forEach(v => {
      if (v?.id) map.set(v.id, v.plate_number);
    });
    appCache.set('vehicles_map', map);
  }

  notifyDbChange('vehicles', 'DELETE', deletedVehicleId || cleanPlate, {
    skipLocalListeners: true,
    skipCacheClear: true
  });
  return true;
}
