import { supabase, qrAnonSupabase, isSupabaseConfigured } from '../lib/supabase';
import { OrderStatus } from '../types';

export interface VendorQrToken {
  id: string;
  vendor_id: string;
  token: string;
  is_active: boolean;
  created_at: string;
  last_used_at: string | null;
  rotated?: boolean;
}

export interface QrPortalVendor {
  trade_name: string;
  address: string;
}

export interface QrPortalOrder {
  id: string;
  order_date: string;
  doc_number: string;
  status: OrderStatus;
  qty_requested?: number | null;
  tanks_to_leave: number;
  tanks_to_bring: number;
  fact_qty?: number | null;
  fact_tank_dropoff?: number | null;
  fact_tank_pickup?: number | null;
  created_at?: string;
  order_source?: string;
}

export interface QrPortalData {
  today_date: string;
  vendor: QrPortalVendor;
  booked_dates: string[];
  orders: QrPortalOrder[];
}

export type QrErrorCode =
  | 'INVALID_OR_INACTIVE'
  | 'DUPLICATE_ORDER_FOR_DATE'
  | 'INVALID_DATE_RANGE'
  | 'INVALID_VALUES'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR';

export interface QrPortalResponse {
  ok: boolean;
  data?: QrPortalData;
  error_code?: QrErrorCode;
}

export interface QrCreateOrderInput {
  order_date: string;
  qty_requested?: number | null;
  tanks_to_leave: number;
  tanks_to_bring: number;
  note?: string;
}

export interface QrCreateOrderResponse {
  ok: boolean;
  order?: QrPortalOrder;
  error_code?: QrErrorCode;
}

const TOKEN_FORMAT_REGEX = /^[A-Za-z0-9_-]{32,128}$/;
const DEFAULT_PUBLIC_APP_URL = 'https://biodieselgeorgia.vercel.app';

export function isValidQrTokenFormat(token: string): boolean {
  return TOKEN_FORMAT_REGEX.test((token || '').trim());
}

export function getPublicQrOrigin(): string {
  const configured = (import.meta as any).env?.VITE_PUBLIC_APP_URL;
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim().replace(/\/+$/, '');
  }
  return DEFAULT_PUBLIC_APP_URL;
}

export function buildQrPortalUrl(token: string): string {
  return `${getPublicQrOrigin()}/q/${(token || '').trim()}`;
}

export function mapQrErrorMessage(errorCode?: string): string {
  switch (errorCode) {
    case 'INVALID_OR_INACTIVE':
      return 'ეს QR ბმული გაუქმებულია, დროებით შეჩერებულია ან არასწორია. გთხოვთ დაუკავშირდეთ ბიოდიზელი ჯორჯიას.';
    case 'DUPLICATE_ORDER_FOR_DATE':
      return 'არჩეულ თარიღზე შეკვეთა უკვე დარეგისტრირებულია. იმავე თარიღზე განმეორებითი შეკვეთის დამატება შეუძლებელია.';
    case 'INVALID_DATE_RANGE':
      return 'თარიღი უნდა იყოს დღეიდან მომდევნო 30 დღის ფარგლებში.';
    case 'INVALID_VALUES':
      return 'გთხოვთ შეამოწმოთ მითითებული რაოდენობები (დასაშვებია მხოლოდ არაუარყოფითი მნიშვნელობები).';
    case 'RATE_LIMITED':
      return 'ძალიან ბევრი მოთხოვნა. გთხოვთ სცადოთ რამდენიმე წუთში.';
    case 'NETWORK_ERROR':
      return 'კავშირის შეცდომა. გთხოვთ შეამოწმოთ ინტერნეტი და სცადოთ თავიდან.';
    default:
      return 'შეკვეთის დამუშავება ვერ მოხერხდა. გთხოვთ სცადოთ თავიდან.';
  }
}

/**
 * Public (unauthenticated) fetch for the QR portal.
 * Tries Express /api/qr/:token first (IP rate-limited), and transparently falls back
 * to the session-less Supabase anon RPC for static deployments (e.g. Vercel).
 */
export async function fetchQrPortalData(token: string): Promise<QrPortalResponse> {
  const cleanToken = (token || '').trim();
  if (!isValidQrTokenFormat(cleanToken)) {
    return { ok: false, error_code: 'INVALID_OR_INACTIVE' };
  }

  // 1. Try Express backend route first (adds IP throttling + security headers)
  try {
    const res = await fetch(`/api/qr/${encodeURIComponent(cleanToken)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = await res.json();
      if (json && json.ok === true && json.vendor) {
        return {
          ok: true,
          data: {
            today_date: json.today_date,
            vendor: {
              trade_name: String(json.vendor.trade_name || ''),
              address: String(json.vendor.address || ''),
            },
            booked_dates: Array.isArray(json.booked_dates) ? json.booked_dates : [],
            orders: Array.isArray(json.orders) ? json.orders : [],
          },
        };
      }
      if (json && json.error_code && json.error_code !== 'SERVICE_UNAVAILABLE') {
        return { ok: false, error_code: json.error_code as QrErrorCode };
      }
    }
  } catch {
    // Fallback to direct stateless Supabase RPC below
  }

  // 2. Fallback: Direct session-less anon RPC (never reads/writes staff auth session)
  if (!isSupabaseConfigured || !qrAnonSupabase) {
    return { ok: false, error_code: 'NETWORK_ERROR' };
  }

  try {
    const { data, error } = await qrAnonSupabase.rpc('qr_get_portal_data', {
      p_token: cleanToken,
    });

    if (error) {
      console.error('[QR Service] RPC qr_get_portal_data failed:', error.message);
      return { ok: false, error_code: 'SERVER_ERROR' };
    }

    if (!data || data.ok !== true || !data.vendor) {
      return {
        ok: false,
        error_code: (data?.error_code as QrErrorCode) || 'INVALID_OR_INACTIVE',
      };
    }

    return {
      ok: true,
      data: {
        today_date: data.today_date,
        vendor: {
          trade_name: String(data.vendor.trade_name || ''),
          address: String(data.vendor.address || ''),
        },
        booked_dates: Array.isArray(data.booked_dates) ? data.booked_dates : [],
        orders: Array.isArray(data.orders) ? data.orders : [],
      },
    };
  } catch {
    return { ok: false, error_code: 'NETWORK_ERROR' };
  }
}

/**
 * Public (unauthenticated) create-only order submission via valid QR token.
 */
export async function createQrOrder(
  token: string,
  payload: QrCreateOrderInput
): Promise<QrCreateOrderResponse> {
  const cleanToken = (token || '').trim();
  if (!isValidQrTokenFormat(cleanToken)) {
    return { ok: false, error_code: 'INVALID_OR_INACTIVE' };
  }

  // 1. Try Express backend route first (adds IP throttling)
  try {
    const res = await fetch(`/api/qr/${encodeURIComponent(cleanToken)}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = await res.json();
      if (json && json.ok === true && json.order) {
        return { ok: true, order: json.order as QrPortalOrder };
      }
      if (json && json.error_code && json.error_code !== 'SERVICE_UNAVAILABLE') {
        return { ok: false, error_code: json.error_code as QrErrorCode };
      }
    }
  } catch {
    // Fallback to direct stateless Supabase RPC below
  }

  // 2. Fallback: Direct session-less anon RPC
  if (!isSupabaseConfigured || !qrAnonSupabase) {
    return { ok: false, error_code: 'NETWORK_ERROR' };
  }

  try {
    const { data, error } = await qrAnonSupabase.rpc('qr_create_order', {
      p_token: cleanToken,
      p_order_date: payload.order_date,
      p_qty_requested: payload.qty_requested ?? null,
      p_tanks_to_leave: payload.tanks_to_leave ?? 0,
      p_tanks_to_bring: payload.tanks_to_bring ?? 0,
      p_note: payload.note?.trim() || null,
    });

    if (error) {
      console.error('[QR Service] RPC qr_create_order failed:', error.message);
      return { ok: false, error_code: 'SERVER_ERROR' };
    }

    if (!data || data.ok !== true || !data.order) {
      return {
        ok: false,
        error_code: (data?.error_code as QrErrorCode) || 'SERVER_ERROR',
      };
    }

    return { ok: true, order: data.order as QrPortalOrder };
  } catch {
    return { ok: false, error_code: 'NETWORK_ERROR' };
  }
}

/**
 * Admin (suppliers.modify / vendors.modify): Fetch the current non-revoked QR token for a vendor.
 */
export async function getVendorQrToken(vendorId: string): Promise<VendorQrToken | null> {
  if (!vendorId || !isSupabaseConfigured || !supabase) return null;

  const { data, error } = await supabase
    .from('vendor_qr_tokens')
    .select('id, vendor_id, token, is_active, created_at, last_used_at')
    .eq('vendor_id', vendorId)
    .is('revoked_at', null)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'QR კოდის ჩატვირთვა ვერ მოხერხდა');
  }

  return (data as VendorQrToken) || null;
}

/**
 * Admin (suppliers.modify / vendors.modify): Issue a first QR token or atomically rotate (invalidating old QR).
 */
export async function issueVendorQrToken(
  vendorId: string,
  rotate: boolean = false
): Promise<VendorQrToken> {
  if (!vendorId || !isSupabaseConfigured || !supabase) {
    throw new Error('სერვერთან კავშირი მიუწვდომელია');
  }

  const { data, error } = await supabase.rpc('qr_issue_vendor_token', {
    p_vendor_id: vendorId,
    p_rotate: rotate,
  });

  if (error || !data) {
    throw new Error(error?.message || 'QR კოდის გენერაცია ვერ მოხერხდა');
  }

  return data as VendorQrToken;
}

/**
 * Admin (suppliers.modify / vendors.modify): Pause or resume the current QR token without rotating it.
 */
export async function setVendorQrTokenActive(
  vendorId: string,
  isActive: boolean
): Promise<VendorQrToken> {
  if (!vendorId || !isSupabaseConfigured || !supabase) {
    throw new Error('სერვერთან კავშირი მიუწვდომელია');
  }

  const { data, error } = await supabase.rpc('qr_set_vendor_token_active', {
    p_vendor_id: vendorId,
    p_is_active: isActive,
  });

  if (error || !data) {
    throw new Error(error?.message || 'QR სტატუსის განახლება ვერ მოხერხდა');
  }

  return data as VendorQrToken;
}
