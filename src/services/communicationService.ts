import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { Communication, AuditFieldDiff } from '../types';
import { logAuditEvent, diffAuditFields, truncateAuditText } from './historyService';
import { KEY_COMMUNICATIONS, KEY_VENDORS, getLocal, setLocal } from './localStorage';
import { notifyDbChange, patchCommunicationInQueryCaches, prependCommunicationInQueryCaches } from '../lib/realtime';
import { appCache } from '../utils/cache';
import { sanitizePostgrestSearchTerm } from '../utils/sanitize';
import { generateUuid, cleanUserUuid } from './vendorService';

export { KEY_COMMUNICATIONS };

const COMM_AUDIT_FIELDS = [
  'type',
  'comment',
  'vendor_id',
  'vendor_contact_id',
  'reminder_time',
  'has_time',
  'responsible_user_id',
  'is_completed',
];

export interface PaginatedCommunicationsResult {
  communications: Communication[];
  totalCount: number;
}

const isValidUuid = (val: any) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

export async function resolveVendorsMap(vendorIds: string[]): Promise<Map<string, any>> {
  const vendorMap = new Map<string, any>();

  // 1. Check in-memory appCache first
  const cachedMap = appCache.get<Map<string, any>>('vendors_map');
  if (cachedMap) {
    cachedMap.forEach((val, key) => vendorMap.set(key, val));
  }

  // 2. Check local vendors
  const localVendors = getLocal<any[]>(KEY_VENDORS, []);
  localVendors.forEach(v => {
    if (v && v.id) {
      vendorMap.set(v.id, v);
      vendorMap.set(String(v.id).trim().toLowerCase(), v);
      if (v.company_code) vendorMap.set(String(v.company_code).trim().toLowerCase(), v);
      if (v.id_code) vendorMap.set(String(v.id_code).trim().toLowerCase(), v);
    }
  });

  // 3. Only query missing vendor IDs from Supabase if any
  const uniqueIds = Array.from(new Set(vendorIds.map(id => String(id || '').trim()).filter(Boolean)));
  uniqueIds.forEach(id => {
    const cachedV = appCache.get<any>(`vendor_summary_${id}`) || appCache.get<any>(`vendor_${id}`);
    if (cachedV) {
      vendorMap.set(id, cachedV);
      vendorMap.set(String(id).trim().toLowerCase(), cachedV);
    }
  });
  const missingIds = uniqueIds.filter(id => !vendorMap.has(id));

  if (missingIds.length > 0 && isSupabaseConfigured && supabase) {
    try {
      const { data: vendorsData } = await supabase
        .from('vendors')
        .select('id, trade_name, company_name, id_code, address, company_code')
        .in('id', missingIds.slice(0, 50));
      if (vendorsData) {
        vendorsData.forEach(v => {
          if (v && v.id) {
            appCache.set(`vendor_summary_${v.id}`, v);
            vendorMap.set(v.id, v);
            vendorMap.set(String(v.id).trim().toLowerCase(), v);
            if (v.company_code) vendorMap.set(String(v.company_code).trim().toLowerCase(), v);
            if (v.id_code) vendorMap.set(String(v.id_code).trim().toLowerCase(), v);
          }
        });
      }
    } catch (vErr) {
      console.warn('Failed to prefetch vendors for communications:', vErr);
    }
  }

  return vendorMap;
}

const inFlightCommunications = new Map<string, Promise<PaginatedCommunicationsResult>>();

export async function getCommunicationsPaginated(
  limit: number = 12,
  offset: number = 0,
  filters?: {
    searchTerm?: string;
    type?: string;
    vendorId?: string;
    userId?: string;
    taskStatus?: string;
    taskResponsible?: string;
    startDate?: string;
    endDate?: string;
    skipRelatedHydration?: boolean;
  }
): Promise<PaginatedCommunicationsResult> {
  const filterKey = JSON.stringify(filters || {});
  const countCacheKey = `count_communications_${filterKey}`;
  const pageCacheKey = `communications_limit_${limit}_offset_${offset}_${filterKey}`;

  const cachedPage = appCache.get<PaginatedCommunicationsResult>(pageCacheKey);
  if (cachedPage) {
    return cachedPage;
  }

  const cachedCount = appCache.get<number>(countCacheKey);
  if (cachedCount !== null && offset >= cachedCount && cachedCount > 0) {
    return { communications: [], totalCount: cachedCount };
  }

  if (inFlightCommunications.has(pageCacheKey)) {
    return inFlightCommunications.get(pageCacheKey)!;
  }

  const promise = (async (): Promise<PaginatedCommunicationsResult> => {

  if (isSupabaseConfigured && supabase) {
    try {
      let query = supabase
        .from('communications')
        .select('*', cachedCount !== null ? {} : { count: 'exact' })
        .eq('is_deleted', false);

      const safeTerm = sanitizePostgrestSearchTerm(filters?.searchTerm);
      if (safeTerm) {
        const term = `%${safeTerm}%`;

        const vendorSearchCacheKey = `matched_vids_comm_${safeTerm.toLowerCase()}`;
        let matchedVendorIds: string[] = appCache.get<string[]>(vendorSearchCacheKey) || [];
        if (!appCache.get(vendorSearchCacheKey)) {
          try {
            const { data: matchedVendors } = await supabase
              .from('vendors')
              .select('id')
              .or(`trade_name.ilike.${term},company_name.ilike.${term}`)
              .eq('is_deleted', false)
              .limit(100);

            matchedVendorIds = (matchedVendors || []).map(v => v.id);
            appCache.set(vendorSearchCacheKey, matchedVendorIds);
          } catch (mErr) {
            console.warn('Matching vendors search in communications error:', mErr);
          }
        }

        if (matchedVendorIds.length > 0) {
          const cappedIds = matchedVendorIds.slice(0, 80);
          query = query.or(`comment.ilike.${term},vendor_id.in.(${cappedIds.join(',')})`);
        } else {
          query = query.ilike('comment', term);
        }
      }
      if (filters?.type) {
        query = query.eq('type', filters.type);
      }
      if (filters?.vendorId) {
        query = query.eq('vendor_id', filters.vendorId);
      }
      if (filters?.userId) {
        const cleanedId = cleanUserUuid(filters.userId) || filters.userId;
        query = query.or(`responsible_user_id.eq.${cleanedId},and(responsible_user_id.is.null,created_by.eq.${cleanedId})`);
      }
      if (filters?.taskResponsible) {
        const cleanedRespId = cleanUserUuid(filters.taskResponsible) || filters.taskResponsible;
        query = query.eq('responsible_user_id', cleanedRespId);
      }
      if (filters?.taskStatus) {
        if (filters.taskStatus === 'completed') {
          query = query.eq('is_completed', true);
        } else if (filters.taskStatus === 'active') {
          query = query.eq('is_completed', false);
        }
      }
      const isReminder = filters?.type === 'reminder';
      const dateColumn = isReminder ? 'reminder_time' : 'created_at';

      if (filters?.startDate) {
        const cleanStart = filters.startDate.split('T')[0];
        query = query.gte(dateColumn, `${cleanStart}T00:00:00`);
      }
      if (filters?.endDate) {
        const cleanEnd = filters.endDate.split('T')[0];
        query = query.lte(dateColumn, `${cleanEnd}T23:59:59.999Z`);
      }

      query = query.order(dateColumn, { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1);

      const { data, count, error } = await query;

      if (error) {
        if (error.code === 'PGRST103' || error.message?.toLowerCase().includes('satisfiable')) {
          return { communications: [], totalCount: cachedCount || 0 };
        }
        console.error('Supabase getCommunicationsPaginated error', error);
      }

      if (!error && data) {
        const finalCount = cachedCount !== null ? cachedCount : (count || 0);
        if (cachedCount === null && count !== null) {
          appCache.set(countCacheKey, count);
        }

        const vendorIds = (data || []).map((item: any) => item.vendor_id).filter(Boolean);
        const vendorMap = filters?.skipRelatedHydration
          ? new Map<string, any>()
          : await resolveVendorsMap(vendorIds);

        const normalizedData = (data || []).map((comm: any) => {
          const isDone = typeof comm.is_completed === 'boolean' 
            ? comm.is_completed 
            : (comm.task_status === 'completed' || comm.task_status === 'done');

          const cleanVId = comm.vendor_id ? String(comm.vendor_id).trim().toLowerCase() : '';
          const v = comm.vendor_id ? (vendorMap.get(comm.vendor_id) || vendorMap.get(cleanVId)) : null;
          const resolvedVendorName = (v?.trade_name || v?.company_name) || comm.vendor_name || '';

          return {
            ...comm,
            vendor_name: resolvedVendorName,
            vendor: v || null,
            is_completed: isDone,
            task_status: isDone ? 'completed' : 'pending',
            responsible_user_id: comm.responsible_user_id || comm.user_id,
            user_id: comm.responsible_user_id || comm.user_id
          };
        });

        const result = {
          communications: normalizedData as Communication[],
          totalCount: finalCount
        };
        appCache.set(pageCacheKey, result);
        return result;
      }
    } catch (e) {
      console.warn('Supabase getCommunicationsPaginated failed', e);
    }
  }

  const all = getLocal<Communication[]>(KEY_COMMUNICATIONS, []).filter(c => !c.is_deleted);
  const localVendors = getLocal<any[]>(KEY_VENDORS, []);
  const vendorMap = new Map<string, any>();
  localVendors.forEach(v => {
    if (v && v.id) {
      vendorMap.set(v.id, v);
      vendorMap.set(String(v.id).trim().toLowerCase(), v);
      if (v.company_code) vendorMap.set(String(v.company_code).trim().toLowerCase(), v);
      if (v.id_code) vendorMap.set(String(v.id_code).trim().toLowerCase(), v);
    }
  });

  let filtered = all.map(c => {
    const isDone = typeof c.is_completed === 'boolean' ? c.is_completed : (c.task_status === 'completed' || c.task_status === 'done');
    const cleanVId = c.vendor_id ? String(c.vendor_id).trim().toLowerCase() : '';
    const vObj = c.vendor_id ? (vendorMap.get(c.vendor_id) || vendorMap.get(cleanVId)) : null;
    const resolvedVendorName = (vObj?.trade_name || vObj?.company_name) || c.vendor_name || '';

    return {
      ...c,
      vendor_name: resolvedVendorName,
      vendor: vObj || null,
      is_completed: isDone,
      task_status: isDone ? 'completed' : 'pending',
      responsible_user_id: c.responsible_user_id || c.user_id,
      user_id: c.responsible_user_id || c.user_id
    };
  });

  if (filters?.searchTerm?.trim()) {
    const term = filters.searchTerm.trim().toLowerCase();
    filtered = filtered.filter(c => {
      const commentMatch = (c.comment || '').toLowerCase().includes(term);
      const vObj = vendorMap.get(c.vendor_id);
      const tradeMatch = (vObj?.trade_name || c.vendor_name || '').toLowerCase().includes(term);
      const companyMatch = (vObj?.company_name || '').toLowerCase().includes(term);
      return commentMatch || tradeMatch || companyMatch;
    });
  }
  if (filters?.type) {
    filtered = filtered.filter(c => c.type === filters.type);
  }
  if (filters?.vendorId) {
    filtered = filtered.filter(c => c.vendor_id === filters.vendorId);
  }
  if (filters?.userId) {
    filtered = filtered.filter(c => {
      const resp = c.responsible_user_id || c.user_id || c.created_by;
      return resp === filters.userId;
    });
  }
  if (filters?.taskResponsible) {
    filtered = filtered.filter(c => c.responsible_user_id === filters.taskResponsible || c.user_id === filters.taskResponsible);
  }
  if (filters?.taskStatus) {
    if (filters.taskStatus === 'completed') {
      filtered = filtered.filter(c => c.is_completed || c.task_status === 'completed');
    } else if (filters.taskStatus === 'active') {
      filtered = filtered.filter(c => !c.is_completed && c.task_status !== 'completed');
    }
  }
  const isReminder = filters?.type === 'reminder';
  if (filters?.startDate) {
    const sDate = filters.startDate.split('T')[0];
    filtered = filtered.filter(c => {
      const dateVal = isReminder ? c.reminder_time : (c.created_at || c.date_time);
      if (!dateVal) return false;
      const d = dateVal.split('T')[0].split(' ')[0];
      return d >= sDate;
    });
  }
  if (filters?.endDate) {
    const eDate = filters.endDate.split('T')[0];
    filtered = filtered.filter(c => {
      const dateVal = isReminder ? c.reminder_time : (c.created_at || c.date_time);
      if (!dateVal) return false;
      const d = dateVal.split('T')[0].split(' ')[0];
      return d <= eDate;
    });
  }

    const localResult: PaginatedCommunicationsResult = {
      communications: filtered.slice(offset, offset + limit),
      totalCount: filtered.length
    };
    appCache.set(pageCacheKey, localResult);
    return localResult;
  })();

  inFlightCommunications.set(pageCacheKey, promise);
  try {
    return await promise;
  } finally {
    inFlightCommunications.delete(pageCacheKey);
  }
}

export async function getCommunications(limit = 12): Promise<Communication[]> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data: recentData } = await supabase
        .from('communications')
        .select('*')
        .eq('is_deleted', false)
        .order('date_time', { ascending: false })
        .limit(limit);

      const combined = recentData || [];

      if (combined.length > 0) {
        const vendorIds = combined.map(item => item.vendor_id).filter(Boolean);
        const vendorMap = await resolveVendorsMap(vendorIds);

        return combined.map(c => {
          const isDone = typeof c.is_completed === 'boolean' ? c.is_completed : (c.task_status === 'completed' || c.task_status === 'done');
          const cleanVId = c.vendor_id ? String(c.vendor_id).trim().toLowerCase() : '';
          const v = c.vendor_id ? (vendorMap.get(c.vendor_id) || vendorMap.get(cleanVId)) : null;
          const resolvedVendorName = (v?.trade_name || v?.company_name) || c.vendor_name || '';

          return {
            ...c,
            vendor_name: resolvedVendorName,
            vendor: v || null,
            is_completed: isDone,
            task_status: isDone ? 'completed' : 'pending',
            responsible_user_id: c.responsible_user_id || c.user_id,
            user_id: c.responsible_user_id || c.user_id
          };
        });
      }
    } catch (e) {
      console.warn('Supabase getCommunications failed', e);
    }
  }
  const localVendors = getLocal<any[]>(KEY_VENDORS, []);
  const vendorMap = new Map<string, any>();
  localVendors.forEach(v => {
    if (v && v.id) {
      vendorMap.set(v.id, v);
      vendorMap.set(String(v.id).trim().toLowerCase(), v);
      if (v.company_code) vendorMap.set(String(v.company_code).trim().toLowerCase(), v);
      if (v.id_code) vendorMap.set(String(v.id_code).trim().toLowerCase(), v);
    }
  });

  return getLocal<Communication[]>(KEY_COMMUNICATIONS, [])
    .filter(item => !item.is_deleted)
    .slice(0, limit)
    .map(c => {
      const isDone = typeof c.is_completed === 'boolean' ? c.is_completed : (c.task_status === 'completed' || c.task_status === 'done');
      const cleanVId = c.vendor_id ? String(c.vendor_id).trim().toLowerCase() : '';
      const v = c.vendor_id ? (vendorMap.get(c.vendor_id) || vendorMap.get(cleanVId)) : null;
      const resolvedVendorName = (v?.trade_name || v?.company_name) || c.vendor_name || '';

      return {
        ...c,
        vendor_name: resolvedVendorName,
        vendor: v || null,
        is_completed: isDone,
        task_status: isDone ? 'completed' : 'pending',
        responsible_user_id: c.responsible_user_id || c.user_id,
        user_id: c.responsible_user_id || c.user_id
      };
    });
}

export interface SaveCommunicationOptions {
  isNew?: boolean;
  previousComm?: Partial<Communication> | null;
}

const normalizeCommIso = (val?: string | null): string | null => {
  if (!val) return null;
  const trimmed = String(val).trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return !isNaN(d.getTime()) ? d.toISOString() : trimmed;
};

const normalizeNullableStr = (val: any): string | null => {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
};

export async function saveCommunication(
  comm: Communication,
  _loggerName: string,
  currentUserId?: string,
  options?: SaveCommunicationOptions
): Promise<Communication> {
  let isNew = options?.isNew !== undefined
    ? Boolean(options.isNew || !comm.id || comm.id.startsWith('temp-comm-'))
    : (!comm.id || comm.id.startsWith('temp-comm-'));

  const createdBy = comm.created_by || currentUserId || comm.responsible_user_id || comm.user_id || 'System';
  const respUserId = comm.responsible_user_id || comm.user_id || createdBy;

  const isCompleted = typeof comm.is_completed === 'boolean' 
    ? comm.is_completed 
    : (comm.task_status === 'completed' || comm.task_status === 'done');

  let resolvedVendorName = comm.vendor_name || '';
  let resolvedVendor = (comm as any).vendor || null;
  if (comm.vendor_id && (!resolvedVendorName || !resolvedVendor)) {
    const cachedV = appCache.get<any>(`vendor_summary_${comm.vendor_id}`) || appCache.get<any>(`vendor_${comm.vendor_id}`);
    if (cachedV) {
      resolvedVendor = resolvedVendor || cachedV;
      resolvedVendorName = resolvedVendorName || cachedV.trade_name || cachedV.company_name || '';
    }
    if (!resolvedVendorName || !resolvedVendor) {
      const localVendors = getLocal<any[]>(KEY_VENDORS, []);
      const cleanVId = String(comm.vendor_id).trim().toLowerCase();
      const foundV = localVendors.find(v => v.id === comm.vendor_id || (v.id && String(v.id).trim().toLowerCase() === cleanVId));
      if (foundV) {
        resolvedVendorName = resolvedVendorName || foundV.trade_name || foundV.company_name || '';
        resolvedVendor = resolvedVendor || foundV;
      }
    }
  }

  const nowIso = new Date().toISOString();
  const finalComm: Communication = {
    ...comm,
    id: isNew ? generateUuid() : comm.id,
    created_at: isNew ? (comm.created_at || nowIso) : comm.created_at,
    date_time: comm.date_time || nowIso,
    vendor_name: resolvedVendorName,
    vendor: resolvedVendor,
    responsible_user_id: respUserId,
    user_id: respUserId,
    is_completed: isCompleted,
    task_status: isCompleted ? 'completed' : 'pending',
    created_by: createdBy
  };

  let previousComm: Record<string, any> | null = null;
  const changedFieldKeys = new Set<string>();

  if (!isNew) {
    if (options?.previousComm) {
      const prev = options.previousComm as Record<string, any>;
      const prevRespRaw = prev.responsible_user_id || prev.user_id || null;
      const prevRespClean = prevRespRaw ? (cleanUserUuid(prevRespRaw) || prevRespRaw) : null;
      const prevIsDone = typeof prev.is_completed === 'boolean'
        ? prev.is_completed
        : (prev.task_status === 'completed' || prev.task_status === 'done');
      previousComm = {
        type: prev.type || 'action',
        comment: prev.comment ?? '',
        vendor_id: normalizeNullableStr(prev.vendor_id),
        vendor_contact_id: normalizeNullableStr(prev.vendor_contact_id),
        reminder_time: normalizeCommIso(prev.reminder_time),
        has_time: Boolean(prev.has_time),
        responsible_user_id: isValidUuid(prevRespClean) ? prevRespClean : null,
        is_completed: Boolean(prevIsDone),
        date_time: normalizeCommIso(prev.date_time),
        is_deleted: Boolean(prev.is_deleted),
      };
    } else if (isSupabaseConfigured && supabase) {
      try {
        const { data: prevRow } = await supabase
          .from('communications')
          .select('type, comment, vendor_id, vendor_contact_id, reminder_time, has_time, responsible_user_id, is_completed, date_time, is_deleted')
          .eq('id', finalComm.id)
          .maybeSingle();
        previousComm = prevRow || null;
        if (!prevRow) {
          isNew = true;
        }
      } catch {
        previousComm = null;
      }
    } else {
      const localList = getLocal<Communication[]>(KEY_COMMUNICATIONS, []);
      previousComm = localList.find(item => item.id === finalComm.id) || null;
      if (!previousComm) {
        isNew = true;
      }
    }
  }

  let dbCommForAudit: Record<string, any> = finalComm;

  if (isSupabaseConfigured && supabase) {
    try {
      // Strip virtual UI helper fields before pushing to Supabase
      const { 
        vendor,
        vendor_name, 
        user_name, 
        vendor_contact_name, 
        responsible_user_name,
        task_status,
        user_id,
        ...dbComm 
      } = finalComm as any;

      // Normalize DB columns
      dbComm.vendor_id = normalizeNullableStr(dbComm.vendor_id);
      dbComm.vendor_contact_id = normalizeNullableStr(dbComm.vendor_contact_id);
      dbComm.created_by = cleanUserUuid(createdBy) || createdBy || null;
      const cleanedResp = cleanUserUuid(respUserId) || respUserId;
      dbComm.responsible_user_id = isValidUuid(cleanedResp) ? cleanedResp : null;
      dbComm.is_completed = Boolean(isCompleted);
      dbComm.reminder_time = dbComm.type === 'reminder' ? normalizeCommIso(dbComm.reminder_time) : null;
      dbComm.has_time = dbComm.type === 'reminder' ? Boolean(dbComm.has_time) : false;
      dbComm.is_deleted = Boolean(dbComm.is_deleted);

      // Clean out any non-existent columns from Supabase schema
      delete dbComm.vendor;
      delete dbComm.vendor_name;
      delete dbComm.user_name;
      delete dbComm.vendor_contact_name;
      delete dbComm.responsible_user_name;
      delete dbComm.task_status;
      delete dbComm.user_id;

      dbCommForAudit = dbComm;

      if (!dbComm.vendor_id) {
        console.error('Supabase save aborted: communication requires a valid vendor_id');
        return finalComm;
      }

      if (isNew) {
        Object.keys(dbComm).forEach(k => { if (k !== 'id') changedFieldKeys.add(k); });
        const { error } = await supabase.from('communications').insert([dbComm]);
        if (error) {
          console.error('Supabase insert communication error:', error);
        }
      } else if (previousComm) {
        // Compute minimal partial PATCH payload containing only modified columns
        const patchPayload: Record<string, any> = {};
        const editableColumns = [
          'type',
          'comment',
          'vendor_id',
          'vendor_contact_id',
          'reminder_time',
          'has_time',
          'responsible_user_id',
          'is_completed',
          'date_time',
          'is_deleted',
        ];
        const dateColumns = new Set(['reminder_time', 'date_time']);
        const boolColumns = new Set(['has_time', 'is_completed', 'is_deleted']);

        for (const col of editableColumns) {
          if (!(col in dbComm)) continue;
          const nextVal = dbComm[col];
          const prevVal = previousComm[col];

          let isDifferent = false;
          if (dateColumns.has(col)) {
            isDifferent = normalizeCommIso(prevVal) !== normalizeCommIso(nextVal);
          } else if (boolColumns.has(col)) {
            isDifferent = Boolean(prevVal) !== Boolean(nextVal);
          } else if (col === 'comment') {
            isDifferent = String(prevVal ?? '') !== String(nextVal ?? '');
          } else {
            isDifferent = normalizeNullableStr(prevVal) !== normalizeNullableStr(nextVal);
          }

          if (isDifferent) {
            patchPayload[col] = nextVal;
            changedFieldKeys.add(col);
          }
        }

        if (Object.keys(patchPayload).length > 0) {
          const { error } = await supabase.from('communications').update(patchPayload).eq('id', dbComm.id);
          if (error) {
            console.error('Supabase update communication error:', error);
          }
        }
      } else {
        Object.keys(dbComm).forEach(k => { if (k !== 'id') changedFieldKeys.add(k); });
        const { error } = await supabase.from('communications').update(dbComm).eq('id', dbComm.id);
        if (error) {
          console.error('Supabase update communication error:', error);
        }
      }
    } catch (e) {
      console.error('Supabase saveCommunication failed', e);
    }
  }

  // Always update local cache and storage
  const list = getLocal<Communication[]>(KEY_COMMUNICATIONS, []);
  if (isNew) {
    setLocal(KEY_COMMUNICATIONS, [finalComm, ...list]);
    logAuditEvent({
      entityType: 'communication',
      entityId: finalComm.id,
      action: 'create',
      actorId: currentUserId,
      metadata: { vendor_id: finalComm.vendor_id || null, type: finalComm.type || null },
    });
  } else {
    setLocal(KEY_COMMUNICATIONS, list.map(item => item.id === finalComm.id ? finalComm : item));
    const diffs = diffAuditFields(previousComm, dbCommForAudit, COMM_AUDIT_FIELDS);
    if (diffs && Object.keys(diffs).length > 0) {
      logAuditEvent({
        entityType: 'communication',
        entityId: finalComm.id,
        action: 'update',
        actorId: currentUserId,
        changes: diffs,
        metadata: { vendor_id: finalComm.vendor_id || null, type: finalComm.type || null },
      });
    }
  }

  // Clear query cache and broadcast change (skip full refetch when cache was safely updated in-place)
  appCache.clear('comm');
  if (isNew) {
    const prependedInPlace = prependCommunicationInQueryCaches(finalComm);
    notifyDbChange('communications', 'CREATE', finalComm.id, {
      skipLocalKeys: prependedInPlace ? ['communications'] : undefined,
    });
  } else if (previousComm) {
    const patchedInPlace = patchCommunicationInQueryCaches(finalComm, changedFieldKeys);
    notifyDbChange('communications', 'UPDATE', finalComm.id, {
      skipLocalKeys: patchedInPlace ? ['communications'] : undefined,
    });
  } else {
    notifyDbChange('communications', 'UPDATE', finalComm.id);
  }

  return finalComm;
}

export async function deleteCommunication(
  id: string,
  _loggerName: string,
  currentUserId?: string,
  metadataHint?: { vendor_id?: string | null; type?: string | null }
): Promise<boolean> {
  let deletedVendorId: string | null = metadataHint?.vendor_id ?? null;
  let deletedType: string | null = metadataHint?.type ?? null;

  if (isSupabaseConfigured && supabase) {
    try {
      if (!deletedVendorId && !deletedType) {
        try {
          const { data: existing } = await supabase
            .from('communications')
            .select('vendor_id, type')
            .eq('id', id)
            .maybeSingle();
          if (existing) {
            deletedVendorId = existing.vendor_id || null;
            deletedType = existing.type || null;
          }
        } catch {
          // ignore lookup failure
        }
      }
      const { error } = await supabase.from('communications').update({ is_deleted: true }).eq('id', id);
      if (error) {
        console.error('Supabase deleteCommunication error:', error);
        throw error;
      }
    } catch (e) {
      console.error('Supabase deleteCommunication failed', e);
      throw e;
    }
  }

  const list = getLocal<Communication[]>(KEY_COMMUNICATIONS, []);
  const localMatch = list.find(item => item.id === id);
  setLocal(KEY_COMMUNICATIONS, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'communication',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
    metadata: {
      vendor_id: deletedVendorId || localMatch?.vendor_id || null,
      type: deletedType || localMatch?.type || null,
    },
  });
  appCache.clear('comm');
  notifyDbChange('communications', 'DELETE', id);
  return true;
}

export async function batchDeleteCommunications(
  ids: string[],
  _loggerName: string,
  currentUserId?: string
): Promise<boolean> {
  if (!ids || ids.length === 0) return true;

  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase
        .from('communications')
        .update({ is_deleted: true })
        .in('id', ids);
      if (error) {
        console.error('Supabase batchDeleteCommunications error:', error);
        throw error;
      }
    } catch (e) {
      console.error('Supabase batchDeleteCommunications failed', e);
      throw e;
    }
  }

  const idSet = new Set(ids);
  const list = getLocal<Communication[]>(KEY_COMMUNICATIONS, []);
  setLocal(KEY_COMMUNICATIONS, list.map(item => idSet.has(item.id) ? { ...item, is_deleted: true } : item));

  logAuditEvent({
    entityType: 'communication',
    action: 'bulk_delete',
    actorId: currentUserId,
    metadata: {
      count: ids.length,
      communication_ids: ids.slice(0, 50),
    },
  });

  appCache.clear('comm');
  notifyDbChange('communications', 'DELETE');
  return true;
}

export { getDashboardTodayRemindersPaginated, type DashboardRemindersResult } from './dashboardRemindersService';
