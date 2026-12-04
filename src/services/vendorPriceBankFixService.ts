import * as XLSX from 'xlsx';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { KEY_VENDORS, getLocal, setLocal } from './localStorage';
import { logAuditEvent } from './historyService';
import { notifyDbChange } from '../lib/realtime';
import { appCache } from '../utils/cache';
import { Vendor } from '../types';
import {
  extractWorksheetGrid,
  findVendorHeaderRowIndex,
  normalizeExcelCompanyCode,
  parseExcelBankAccount,
  parseExcelPrice,
  resolveVendorColumnIndices,
} from '../utils/vendorExcelParser';

export interface DbVendorPriceBankSnapshot {
  id: string;
  company_code: string;
  trade_name: string;
  company_name: string;
  price_per_liter: number;
  bank_account: string;
}

export interface FileHeaderSummary {
  fileName: string;
  rowCount: number;
  codeHeader: string;
  priceHeader: string;
  bankHeader: string;
}

export interface VendorPriceBankDiffItem {
  vendorId: string;
  company_code: string;
  trade_name: string;
  company_name: string;
  oldPrice: number;
  newPrice: number;
  oldBankAccount: string;
  newBankAccount: string;
  priceChanged: boolean;
  bankChanged: boolean;
  sourceFile: string;
}

export interface UnmatchedExcelCodeRow {
  company_code: string;
  trade_name: string;
  newPrice: number;
  newBankAccount: string;
  sourceFile: string;
  excelRowNumber: number;
}

export interface ExcelFixIssueRow {
  company_code: string;
  trade_name: string;
  sourceFile: string;
  excelRowNumber: number;
  reason: string;
}

export interface PriceBankScanResult {
  fileSummaries: FileHeaderSummary[];
  totalExcelRows: number;
  uniqueCodesScanned: number;
  updates: VendorPriceBankDiffItem[];
  unchangedCount: number;
  unmatched: UnmatchedExcelCodeRow[];
  issues: ExcelFixIssueRow[];
}

export interface ApplyPriceBankFixResult {
  updatedCount: number;
  priceUpdatedCount: number;
  bankUpdatedCount: number;
  failed: Array<{ company_code: string; trade_name: string; error: string }>;
}

const DB_PAGE_SIZE = 1000;
const UPDATE_CONCURRENCY = 25;

/**
 * Paginates through ALL active (non-deleted) vendors in the database without hitting PostgREST's 1,000-row cap.
 */
export async function fetchAllActiveVendorsForFix(
  onStatus?: (msg: string) => void
): Promise<DbVendorPriceBankSnapshot[]> {
  if (isSupabaseConfigured && supabase) {
    const allVendors: DbVendorPriceBankSnapshot[] = [];
    let offset = 0;

    while (true) {
      onStatus?.(`იტვირთება ბაზაში არსებული მომწოდებლები (${allVendors.length}+)...`);
      const { data, error } = await supabase
        .from('vendors')
        .select('id, company_code, trade_name, company_name, price_per_liter, bank_account')
        .eq('is_deleted', false)
        .order('id', { ascending: true })
        .range(offset, offset + DB_PAGE_SIZE - 1);

      if (error) {
        throw new Error(`მომწოდებლების ჩატვირთვა ვერ მოხერხდა: ${error.message}`);
      }

      const batch = (data || []).map((v: any) => ({
        id: String(v.id),
        company_code: normalizeExcelCompanyCode(v.company_code),
        trade_name: String(v.trade_name || ''),
        company_name: String(v.company_name || ''),
        price_per_liter: Math.round((Number(v.price_per_liter || 0)) * 100) / 100,
        bank_account: parseExcelBankAccount(v.bank_account),
      }));

      allVendors.push(...batch);
      if (batch.length < DB_PAGE_SIZE) break;
      offset += DB_PAGE_SIZE;
    }

    return allVendors;
  }

  const local = getLocal<Vendor[]>(KEY_VENDORS, []);
  return local
    .filter(v => v && !v.is_deleted)
    .map(v => ({
      id: String(v.id),
      company_code: normalizeExcelCompanyCode(v.company_code),
      trade_name: String(v.trade_name || ''),
      company_name: String(v.company_name || ''),
      price_per_liter: Math.round((Number(v.price_per_liter || 0)) * 100) / 100,
      bank_account: parseExcelBankAccount(v.bank_account),
    }));
}

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error(`ფაილის წაკითხვა ვერ მოხერხდა: "${file.name}"`));
    reader.readAsArrayBuffer(file);
  });
}

function isRowCompletelyEmpty(row: unknown[]): boolean {
  if (!Array.isArray(row) || row.length === 0) return true;
  return row.every(cell => cell === undefined || cell === null || String(cell).trim() === '');
}

/**
 * Scans 1 or more Excel files, strictly validates required columns (especially კოდი),
 * expands merged cells, and produces a dry-run diff comparing Excel values to the database without mutating anything.
 */
export async function scanExcelFilesForPriceBankFix(
  files: File[],
  onStatus?: (msg: string) => void
): Promise<PriceBankScanResult> {
  if (!files || files.length === 0) {
    throw new Error('გთხოვთ ატვირთოთ მინიმუმ ერთი Excel ფაილი.');
  }

  const fileSummaries: FileHeaderSummary[] = [];
  const parsedByCode = new Map<
    string,
    {
      company_code: string;
      trade_name: string;
      newPrice: number;
      newBankAccount: string;
      sourceFile: string;
      excelRowNumber: number;
    }
  >();
  const conflictedCodes = new Set<string>();
  const issues: ExcelFixIssueRow[] = [];
  let totalExcelRows = 0;

  for (let fIdx = 0; fIdx < files.length; fIdx++) {
    const file = files[fIdx];
    onStatus?.(`იკითხება ფაილი (${fIdx + 1}/${files.length}): ${file.name}`);

    const buffer = await readFileAsArrayBuffer(file);
    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(buffer, { type: 'array' });
    } catch {
      throw new Error(`ფაილი "${file.name}" ვერ წაიკითხა როგორც Excel დოკუმენტი.`);
    }

    const firstSheetName = wb.SheetNames[0];
    if (!firstSheetName) {
      throw new Error(`ფაილში "${file.name}" სამუშაო გვერდი (Sheet) ვერ მოიძებნა.`);
    }

    const ws = wb.Sheets[firstSheetName];
    const { rows, colStart, rowStart } = extractWorksheetGrid(ws);

    if (!rows || rows.length <= 1) {
      throw new Error(`ფაილი "${file.name}" ცარიელია ან არ შეიცავს მონაცემთა რიგებს.`);
    }

    const headerRowIdx = findVendorHeaderRowIndex(rows);
    const {
      indices: headerIndices,
      labels: rawHeaderLabels,
      colLetters,
      readableHeaders,
    } = resolveVendorColumnIndices(rows, headerRowIdx, colStart);

    // Strict requirement: EVERY Excel file MUST have the კოდი (company_code) column
    if (headerIndices['company_code'] === undefined) {
      throw new Error(
        `ფაილში "${file.name}" არ მოიძებნა "კოდი" სვეტი. პროცესი შეჩერდა. ნაპოვნი სვეტები: ${readableHeaders.join(', ') || 'ცარიელი'}`
      );
    }

    // Also strictly require both ფასი and საბანკო ანგარიში columns so missing headers never accidentally wipe DB values
    const missingTargetCols: string[] = [];
    if (headerIndices['price_per_liter'] === undefined) missingTargetCols.push('ფასი');
    if (headerIndices['bank_account'] === undefined) missingTargetCols.push('საბანკო ანგარიში');

    if (missingTargetCols.length > 0) {
      throw new Error(
        `ფაილში "${file.name}" ვერ მოიძებნა სავალდებულო სვეტ(ებ)ი: ${missingTargetCols.join(', ')}. პროცესი შეჩერდა. ნაპოვნი სვეტები: ${readableHeaders.join(', ') || 'ცარიელი'}`
      );
    }

    const codeIdx = headerIndices['company_code'];
    const priceIdx = headerIndices['price_per_liter'];
    const bankIdx = headerIndices['bank_account'];
    const tradeNameIdx = headerIndices['trade_name'];

    let fileDataRows = 0;

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (isRowCompletelyEmpty(row)) continue;

      fileDataRows++;
      totalExcelRows++;
      const excelRowNumber = rowStart + r + 1;

      const rawCode = normalizeExcelCompanyCode(row[codeIdx]);
      const rowTradeName =
        tradeNameIdx !== undefined && row[tradeNameIdx] !== undefined && row[tradeNameIdx] !== null
          ? String(row[tradeNameIdx]).trim()
          : '';

      if (!rawCode) {
        issues.push({
          company_code: '(ცარიელი)',
          trade_name: rowTradeName || '—',
          sourceFile: file.name,
          excelRowNumber,
          reason: 'რიგში "კოდი" ცარიელია — გამოტოვებულია',
        });
        continue;
      }

      const parsedPrice = parseExcelPrice(row[priceIdx]);
      if (parsedPrice.isInvalid) {
        issues.push({
          company_code: rawCode,
          trade_name: rowTradeName || '—',
          sourceFile: file.name,
          excelRowNumber,
          reason: `ფასის არასწორი ფორმატი: "${parsedPrice.rawText}"`,
        });
        continue;
      }

      const parsedBank = parseExcelBankAccount(row[bankIdx]);
      const codeKey = rawCode.toLowerCase();

      if (conflictedCodes.has(codeKey)) {
        continue;
      }

      const prev = parsedByCode.get(codeKey);
      if (prev) {
        if (prev.newPrice !== parsedPrice.value || prev.newBankAccount !== parsedBank) {
          conflictedCodes.add(codeKey);
          parsedByCode.delete(codeKey);
          issues.push({
            company_code: rawCode,
            trade_name: rowTradeName || prev.trade_name || '—',
            sourceFile: file.name,
            excelRowNumber,
            reason: `დუბლიკატი კოდი განსხვავებული მნიშვნელობებით ("${prev.sourceFile}" რიგი #${prev.excelRowNumber} vs "${file.name}" რიგი #${excelRowNumber})`,
          });
        }
        continue;
      }

      parsedByCode.set(codeKey, {
        company_code: rawCode,
        trade_name: rowTradeName,
        newPrice: parsedPrice.value,
        newBankAccount: parsedBank,
        sourceFile: file.name,
        excelRowNumber,
      });
    }

    fileSummaries.push({
      fileName: file.name,
      rowCount: fileDataRows,
      codeHeader: `${colLetters['company_code']}: ${rawHeaderLabels['company_code']}`,
      priceHeader: `${colLetters['price_per_liter']}: ${rawHeaderLabels['price_per_liter']}`,
      bankHeader: `${colLetters['bank_account']}: ${rawHeaderLabels['bank_account']}`,
    });
  }

  // Fetch all active DB vendors (paginated past 1,000 rows)
  const dbVendors = await fetchAllActiveVendorsForFix(onStatus);

  const dbByCode = new Map<string, DbVendorPriceBankSnapshot>();
  for (const v of dbVendors) {
    if (v.company_code) {
      dbByCode.set(v.company_code.toLowerCase(), v);
    }
  }

  onStatus?.('მიმდინარეობს მონაცემების შედარება ბაზასთან...');

  const updates: VendorPriceBankDiffItem[] = [];
  const unmatched: UnmatchedExcelCodeRow[] = [];
  let unchangedCount = 0;

  for (const [codeKey, item] of parsedByCode.entries()) {
    const dbVendor = dbByCode.get(codeKey);
    if (!dbVendor) {
      unmatched.push({
        company_code: item.company_code,
        trade_name: item.trade_name || '—',
        newPrice: item.newPrice,
        newBankAccount: item.newBankAccount,
        sourceFile: item.sourceFile,
        excelRowNumber: item.excelRowNumber,
      });
      continue;
    }

    const oldPrice = Math.round((Number(dbVendor.price_per_liter || 0)) * 100) / 100;
    const newPrice = Math.round((Number(item.newPrice || 0)) * 100) / 100;
    const oldBank = parseExcelBankAccount(dbVendor.bank_account);
    const newBank = parseExcelBankAccount(item.newBankAccount);

    const priceChanged = oldPrice !== newPrice;
    const bankChanged = oldBank !== newBank;

    if (!priceChanged && !bankChanged) {
      unchangedCount++;
      continue;
    }

    updates.push({
      vendorId: dbVendor.id,
      company_code: dbVendor.company_code,
      trade_name: dbVendor.trade_name || item.trade_name || '—',
      company_name: dbVendor.company_name || '',
      oldPrice,
      newPrice,
      oldBankAccount: oldBank,
      newBankAccount: newBank,
      priceChanged,
      bankChanged,
      sourceFile: item.sourceFile,
    });
  }

  // Sort updates cleanly by company_code (numeric-aware)
  updates.sort((a, b) => a.company_code.localeCompare(b.company_code, undefined, { numeric: true }));

  return {
    fileSummaries,
    totalExcelRows,
    uniqueCodesScanned: parsedByCode.size,
    updates,
    unchangedCount,
    unmatched,
    issues,
  };
}

/**
 * Applies only the changed price_per_liter / bank_account fields to matched vendors in controlled batches.
 * Writes a single summary entry to change_history and refreshes vendor caches once complete.
 */
export async function applyVendorPriceBankFixes(
  updates: VendorPriceBankDiffItem[],
  currentUserId: string | undefined,
  filesCount: number,
  onProgress?: (processed: number, total: number) => void
): Promise<ApplyPriceBankFixResult> {
  if (!updates || updates.length === 0) {
    return { updatedCount: 0, priceUpdatedCount: 0, bankUpdatedCount: 0, failed: [] };
  }

  let updatedCount = 0;
  let priceUpdatedCount = 0;
  let bankUpdatedCount = 0;
  let processed = 0;
  const failed: Array<{ company_code: string; trade_name: string; error: string }> = [];
  const succeededMap = new Map<string, VendorPriceBankDiffItem>();

  for (let i = 0; i < updates.length; i += UPDATE_CONCURRENCY) {
    const chunk = updates.slice(i, i + UPDATE_CONCURRENCY);

    await Promise.all(
      chunk.map(async (item) => {
        const patch: Record<string, any> = {};
        if (item.priceChanged) patch.price_per_liter = item.newPrice;
        if (item.bankChanged) patch.bank_account = item.newBankAccount;

        try {
          if (isSupabaseConfigured && supabase) {
            const { error } = await supabase
              .from('vendors')
              .update(patch)
              .eq('id', item.vendorId);

            if (error) {
              throw error;
            }
          }

          updatedCount++;
          if (item.priceChanged) priceUpdatedCount++;
          if (item.bankChanged) bankUpdatedCount++;
          succeededMap.set(item.vendorId, item);
        } catch (err: any) {
          failed.push({
            company_code: item.company_code,
            trade_name: item.trade_name,
            error: err?.message || 'უცნობი შეცდომა',
          });
        } finally {
          processed++;
          onProgress?.(processed, updates.length);
        }
      })
    );
  }

  // Keep localStorage cache synchronized if populated
  if (succeededMap.size > 0) {
    const localList = getLocal<Vendor[]>(KEY_VENDORS, []);
    if (localList.length > 0) {
      const nextLocal = localList.map(v => {
        const fix = succeededMap.get(v.id);
        if (!fix) return v;
        return {
          ...v,
          price_per_liter: fix.priceChanged ? fix.newPrice : v.price_per_liter,
          bank_account: fix.bankChanged ? fix.newBankAccount : v.bank_account,
        };
      });
      setLocal(KEY_VENDORS, nextLocal);
    }

    // Clear per-vendor cached items & notify caches cleanly
    appCache.clear('vendor_item_');
    appCache.clear('vendors_');

    logAuditEvent({
      entityType: 'vendor',
      action: 'import',
      actorId: currentUserId,
      metadata: {
        mode: 'price_bank_fix',
        count: updatedCount,
        price_count: priceUpdatedCount,
        bank_count: bankUpdatedCount,
        files_count: filesCount,
      },
    });

    notifyDbChange('vendors', 'UPDATE');
  }

  return {
    updatedCount,
    priceUpdatedCount,
    bankUpdatedCount,
    failed,
  };
}
