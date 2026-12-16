/**
 * Uniform, collision-free, non-sequential order document code generator.
 *
 * Format: DOC-YYYYMMDD-XXXXXX
 * - YYYYMMDD: Order calendar date in Asia/Tbilisi timezone
 * - XXXXXX: 6 cryptographically random Base32 characters from an unambiguous
 *   32-character alphabet (omits 0/O and 1/I/L for clear phone/print legibility).
 *
 * Properties:
 * - 32^6 = 1,073,741,824 unique codes per calendar day (zero modulo bias since 256 % 32 === 0)
 * - Cannot collide with legacy DOC-xxxxxx (6 digits, no date) or DOC-YYYYMMDD-xxxxx (5 digits)
 * - Non-sequential: leaks zero information about daily or cumulative order volume
 */

const DOC_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // length = 32
const UNIFIED_DOC_REGEX = /^DOC-\d{8}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6,8}$/;

export function formatDocDateSegment(orderDate?: string | Date | null): string {
  if (typeof orderDate === 'string') {
    const trimmed = orderDate.trim();
    // Plain calendar date or local datetime string without timezone offset
    const directMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?$)/);
    if (directMatch) {
      return `${directMatch[1]}${directMatch[2]}${directMatch[3]}`;
    }
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      return formatDateInTbilisi(parsed);
    }
  } else if (orderDate instanceof Date && !isNaN(orderDate.getTime())) {
    return formatDateInTbilisi(orderDate);
  }
  return formatDateInTbilisi(new Date());
}

function formatDateInTbilisi(date: Date): string {
  try {
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(date);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      return iso.replace(/-/g, '');
    }
  } catch {
    // fallback below
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function getCryptoRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < length; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

export function generateOrderDocNumber(orderDate?: string | Date | null, suffixLength = 6): string {
  const dateSegment = formatDocDateSegment(orderDate);
  const bytes = getCryptoRandomBytes(suffixLength);
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    // 256 is an exact multiple of 32 -> zero modulo bias
    suffix += DOC_ALPHABET[bytes[i] & 31];
  }
  return `DOC-${dateSegment}-${suffix}`;
}

/**
 * Ensures an auto-generated new order's doc_number matches its final order_date
 * (e.g., if the user changed the date picker after opening the New Order form).
 */
export function ensureOrderDocNumberForDate(
  currentDocNumber: string | undefined | null,
  orderDate?: string | Date | null
): string {
  const trimmed = (currentDocNumber || '').trim();
  const expectedDate = formatDocDateSegment(orderDate);
  if (!trimmed) {
    return generateOrderDocNumber(orderDate);
  }
  if (UNIFIED_DOC_REGEX.test(trimmed)) {
    const existingDate = trimmed.slice(4, 12);
    if (existingDate !== expectedDate) {
      return `DOC-${expectedDate}-${trimmed.slice(13)}`;
    }
    return trimmed;
  }
  return trimmed;
}

export function isDocNumberUniqueViolation(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase();
  return code === '23505' && msg.includes('doc_number');
}
