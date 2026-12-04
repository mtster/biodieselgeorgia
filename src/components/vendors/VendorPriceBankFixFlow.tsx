import React, { useState, useRef, useMemo } from 'react';
import {
  Upload,
  FileSpreadsheet,
  X,
  AlertCircle,
  CheckCircle,
  Loader2,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  Search,
  Trash2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { User } from '../../types';
import {
  scanExcelFilesForPriceBankFix,
  applyVendorPriceBankFixes,
  PriceBankScanResult,
  ApplyPriceBankFixResult,
} from '../../services/vendorPriceBankFixService';

interface Props {
  currentUser: User;
  onBackToMenu: () => void;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
}

type FixStep = 'upload' | 'scanning' | 'preview' | 'applying' | 'success';
type PreviewTab = 'updates' | 'unmatched' | 'issues';

function formatPriceCell(val: number): string {
  return val > 0 ? `₾ ${val.toFixed(2)}` : 'ცარიელი';
}

function formatBankCell(val: string): string {
  return val ? val : 'ცარიელი';
}

export default function VendorPriceBankFixFlow({
  currentUser,
  onBackToMenu,
  onClose,
  onBusyChange,
}: Props) {
  const [step, setStep] = useState<FixStep>('upload');
  const [files, setFiles] = useState<File[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [scanResult, setScanResult] = useState<PriceBankScanResult | null>(null);
  const [activeTab, setActiveTab] = useState<PreviewTab>('updates');
  const [previewSearch, setPreviewSearch] = useState<string>('');
  const [showFileHeaders, setShowFileHeaders] = useState<boolean>(false);

  const [processedCount, setProcessedCount] = useState<number>(0);
  const [totalToApply, setTotalToApply] = useState<number>(0);
  const [applyResult, setApplyResult] = useState<ApplyPriceBankFixResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const addFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming).filter(f => /\.(xlsx|xls)$/i.test(f.name));
    if (list.length === 0) {
      setErrorMsg('გთხოვთ აირჩიოთ მხოლოდ .xlsx ან .xls ფორმატის Excel ფაილები.');
      return;
    }
    setErrorMsg(null);
    setFiles(prev => {
      const map = new Map<string, File>();
      prev.forEach(f => map.set(`${f.name}::${f.size}`, f));
      list.forEach(f => map.set(`${f.name}::${f.size}`, f));
      return Array.from(map.values());
    });
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  };

  const removeFile = (idx: number) => {
    setFiles(prev => prev.filter((_, i) => i !== idx));
    setErrorMsg(null);
  };

  const startScan = async () => {
    if (files.length === 0) {
      setErrorMsg('გთხოვთ ატვირთოთ მინიმუმ ერთი Excel ფაილი.');
      return;
    }

    setErrorMsg(null);
    setStep('scanning');
    setStatusMsg('იწყება ფაილების შემოწმება...');
    onBusyChange?.(true);

    try {
      const result = await scanExcelFilesForPriceBankFix(files, msg => setStatusMsg(msg));
      setScanResult(result);
      setPreviewSearch('');
      setShowFileHeaders(result.fileSummaries.length <= 3);
      if (result.updates.length > 0) {
        setActiveTab('updates');
      } else if (result.issues.length > 0) {
        setActiveTab('issues');
      } else if (result.unmatched.length > 0) {
        setActiveTab('unmatched');
      } else {
        setActiveTab('updates');
      }
      setStep('preview');
    } catch (err: any) {
      setErrorMsg(err?.message || 'ფაილების დამუშავებისას მოხდა შეცდომა.');
      setStep('upload');
    } finally {
      onBusyChange?.(false);
    }
  };

  const startApply = async () => {
    if (!scanResult || scanResult.updates.length === 0) return;

    setErrorMsg(null);
    setStep('applying');
    setProcessedCount(0);
    setTotalToApply(scanResult.updates.length);
    onBusyChange?.(true);

    try {
      const res = await applyVendorPriceBankFixes(
        scanResult.updates,
        currentUser?.id,
        scanResult.fileSummaries.length,
        (done, total) => {
          setProcessedCount(done);
          setTotalToApply(total);
        }
      );
      setApplyResult(res);
      setStep('success');
    } catch (err: any) {
      setErrorMsg(err?.message || 'განახლების პროცესში დაფიქსირდა შეცდომა.');
      setStep('preview');
    } finally {
      onBusyChange?.(false);
    }
  };

  const filteredUpdates = useMemo(() => {
    if (!scanResult) return [];
    const q = previewSearch.trim().toLowerCase();
    if (!q) return scanResult.updates;
    return scanResult.updates.filter(
      u =>
        u.company_code.toLowerCase().includes(q) ||
        u.trade_name.toLowerCase().includes(q) ||
        u.company_name.toLowerCase().includes(q) ||
        u.oldBankAccount.toLowerCase().includes(q) ||
        u.newBankAccount.toLowerCase().includes(q) ||
        u.sourceFile.toLowerCase().includes(q)
    );
  }, [scanResult, previewSearch]);

  const filteredUnmatched = useMemo(() => {
    if (!scanResult) return [];
    const q = previewSearch.trim().toLowerCase();
    if (!q) return scanResult.unmatched;
    return scanResult.unmatched.filter(
      u =>
        u.company_code.toLowerCase().includes(q) ||
        u.trade_name.toLowerCase().includes(q) ||
        u.sourceFile.toLowerCase().includes(q)
    );
  }, [scanResult, previewSearch]);

  const filteredIssues = useMemo(() => {
    if (!scanResult) return [];
    const q = previewSearch.trim().toLowerCase();
    if (!q) return scanResult.issues;
    return scanResult.issues.filter(
      u =>
        u.company_code.toLowerCase().includes(q) ||
        u.trade_name.toLowerCase().includes(q) ||
        u.sourceFile.toLowerCase().includes(q) ||
        u.reason.toLowerCase().includes(q)
    );
  }, [scanResult, previewSearch]);

  const priceChangesCount = useMemo(
    () => (scanResult ? scanResult.updates.filter(u => u.priceChanged).length : 0),
    [scanResult]
  );

  const bankChangesCount = useMemo(
    () => (scanResult ? scanResult.updates.filter(u => u.bankChanged).length : 0),
    [scanResult]
  );

  return (
    <div className="space-y-4 font-sans">
      {errorMsg && (
        <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-800 rounded-xl p-3.5 text-xs animate-in slide-in-from-top-2 duration-200">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <strong className="block font-black">შეცდომა — პროცესი შეჩერდა:</strong>
            <p className="font-medium leading-relaxed break-words">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* STEP 1: MULTI-FILE UPLOAD */}
      {step === 'upload' && (
        <div className="space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 leading-relaxed space-y-1">
            <p className="font-bold text-slate-800">
              მომწოდებლების ფასის და საბანკო ანგარიშის გასწორება Excel ფაილებიდან
            </p>
            <p className="text-[11px]">
              შეგიძლიათ ერთდროულად ატვირთოთ რამდენიმე Excel ფაილი. მომწოდებლები მოიძებნება უნიკალური{' '}
              <strong className="text-slate-800">„კოდი“</strong> სვეტით. ფასი და საბანკო ანგარიში ზუსტად აისახება Excel-ის მნიშვნელობების მიხედვით (ცარიელი უჯრა დარჩება ცარიელი).
            </p>
          </div>

          <div
            onDragOver={e => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-gray-200 hover:border-emerald-500 rounded-2xl p-7 flex flex-col items-center justify-center gap-3 bg-slate-50 hover:bg-emerald-50/10 cursor-pointer transition-all"
          >
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileInputChange}
              accept=".xlsx,.xls"
              multiple
              className="hidden"
            />
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center">
              <Upload size={22} />
            </div>
            <div className="text-center space-y-1">
              <p className="text-xs font-black text-gray-700">
                ჩააგდეთ ერთი ან რამდენიმე Excel ფაილი აქ, ან დააჭირეთ ასარჩევად
              </p>
              <p className="text-[10px] text-gray-400">
                ფაილის ტიპი: .xlsx, .xls • შესაძლებელია მრავალი ფაილის ერთდროულად არჩევა
              </p>
            </div>
          </div>

          {files.length > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
              <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-700">
                  არჩეული ფაილები ({files.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFiles([]);
                    setErrorMsg(null);
                  }}
                  className="text-[11px] font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 size={12} />
                  გასუფთავება
                </button>
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                {files.map((f, idx) => (
                  <div
                    key={`${f.name}-${f.size}-${idx}`}
                    className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileSpreadsheet size={15} className="text-emerald-700 shrink-0" />
                      <span className="font-semibold text-gray-800 truncate" title={f.name}>
                        {f.name}
                      </span>
                      <span className="text-[10px] text-gray-400 font-mono shrink-0">
                        ({(f.size / 1024).toFixed(1)} KB)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFile(idx)}
                      className="text-gray-400 hover:text-rose-600 p-1 cursor-pointer"
                      title="წაშლა"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-gray-100 select-none">
            <button
              type="button"
              onClick={onBackToMenu}
              className="px-4 py-2 border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-bold rounded-xl cursor-pointer inline-flex items-center gap-1.5"
            >
              <ArrowLeft size={14} />
              უკან
            </button>

            <button
              type="button"
              onClick={startScan}
              disabled={files.length === 0}
              className="px-6 py-2 bg-emerald-800 hover:bg-emerald-950 disabled:bg-gray-100 disabled:text-gray-400 active:bg-emerald-900 text-white rounded-xl text-xs font-black transition inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
            >
              შემოწმება
              <ChevronRight size={14} className="mt-0.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: SCANNING */}
      {step === 'scanning' && (
        <div className="py-12 flex flex-col items-center justify-center gap-4 text-center animate-in fade-in duration-200">
          <Loader2 className="animate-spin text-emerald-700" size={38} />
          <div className="space-y-1.5">
            <h4 className="font-black text-sm text-gray-800">მიმდინარეობს ფაილების შემოწმება...</h4>
            <p className="text-xs text-gray-500 max-w-md">{statusMsg}</p>
          </div>
        </div>
      )}

      {/* STEP 3: DRY-RUN DIFF PREVIEW */}
      {step === 'preview' && scanResult && (
        <div className="space-y-4 animate-in fade-in duration-200">
          {/* Summary Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
              <span className="block text-[10px] font-bold text-emerald-700 uppercase">განახლდება</span>
              <strong className="block text-lg font-black text-emerald-900 font-mono">
                {scanResult.updates.length}
              </strong>
              <span className="text-[10px] text-emerald-700">
                ფასი: {priceChangesCount} • საბანკო: {bankChangesCount}
              </span>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <span className="block text-[10px] font-bold text-slate-500 uppercase">უცვლელია</span>
              <strong className="block text-lg font-black text-slate-800 font-mono">
                {scanResult.unchangedCount}
              </strong>
              <span className="text-[10px] text-slate-500">ემთხვევა ბაზას</span>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
              <span className="block text-[10px] font-bold text-amber-700 uppercase">ვერ მოიძებნა</span>
              <strong className="block text-lg font-black text-amber-900 font-mono">
                {scanResult.unmatched.length}
              </strong>
              <span className="text-[10px] text-amber-700">კოდი არ არის ბაზაში</span>
            </div>
            <div className={`border rounded-xl p-3 ${scanResult.issues.length > 0 ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'}`}>
              <span className={`block text-[10px] font-bold uppercase ${scanResult.issues.length > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                ხარვეზები
              </span>
              <strong className={`block text-lg font-black font-mono ${scanResult.issues.length > 0 ? 'text-rose-900' : 'text-slate-700'}`}>
                {scanResult.issues.length}
              </strong>
              <span className={`text-[10px] ${scanResult.issues.length > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                გამოტოვებული რიგი
              </span>
            </div>
          </div>

          {/* Detected File Headers Collapsible */}
          <div className="border border-slate-200 rounded-xl bg-slate-50/70 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowFileHeaders(prev => !prev)}
              className="w-full px-3.5 py-2 flex items-center justify-between text-[11px] font-bold text-slate-700 hover:bg-slate-100/70 transition cursor-pointer"
            >
              <span>
                შემოწმებული ფაილები ({scanResult.fileSummaries.length}) • წაკითხულია {scanResult.totalExcelRows} რიგი
              </span>
              {showFileHeaders ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            {showFileHeaders && (
              <div className="border-t border-slate-200 bg-white divide-y divide-slate-100 max-h-36 overflow-y-auto text-[11px]">
                {scanResult.fileSummaries.map(fs => (
                  <div key={fs.fileName} className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-gray-800 truncate max-w-[240px]" title={fs.fileName}>
                      {fs.fileName} ({fs.rowCount} რიგი)
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      კოდი: "{fs.codeHeader}" | ფასი: "{fs.priceHeader}" | ანგარიში: "{fs.bankHeader}"
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Tabs + Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setActiveTab('updates')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeTab === 'updates'
                    ? 'bg-emerald-800 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                განსაახლებელი ({scanResult.updates.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('unmatched')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeTab === 'unmatched'
                    ? 'bg-amber-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                ვერ მოიძებნა ({scanResult.unmatched.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('issues')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeTab === 'issues'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                ხარვეზები ({scanResult.issues.length})
              </button>
            </div>

            <div className="relative w-full sm:w-56">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={previewSearch}
                onChange={e => setPreviewSearch(e.target.value)}
                placeholder="ძებნა კოდით ან სახელით..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Preview Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div className="max-h-72 overflow-auto">
              {activeTab === 'updates' && (
                filteredUpdates.length === 0 ? (
                  <div className="py-10 text-center text-xs text-gray-400 italic">
                    {scanResult.updates.length === 0
                      ? 'ყველა ნაპოვნი მომწოდებლის ფასი და საბანკო ანგარიში უკვე ემთხვევა Excel ფაილებს.'
                      : 'ძებნის შედეგი არ მოიძებნა.'}
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                      <tr className="text-[10px] font-bold uppercase text-slate-500">
                        <th className="py-2 px-3">კოდი</th>
                        <th className="py-2 px-3">ობიექტი</th>
                        <th className="py-2 px-3">ფასი (ძველი → ახალი)</th>
                        <th className="py-2 px-3">საბანკო ანგარიში (ძველი → ახალი)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUpdates.slice(0, 250).map(item => (
                        <tr key={item.vendorId} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 font-mono font-bold text-slate-700 whitespace-nowrap">
                            {item.company_code}
                          </td>
                          <td className="py-2 px-3 max-w-[180px]">
                            <div className="font-semibold text-gray-900 truncate" title={item.trade_name}>
                              {item.trade_name}
                            </div>
                            <div className="text-[10px] text-gray-400 truncate" title={item.sourceFile}>
                              {item.sourceFile}
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono whitespace-nowrap">
                            {item.priceChanged ? (
                              <div className="flex items-center gap-1.5">
                                <span className={item.oldPrice > 0 ? 'text-rose-600 line-through' : 'text-gray-400 italic'}>
                                  {formatPriceCell(item.oldPrice)}
                                </span>
                                <ArrowRight size={11} className="text-gray-400 shrink-0" />
                                <span className={item.newPrice > 0 ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold italic'}>
                                  {formatPriceCell(item.newPrice)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-gray-400">უცვლელი ({formatPriceCell(item.oldPrice)})</span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono">
                            {item.bankChanged ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={item.oldBankAccount ? 'text-rose-600 line-through break-all' : 'text-gray-400 italic'}>
                                  {formatBankCell(item.oldBankAccount)}
                                </span>
                                <ArrowRight size={11} className="text-gray-400 shrink-0" />
                                <span className={item.newBankAccount ? 'text-emerald-700 font-bold break-all' : 'text-amber-700 font-bold italic'}>
                                  {formatBankCell(item.newBankAccount)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-gray-400">უცვლელი</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}

              {activeTab === 'unmatched' && (
                filteredUnmatched.length === 0 ? (
                  <div className="py-10 text-center text-xs text-gray-400 italic">
                    ყველა კოდი მოიძებნა მონაცემთა ბაზაში.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                      <tr className="text-[10px] font-bold uppercase text-slate-500">
                        <th className="py-2 px-3">კოდი</th>
                        <th className="py-2 px-3">ობიექტი (Excel)</th>
                        <th className="py-2 px-3">ფასი / ანგარიში</th>
                        <th className="py-2 px-3">ფაილი</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUnmatched.slice(0, 250).map((row, idx) => (
                        <tr key={`${row.company_code}-${idx}`} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 font-mono font-bold text-amber-800">{row.company_code}</td>
                          <td className="py-2 px-3 text-gray-800">{row.trade_name}</td>
                          <td className="py-2 px-3 font-mono text-gray-600">
                            {formatPriceCell(row.newPrice)} • {formatBankCell(row.newBankAccount)}
                          </td>
                          <td className="py-2 px-3 text-gray-500">
                            {row.sourceFile} (#{row.excelRowNumber})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}

              {activeTab === 'issues' && (
                filteredIssues.length === 0 ? (
                  <div className="py-10 text-center text-xs text-gray-400 italic">
                    ფაილებში ხარვეზიანი ან კონფლიქტური რიგები არ დაფიქსირდა.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                      <tr className="text-[10px] font-bold uppercase text-slate-500">
                        <th className="py-2 px-3">კოდი</th>
                        <th className="py-2 px-3">ფაილი / რიგი</th>
                        <th className="py-2 px-3">მიზეზი</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredIssues.slice(0, 250).map((row, idx) => (
                        <tr key={`${row.company_code}-${idx}`} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 font-mono font-bold text-rose-700">{row.company_code}</td>
                          <td className="py-2 px-3 text-gray-600 whitespace-nowrap">
                            {row.sourceFile} (#{row.excelRowNumber})
                          </td>
                          <td className="py-2 px-3 text-rose-800">{row.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </div>

            {((activeTab === 'updates' && filteredUpdates.length > 250) ||
              (activeTab === 'unmatched' && filteredUnmatched.length > 250) ||
              (activeTab === 'issues' && filteredIssues.length > 250)) && (
              <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 text-[10px] text-slate-500 text-center">
                ნაჩვენებია პირველი 250 ჩანაწერი (განახლება შეეხება ყველა {scanResult.updates.length} მომწოდებელს). კონკრეტული კოდის სანახავად გამოიყენეთ ძებნა.
              </div>
            )}
          </div>

          {/* Action Footer */}
          <div className="flex items-center justify-between pt-2 border-t border-gray-100 select-none">
            <button
              type="button"
              onClick={() => {
                setStep('upload');
                setErrorMsg(null);
              }}
              className="px-4 py-2 border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-bold rounded-xl cursor-pointer"
            >
              უკან დაბრუნება
            </button>

            <button
              type="button"
              onClick={startApply}
              disabled={scanResult.updates.length === 0}
              className="px-6 py-2.5 bg-emerald-800 hover:bg-emerald-950 active:bg-emerald-900 disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed text-white font-black rounded-xl text-xs transition shadow-sm cursor-pointer"
            >
              გასწორების დაწყება ({scanResult.updates.length})
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: APPLYING PROGRESS */}
      {step === 'applying' && (
        <div className="py-8 space-y-5 animate-in fade-in duration-200">
          <div className="flex items-center gap-2.5 justify-center">
            <Loader2 className="animate-spin text-emerald-700" size={24} />
            <h4 className="font-extrabold text-xs text-emerald-950 uppercase tracking-wider">
              მიმდინარეობს ფასის და საბანკო ანგარიშების განახლება...
            </h4>
          </div>

          <div className="space-y-2">
            <div className="bg-slate-100 rounded-full overflow-hidden h-4 w-full border border-gray-100 p-0.5">
              <div
                className="bg-emerald-700 h-full rounded-full transition-all duration-200 flex items-center justify-end pr-2 font-mono text-[9px] text-white font-black"
                style={{
                  width: `${totalToApply > 0 ? Math.max(4, (processedCount / totalToApply) * 100) : 0}%`,
                }}
              >
                {totalToApply > 0 ? Math.round((processedCount / totalToApply) * 100) : 0}%
              </div>
            </div>
            <div className="flex justify-between text-[10px] text-gray-500 font-bold">
              <span>განახლდა: {processedCount}</span>
              <span>სულ განსაახლებელი: {totalToApply}</span>
            </div>
          </div>
        </div>
      )}

      {/* STEP 5: SUCCESS SUMMARY */}
      {step === 'success' && applyResult && (
        <div className="py-6 text-center space-y-5 animate-in zoom-in-95 duration-200">
          <div className="w-14 h-14 bg-emerald-100 text-emerald-800 rounded-full flex items-center justify-center mx-auto">
            <CheckCircle size={28} />
          </div>

          <div className="space-y-1.5">
            <h3 className="font-black text-sm text-gray-800">გასწორება წარმატებით დასრულდა!</h3>
            <p className="text-xs text-gray-500">
              მომწოდებლების ფასები და საბანკო ანგარიშები განახლდა Excel ფაილების ზუსტი მნიშვნელობებით.
            </p>
          </div>

          <div className="max-w-sm mx-auto grid grid-cols-3 gap-2.5 bg-slate-50 border border-gray-100 rounded-xl p-3.5 text-center">
            <div className="p-1">
              <span className="block text-[11px] text-gray-400 font-bold">მომწოდებელი</span>
              <strong className="block text-sm text-gray-900 font-black font-mono">
                {applyResult.updatedCount}
              </strong>
            </div>
            <div className="p-1 border-x border-gray-200">
              <span className="block text-[11px] text-gray-400 font-bold">ფასი</span>
              <strong className="block text-sm text-emerald-800 font-black font-mono">
                {applyResult.priceUpdatedCount}
              </strong>
            </div>
            <div className="p-1">
              <span className="block text-[11px] text-gray-400 font-bold">საბანკო</span>
              <strong className="block text-sm text-blue-800 font-black font-mono">
                {applyResult.bankUpdatedCount}
              </strong>
            </div>
          </div>

          {applyResult.failed.length > 0 && (
            <div className="max-w-lg mx-auto text-left bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-1.5">
              <p className="text-xs font-bold text-rose-800">
                ვერ განახლდა {applyResult.failed.length} მომწოდებელი:
              </p>
              <div className="max-h-28 overflow-y-auto text-[11px] text-rose-700 space-y-1">
                {applyResult.failed.map((f, i) => (
                  <div key={`${f.company_code}-${i}`}>
                    <strong className="font-mono">{f.company_code}</strong> ({f.trade_name}): {f.error}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2 bg-emerald-800 hover:bg-emerald-950 text-white rounded-xl text-xs font-black transition shadow-sm cursor-pointer"
            >
              დახურვა
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
