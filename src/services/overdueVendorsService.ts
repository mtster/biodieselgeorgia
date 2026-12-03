import { Vendor, Order } from '../types';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface OverdueVendorRawRow {
  id: string;
  id_code: string;
  company_name: string;
  trade_name: string;
  city: string | null;
  district: string | null;
  manager_id: string | null;
  status: string;
  final_delivery_date: string | null; // YYYY-MM-DD or null when no deliveries
  days_ago: number;
  overdue_days: number;
  threshold: number;
}

const PAGE_SIZE = 1000;
const VENDOR_BATCH_SIZE = 200;

// Remember within this session if the SQL RPC hasn't been deployed yet so we avoid repeated 404s
let rpcUnavailableInSession = false;

/**
 * Timezone-safe calendar day difference against local today.
 */
export function getCalendarDaysDiff(dateStr: string): number {
  if (!dateStr) return 0;
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());

  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    const targetUtc = Date.UTC(year, month, day);
    const diff = Math.floor((todayUtc - targetUtc) / (1000 * 60 * 60 * 24));
    return diff < 0 ? 0 : diff;
  }

  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return 0;
  const parsedUtc = Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const diff = Math.floor((todayUtc - parsedUtc) / (1000 * 60 * 60 * 24));
  return diff < 0 ? 0 : diff;
}

/**
 * Computes overdue vendor records from vendor + completed order lists.
 * Fixes NULL status handling, preserves actual vendor status, and sorts by overdue_days DESC.
 */
export function computeOverdueVendors(
  vendors: Array<Partial<Vendor>>,
  completedOrders: Array<{ vendor_id?: string | null; order_date?: string | null }>
): OverdueVendorRawRow[] {
  const latestMap: Record<string, string> = {};
  for (const ord of completedOrders) {
    if (!ord?.vendor_id || !ord?.order_date) continue;
    const existing = latestMap[ord.vendor_id];
    if (!existing || new Date(ord.order_date).getTime() > new Date(existing).getTime()) {
      latestMap[ord.vendor_id] = ord.order_date;
    }
  }

  const calculated: OverdueVendorRawRow[] = [];

  for (const s of vendors) {
    if (!s || !s.id || s.is_deleted) continue;
    const realStatus = (s.status && s.status.trim()) ? s.status : 'Active';
    if (realStatus === 'Closed' || realStatus === 'Cancelled') continue;

    const orderDateFromList = latestMap[s.id];
    const vendorLastOrderDate = s.last_order_date || null;

    let lastDateStr: string | null = null;
    if (orderDateFromList && vendorLastOrderDate) {
      lastDateStr =
        new Date(orderDateFromList).getTime() > new Date(vendorLastOrderDate).getTime()
          ? orderDateFromList
          : vendorLastOrderDate;
    } else {
      lastDateStr = orderDateFromList || vendorLastOrderDate || null;
    }

    if (lastDateStr) {
      const threshold = s.overdue_threshold_days;
      if (threshold !== null && threshold !== undefined && threshold > 0) {
        const daysAgo = getCalendarDaysDiff(lastDateStr);
        const overdueDays = daysAgo - threshold;
        if (overdueDays > 0) {
          calculated.push({
            id: s.id,
            id_code: s.id_code || 'N/A',
            company_name: s.company_name || '',
            trade_name: s.trade_name || '',
            city: s.city || null,
            district: s.district || null,
            manager_id: s.manager_id || null,
            status: realStatus,
            final_delivery_date: String(lastDateStr).split('T')[0],
            days_ago: daysAgo,
            overdue_days: overdueDays,
            threshold,
          });
        }
      }
    } else {
      const daysSinceCreation = getCalendarDaysDiff(s.created_at || new Date().toISOString());
      if (daysSinceCreation > 30) {
        calculated.push({
          id: s.id,
          id_code: s.id_code || 'N/A',
          company_name: s.company_name || '',
          trade_name: s.trade_name || '',
          city: s.city || null,
          district: s.district || null,
          manager_id: s.manager_id || null,
          status: realStatus,
          final_delivery_date: null,
          days_ago: daysSinceCreation,
          overdue_days: daysSinceCreation - 30,
          threshold: 30,
        });
      }
    }
  }

  calculated.sort((a, b) => {
    if (b.overdue_days !== a.overdue_days) return b.overdue_days - a.overdue_days;
    return (a.trade_name || '').localeCompare(b.trade_name || '');
  });

  return calculated;
}

function isRpcMissingError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

/**
 * Fetches overdue vendors using the fast server-side PostgreSQL RPC `get_overdue_vendors()`.
 * Returns null if the RPC is not yet deployed so the caller can seamlessly run the fallback.
 */
async function fetchViaRpc(): Promise<OverdueVendorRawRow[] | null> {
  if (!supabase || rpcUnavailableInSession) return null;

  const allRows: OverdueVendorRawRow[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .rpc('get_overdue_vendors')
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      if (isRpcMissingError(error)) {
        rpcUnavailableInSession = true;
        return null;
      }
      throw error;
    }

    const batch = (data || []) as OverdueVendorRawRow[];
    allRows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return allRows;
}

/**
 * Optimized paginated client-side fallback when `get_overdue_vendors()` RPC is not yet installed.
 * Pre-filters only candidate vendors in Postgres and fetches completed orders strictly for those
 * candidate vendor IDs, paginating safely beyond PostgREST's 1,000-row cap.
 */
async function fetchViaOptimizedFallback(): Promise<OverdueVendorRawRow[]> {
  if (!supabase) return [];

  // 29-day buffer in UTC avoids any timezone boundary edge cases before exact client-side date diff
  const candidateCutoffIso = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString();

  // 1. Fetch only candidate vendors (paginated past 1,000 rows, including NULL statuses)
  const candidateVendors: Partial<Vendor>[] = [];
  let vOffset = 0;
  while (true) {
    const { data, error } = await supabase
      .from('vendors')
      .select(
        'id, id_code, company_name, trade_name, city, district, manager_id, status, overdue_threshold_days, last_order_date, created_at'
      )
      .eq('is_deleted', false)
      .or('status.is.null,and(status.neq.Closed,status.neq.Cancelled)')
      .or(`overdue_threshold_days.gt.0,and(last_order_date.is.null,created_at.lt.${candidateCutoffIso})`)
      .order('id', { ascending: true })
      .range(vOffset, vOffset + PAGE_SIZE - 1);

    if (error) {
      throw error;
    }

    const batch = (data || []) as Partial<Vendor>[];
    candidateVendors.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    vOffset += PAGE_SIZE;
  }

  if (candidateVendors.length === 0) {
    return [];
  }

  // 2. Fetch completed orders strictly for candidate vendor IDs, safely paginated past 1,000 rows
  const candidateIds = candidateVendors.map(v => v.id!).filter(Boolean);
  const completedOrders: Array<{ vendor_id: string; order_date: string }> = [];

  for (let i = 0; i < candidateIds.length; i += VENDOR_BATCH_SIZE) {
    const idSlice = candidateIds.slice(i, i + VENDOR_BATCH_SIZE);
    let oOffset = 0;

    while (true) {
      const { data, error } = await supabase
        .from('orders')
        .select('vendor_id, order_date')
        .eq('is_deleted', false)
        .eq('status', 'completed')
        .in('vendor_id', idSlice)
        .not('order_date', 'is', null)
        .order('order_date', { ascending: false })
        .range(oOffset, oOffset + PAGE_SIZE - 1);

      if (error) {
        throw error;
      }

      const batch = (data || []) as Array<{ vendor_id: string; order_date: string }>;
      completedOrders.push(...batch);
      if (batch.length < PAGE_SIZE) break;
      oOffset += PAGE_SIZE;
    }
  }

  return computeOverdueVendors(candidateVendors, completedOrders);
}

/**
 * Primary loader for the Overdue Vendors (ვადაგადაცილებული მომწოდებლები) report.
 */
export async function fetchOverdueVendorsReport(
  fallbackSuppliers: Vendor[] = [],
  fallbackOrders: Order[] = []
): Promise<OverdueVendorRawRow[]> {
  if (isSupabaseConfigured && supabase) {
    const rpcRows = await fetchViaRpc();
    if (rpcRows !== null) {
      return rpcRows;
    }
    return fetchViaOptimizedFallback();
  }

  const completedLocalOrders = (fallbackOrders || []).filter(
    o => o && !o.is_deleted && String(o.status || '').toLowerCase() === 'completed' && o.order_date
  );
  return computeOverdueVendors(fallbackSuppliers || [], completedLocalOrders);
}
