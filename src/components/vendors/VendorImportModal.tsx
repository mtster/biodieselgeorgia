import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  FileSpreadsheet, X, Upload, CheckCircle, Loader2, Users, MapPin, 
  AlertCircle, ChevronRight, Info, Sparkles, Check, Database, Compass, Home,
  ArrowLeft, Wrench
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  saveCity,
  saveDistrict,
  saveDirection,
  saveWarehouse,
  isUnprefixedDefaultCity,
  cleanCityCodePrefix,
  normalizeCityCodePrefix,
  resolveEffectiveCityCodePrefix,
  hasActiveVendorsWithPrefix,
} from '../../services/lookupService';
import { saveUser } from '../../services/userService';
import { saveVendor, getVendors, generateUuid } from '../../services/vendorService';
import { logAuditEvent } from '../../services/historyService';
import { City, District, Direction, User, Vendor, Warehouse } from '../../types';
import { isSupabaseConfigured, supabase } from '../../lib/db';
import {
  extractWorksheetGrid,
  findVendorHeaderRowIndex,
  normalizeExcelCompanyCode,
  parseExcelBankAccount,
  parseExcelPrice,
  parseExcelVendorStatus,
  resolveVendorColumnIndices,
} from '../../utils/vendorExcelParser';
import VendorPriceBankFixFlow from './VendorPriceBankFixFlow';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  warehouses: Warehouse[];
  users: User[];
  cities: City[];
  districts: District[];
  directions?: Direction[];
  currentUser: User;
  onComplete: () => void;
}

type ModalMode = 'choose' | 'import' | 'fix_price_bank';
type Step = 'upload' | 'scanning' | 'resolve' | 'check' | 'importing' | 'success';

interface ManagerFormState {
  name: string;
  email: string;
  personal_id: string;
  phone: string;
}

interface ExistingMatchingVendor {
  id?: string;
  trade_name: string;
  company_name: string;
  company_code: string;
  id_code: string;
}

interface CityMissingPrefix {
  id: string;
  name: string;
  inferredPrefix?: string;
}

const transliterateName = (name: string): string => {
  const geoToLat: Record<string, string> = {
    'ა': 'a', 'ბ': 'b', 'გ': 'g', 'დ': 'd', 'ე': 'e', 'ვ': 'v', 'ზ': 'z', 'თ': 't', 'ი': 'i',
    'კ': 'k', 'ლ': 'l', 'მ': 'm', 'ნ': 'n', 'ო': 'o', 'პ': 'p', 'ჟ': 'zh', 'რ': 'r', 'ს': 's',
    'ტ': 't', 'უ': 'u', 'ფ': 'p', 'ქ': 'k', 'ღ': 'gh', 'ყ': 'q', 'შ': 'sh', 'ჩ': 'ch', 'ც': 'ts',
    'ძ': 'dz', 'წ': 'ts', 'ჭ': 'ch', 'ხ': 'kh', 'ჯ': 'j', 'ჰ': 'h'
  };
  return name.split('').map(char => geoToLat[char] || char).join('').toLowerCase().replace(/\s+/g, '.');
};

export default function VendorImportModal({ 
  isOpen, onClose, warehouses, users, cities, districts, directions = [], currentUser, onComplete 
}: Props) {
  const [mode, setMode] = useState<ModalMode>('choose');
  const [isFixBusy, setIsFixBusy] = useState<boolean>(false);
  const [step, setStep] = useState<Step>('upload');
  const [file, setFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Local copies of lookups to survive in-session updates
  const [localCities, setLocalCities] = useState<City[]>(cities);
  const [localDistricts, setLocalDistricts] = useState<District[]>(districts);
  const [localDirections, setLocalDirections] = useState<Direction[]>(directions);
  const [localWarehouses, setLocalWarehouses] = useState<Warehouse[]>(warehouses);

  useEffect(() => { setLocalCities(cities); }, [cities]);
  useEffect(() => { setLocalDistricts(districts); }, [districts]);
  useEffect(() => { setLocalDirections(directions); }, [directions]);
  useEffect(() => { setLocalWarehouses(warehouses); }, [warehouses]);

  // Parsed sheet rows
  const [rawRows, setRawRows] = useState<any[]>([]);

  // Pre-flight scan outcomes for missing lookups
  const [missingCities, setMissingCities] = useState<string[]>([]);
  const [citiesMissingPrefix, setCitiesMissingPrefix] = useState<CityMissingPrefix[]>([]);
  const [cityPrefixInputs, setCityPrefixInputs] = useState<Record<string, string>>({});
  const [resolvedCityPrefixById, setResolvedCityPrefixById] = useState<Record<string, string>>({});
  const [prefixFormError, setPrefixFormError] = useState<string | null>(null);
  const [isValidatingPrefixes, setIsValidatingPrefixes] = useState<boolean>(false);
  const [missingDistricts, setMissingDistricts] = useState<{ city: string; district: string }[]>([]);
  const [missingDirections, setMissingDirections] = useState<string[]>([]);
  const [missingWarehouses, setMissingWarehouses] = useState<string[]>([]);
  const [missingManagers, setMissingManagers] = useState<string[]>([]);

  // Existing database vendor matches for re-import check phase
  const [matchingVendors, setMatchingVendors] = useState<ExistingMatchingVendor[]>([]);
  const [nonMatchingRows, setNonMatchingRows] = useState<any[]>([]);

  // Resolving maps: ExcelName -> DatabaseId/Name
  const [cityResolutionMap, setCityResolutionMap] = useState<Record<string, string>>({});
  const [districtResolutionMap, setDistrictResolutionMap] = useState<Record<string, string>>({});
  const [directionResolutionMap, setDirectionResolutionMap] = useState<Record<string, string>>({});
  const [warehouseResolutionMap, setWarehouseResolutionMap] = useState<Record<string, string>>({});
  const [managerResolutionMap, setManagerResolutionMap] = useState<Record<string, string>>({});

  // Manager interactive registration state
  const [currentManagerIdx, setCurrentManagerIdx] = useState<number>(0);
  const [managerForm, setManagerForm] = useState<ManagerFormState>({ name: '', email: '', personal_id: '', phone: '' });
  const [isCreatingManager, setIsCreatingManager] = useState<boolean>(false);

  // States for importing execution phase
  const [totalRows, setTotalRows] = useState<number>(0);
  const [processedRows, setProcessedRows] = useState<number>(0);
  const [progressMsg, setProgressMsg] = useState<string>('');
  const [importResults, setImportResults] = useState<{ vendors: number; contacts: number; comments: number }>({ vendors: 0, contacts: 0, comments: 0 });

  // Reset states upon reopening
  useEffect(() => {
    if (isOpen) {
      setMode('choose');
      setIsFixBusy(false);
      setStep('upload');
      setFile(null);
      setErrorMsg(null);
      setRawRows([]);
      setMissingCities([]);
      setCitiesMissingPrefix([]);
      setCityPrefixInputs({});
      setResolvedCityPrefixById({});
      setPrefixFormError(null);
      setIsValidatingPrefixes(false);
      setMissingDistricts([]);
      setMissingDirections([]);
      setMissingWarehouses([]);
      setMissingManagers([]);
      setMatchingVendors([]);
      setNonMatchingRows([]);
      setCityResolutionMap({});
      setDistrictResolutionMap({});
      setDirectionResolutionMap({});
      setWarehouseResolutionMap({});
      setManagerResolutionMap({});
      setCurrentManagerIdx(0);
      setProcessedRows(0);
      setTotalRows(0);
    }
  }, [isOpen]);

  // Handle individual manager pre-fill
  useEffect(() => {
    if (step === 'resolve' && missingManagers.length > 0 && currentManagerIdx < missingManagers.length) {
      const managerName = missingManagers[currentManagerIdx];
      const transliterated = transliterateName(managerName);
      setManagerForm({
        name: managerName,
        email: `${transliterated || 'manager' + Math.floor(Math.random() * 1000)}@biodiesel.ge`,
        personal_id: '3100' + Math.floor(1000000 + Math.random() * 9000000).toString(),
        phone: '59' + ['1', '2', '3', '4', '5', '7', '8', '9'][Math.floor(Math.random() * 8)] + Math.floor(100000 + Math.random() * 900000).toString()
      });
    }
  }, [step, missingManagers, currentManagerIdx]);

  if (!isOpen) return null;

  // File Selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setErrorMsg(null);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      setFile(droppedFile);
      setErrorMsg(null);
    }
  };

  // Pre-Flight Check Scan Logic
  const startPreFlightScan = () => {
    if (!file) {
      setErrorMsg('გთხოვთ ატვირთოთ Excel ფაილი დასაწყებად.');
      return;
    }

    setStep('scanning');
    setErrorMsg(null);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const buffer = evt.target?.result;
        const wb = XLSX.read(buffer, { type: 'array' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const { rows: data, colStart } = extractWorksheetGrid(ws);

        if (data.length <= 1) {
          throw new Error('ატვირთული Excel ფაილი ცარიელია ან არ გააჩნია სვეტების სათაურები.');
        }

        // Map headers using shared merged-cell-aware & duplicate-header-safe matcher
        const headerRowIdx = findVendorHeaderRowIndex(data);
        const { indices: headerIndices } = resolveVendorColumnIndices(data, headerRowIdx, colStart);

        // Ensure trade name header was mapped
        if (headerIndices['trade_name'] === undefined) {
          throw new Error('ვერ მოხერხდა "ობიექტის დასახელება" სვეტის იდენტიფიცირება Excel ფაილში. გთხოვთ შეამოწმოთ სვეტები.');
        }

        // Parse rows preserving exact price (GEL or 0 when empty) and exact bank_account ("" when empty)
        const parsedRowsClean = data.slice(headerRowIdx + 1).map((row: any, rIdx: number) => {
          const rawVal = (field: string) => {
            const idx = headerIndices[field];
            if (idx === undefined) return undefined;
            return row[idx];
          };
          const val = (field: string) => {
            const v = rawVal(field);
            if (v === undefined || v === null) return '';
            return v.toString().trim();
          };

          const parsedPrice = parseExcelPrice(rawVal('price_per_liter'));

          return {
            row_id: `row-${rIdx}`,
            trade_name: val('trade_name'),
            company_name: val('company_name') || val('trade_name'),
            id_code: val('id_code') || '204857392',
            address: val('address'),
            bank_account: parseExcelBankAccount(rawVal('bank_account')),
            price_per_liter: parsedPrice.isInvalid ? 0 : parsedPrice.value,
            city: val('city') || 'თბილისი',
            district: val('district') || 'ვაკე',
            direction: val('direction'),
            warehouse: val('warehouse'),
            company_code: normalizeExcelCompanyCode(rawVal('company_code')),
            email: val('email'),
            status: parseExcelVendorStatus(rawVal('status')),
            contact_cell: val('contact_cell'),
            accountant_cell: val('accountant_cell'),
            manager: val('manager'),
            operator: val('operator')
          };
        }).filter(r => r.trade_name !== '');

        setRawRows(parsedRowsClean);
        setErrorMsg(null);

        // Analyze missing lookup entries (deduplicated case-insensitively)
        const sheetCitiesMap = new Map<string, string>();
        parsedRowsClean.forEach(r => {
          const cTrim = (r.city || '').toString().trim();
          if (cTrim) {
            const key = cTrim.toLowerCase();
            if (!sheetCitiesMap.has(key)) sheetCitiesMap.set(key, cTrim);
          }
        });
        const sheetCities = Array.from(sheetCitiesMap.values());

        const sheetDistricts: { city: string; district: string }[] = [];
        parsedRowsClean.forEach(r => {
          if (r.city && r.district) {
            const exists = sheetDistricts.some(
              d => d.city.trim().toLowerCase() === r.city.trim().toLowerCase() &&
                   d.district.trim().toLowerCase() === r.district.trim().toLowerCase()
            );
            if (!exists) {
              sheetDistricts.push({ city: r.city, district: r.district });
            }
          }
        });
        const sheetDirections = Array.from(new Set(parsedRowsClean.map(r => r.direction).filter(Boolean))) as string[];
        const sheetWarehouses = Array.from(new Set(parsedRowsClean.map(r => r.warehouse).filter(Boolean))) as string[];
        const sheetManagers = Array.from(new Set(parsedRowsClean.map(r => r.manager).filter(Boolean))) as string[];

        // Map lowercases for matching checks
        const dbCityByLower = new Map<string, City>();
        localCities.forEach(c => {
          if (c && !c.is_deleted) {
            dbCityByLower.set(c.name.trim().toLowerCase(), c);
          }
        });
        const dbDistrictsLower = localDistricts.map(d => d.name.trim().toLowerCase());
        const dbDirectionsLower = localDirections.map(d => d.name.trim().toLowerCase());
        const dbWarehousesLower = localWarehouses.map(w => w.name.trim().toLowerCase());
        const dbUsersLower = users.map(u => u.name.trim().toLowerCase());

        const missingC = sheetCities.filter(sc => !dbCityByLower.has(sc.trim().toLowerCase()));
        const missingD = sheetDistricts.filter(sd => !dbDistrictsLower.includes(sd.district.trim().toLowerCase()));
        const missingDir = sheetDirections.filter(sdir => !dbDirectionsLower.includes(sdir.trim().toLowerCase()));
        const missingWh = sheetWarehouses.filter(sw => !dbWarehousesLower.includes(sw.trim().toLowerCase()));
        const missingM = sheetManagers.filter(sm => !dbUsersLower.includes(sm.trim().toLowerCase()));

        // Check existing non-Tbilisi cities in the Excel file that lack a configured code_prefix
        const existingWithoutPrefix: CityMissingPrefix[] = [];
        const seenExistingCityIds = new Set<string>();
        const initPrefixInputs: Record<string, string> = {};

        for (const sc of sheetCities) {
          const key = sc.trim().toLowerCase();
          const matchedCity = dbCityByLower.get(key);
          if (!matchedCity) {
            if (!isUnprefixedDefaultCity(sc)) {
              initPrefixInputs[key] = '';
            }
            continue;
          }
          if (seenExistingCityIds.has(matchedCity.id)) continue;
          seenExistingCityIds.add(matchedCity.id);

          if (isUnprefixedDefaultCity(matchedCity.name)) continue;

          const existingPrefix = cleanCityCodePrefix(matchedCity.code_prefix);
          if (!existingPrefix) {
            const inferredRaw = await resolveEffectiveCityCodePrefix(matchedCity.id, localCities);
            const cleanInferred = cleanCityCodePrefix(inferredRaw);
            existingWithoutPrefix.push({
              id: matchedCity.id,
              name: matchedCity.name,
              inferredPrefix: cleanInferred || undefined,
            });
            initPrefixInputs[matchedCity.name.trim().toLowerCase()] = cleanInferred || '';
          }
        }

        const initCityPrefixById: Record<string, string> = {};
        localCities.forEach(c => {
          if (c && !c.is_deleted && !isUnprefixedDefaultCity(c.name)) {
            const pref = cleanCityCodePrefix(c.code_prefix);
            if (pref) initCityPrefixById[c.id] = pref;
          }
        });

        setMissingCities(missingC);
        setCitiesMissingPrefix(existingWithoutPrefix);
        setCityPrefixInputs(initPrefixInputs);
        setResolvedCityPrefixById(initCityPrefixById);
        setPrefixFormError(null);
        setMissingDistricts(missingD);
        setMissingDirections(missingDir);
        setMissingWarehouses(missingWh);
        setMissingManagers(missingM);

        // Build default resolution mappings for existing lookups
        const initCityMap: Record<string, string> = {};
        localCities.forEach(c => {
          initCityMap[c.name.trim().toLowerCase()] = c.id;
          initCityMap[c.name.trim()] = c.id;
        });

        const initDistrictMap: Record<string, string> = {};
        localDistricts.forEach(d => {
          initDistrictMap[d.name.trim().toLowerCase()] = d.id;
          initDistrictMap[d.name.trim()] = d.id;
        });

        const initDirectionMap: Record<string, string> = {};
        localDirections.forEach(dir => {
          initDirectionMap[dir.name.trim().toLowerCase()] = dir.id;
          initDirectionMap[dir.name.trim()] = dir.id;
        });

        const initWarehouseMap: Record<string, string> = {};
        localWarehouses.forEach(w => {
          initWarehouseMap[w.name.trim().toLowerCase()] = w.id;
          initWarehouseMap[w.name.trim()] = w.id;
        });

        const initManagerMap: Record<string, string> = {};
        users.forEach(u => {
          initManagerMap[u.name.trim().toLowerCase()] = u.id;
          initManagerMap[u.name.trim()] = u.id;
        });

        setCityResolutionMap(initCityMap);
        setDistrictResolutionMap(initDistrictMap);
        setDirectionResolutionMap(initDirectionMap);
        setWarehouseResolutionMap(initWarehouseMap);
        setManagerResolutionMap(initManagerMap);

        // If lookups or city prefixes are missing, go to resolve step
        if (
          missingC.length > 0 ||
          existingWithoutPrefix.length > 0 ||
          missingD.length > 0 ||
          missingDir.length > 0 ||
          missingWh.length > 0 ||
          missingM.length > 0
        ) {
          setStep('resolve');
        } else {
          // All lookups & prefixes exist! Calculate matching records in DB and proceed to Check modal
          await prepareCheckStep(parsedRowsClean, initCityMap, initDistrictMap, initDirectionMap, initWarehouseMap, initManagerMap);
        }

      } catch (err: any) {
        console.error(err);
        setErrorMsg(err.message || 'დაფიქსირდა შეცდომა Excel ფაილის წაკითხვისას.');
        setStep('upload');
      }
    };

    reader.onerror = () => {
      setErrorMsg('ფაილის წაკითხვა ვერ მოხერხდა.');
      setStep('upload');
    };
    reader.readAsArrayBuffer(file);
  };

  // Prepare Check Step: Query existing database records to calculate duplicates/matches (strictly by company_code)
  const prepareCheckStep = async (
    allRows: any[],
    cityMap: Record<string, string>,
    districtMap: Record<string, string>,
    directionMap: Record<string, string>,
    whMap: Record<string, string>,
    managerMap: Record<string, string>
  ) => {
    const hasAnyCompanyCode = allRows.some(r => Boolean((r.company_code || '').toString().trim()));

    const matches: ExistingMatchingVendor[] = [];
    const nonMatches: any[] = [];

    if (!hasAnyCompanyCode) {
      // Without company codes, we cannot reliably match rows against existing DB vendors — import all rows directly
      nonMatches.push(...allRows);
    } else {
      setProgressMsg('მოწმდება ბაზაში არსებული ჩანაწერები...');

      let dbVendors: ExistingMatchingVendor[] = [];
      if (isSupabaseConfigured && supabase) {
        try {
          const pageSize = 1000;
          let offset = 0;
          while (true) {
            const { data, error } = await supabase
              .from('vendors')
              .select('id, id_code, company_name, trade_name, company_code')
              .eq('is_deleted', false)
              .not('company_code', 'is', null)
              .order('id', { ascending: true })
              .range(offset, offset + pageSize - 1);
            if (error) break;
            const batch = (data || []) as ExistingMatchingVendor[];
            dbVendors.push(...batch);
            if (batch.length < pageSize) break;
            offset += pageSize;
          }
        } catch (err) {
          console.warn('Failed to query existing vendors directly from Supabase', err);
        }
      }
      if (dbVendors.length === 0) {
        try {
          const allDb = await getVendors();
          dbVendors = allDb.map(v => ({
            id: v.id,
            id_code: v.id_code || '',
            company_name: v.company_name || v.trade_name || '',
            trade_name: v.trade_name || '',
            company_code: v.company_code || ''
          }));
        } catch (err) {
          console.warn('Failed to query existing vendors', err);
        }
      }

      const dbByCodeLower = new Map<string, ExistingMatchingVendor>();
      for (const v of dbVendors) {
        const c = (v.company_code || '').toString().trim().toLowerCase();
        if (c && !dbByCodeLower.has(c)) {
          dbByCodeLower.set(c, v);
        }
      }

      const seenBatchCodes = new Set<string>();

      allRows.forEach(row => {
        const codeStr = (row.company_code || '').toString().trim().toLowerCase();

        // Only check duplicates when the row explicitly has a company_code; never match by id_code
        if (!codeStr) {
          nonMatches.push(row);
          return;
        }

        const matchedInDb = dbByCodeLower.get(codeStr);
        const isDuplicateInBatch = seenBatchCodes.has(codeStr);

        if (matchedInDb || isDuplicateInBatch) {
          matches.push({
            id: matchedInDb?.id || `dup-${Math.random().toString(36).substring(2, 8)}`,
            trade_name: row.trade_name,
            company_name: row.company_name || matchedInDb?.company_name || '',
            company_code: row.company_code || matchedInDb?.company_code || '',
            id_code: row.id_code || matchedInDb?.id_code || ''
          });
        } else {
          nonMatches.push(row);
        }

        seenBatchCodes.add(codeStr);
      });
    }

    setMatchingVendors(matches);
    setNonMatchingRows(nonMatches);
    setCityResolutionMap(cityMap);
    setDistrictResolutionMap(districtMap);
    setDirectionResolutionMap(directionMap);
    setWarehouseResolutionMap(whMap);
    setManagerResolutionMap(managerMap);

    setStep('check');
  };

  // Interactive lookups auto-creation & city prefix saving
  const handleResolveAndProceedList = async (resolveEntries: boolean) => {
    const newNonTbilisiCities = resolveEntries
      ? missingCities.filter(c => !isUnprefixedDefaultCity(c))
      : [];
    const citiesToValidate: Array<{ name: string; existingCity: City | null }> = [
      ...newNonTbilisiCities.map(name => ({ name, existingCity: null })),
      ...citiesMissingPrefix.map(c => ({
        name: c.name,
        existingCity: localCities.find(lc => lc.id === c.id) || null,
      })),
    ];

    if (citiesToValidate.length > 0) {
      setIsValidatingPrefixes(true);
      setPrefixFormError(null);
      try {
        const missingNames: string[] = [];
        const seenEnteredPrefixes = new Map<string, string>();

        for (const item of citiesToValidate) {
          const key = item.name.trim().toLowerCase();
          const cleaned = cleanCityCodePrefix(cityPrefixInputs[key]);
          if (!cleaned) {
            missingNames.push(item.name);
            continue;
          }

          if (seenEnteredPrefixes.has(cleaned)) {
            setPrefixFormError(
              `პრეფიქსი "${cleaned}" მეორდება (${seenEnteredPrefixes.get(cleaned)}, ${item.name}). თითოეულ ქალაქს უნდა ჰქონდეს უნიკალური პრეფიქსი.`
            );
            return;
          }
          seenEnteredPrefixes.set(cleaned, item.name);

          const conflictingCity = localCities.find(
            c =>
              c &&
              !c.is_deleted &&
              c.id !== item.existingCity?.id &&
              cleanCityCodePrefix(c.code_prefix) === cleaned
          );
          if (conflictingCity) {
            setPrefixFormError(
              `პრეფიქსი "${cleaned}" უკვე გამოყენებულია ქალაქზე "${conflictingCity.name}". გთხოვთ აირჩიოთ სხვა პრეფიქსი ქალაქისთვის "${item.name}".`
            );
            return;
          }
        }

        if (missingNames.length > 0) {
          setPrefixFormError(
            `გთხოვთ მიუთითოთ კოდის პრეფიქსი ყველა ქალაქისთვის: ${missingNames.join(', ')}`
          );
          return;
        }

        // Verify none of the entered prefixes collide with active vendors belonging to a different city
        for (const item of citiesToValidate) {
          const key = item.name.trim().toLowerCase();
          const cleaned = cleanCityCodePrefix(cityPrefixInputs[key]);
          const hasConflict = await hasActiveVendorsWithPrefix(cleaned, {
            excludeCity: item.existingCity,
          });
          if (hasConflict) {
            setPrefixFormError(
              `პრეფიქსით "${cleaned}" უკვე არსებობს ჩანაწერები სხვა ქალაქში. გთხოვთ მიუთითოთ სხვა პრეფიქსი ქალაქისთვის "${item.name}".`
            );
            return;
          }
        }
      } finally {
        setIsValidatingPrefixes(false);
      }
    }

    setPrefixFormError(null);
    setStep('scanning');
    
    let resolvedCityIds = { ...cityResolutionMap };
    let resolvedDistrictIds = { ...districtResolutionMap };
    let resolvedDirectionIds = { ...directionResolutionMap };
    let resolvedWarehouseIds = { ...warehouseResolutionMap };
    let nextLocalCities = [...localCities];
    const nextCityPrefixById: Record<string, string> = { ...resolvedCityPrefixById };

    try {
      // Save prefixes onto existing non-Tbilisi cities that were missing a prefix
      if (citiesMissingPrefix.length > 0) {
        setProgressMsg('ინახება ქალაქების კოდის პრეფიქსები...');
        for (const item of citiesMissingPrefix) {
          const existingCity = nextLocalCities.find(c => c.id === item.id);
          const cleanedPref = cleanCityCodePrefix(cityPrefixInputs[item.name.trim().toLowerCase()]);
          if (existingCity && cleanedPref) {
            const savedC = await saveCity(
              { ...existingCity, code_prefix: cleanedPref },
              'import',
              currentUser?.id,
              { skipAudit: true }
            );
            nextLocalCities = nextLocalCities.map(c => (c.id === savedC.id ? savedC : c));
            nextCityPrefixById[savedC.id] = cleanedPref;
          }
        }
      }

      if (resolveEntries) {
        setProgressMsg('იქმნება ახალი დამხმარე ჩანაწერები (created_by: "import")...');
        // Cities
        const newCitiesList: City[] = [];
        for (const cityName of missingCities) {
          const cityPref = isUnprefixedDefaultCity(cityName)
            ? null
            : cleanCityCodePrefix(cityPrefixInputs[cityName.trim().toLowerCase()]) || null;
          const savedC = await saveCity({
            id: '',
            name: cityName,
            code_prefix: cityPref,
            created_by: 'import',
            is_deleted: false
          }, 'import', currentUser?.id, { skipAudit: true });
          resolvedCityIds[cityName.trim().toLowerCase()] = savedC.id;
          resolvedCityIds[cityName.trim()] = savedC.id;
          if (cityPref) {
            nextCityPrefixById[savedC.id] = cityPref;
          }
          newCitiesList.push(savedC);
        }
        if (newCitiesList.length > 0) {
          nextLocalCities = [...nextLocalCities, ...newCitiesList];
        }

        // Districts
        const newDistrictsList: District[] = [];
        for (const distInfo of missingDistricts) {
          const parentCityLower = distInfo.city.trim().toLowerCase();
          const cityId = resolvedCityIds[parentCityLower] || resolvedCityIds[distInfo.city] || '';
          const distTrim = distInfo.district.trim();
          const distLower = distTrim.toLowerCase();

          if (cityId && distTrim) {
            const existingInCity = localDistricts.find(d => d.city_id === cityId && d.name.trim().toLowerCase() === distLower);
            const savedD = existingInCity || await saveDistrict({
              id: '',
              city_id: cityId,
              name: distTrim,
              created_by: 'import'
            }, 'import', currentUser?.id, { skipAudit: true });
            resolvedDistrictIds[`${cityId}::${distLower}`] = savedD.id;
            resolvedDistrictIds[distLower] = savedD.id;
            resolvedDistrictIds[distTrim] = savedD.id;
            if (!existingInCity) newDistrictsList.push(savedD);
          }
        }
        if (newDistrictsList.length > 0) {
          setLocalDistricts(prev => [...prev, ...newDistrictsList]);
        }

        // Directions (bound to inferred city from matching import rows)
        const newDirectionsList: Direction[] = [];
        for (const dirName of missingDirections) {
          const dirTrim = dirName.trim();
          const dirLower = dirTrim.toLowerCase();
          const matchingRow = rawRows.find(
            row => (row.direction || '').toString().trim().toLowerCase() === dirLower && (row.city || '').toString().trim()
          );
          const matchingCityRaw = (matchingRow?.city || '').toString().trim();
          const cityId = matchingCityRaw
            ? (resolvedCityIds[matchingCityRaw.toLowerCase()] || resolvedCityIds[matchingCityRaw] || '')
            : '';
          const savedDir = await saveDirection({
            id: '',
            city_id: cityId || null,
            name: dirTrim,
            created_by: 'import',
            is_deleted: false
          }, 'import', currentUser?.id, { skipAudit: true });
          if (cityId) {
            resolvedDirectionIds[`${cityId}::${dirLower}`] = savedDir.id;
          }
          resolvedDirectionIds[dirLower] = savedDir.id;
          resolvedDirectionIds[dirTrim] = savedDir.id;
          newDirectionsList.push(savedDir);
        }
        if (newDirectionsList.length > 0) {
          setLocalDirections(prev => [...prev, ...newDirectionsList]);
        }

        // Warehouses
        const newWarehousesList: Warehouse[] = [];
        for (const whName of missingWarehouses) {
          const savedWh = await saveWarehouse({
            id: '',
            name: whName,
            created_by: 'import',
            is_deleted: false
          }, 'import', currentUser?.id, { skipAudit: true });
          resolvedWarehouseIds[whName.trim().toLowerCase()] = savedWh.id;
          resolvedWarehouseIds[whName.trim()] = savedWh.id;
          newWarehousesList.push(savedWh);
        }
        if (newWarehousesList.length > 0) {
          setLocalWarehouses(prev => [...prev, ...newWarehousesList]);
        }
      }

      setLocalCities(nextLocalCities);
      setResolvedCityPrefixById(nextCityPrefixById);
    } catch (e) {
      console.error('Error auto-creating lookups:', e);
    }

    setMissingCities([]);
    setCitiesMissingPrefix([]);
    setMissingDistricts([]);
    setMissingDirections([]);
    setMissingWarehouses([]);

    setCurrentManagerIdx(0);
    
    if (missingManagers.length === 0) {
      await prepareCheckStep(rawRows, resolvedCityIds, resolvedDistrictIds, resolvedDirectionIds, resolvedWarehouseIds, managerResolutionMap);
    } else {
      setCityResolutionMap(resolvedCityIds);
      setDistrictResolutionMap(resolvedDistrictIds);
      setDirectionResolutionMap(resolvedDirectionIds);
      setWarehouseResolutionMap(resolvedWarehouseIds);
      setStep('resolve');
    }
  };

  // Interactive User/Manager Creation
  const handleCreateManager = async () => {
    if (!managerForm.name.trim() || !managerForm.email.trim()) {
      alert('მიუთითეთ სახელი და ელ.ფოსტა');
      return;
    }
    setIsCreatingManager(true);
    try {
      const userPayload: User = {
        id: '',
        email: managerForm.email,
        password: 'Georgia2026!',
        name: managerForm.name,
        personal_id: managerForm.personal_id,
        phone: managerForm.phone,
        role: 'purchasing_head',
        permissions: {},
        created_at: new Date().toISOString()
      };

      const createdUser = await saveUser(userPayload, 'import', { skipAudit: true });
      
      setManagerResolutionMap(prev => ({
        ...prev,
        [managerForm.name.trim().toLowerCase()]: createdUser.id,
        [managerForm.name.trim()]: createdUser.id
      }));

      setCurrentManagerIdx(prev => prev + 1);
    } catch (e: any) {
      console.error(e);
      alert(`⚠️ მენეჯერის შექმნა ვერ მოხერხდა: ${e.message}`);
    } finally {
      setIsCreatingManager(false);
    }
  };

  const handleSkipManager = () => {
    const skippedName = missingManagers[currentManagerIdx];
    setManagerResolutionMap(prev => ({
      ...prev,
      [skippedName.trim().toLowerCase()]: '',
      [skippedName.trim()]: ''
    }));
    setCurrentManagerIdx(prev => prev + 1);
  };

  const handleSkipAllManagersAndProceed = async () => {
    const finalManagersMap = { ...managerResolutionMap };
    missingManagers.slice(currentManagerIdx).forEach(mgr => {
      finalManagersMap[mgr.trim().toLowerCase()] = '';
      finalManagersMap[mgr.trim()] = '';
    });
    setManagerResolutionMap(finalManagersMap);
    await prepareCheckStep(rawRows, cityResolutionMap, districtResolutionMap, directionResolutionMap, warehouseResolutionMap, finalManagersMap);
  };

  const handleAcceptManagersAndProceedToCheck = async () => {
    await prepareCheckStep(rawRows, cityResolutionMap, districtResolutionMap, directionResolutionMap, warehouseResolutionMap, managerResolutionMap);
  };

  // Execute Import: Imports new (non-duplicate) rows with created_by="import"
  const startImportingExecution = async () => {
    const rowsToImport = nonMatchingRows;
    if (rowsToImport.length === 0) {
      return;
    }
    
    setStep('importing');
    setTotalRows(rowsToImport.length);
    setProcessedRows(0);
    setProgressMsg('მზადდება მონაცემები იმპორტისთვის (created_by = "import")...');

    let importCount = 0;
    let contactsCount = 0;
    let commentsCount = 0;

    const batchSize = 50;

    try {
      // Ensure every non-empty city, district, and direction in rowsToImport resolves to a real DB ID
      const effectiveCityMap: Record<string, string> = { ...cityResolutionMap };
      const effectiveDistrictMap: Record<string, string> = { ...districtResolutionMap };
      const effectiveDirectionMap: Record<string, string> = { ...directionResolutionMap };

      const knownCities = [...localCities];
      knownCities.forEach(c => {
        const lower = c.name.trim().toLowerCase();
        if (!effectiveCityMap[lower]) effectiveCityMap[lower] = c.id;
        if (!effectiveCityMap[c.name.trim()]) effectiveCityMap[c.name.trim()] = c.id;
      });

      const knownDistricts = [...localDistricts];
      knownDistricts.forEach(d => {
        const lower = d.name.trim().toLowerCase();
        if (d.city_id) effectiveDistrictMap[`${d.city_id}::${lower}`] = d.id;
        if (!effectiveDistrictMap[lower]) effectiveDistrictMap[lower] = d.id;
        if (!effectiveDistrictMap[d.name.trim()]) effectiveDistrictMap[d.name.trim()] = d.id;
      });

      const knownDirections = [...localDirections];
      knownDirections.forEach(dir => {
        const lower = dir.name.trim().toLowerCase();
        if (dir.city_id) effectiveDirectionMap[`${dir.city_id}::${lower}`] = dir.id;
        if (!effectiveDirectionMap[lower]) effectiveDirectionMap[lower] = dir.id;
        if (!effectiveDirectionMap[dir.name.trim()]) effectiveDirectionMap[dir.name.trim()] = dir.id;
      });

      const effectiveCityPrefixById: Record<string, string> = { ...resolvedCityPrefixById };
      knownCities.forEach(c => {
        if (c && !c.is_deleted && !isUnprefixedDefaultCity(c.name)) {
          const pref = cleanCityCodePrefix(c.code_prefix);
          if (pref && !effectiveCityPrefixById[c.id]) {
            effectiveCityPrefixById[c.id] = pref;
          }
        }
      });

      const createdCitiesBatch: City[] = [];
      const createdDistrictsBatch: District[] = [];
      const createdDirectionsBatch: Direction[] = [];

      for (const r of rowsToImport) {
        const rawCity = (r.city || '').toString().trim();
        let resolvedCId = '';
        if (rawCity) {
          const cLower = rawCity.toLowerCase();
          resolvedCId = effectiveCityMap[cLower] || effectiveCityMap[rawCity] || '';
          if (!resolvedCId) {
            const fallbackPref = isUnprefixedDefaultCity(rawCity)
              ? null
              : cleanCityCodePrefix(cityPrefixInputs[cLower]) || null;
            const savedC = await saveCity({ id: '', name: rawCity, code_prefix: fallbackPref, created_by: 'import', is_deleted: false }, 'import', currentUser?.id, { skipAudit: true });
            resolvedCId = savedC.id;
            effectiveCityMap[cLower] = savedC.id;
            effectiveCityMap[rawCity] = savedC.id;
            if (fallbackPref) effectiveCityPrefixById[savedC.id] = fallbackPref;
            knownCities.push(savedC);
            createdCitiesBatch.push(savedC);
          }
        }

        const rawDistrict = (r.district || '').toString().trim();
        if (rawDistrict) {
          const dLower = rawDistrict.toLowerCase();
          const scopedKey = resolvedCId ? `${resolvedCId}::${dLower}` : '';
          let resolvedDId = (scopedKey ? effectiveDistrictMap[scopedKey] : '') || '';
          if (!resolvedDId) {
            const existingD = knownDistricts.find(d =>
              d.name.trim().toLowerCase() === dLower && (!resolvedCId || d.city_id === resolvedCId)
            );
            if (existingD) {
              resolvedDId = existingD.id;
            } else if (resolvedCId) {
              const savedD = await saveDistrict({ id: '', city_id: resolvedCId, name: rawDistrict, created_by: 'import' }, 'import', currentUser?.id, { skipAudit: true });
              resolvedDId = savedD.id;
              knownDistricts.push(savedD);
              createdDistrictsBatch.push(savedD);
            }
          }
          if (resolvedDId) {
            if (scopedKey) effectiveDistrictMap[scopedKey] = resolvedDId;
            if (!effectiveDistrictMap[dLower]) effectiveDistrictMap[dLower] = resolvedDId;
            if (!effectiveDistrictMap[rawDistrict]) effectiveDistrictMap[rawDistrict] = resolvedDId;
          }
        }

        const rawDir = (r.direction || '').toString().trim();
        if (rawDir) {
          const dirLower = rawDir.toLowerCase();
          const scopedDirKey = resolvedCId ? `${resolvedCId}::${dirLower}` : '';
          let resolvedDirId = (scopedDirKey ? effectiveDirectionMap[scopedDirKey] : '') || '';
          if (!resolvedDirId) {
            const existingDir = knownDirections.find(d =>
              d.name.trim().toLowerCase() === dirLower && (!resolvedCId || !d.city_id || d.city_id === resolvedCId)
            );
            if (existingDir) {
              resolvedDirId = existingDir.id;
            } else {
              const savedDir = await saveDirection({
                id: '',
                city_id: resolvedCId || null,
                name: rawDir,
                created_by: 'import',
                is_deleted: false
              }, 'import', currentUser?.id, { skipAudit: true });
              resolvedDirId = savedDir.id;
              knownDirections.push(savedDir);
              createdDirectionsBatch.push(savedDir);
            }
          }
          if (resolvedDirId) {
            if (scopedDirKey) effectiveDirectionMap[scopedDirKey] = resolvedDirId;
            if (!effectiveDirectionMap[dirLower]) effectiveDirectionMap[dirLower] = resolvedDirId;
            if (!effectiveDirectionMap[rawDir]) effectiveDirectionMap[rawDir] = resolvedDirId;
          }
        }
      }

      if (createdCitiesBatch.length > 0) setLocalCities(prev => [...prev, ...createdCitiesBatch]);
      if (createdDistrictsBatch.length > 0) setLocalDistricts(prev => [...prev, ...createdDistrictsBatch]);
      if (createdDirectionsBatch.length > 0) setLocalDirections(prev => [...prev, ...createdDirectionsBatch]);

      const defaultCityId = knownCities.find(c => c.name.trim() === 'თბილისი')?.id || knownCities[0]?.id || '';

      // Pre-allocate sequential city-prefixed company codes synchronously before parallel batch saves
      const assignedCodeByRowId = new Map<string, string>();
      const needsAutoCodes = rowsToImport.some(r => !(r.company_code || '').toString().trim());

      if (needsAutoCodes) {
        setProgressMsg('მზადდება კომპანიის კოდების თანმიმდევრული მინიჭება...');

        const activeCodesLower: string[] = [];
        if (isSupabaseConfigured && supabase) {
          try {
            const pageSize = 1000;
            let offset = 0;
            while (true) {
              const { data, error } = await supabase
                .from('vendors')
                .select('company_code')
                .eq('is_deleted', false)
                .not('company_code', 'is', null)
                .order('id', { ascending: true })
                .range(offset, offset + pageSize - 1);
              if (error) break;
              const batch = data || [];
              for (const item of batch) {
                const c = (item.company_code || '').toString().trim().toLowerCase();
                if (c) activeCodesLower.push(c);
              }
              if (batch.length < pageSize) break;
              offset += pageSize;
            }
          } catch (err) {
            console.warn('Failed to fetch active vendor company codes from Supabase:', err);
          }
        }

        if (activeCodesLower.length === 0) {
          try {
            const fallbackVendors = await getVendors();
            for (const v of fallbackVendors) {
              if (v.is_deleted) continue;
              const c = (v.company_code || '').toString().trim().toLowerCase();
              if (c) activeCodesLower.push(c);
            }
          } catch (err) {
            console.warn('Failed to load fallback vendor codes:', err);
          }
        }

        // Include explicit codes already present in this import batch so auto-assigned codes never collide
        for (const r of rowsToImport) {
          const explicit = (r.company_code || '').toString().trim().toLowerCase();
          if (explicit) activeCodesLower.push(explicit);
        }

        const usedExactCodesLower = new Set<string>(activeCodesLower);
        const usedNumbersByPrefix = new Map<string, Set<number>>();
        const nextCursorByPrefix = new Map<string, number>();

        const getUsedNumbersForPrefix = (normalizedPrefix: string): Set<number> => {
          const existing = usedNumbersByPrefix.get(normalizedPrefix);
          if (existing) return existing;
          const numSet = new Set<number>();
          for (const raw of activeCodesLower) {
            if (!normalizedPrefix) {
              if (/^\d{1,12}$/.test(raw)) {
                const parsed = parseInt(raw, 10);
                if (parsed > 0) numSet.add(parsed);
              }
            } else if (raw.startsWith(normalizedPrefix)) {
              const suffix = raw.slice(normalizedPrefix.length);
              if (/^\d{1,12}$/.test(suffix)) {
                const parsed = parseInt(suffix, 10);
                if (parsed > 0) numSet.add(parsed);
              }
            }
          }
          usedNumbersByPrefix.set(normalizedPrefix, numSet);
          return numSet;
        };

        const allocateNextCode = (normalizedPrefix: string): string => {
          const numSet = getUsedNumbersForPrefix(normalizedPrefix);
          let candidate = nextCursorByPrefix.get(normalizedPrefix) || 1;
          while (numSet.has(candidate) || usedExactCodesLower.has(`${normalizedPrefix}${candidate}`)) {
            candidate++;
          }
          numSet.add(candidate);
          nextCursorByPrefix.set(normalizedPrefix, candidate + 1);
          const assigned = `${normalizedPrefix}${candidate}`;
          usedExactCodesLower.add(assigned);
          return assigned;
        };

        const knownCityById = new Map<string, City>();
        knownCities.forEach(c => {
          if (c && c.id) knownCityById.set(c.id, c);
        });

        for (const row of rowsToImport) {
          const cleanCode = (row.company_code || '').toString().trim();
          if (cleanCode) {
            assignedCodeByRowId.set(row.row_id, cleanCode);
            continue;
          }

          const cityTrim = (row.city || '').toString().trim();
          const mappedCityId = (cityTrim ? (effectiveCityMap[cityTrim.toLowerCase()] || effectiveCityMap[cityTrim]) : '') || defaultCityId;
          const cityObj = mappedCityId ? knownCityById.get(mappedCityId) : undefined;
          const resolvedCityName = cityObj?.name || cityTrim;

          let normalizedPrefix = '';
          if (!isUnprefixedDefaultCity(resolvedCityName)) {
            const rawPrefix =
              (mappedCityId ? effectiveCityPrefixById[mappedCityId] : '') ||
              cityObj?.code_prefix ||
              cityPrefixInputs[resolvedCityName.trim().toLowerCase()] ||
              '';
            normalizedPrefix = normalizeCityCodePrefix(rawPrefix);
          }

          assignedCodeByRowId.set(row.row_id, allocateNextCode(normalizedPrefix));
        }
      }

      for (let i = 0; i < rowsToImport.length; i += batchSize) {
        const batchRows = rowsToImport.slice(i, i + batchSize);
        setProgressMsg(`პროცესინგი: იგზავნება ${i + 1}-დან ${Math.min(i + batchSize, rowsToImport.length)}-მდე ჩანაწერი Gemini API-ში...`);

        const payloadRows = batchRows.map(r => ({
          row_id: r.row_id,
          contact_cell: r.contact_cell || '',
          accountant_cell: r.accountant_cell || ''
        }));

        let geminiParsedList: any[] = [];
        
        // Try Express API first, fallback to Supabase Edge Function
        try {
          const res = await fetch('/api/import-excel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rows: payloadRows })
          });
          if (res.ok) {
            const resData = await res.json();
            geminiParsedList = resData.data || [];
          } else {
            throw new Error(`Express API status ${res.status}`);
          }
        } catch (expressErr) {
          console.warn('Falling back to Supabase Edge Function for Gemini parse', expressErr);
          const supabaseUrl = String((import.meta as any).env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
          const supabaseKey = (import.meta as any).env.VITE_SUPABASE_ANON_KEY || '';

          const sessionRes = supabase ? await supabase.auth.getSession() : null;
          const accessToken = sessionRes?.data?.session?.access_token || '';

          const edgeRes = await fetch(`${supabaseUrl}/functions/v1/import-excel`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': supabaseKey,
              'Authorization': `Bearer ${accessToken}`
            },
            body: JSON.stringify({ rows: payloadRows })
          });

          if (edgeRes.ok) {
            const resData = await edgeRes.json();
            geminiParsedList = resData.data || [];
          } else {
            console.warn('Edge function failed, continuing with basic extraction');
          }
        }

        const aiMap: Record<string, any> = {};
        geminiParsedList.forEach(item => {
          if (item.row_id) {
            aiMap[item.row_id] = item;
          }
        });

        setProgressMsg(`ბაზაში იწერება დამუშავებული ${batchRows.length} მიმწოდებელი...`);

        await Promise.all(batchRows.map(async (row) => {
          const aiExtract = aiMap[row.row_id] || { contacts: [], comments: [] };

          const cityTrim = (row.city || '').toString().trim();
          const mappedCityId = (cityTrim ? (effectiveCityMap[cityTrim.toLowerCase()] || effectiveCityMap[cityTrim]) : '') || defaultCityId;

          const distTrim = (row.district || '').toString().trim();
          const distLower = distTrim.toLowerCase();
          const mappedDistrictId = distTrim
            ? ((mappedCityId ? effectiveDistrictMap[`${mappedCityId}::${distLower}`] : '') || effectiveDistrictMap[distLower] || effectiveDistrictMap[distTrim] || '')
            : '';

          const dirTrim = (row.direction || '').toString().trim();
          const dirLower = dirTrim.toLowerCase();
          const mappedDirectionId = dirTrim
            ? ((mappedCityId ? effectiveDirectionMap[`${mappedCityId}::${dirLower}`] : '') || effectiveDirectionMap[dirLower] || effectiveDirectionMap[dirTrim] || null)
            : null;
          
          const mappedWarehouseId = warehouseResolutionMap[(row.warehouse || '').trim().toLowerCase()] || warehouseResolutionMap[(row.warehouse || '').trim()] || (localWarehouses[0]?.id || '');

          const mappedManagerId = managerResolutionMap[(row.manager || '').trim().toLowerCase()] || managerResolutionMap[(row.manager || '').trim()] || currentUser.id;
          
          const mappedOperatorId = managerResolutionMap[(row.operator || '').trim().toLowerCase()] || managerResolutionMap[(row.operator || '').trim()] || currentUser.id;

          const contactsList = (aiExtract.contacts || []).map((c: any, cIdx: number) => ({
            id: generateUuid(),
            name: c.name || 'კონტაქტი',
            phone: c.phone || '',
            position: c.position || 'other',
            note: c.note || '',
            is_default: c.is_default !== undefined ? c.is_default : (cIdx === 0),
            sort_order: cIdx + 1,
            created_by: 'import',
            is_deleted: false
          }));

          const commentsList: Vendor['comments'] = [];

          const newVendorId = generateUuid();
          const cleanCode = (row.company_code || '').toString().trim();
          const assignedCode = assignedCodeByRowId.get(row.row_id) || '';
          const uniqueCompCode = cleanCode || assignedCode || `CC-${newVendorId.slice(-8)}`;

          const finalVendor: Vendor = {
            id: newVendorId,
            id_code: row.id_code || '204857392',
            company_name: row.company_name || row.trade_name,
            trade_name: row.trade_name,
            company_code: uniqueCompCode,
            bank_account: row.bank_account || '',
            city: mappedCityId,
            district: mappedDistrictId,
            address: row.address || 'Imported Address',
            price_per_liter: typeof row.price_per_liter === 'number' && !isNaN(row.price_per_liter) ? row.price_per_liter : 0,
            warehouse_id: mappedWarehouseId,
            manager_id: mappedManagerId,
            operator_id: mappedOperatorId,
            direction_id: mappedDirectionId,
            working_hours: '10:00 - 19:00',
            status: row.status || 'Active',
            barrels_amount: 0,
            is_deleted: false,
            created_by: 'import',
            email: row.email || '',
            contacts: contactsList,
            comments: commentsList,
            created_at: new Date().toISOString()
          };

          try {
            await saveVendor(finalVendor, 'import', currentUser?.id, currentUser?.role, { skipAudit: true });
            importCount++;
            contactsCount += contactsList.length;
            commentsCount += commentsList.length;
          } catch (rowErr) {
            console.warn('Individual vendor save warning during import:', row.company_code || row.trade_name, rowErr);
          }
        }));

        setProcessedRows(prev => Math.min(prev + batchRows.length, rowsToImport.length));
      }

      if (importCount > 0) {
        logAuditEvent({
          entityType: 'vendor',
          action: 'import',
          actorId: currentUser?.id,
          metadata: {
            count: importCount,
            contacts_count: contactsCount,
          },
        });
      }

      setImportResults({ vendors: importCount, contacts: contactsCount, comments: commentsCount });
      setStep('success');
      onComplete();

    } catch (e: any) {
      console.error('Core import process exception:', e);
      setErrorMsg(e.message || 'იმპორტის პროცესში მოხდა ტექნიკური შეცდომა.');
      setStep('upload');
    }
  };

  const modalNode = (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] z-[110] font-sans">
      <div
        className={`bg-white rounded-2xl w-full p-6 space-y-5 shadow-2xl border border-gray-100 flex flex-col max-h-[88vh] overflow-hidden animate-in zoom-in-95 duration-150 ${
          mode === 'fix_price_bank' ? 'max-w-4xl' : 'max-w-2xl'
        }`}
      >
        
        {/* HEADER AREA */}
        <div className="flex items-center justify-between border-b border-gray-100 pb-3 flex-shrink-0">
          <h3 className="font-extrabold text-sm text-gray-800 flex items-center gap-2">
            {mode === 'fix_price_bank' ? (
              <Wrench className="text-emerald-700" size={18} />
            ) : (
              <FileSpreadsheet className="text-emerald-700" size={18} />
            )}
            {mode === 'choose'
              ? 'იმპორტი Excel-იდან'
              : mode === 'fix_price_bank'
              ? 'ფასის და საბანკო ანგარიშის გასწორება'
              : 'მონაცემების იმპორტი ექსელიდან'}
          </h3>
          <button 
            onClick={onClose} 
            disabled={(mode === 'import' && (step === 'scanning' || step === 'importing')) || isFixBusy}
            className="text-gray-400 hover:text-gray-600 disabled:opacity-30 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* WIZARD SCREENS CONTAINER */}
        <div className="flex-1 overflow-y-auto pr-1">
          {/* INITIAL MODE SELECTION SCREEN */}
          {mode === 'choose' && (
            <div className="space-y-4 py-1 animate-in fade-in duration-150">
              <p className="text-xs text-gray-500">
                აირჩიეთ სასურველი ოპერაცია Excel ფაილებთან სამუშაოდ:
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('import');
                    setStep('upload');
                    setErrorMsg(null);
                  }}
                  className="group text-left p-5 rounded-2xl border border-gray-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-all cursor-pointer flex flex-col gap-3 shadow-xs"
                >
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100 flex items-center justify-center group-hover:bg-emerald-100 transition-colors">
                    <FileSpreadsheet size={20} />
                  </div>
                  <div className="space-y-1">
                    <h4 className="font-extrabold text-sm text-gray-900 group-hover:text-emerald-900">
                      იმპორტი
                    </h4>
                    <p className="text-xs text-gray-500 leading-relaxed">
                      ახალი მომწოდებლების, კონტაქტების და მონაცემების იმპორტი Excel ფაილიდან.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMode('fix_price_bank');
                    setErrorMsg(null);
                  }}
                  className="group text-left p-5 rounded-2xl border border-gray-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-all cursor-pointer flex flex-col gap-3 shadow-xs"
                >
                  <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-700 border border-sky-100 flex items-center justify-center group-hover:bg-sky-100 transition-colors">
                    <Wrench size={20} />
                  </div>
                  <div className="space-y-1">
                    <h4 className="font-extrabold text-sm text-gray-900 group-hover:text-emerald-900">
                      ფასის და საბანკო ანგარიშის გასწორება
                    </h4>
                    <p className="text-xs text-gray-500 leading-relaxed">
                      არსებული მომწოდებლების ფასის და საბანკო ანგარიშის განახლება ერთი ან რამდენიმე Excel ფაილიდან „კოდი“ სვეტით.
                    </p>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* MODE 2: BANK ACCOUNT & PRICE FIX WIZARD */}
          {mode === 'fix_price_bank' && (
            <VendorPriceBankFixFlow
              currentUser={currentUser}
              onBackToMenu={() => setMode('choose')}
              onClose={onClose}
              onBusyChange={setIsFixBusy}
            />
          )}

          {/* MODE 1: REGULAR VENDOR IMPORT WIZARD */}
          {mode === 'import' && (
          <>
          {errorMsg && (
            <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-800 rounded-xl p-3.5 text-xs animate-in slide-in-from-top-2 duration-200 mb-3">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <div>
                <strong className="block font-black">შეცდომა:</strong>
                <p className="font-medium mt-0.5">{errorMsg}</p>
              </div>
            </div>
          )}

          {/* SCREEN 1: FILE UPLOAD */}
          {step === 'upload' && (
            <div className="space-y-4">
              <div 
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-gray-200 hover:border-emerald-500 rounded-2xl p-8 flex flex-col items-center justify-center gap-3 bg-slate-50 hover:bg-emerald-50/10 cursor-pointer transition-all animate-in fade-in duration-200"
              >
                <input 
                  type="file" 
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept=".xlsx, .xls"
                  className="hidden" 
                />
                
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center">
                  <Upload size={22} />
                </div>

                <div className="text-center font-sans">
                  {file ? (
                    <div className="space-y-1">
                      <p className="text-xs font-black text-gray-800">{file.name}</p>
                      <p className="text-[10px] text-gray-400 font-bold">{(file.size / 1024).toFixed(1)} KB • დააჭირეთ შესაცვლელად</p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-xs font-black text-gray-700">ჩააგდეთ Excel ფაილი აქ ან დააჭირეთ ასარჩევად</p>
                      <p className="text-[10px] text-gray-400">ფაილის ტიპი: .xlsx, .xls</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between select-none font-sans flex-shrink-0 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setMode('choose');
                    setErrorMsg(null);
                  }}
                  className="px-4 py-2 border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-bold rounded-xl cursor-pointer inline-flex items-center gap-1.5"
                >
                  <ArrowLeft size={14} />
                  უკან
                </button>
                <button 
                  onClick={startPreFlightScan}
                  disabled={!file}
                  className="px-6 py-2 bg-emerald-800 hover:bg-emerald-950 disabled:bg-gray-100 disabled:text-gray-400 active:bg-emerald-900 text-white rounded-xl text-xs font-black transition flex items-center gap-1 cursor-pointer"
                >
                  შემოწმება
                  <ChevronRight size={14} className="mt-0.5" />
                </button>
              </div>
            </div>
          )}

          {/* SCREEN 2: SCANNING PROGRESS OVERLAY */}
          {step === 'scanning' && (
            <div className="py-12 flex flex-col items-center justify-center gap-4 text-center animate-in fade-in duration-200">
              <Loader2 className="animate-spin text-emerald-700" size={38} />
              <div className="space-y-1.5 font-sans">
                <h4 className="font-black text-sm text-gray-800">მიმდინარეობს შემოწმება...</h4>
                <p className="text-xs text-gray-500 max-w-sm">{progressMsg || 'ვეძებთ მონაცემთა ბაზაში არსებულ და დამხმარე ჩანაწერებს...'}</p>
              </div>
            </div>
          )}

          {/* SCREEN 3: RESOLVE MISSING ENTITIES WIZARD STEP */}
          {step === 'resolve' && (
            <div className="space-y-5 animate-in fade-in duration-250">
              
              {/* STAGE A: Cities, Prefixes, Districts, Directions, Warehouses Resolve Card */}
              {(missingCities.length > 0 || citiesMissingPrefix.length > 0 || missingDistricts.length > 0 || missingDirections.length > 0 || missingWarehouses.length > 0) ? (() => {
                const newCitiesNeedingPrefix = missingCities.filter(c => !isUnprefixedDefaultCity(c));
                const newUnprefixedCities = missingCities.filter(c => isUnprefixedDefaultCity(c));
                const hasCitiesNeedingPrefix = newCitiesNeedingPrefix.length > 0 || citiesMissingPrefix.length > 0;
                const onlyPrefixStep =
                  citiesMissingPrefix.length > 0 &&
                  missingCities.length === 0 &&
                  missingDistricts.length === 0 &&
                  missingDirections.length === 0 &&
                  missingWarehouses.length === 0;

                return (
                <div className="border border-amber-250 bg-amber-50 rounded-2xl p-4.5 space-y-4">
                  <div className="flex items-start gap-3">
                    <MapPin className="text-amber-800 shrink-0 mt-0.5" size={18} />
                    <div className="font-sans">
                      <h4 className="font-extrabold text-xs text-amber-950">
                        {onlyPrefixStep
                          ? 'ქალაქების კოდის პრეფიქსების შევსება'
                          : 'დამხმარე ჩანაწერების სინქრონიზაცია'}
                      </h4>
                      <p className="text-[11px] text-amber-800 mt-0.5">
                        {onlyPrefixStep
                          ? 'Excel-ში აღმოჩენილ ქალაქებს ბაზაში არ აქვთ მითითებული კოდის პრეფიქსი. გთხოვთ მიუთითოთ პრეფიქსები თანმიმდევრული კოდების მისანიჭებლად.'
                          : hasCitiesNeedingPrefix
                          ? 'Excel-ში აღმოჩნდა ახალი ჩანაწერები ან ქალაქები კოდის პრეფიქსის გარეშე. მიუთითეთ ქალაქების პრეფიქსები და დაადასტურეთ სინქრონიზაცია.'
                          : 'Excel-ში აღმოჩნდა ლოკაციები ან საწყობები, რომლებიც არ არსებობს საწყის მონაცემებში. გსურთ მათი ავტომატურად დამატება ბაზაში (created_by: "import")?'}
                      </p>
                    </div>
                  </div>

                  {prefixFormError && (
                    <div className="flex items-start gap-2 bg-red-50 border border-red-200 text-red-800 rounded-xl px-3 py-2.5 text-[11px] font-semibold font-sans">
                      <AlertCircle size={14} className="shrink-0 mt-0.5 text-red-600" />
                      <span>{prefixFormError}</span>
                    </div>
                  )}

                  {hasCitiesNeedingPrefix && (
                    <div className="bg-white/90 rounded-xl p-3 border border-amber-200/80 space-y-2.5 font-sans">
                      <div className="flex items-center justify-between border-b border-amber-100 pb-1.5">
                        <span className="text-[11px] font-extrabold text-amber-950">
                          ქალაქების კოდის პრეფიქსები
                        </span>
                        <span className="text-[10px] font-bold text-amber-700">
                          სავალდებულო (მაგ: b → b-1, b-2...)
                        </span>
                      </div>
                      <div className="max-h-48 overflow-y-auto space-y-2 pr-0.5">
                        {newCitiesNeedingPrefix.map(cityName => {
                          const key = cityName.trim().toLowerCase();
                          const val = cityPrefixInputs[key] || '';
                          const cleanPreview = cleanCityCodePrefix(val);
                          return (
                            <div
                              key={`new-city-${key}`}
                              className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-amber-50/50 border border-amber-100 rounded-xl px-3 py-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-1.5 h-1.5 bg-amber-500 rounded-full shrink-0" />
                                <span className="text-xs font-extrabold text-gray-900 truncate">{cityName}</span>
                                <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded shrink-0">
                                  ახალი ქალაქი
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  type="text"
                                  value={val}
                                  onChange={e => {
                                    const nextVal = e.target.value.toLowerCase().replace(/[\s-]+/g, '');
                                    setCityPrefixInputs(prev => ({ ...prev, [key]: nextVal }));
                                    if (prefixFormError) setPrefixFormError(null);
                                  }}
                                  placeholder="მაგ: b"
                                  maxLength={8}
                                  className="w-24 px-2.5 py-1.5 bg-white border border-gray-300 focus:border-emerald-600 focus:outline-none rounded-lg text-xs font-mono font-bold text-gray-900"
                                />
                                <span className="text-[10px] font-mono text-gray-500 w-16 text-right">
                                  {cleanPreview ? `${cleanPreview}-1` : '—'}
                                </span>
                              </div>
                            </div>
                          );
                        })}

                        {citiesMissingPrefix.map(cityItem => {
                          const key = cityItem.name.trim().toLowerCase();
                          const val = cityPrefixInputs[key] || '';
                          const cleanPreview = cleanCityCodePrefix(val);
                          return (
                            <div
                              key={`existing-city-${cityItem.id}`}
                              className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-slate-50/80 border border-amber-100 rounded-xl px-3 py-2"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                <span className="w-1.5 h-1.5 bg-emerald-600 rounded-full shrink-0" />
                                <span className="text-xs font-extrabold text-gray-900 truncate">{cityItem.name}</span>
                                <span className="text-[10px] font-bold text-slate-600 bg-slate-200/70 px-1.5 py-0.5 rounded shrink-0">
                                  პრეფიქსის გარეშე
                                </span>
                                {cityItem.inferredPrefix && (
                                  <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0">
                                    ნაპოვნია ბაზაში: {cityItem.inferredPrefix}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  type="text"
                                  value={val}
                                  onChange={e => {
                                    const nextVal = e.target.value.toLowerCase().replace(/[\s-]+/g, '');
                                    setCityPrefixInputs(prev => ({ ...prev, [key]: nextVal }));
                                    if (prefixFormError) setPrefixFormError(null);
                                  }}
                                  placeholder="მაგ: b"
                                  maxLength={8}
                                  className="w-24 px-2.5 py-1.5 bg-white border border-gray-300 focus:border-emerald-600 focus:outline-none rounded-lg text-xs font-mono font-bold text-gray-900"
                                />
                                <span className="text-[10px] font-mono text-gray-500 w-16 text-right">
                                  {cleanPreview ? `${cleanPreview}-1` : '—'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(newUnprefixedCities.length > 0 || missingDistricts.length > 0 || missingDirections.length > 0 || missingWarehouses.length > 0) && (
                    <div className="max-h-36 overflow-y-auto bg-white/75 rounded-xl p-3 border border-amber-100 space-y-2 text-[11px] font-sans">
                      {newUnprefixedCities.map(c => (
                        <div key={c} className="flex items-center gap-1.5 text-amber-950 font-bold">
                          <span className="w-1.5 h-1.5 bg-amber-500 rounded-full"></span>
                          ქალაქი: <strong className="text-amber-900 bg-amber-100/50 px-1.5 py-0.5 rounded">{c}</strong>
                          <span className="text-[10px] font-medium text-gray-500">(პრეფიქსის გარეშე)</span>
                        </div>
                      ))}
                      {missingDistricts.map(d => (
                        <div key={`${d.city}-${d.district}`} className="flex items-center gap-1.5 text-amber-950">
                          <span className="w-1.5 h-1.5 bg-amber-500 rounded-full"></span>
                          უბანი: <strong className="text-amber-900 bg-amber-100/50 px-1.5 py-0.5 rounded">{d.city} &gt; {d.district}</strong>
                        </div>
                      ))}
                      {missingDirections.map(dir => (
                        <div key={dir} className="flex items-center gap-1.5 text-amber-950">
                          <span className="w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
                          მიმართულება: <strong className="text-amber-900 bg-amber-100/50 px-1.5 py-0.5 rounded">{dir}</strong>
                        </div>
                      ))}
                      {missingWarehouses.map(wh => (
                        <div key={wh} className="flex items-center gap-1.5 text-amber-950">
                          <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>
                          საწყობი: <strong className="text-amber-900 bg-amber-100/50 px-1.5 py-0.5 rounded">{wh}</strong>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-3 select-none pt-1">
                    {!hasCitiesNeedingPrefix && (
                      <button 
                        type="button"
                        onClick={() => handleResolveAndProceedList(false)}
                        disabled={isValidatingPrefixes}
                        className="px-4 py-1.5 bg-white border border-amber-200 hover:bg-amber-100 text-amber-950 rounded-xl text-[11.5px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        ლინკის გარეშე იმპორტი
                      </button>
                    )}
                    <button 
                      type="button"
                      onClick={() => handleResolveAndProceedList(true)}
                      disabled={isValidatingPrefixes}
                      className="px-5 py-1.5 bg-emerald-800 hover:bg-emerald-950 active:bg-emerald-900 disabled:opacity-60 text-white rounded-xl text-[11.5px] font-black transition inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {isValidatingPrefixes && <Loader2 size={13} className="animate-spin" />}
                      {onlyPrefixStep
                        ? 'პრეფიქსების შენახვა და გაგრძელება'
                        : 'ავტო-შექმნა და გაგრძელება'}
                    </button>
                  </div>
                </div>
                );
              })() : null}

              {/* STAGE B: Managers creation */}
              {missingCities.length === 0 && citiesMissingPrefix.length === 0 && missingDistricts.length === 0 && missingDirections.length === 0 && missingWarehouses.length === 0 && missingManagers.length > 0 && currentManagerIdx < missingManagers.length ? (
                <div className="border border-blue-200 bg-blue-50 rounded-2xl p-5 space-y-4 animate-in slide-in-from-bottom-2 duration-200">
                  <div className="flex items-start gap-3">
                    <Users className="text-blue-800 shrink-0 mt-0.5" size={18} />
                    <div className="font-sans">
                      <h4 className="font-extrabold text-xs text-blue-950">
                        მენეჯერის დამატება — [{currentManagerIdx + 1} / {missingManagers.length}]
                      </h4>
                      <p className="text-[11px] text-blue-800 mt-0.5">
                        შემოწმებისას აღმოჩნდა მენეჯერი <strong className="text-blue-950 underline">{missingManagers[currentManagerIdx]}</strong>, რომლის ანგარიშიც არ ირიცხება ბაზაში. გთხოვთ შექმნათ მომხმარებლის პროფილი:
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3.5 bg-white/75 p-4 rounded-xl border border-blue-100">
                    <div>
                      <label className="block text-[10.5px] font-bold text-blue-900 mb-1">სახელი</label>
                      <input 
                        type="text" 
                        value={managerForm.name} 
                        onChange={e => setManagerForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold focus:outline-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-blue-900 mb-1">ელ.ფოსტა</label>
                      <input 
                        type="email" 
                        value={managerForm.email} 
                        onChange={e => setManagerForm(prev => ({ ...prev, email: e.target.value }))}
                        className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-mono focus:outline-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-blue-900 mb-1">პირადი ID</label>
                      <input 
                        type="text" 
                        value={managerForm.personal_id} 
                        onChange={e => setManagerForm(prev => ({ ...prev, personal_id: e.target.value }))}
                        maxLength={11}
                        className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-mono focus:outline-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-blue-900 mb-1">ტელეფონი</label>
                      <input 
                        type="text" 
                        value={managerForm.phone} 
                        onChange={e => setManagerForm(prev => ({ ...prev, phone: e.target.value }))}
                        className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-mono focus:outline-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 select-none font-sans">
                    <button 
                      type="button"
                      onClick={handleSkipManager}
                      className="px-4 py-1.5 bg-white border border-gray-300 hover:bg-gray-100 text-gray-700 rounded-xl text-xs font-bold transition cursor-pointer"
                    >
                      ამ მენეჯერის გამოტოვება
                    </button>
                    
                    <div className="flex gap-2.5">
                      <button 
                        type="button"
                        onClick={handleSkipAllManagersAndProceed}
                        className="px-4 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-xl text-xs font-bold transition cursor-pointer"
                      >
                        ყველას გამოტოვება ({missingManagers.length - currentManagerIdx})
                      </button>
                      <button 
                        type="button"
                        onClick={handleCreateManager}
                        disabled={isCreatingManager}
                        className="px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-xs font-black transition flex items-center gap-1 cursor-pointer"
                      >
                        {isCreatingManager ? <Loader2 className="animate-spin" size={13} /> : <Check size={13} />}
                        პროფილის შექმნა და გაგრძელება
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Bottom trigger fallback when managers list exhausts */}
              {missingCities.length === 0 && citiesMissingPrefix.length === 0 && missingDistricts.length === 0 && missingDirections.length === 0 && missingWarehouses.length === 0 && (missingManagers.length === 0 || currentManagerIdx >= missingManagers.length) && (
                <div className="text-center py-6 space-y-4 font-sans animate-in zoom-in-95 duration-150">
                  <div className="w-12 h-12 bg-emerald-50 text-emerald-800 rounded-full flex items-center justify-center mx-auto">
                    <CheckCircle size={22} className="animate-bounce" />
                  </div>
                  <div className="space-y-1">
                    <h5 className="font-black text-sm text-gray-800">დამხმარე ჩანაწერები შემოწმებულია</h5>
                    <p className="text-xs text-gray-500">ყველა საჭირო დამხმარე ჩანაწერი მზადაა.</p>
                  </div>
                  <button 
                    type="button"
                    onClick={handleAcceptManagersAndProceedToCheck}
                    className="px-6 py-2 bg-emerald-800 hover:bg-emerald-950 text-white font-black rounded-xl text-xs transition"
                  >
                    შემოწმების დასრულება
                  </button>
                </div>
              )}
            </div>
          )}

          {/* SCREEN 4: PRE-FLIGHT CHECK RESULTS & DUPLICATE DISPLAY MODAL */}
          {step === 'check' && (
            <div className="space-y-4.5 animate-in fade-in duration-200 font-sans">
              {/* Notice Banner */}
              {nonMatchingRows.length === 0 ? (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
                  <AlertCircle className="text-amber-700 shrink-0 mt-0.5" size={20} />
                  <div>
                    <h4 className="font-black text-xs text-amber-950 uppercase tracking-wider">შემოწმების შედეგი</h4>
                    <p className="text-xs font-bold text-amber-900 mt-1">
                      ბაზაში უკვე არსებობს ეს ჩანაწერები.
                    </p>
                  </div>
                </div>
              ) : matchingVendors.length > 0 ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3">
                  <CheckCircle className="text-emerald-700 shrink-0 mt-0.5" size={20} />
                  <div>
                    <h4 className="font-black text-xs text-emerald-950 uppercase tracking-wider">შემოწმების შედეგი</h4>
                    <p className="text-xs font-bold text-emerald-800 mt-1">
                      ეს ჩანაწერები უკვე არსებობს ბაზაში და განმეორებითად არ შეიქმნება.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-3">
                  <CheckCircle className="text-emerald-700 shrink-0 mt-0.5" size={20} />
                  <div>
                    <h4 className="font-black text-xs text-emerald-950 uppercase tracking-wider">შემოწმების შედეგი</h4>
                    <p className="text-xs font-bold text-emerald-800 mt-1">
                      დამხმარე ჩანაწერები არსებობს ბაზაში და არ საჭიროებს შექმნას.
                    </p>
                  </div>
                </div>
              )}

              {/* Matching/Duplicate Records Summary */}
              {matchingVendors.length > 0 ? (
                <div className="border border-slate-200 bg-slate-50 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Database className="text-slate-600" size={16} />
                      <span className="font-black text-xs text-slate-800">
                        {nonMatchingRows.length === 0 
                          ? `სულ ${rawRows.length} ჩანაწერიდან ყველა (${matchingVendors.length}) უკვე არსებობს ბაზაში`
                          : `სულ ${rawRows.length} ჩანაწერიდან ${matchingVendors.length} უკვე არსებობს ბაზაში`
                        }
                      </span>
                    </div>
                    <span className="bg-amber-100 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-full text-[10px] font-black">
                      {matchingVendors.length} დუბლიკატი
                    </span>
                  </div>

                  <p className="text-xs font-semibold text-slate-700 bg-white p-2.5 rounded-xl border border-slate-200">
                    {nonMatchingRows.length === 0 
                      ? 'ბაზაში უკვე არსებობს ეს ჩანაწერები.'
                      : `ეს ჩანაწერები უკვე არსებობს ბაზაში და განმეორებითად არ შეიქმნება. (${nonMatchingRows.length} ახალი ჩანაწერი დაემატება)`
                    }
                  </p>

                  {/* List of matching existing records */}
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 text-[11px]">
                    <div className="bg-slate-100 font-bold text-slate-600 px-3 py-1.5 grid grid-cols-3 sticky top-0">
                      <span>ობიექტის დასახელება</span>
                      <span>იურიდიული სახელი</span>
                      <span>ს/კ / კოდი</span>
                    </div>
                    {matchingVendors.map((mv, idx) => (
                      <div key={mv.id || idx} className="px-3 py-1.5 grid grid-cols-3 hover:bg-slate-50">
                        <span className="font-bold text-slate-900 truncate" title={mv.trade_name}>{mv.trade_name}</span>
                        <span className="text-slate-600 truncate" title={mv.company_name}>{mv.company_name}</span>
                        <span className="font-mono text-slate-500">{mv.id_code || mv.company_code || '-'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="border border-blue-100 bg-blue-50/70 rounded-2xl p-4 text-center space-y-1 text-blue-900">
                  <p className="text-xs font-bold">
                    {rawRows.some(r => Boolean((r.company_code || '').toString().trim()))
                      ? `ბაზაში მატჩინგი არ მოიძებნა. სულ ${rawRows.length} ახალი ჩანაწერი შეიქმნება.`
                      : `სულ ${rawRows.length} ახალი ჩანაწერი შეიქმნება.`}
                  </p>
                </div>
              )}

              {(() => {
                const autoCodeCount = nonMatchingRows.filter(r => !(r.company_code || '').toString().trim()).length;
                if (autoCodeCount === 0) return null;
                return (
                  <div className="flex items-start gap-2.5 bg-emerald-50/70 border border-emerald-200/80 rounded-xl px-3.5 py-2.5 text-xs text-emerald-900">
                    <Info size={15} className="shrink-0 mt-0.5 text-emerald-700" />
                    <p className="font-semibold">
                      {autoCodeCount} ახალ ჩანაწერს არ აქვს კოდი — იმპორტისას თითოეულს ქალაქის პრეფიქსის მიხედვით ავტომატურად მიენიჭება მომდევნო თავისუფალი კოდი.
                    </p>
                  </div>
                );
              })()}

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                <button 
                  type="button"
                  onClick={() => setStep('upload')}
                  className="px-4 py-2 border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-bold rounded-xl cursor-pointer"
                >
                  უკან დაბრუნება
                </button>

                <button 
                  type="button"
                  onClick={startImportingExecution}
                  disabled={nonMatchingRows.length === 0}
                  className="px-6 py-2.5 bg-emerald-800 hover:bg-emerald-950 active:bg-emerald-900 disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed text-white font-black rounded-xl text-xs transition shadow-sm cursor-pointer"
                >
                  იმპორტის დაწყება
                </button>
              </div>
            </div>
          )}

          {/* SCREEN 5: PROGRESS BAR LOOPS OF GEMINI EXTRACTION */}
          {step === 'importing' && (
            <div className="py-8 space-y-5 animate-in fade-in duration-200 font-sans">
              <div className="flex items-center gap-2.5 justify-center">
                <Loader2 className="animate-spin text-emerald-700" size={24} />
                <h4 className="font-extrabold text-xs text-emerald-950 uppercase tracking-wider">
                  მონაცემების იმპორტი (created_by: "import")...
                </h4>
              </div>

              <div className="space-y-2">
                <div className="bg-slate-100 rounded-full overflow-hidden h-4 w-full border border-gray-100 p-0.5">
                  <div 
                    className="bg-emerald-700 h-full rounded-full transition-all duration-300 flex items-center justify-end pr-2 font-mono text-[9px] text-white font-black"
                    style={{ width: `${totalRows > 0 ? (processedRows / totalRows) * 100 : 0}%` }}
                  >
                    {totalRows > 0 ? Math.round((processedRows / totalRows) * 100) : 0}%
                  </div>
                </div>
                <div className="flex justify-between text-[10px] text-gray-500 font-bold">
                  <span>დამუშავდა: {processedRows} რიგი</span>
                  <span>სულ ასატვირთი: {totalRows} რიგი</span>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-150 rounded-xl p-4 text-[11px] leading-relaxed text-gray-600 block max-h-32 overflow-y-auto">
                <div className="flex items-start gap-1.5">
                  <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full mt-1.5 shrink-0"></span>
                  <p>{progressMsg}</p>
                </div>
              </div>
            </div>
          )}

          {/* SCREEN 6: SUCCESS REPORT SUMMARY */}
          {step === 'success' && (
            <div className="py-8 text-center space-y-5 animate-in zoom-in-95 duration-200 font-sans">
              <div className="w-14 h-14 bg-emerald-100 text-emerald-800 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle size={28} className="animate-pulse" />
              </div>

              <div className="space-y-1.5">
                <h3 className="font-black text-sm text-gray-800">იმპორტი წარმატებით დასრულდა!</h3>
                <p className="text-xs text-gray-500">მონაცემები სრულად დამუშავდა და გადაიწერა ძირითად მონაცემთა ბაზაში (created_by: "import").</p>
              </div>

              <div className="max-w-xs mx-auto grid grid-cols-3 gap-2.5 bg-slate-50 border border-gray-100 rounded-xl p-3.5 text-center">
                <div className="p-1">
                  <span className="block text-xs text-gray-400 font-bold">ობიექტი</span>
                  <strong className="block text-sm text-gray-800 font-black">{importResults.vendors}</strong>
                </div>
                <div className="p-1 border-x border-gray-150">
                  <span className="block text-xs text-gray-400 font-bold">კონტაქტი</span>
                  <strong className="block text-sm text-emerald-800 font-black">+{importResults.contacts}</strong>
                </div>
                <div className="p-1">
                  <span className="block text-xs text-gray-400 font-bold">კომენტარი</span>
                  <strong className="block text-sm text-blue-800 font-black">+{importResults.comments}</strong>
                </div>
              </div>

              <div className="pt-2">
                <button 
                  onClick={onClose}
                  className="px-6 py-2 bg-emerald-800 hover:bg-emerald-950 text-white rounded-xl text-xs font-black transition shadow-sm cursor-pointer"
                >
                  დახურვა
                </button>
              </div>
            </div>
          )}
          </>
          )}

        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
