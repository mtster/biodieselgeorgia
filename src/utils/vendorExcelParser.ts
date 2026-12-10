import * as XLSX from 'xlsx';

/**
 * Shared Excel header normalization, merged-cell-aware worksheet reading,
 * and exact value parsing utilities for both Vendor Import and Bulk Price & Bank Account Fix workflows.
 */

// Strips non-breaking spaces, zero-width spaces, directional marks (LTR/RTL), and BOM
const INVISIBLE_UNICODE_REGEX = /[\u00A0\u1680\u2000-\u200F\u2028-\u202F\u205F\u2060\u3000\uFEFF]/g;

export const VENDOR_EXCEL_HEADER_MAP: Record<string, string> = {
  // Trade Name
  'ობიექტისდასახელება': 'trade_name',
  'ობიექტი': 'trade_name',
  'tradename': 'trade_name',

  // Legal Company Name
  'იურ.დასხ.': 'company_name',
  'იურ.დასხ': 'company_name',
  'იურდასხ': 'company_name',
  'იურიდიულიდასახელება': 'company_name',
  'კომპანიისდასახელება': 'company_name',
  'companyname': 'company_name',

  // ID / Tax Code
  'ს/კ': 'id_code',
  'სკ': 'id_code',
  'საიდენტიფიკაციოკოდი': 'id_code',
  'საიდენტიფიკაციო': 'id_code',
  'idcode': 'id_code',

  // Address
  'ფაქტიურიმისამართი': 'address',
  'ფაქტობრივიმისამართი': 'address',
  'მისამართი': 'address',
  'address': 'address',

  // District
  'რაიონი': 'district',
  'უბანი': 'district',
  'district': 'district',

  // Direction
  'მიმართულება': 'direction',
  'direction': 'direction',

  // Bank Account
  'საბანკოანგარიში': 'bank_account',
  'საბანკორეკვიზიტები': 'bank_account',
  'ანგარიში': 'bank_account',
  'ანგარიშისნომერი': 'bank_account',
  'ბანკისანგარიში': 'bank_account',
  'საბანკოანგარიშისნომერი': 'bank_account',
  'iban': 'bank_account',
  'bankaccount': 'bank_account',
  'iban/bankaccount': 'bank_account',

  // Price (GEL)
  'ფასი': 'price_per_liter',
  'ლიტრისფასი': 'price_per_liter',
  'ფასილიტრზე': 'price_per_liter',
  'ფასილარი': 'price_per_liter',
  'ფასი(ლარი)': 'price_per_liter',
  'ფასი(ლ)': 'price_per_liter',
  'ფასი(₾)': 'price_per_liter',
  'ფასი₾': 'price_per_liter',
  'ფასი(თეთრი)': 'price_per_liter',
  'price': 'price_per_liter',
  'priceperliter': 'price_per_liter',
  'rate': 'price_per_liter',
  'rate(₾)': 'price_per_liter',

  // Email
  'მეილები': 'email',
  'საკონტაქტომეილი': 'email',
  'მეილი': 'email',
  'ელფოსტა': 'email',
  'ელ.ფოსტა': 'email',
  'email': 'email',

  // Contacts
  'კონტაქტები': 'contact_cell',
  'კონტაქტი': 'contact_cell',
  'საკონტაქტოპირი': 'contact_cell',
  'ბუღალტერისსაკონტაქტო': 'accountant_cell',

  // City / Location
  'ქალაქი': 'city',
  'მდებარეობა': 'city',
  'city': 'city',

  // Unique Vendor Code (კოდი)
  'კოდი': 'company_code',
  'ობიექტისკოდი': 'company_code',
  'მომწოდებლისკოდი': 'company_code',
  'კომპანიისკოდი': 'company_code',
  'მინიჭებულიკოდი': 'company_code',
  'companycode': 'company_code',
  'code': 'company_code',

  // Warehouse
  'მინიჭებულისაწყობი': 'warehouse',
  'საწყობი': 'warehouse',
  'warehouse': 'warehouse',

  // Sales Manager
  'გაყიდვებისმენეჯერი': 'manager',
  'მენეჯერი': 'manager',
  'manager': 'manager',

  // Operations Manager / Operator
  'ოპერაციებისმენეჯერი': 'operator',
  'ოპერატორი': 'operator',
  'operator': 'operator',

  // Status
  'სტატუსი': 'status',
  'status': 'status',
};

/**
 * Normalizes raw Excel column headers while tolerating whitespace, line breaks,
 * invisible Unicode marks, quotes, and trailing punctuation/symbols.
 */
export function normalizeExcelHeader(h: unknown): string {
  if (h === undefined || h === null) return '';
  return String(h)
    .replace(INVISIBLE_UNICODE_REGEX, '')
    .replace(/["'«»“”„\n\r\t]/g, '')
    .replace(/\s+/g, '')
    .replace(/[:#№]+$/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Resolves an Excel header cell to its canonical vendor field name, if recognized.
 */
export function matchVendorExcelHeader(rawHeader: unknown): string | undefined {
  const norm = normalizeExcelHeader(rawHeader);
  if (!norm) return undefined;
  if (VENDOR_EXCEL_HEADER_MAP[norm]) {
    return VENDOR_EXCEL_HEADER_MAP[norm];
  }
  const stripped = norm.replace(/[._\-():#№]/g, '');
  if (VENDOR_EXCEL_HEADER_MAP[stripped]) {
    return VENDOR_EXCEL_HEADER_MAP[stripped];
  }
  return undefined;
}

export interface ExtractedWorksheetGrid {
  rows: unknown[][];
  colStart: number;
  rowStart: number;
}

/**
 * Reads a SheetJS worksheet into a dense 2D array while:
 * 1. Reading `cell.v` with fallback to `cell.w` (formatted text) so formula/formatted cells are never lost.
 * 2. Expanding all merged ranges (`ws['!merges']`) so vertically/horizontally merged price, bank account,
 *    or company cells propagate their visible value into every row of the merged block.
 */
export function extractWorksheetGrid(ws: XLSX.WorkSheet): ExtractedWorksheetGrid {
  const ref = ws['!ref'];
  if (!ref) {
    return { rows: [], colStart: 0, rowStart: 0 };
  }

  const range = XLSX.utils.decode_range(ref);
  const numRows = range.e.r - range.s.r + 1;
  const numCols = range.e.c - range.s.c + 1;

  const grid: unknown[][] = Array.from({ length: numRows }, () => Array(numCols).fill(''));

  for (let r = range.s.r; r <= range.e.r; r++) {
    const rowArr = grid[r - range.s.r];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell) continue;
      if (cell.v !== undefined && cell.v !== null && cell.v !== '') {
        rowArr[c - range.s.c] = cell.v;
      } else if (cell.w !== undefined && cell.w !== null && String(cell.w).trim() !== '') {
        rowArr[c - range.s.c] = cell.w;
      }
    }
  }

  // Propagate merged cell values to every covered cell in the merge
  const merges = ws['!merges'] || [];
  for (const merge of merges) {
    const startR = Math.max(merge.s.r, range.s.r) - range.s.r;
    const endR = Math.min(merge.e.r, range.e.r) - range.s.r;
    const startC = Math.max(merge.s.c, range.s.c) - range.s.c;
    const endC = Math.min(merge.e.c, range.e.c) - range.s.c;

    if (startR < 0 || startC < 0 || startR >= numRows || startC >= numCols) continue;
    const topLeftVal = grid[startR][startC];
    if (topLeftVal === undefined || topLeftVal === null || String(topLeftVal).trim() === '') {
      continue;
    }

    for (let r = startR; r <= endR; r++) {
      for (let c = startC; c <= endC; c++) {
        const current = grid[r][c];
        if (current === undefined || current === null || String(current).trim() === '') {
          grid[r][c] = topLeftVal;
        }
      }
    }
  }

  return { rows: grid, colStart: range.s.c, rowStart: range.s.r };
}

/**
 * Finds the header row index within the first 10 rows by selecting the row with the most
 * recognized vendor column headers (preferring row 0 on ties).
 */
export function findVendorHeaderRowIndex(rows: unknown[][]): number {
  const maxScan = Math.min(rows.length, 10);
  let bestRowIdx = 0;
  let bestScore = -1;

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r] || [];
    const matchedFields = new Set<string>();
    for (const cell of row) {
      const mapped = matchVendorExcelHeader(cell);
      if (mapped) matchedFields.add(mapped);
    }
    const score = matchedFields.size;
    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = r;
    }
  }

  return bestRowIdx;
}

export interface ResolvedColumnMap {
  indices: Record<string, number>;
  labels: Record<string, string>;
  colLetters: Record<string, string>;
  readableHeaders: string[];
}

/**
 * Maps canonical vendor fields to column indices.
 * If multiple columns match the same canonical field (e.g. an empty "ფასი" column and a populated
 * "ლიტრის ფასი" column, or a horizontally merged header), automatically selects the column with
 * the highest number of non-empty data cells.
 */
export function resolveVendorColumnIndices(
  rows: unknown[][],
  headerRowIdx: number,
  colStart = 0
): ResolvedColumnMap {
  const headerRow = rows[headerRowIdx] || [];
  const candidatesByField: Record<string, Array<{ idx: number; label: string; norm: string }>> = {};
  const readableHeaders: string[] = [];

  headerRow.forEach((cell, idx) => {
    const label =
      cell !== undefined && cell !== null
        ? String(cell).replace(INVISIBLE_UNICODE_REGEX, ' ').replace(/[\n\r]+/g, ' ').trim()
        : '';
    if (label) {
      const letter = XLSX.utils.encode_col(colStart + idx);
      readableHeaders.push(`${letter}: ${label}`);
    }
    const mapped = matchVendorExcelHeader(cell);
    if (mapped) {
      if (!candidatesByField[mapped]) candidatesByField[mapped] = [];
      candidatesByField[mapped].push({
        idx,
        label,
        norm: normalizeExcelHeader(cell),
      });
    }
  });

  const dataRows = rows.slice(headerRowIdx + 1);
  const indices: Record<string, number> = {};
  const labels: Record<string, string> = {};
  const colLetters: Record<string, string> = {};

  for (const [field, candidates] of Object.entries(candidatesByField)) {
    let chosen = candidates[0];

    if (candidates.length > 1) {
      let bestCount = -1;
      for (const cand of candidates) {
        let nonEmptyCount = 0;
        for (let r = 0; r < dataRows.length; r++) {
          const v = dataRows[r]?.[cand.idx];
          if (v === undefined || v === null) continue;
          const str = String(v).replace(INVISIBLE_UNICODE_REGEX, '').trim();
          if (!str || str === '-' || str === '—') continue;
          if (field === 'price_per_liter') {
            const p = parseExcelPrice(v);
            if (!p.isEmpty && !p.isInvalid) nonEmptyCount++;
          } else {
            nonEmptyCount++;
          }
        }
        // Prefer more populated column; on tie, prefer exact "ლიტრისფასი" for price or later column
        const isPreferredTie =
          nonEmptyCount === bestCount &&
          ((field === 'price_per_liter' && cand.norm === 'ლიტრისფასი') ||
            (field === 'company_code' && cand.norm === 'კოდი'));

        if (nonEmptyCount > bestCount || isPreferredTie) {
          bestCount = nonEmptyCount;
          chosen = cand;
        }
      }
    }

    indices[field] = chosen.idx;
    labels[field] = chosen.label;
    colLetters[field] = XLSX.utils.encode_col(colStart + chosen.idx);
  }

  return { indices, labels, colLetters, readableHeaders };
}

export interface ParsedExcelPrice {
  value: number; // 0 when empty, exact rounded GEL number when provided
  isEmpty: boolean;
  isInvalid: boolean;
  rawText: string;
}

/**
 * Parses an Excel price cell (in GEL) without inventing fake fallback prices.
 * Empty cells strictly resolve to 0 (displayed as empty in forms and "-" in tables).
 */
export function parseExcelPrice(raw: unknown): ParsedExcelPrice {
  if (raw === undefined || raw === null) {
    return { value: 0, isEmpty: true, isInvalid: false, rawText: '' };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      return { value: 0, isEmpty: false, isInvalid: true, rawText: String(raw) };
    }
    const rounded = Math.round(raw * 100) / 100;
    return { value: rounded, isEmpty: rounded === 0, isInvalid: false, rawText: String(raw) };
  }

  const rawText = String(raw).replace(INVISIBLE_UNICODE_REGEX, ' ').trim();
  if (!rawText || rawText === '-' || rawText === '—' || rawText === '–') {
    return { value: 0, isEmpty: true, isInvalid: false, rawText };
  }

  // Strip optional GEL currency prefixes/suffixes & spaces, convert decimal comma to dot
  const cleaned = rawText
    .replace(/₾/g, '')
    .replace(/\/\s*ლ\.?/gi, '')
    .replace(/\b(gel|lari)\b/gi, '')
    .replace(/(^|\s)(ლარი|ლ\.|ლ)(?=\s|$)/gi, '')
    .replace(/(ლარი|ლ\.|ლ)$/gi, '')
    .replace(/\s+/g, '')
    .replace(',', '.');

  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    return { value: 0, isEmpty: false, isInvalid: true, rawText };
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { value: 0, isEmpty: false, isInvalid: true, rawText };
  }

  const rounded = Math.round(parsed * 100) / 100;
  return { value: rounded, isEmpty: rounded === 0, isInvalid: false, rawText };
}

/**
 * Parses and canonicalizes a bank account / IBAN string without inventing fake placeholders.
 * Strips all invisible Unicode characters, whitespace, and normalizes Latin case so identical
 * IBANs never produce phantom diffs. Empty values strictly resolve to "".
 */
export function parseExcelBankAccount(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  const cleaned = String(raw).replace(INVISIBLE_UNICODE_REGEX, '').replace(/\s+/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '–') {
    return '';
  }
  return cleaned.toUpperCase();
}

/**
 * Normalizes a vendor company_code (კოდი) cell value for exact matching.
 */
export function normalizeExcelCompanyCode(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  return String(raw).replace(INVISIBLE_UNICODE_REGEX, '').trim();
}

export type CanonicalVendorStatus = 'Active' | 'Under Negotiation' | 'Seasonal' | 'Closed' | 'Unclear';

/**
 * Maps Georgian and English Excel status cell values (e.g. "მუშაობს", "სეზონური")
 * to canonical database Vendor status enum values. Defaults to "Active" when empty/unrecognized.
 */
export function parseExcelVendorStatus(raw: unknown): CanonicalVendorStatus {
  if (raw === undefined || raw === null) return 'Active';
  const cleaned = String(raw)
    .replace(INVISIBLE_UNICODE_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '–') {
    return 'Active';
  }

  // Check negative/closed variants before positive "მუშაობს"
  if (
    cleaned === 'closed' ||
    cleaned === 'inactive' ||
    cleaned === 'დახურული' ||
    cleaned === 'დაიხურა' ||
    cleaned === 'არ მუშაობს' ||
    cleaned === 'შეჩერებული' ||
    cleaned === 'არააქტიური' ||
    cleaned.includes('არ მუშაობ') ||
    cleaned.includes('დახურ')
  ) {
    return 'Closed';
  }

  if (
    cleaned === 'seasonal' ||
    cleaned === 'სეზონური' ||
    cleaned.includes('სეზონ')
  ) {
    return 'Seasonal';
  }

  if (
    cleaned === 'under negotiation' ||
    cleaned === 'negotiation' ||
    cleaned === 'მოლაპარაკების პროცესში' ||
    cleaned === 'მოლაპარაკება' ||
    cleaned === 'მოლაპარაკებაში' ||
    cleaned.includes('მოლაპარაკ')
  ) {
    return 'Under Negotiation';
  }

  if (
    cleaned === 'unclear' ||
    cleaned === 'გაურკვეველი' ||
    cleaned.includes('გაურკვევ')
  ) {
    return 'Unclear';
  }

  if (
    cleaned === 'active' ||
    cleaned === 'working' ||
    cleaned === 'მუშაობს' ||
    cleaned === 'მუშა' ||
    cleaned === 'აქტიური' ||
    cleaned.includes('მუშაობ')
  ) {
    return 'Active';
  }

  return 'Active';
}

