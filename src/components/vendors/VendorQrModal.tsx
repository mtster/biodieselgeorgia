import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Vendor } from '../../types';
import FormModal from '../FormModal';
import {
  VendorQrToken,
  getVendorQrToken,
  issueVendorQrToken,
  setVendorQrTokenActive,
  buildQrPortalUrl,
} from '../../services/qrService';
import {
  generateBrandedQrDataUrl,
  buildStickerPngDataUrl,
  downloadStickerPng,
} from '../../utils/qrSticker';
import { formatDateTime } from '../../utils/lang';
import {
  QrCode,
  Printer,
  Download,
  Copy,
  Check,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  AlertTriangle,
  Loader2,
  MapPin,
  Info,
} from 'lucide-react';

interface VendorQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  vendor: Vendor | null;
  canModify: boolean;
}

export const VendorQrModal: React.FC<VendorQrModalProps> = ({
  isOpen,
  onClose,
  vendor,
  canModify,
}) => {
  const [tokenRecord, setTokenRecord] = useState<VendorQrToken | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [printStickerUrl, setPrintStickerUrl] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showRotateConfirm, setShowRotateConfirm] = useState(false);

  const vendorId = vendor?.id || '';

  useEffect(() => {
    if (!isOpen) {
      setShowRotateConfirm(false);
      setErrorMsg(null);
      setInfoMsg(null);
      setCopied(false);
      setPrintStickerUrl('');
      setIsPrinting(false);
    }
  }, [isOpen, vendorId]);

  const loadToken = useCallback(async () => {
    if (!isOpen || !vendorId || !canModify) return;
    setIsLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const existing = await getVendorQrToken(vendorId);
      setTokenRecord(existing);
    } catch (err: any) {
      setErrorMsg(err?.message || 'QR კოდის ჩატვირთვა ვერ მოხერხდა');
    } finally {
      setIsLoading(false);
    }
  }, [isOpen, vendorId, canModify]);

  useEffect(() => {
    if (isOpen && vendorId && canModify) {
      loadToken();
    }
  }, [isOpen, vendorId, canModify, loadToken]);

  // Generate branded QR (with centered Biodiesel logo) only when modal is open & token exists
  useEffect(() => {
    let active = true;
    if (!isOpen || !tokenRecord?.token) {
      setQrDataUrl('');
      return;
    }

    const portalUrl = buildQrPortalUrl(tokenRecord.token);
    generateBrandedQrDataUrl(portalUrl, 560)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [isOpen, tokenRecord?.token]);

  useEffect(() => {
    return () => {
      document.body.classList.remove('printing-qr-sticker');
    };
  }, []);

  if (!vendor || !canModify) return null;

  const stickerMeta = {
    tradeName: (vendor.trade_name || '').trim(),
    address: (vendor.address || '').trim(),
    companyCode: (vendor.company_code || '').trim(),
  };

  const handleGenerate = async () => {
    if (!vendorId || isMutating) return;
    setIsMutating(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const issued = await issueVendorQrToken(vendorId, false);
      setTokenRecord(issued);
    } catch (err: any) {
      setErrorMsg(err?.message || 'QR კოდის გენერაცია ვერ მოხერხდა');
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmRotate = async () => {
    if (!vendorId || isMutating) return;
    setIsMutating(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const rotated = await issueVendorQrToken(vendorId, true);
      setTokenRecord(rotated);
      setShowRotateConfirm(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'QR კოდის განახლება ვერ მოხერხდა');
      setShowRotateConfirm(false);
    } finally {
      setIsMutating(false);
    }
  };

  const handleToggleActive = async () => {
    if (!vendorId || !tokenRecord || isMutating) return;
    setIsMutating(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const updated = await setVendorQrTokenActive(vendorId, !tokenRecord.is_active);
      setTokenRecord(updated);
    } catch (err: any) {
      setErrorMsg(err?.message || 'QR სტატუსის განახლება ვერ მოხერხდა');
    } finally {
      setIsMutating(false);
    }
  };

  const handleCopyLink = async () => {
    if (!tokenRecord?.token) return;
    const url = buildQrPortalUrl(tokenRecord.token);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg('ბმულის კოპირება ვერ მოხერხდა');
    }
  };

  const handleDownloadPng = async () => {
    if (!qrDataUrl || isMutating) return;
    setInfoMsg(null);
    try {
      await downloadStickerPng(qrDataUrl, stickerMeta);
    } catch {
      setErrorMsg('PNG ფაილის გადმოწერა ვერ მოხერხდა');
    }
  };

  // Native @media print (triggers browser Print Preview directly on the live site)
  const handlePrintSticker = async () => {
    if (!qrDataUrl || isPrinting) return;
    setIsPrinting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const stickerDataUrl = await buildStickerPngDataUrl(qrDataUrl, stickerMeta);
      setPrintStickerUrl(stickerDataUrl);

      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = stickerDataUrl;
      });

      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      let beforePrintFired = false;
      let cleaned = false;

      const onBeforePrint = () => {
        beforePrintFired = true;
      };

      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        document.body.classList.remove('printing-qr-sticker');
        setPrintStickerUrl('');
        setIsPrinting(false);
        window.removeEventListener('beforeprint', onBeforePrint);
        window.removeEventListener('afterprint', cleanup);
      };

      window.addEventListener('beforeprint', onBeforePrint);
      window.addEventListener('afterprint', cleanup);
      document.body.classList.add('printing-qr-sticker');

      setIsPrinting(false);
      const start = performance.now();
      window.print();
      const elapsed = performance.now() - start;

      const isInIframe = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();

      if (isInIframe && !beforePrintFired && elapsed < 50) {
        cleanup();
        setInfoMsg(
          'Preview ფანჯარაში ბრაუზერი ბეჭდვის დიალოგს ზღუდავს. გამოიყენეთ PNG გადმოწერა ან დაბეჭდეთ გაშვებული საიტიდან.'
        );
      } else {
        setTimeout(cleanup, 1000);
      }
    } catch {
      document.body.classList.remove('printing-qr-sticker');
      setPrintStickerUrl('');
      setIsPrinting(false);
      setErrorMsg('ბეჭდვის მომზადება ვერ მოხერხდა');
    }
  };

  const printPortal =
    printStickerUrl && typeof document !== 'undefined'
      ? createPortal(
          <div id="qr-sticker-print-root" aria-hidden="true">
            <img
              src={printStickerUrl}
              alt="QR Sticker"
              style={{
                width: '105mm',
                maxWidth: '100%',
                height: 'auto',
                display: 'block',
                margin: '0 auto',
              }}
            />
          </div>,
          document.body
        )
      : null;

  // Separate confirmation modal matching ConfirmDeleteModal design language
  const rotateConfirmModal =
    showRotateConfirm && typeof document !== 'undefined'
      ? createPortal(
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] z-[110] animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-xl border border-gray-100 animate-in zoom-in-95 duration-150">
              <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto">
                <RefreshCw size={22} className="text-red-600" />
              </div>

              <div className="space-y-2 text-center">
                <h3 className="font-bold text-base text-gray-900 tracking-normal leading-snug">
                  QR კოდის განახლება?
                </h3>
                <div className="text-xs text-gray-500 leading-relaxed font-sans">
                  <span>
                    დარწმუნებული ხართ? <strong>"{vendor.trade_name}"</strong>-ის მიმდინარე QR კოდი{' '}
                    <strong>სამუდამოდ გაუქმდება</strong> და უკვე გაკრული სტიკერები აღარ იმუშავებს.
                  </span>
                </div>
              </div>

              <div className="flex gap-2.5 pt-2 select-none">
                <button
                  type="button"
                  onClick={() => setShowRotateConfirm(false)}
                  disabled={isMutating}
                  className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer disabled:opacity-50"
                >
                  გაუქმება
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRotate}
                  disabled={isMutating}
                  className="flex-1 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-xl text-xs transition cursor-pointer shadow-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {isMutating && <Loader2 size={13} className="animate-spin" />}
                  <span>განახლება</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <FormModal
        isOpen={isOpen}
        onClose={onClose}
        title="QR შეკვეთის კოდი"
        cancelLabel="დახურვა"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          {/* Clean centered typographic header hierarchy (no box, no active badge) */}
          <div className="text-center px-2 pt-0.5 space-y-1">
            <h4 className="text-lg font-black text-slate-900 tracking-tight leading-snug break-words">
              {vendor.trade_name || 'მომწოდებელი'}
            </h4>
            {vendor.address && (
              <p className="text-xs text-slate-500 font-medium inline-flex items-center justify-center gap-1 max-w-full">
                <MapPin size={12} className="text-emerald-700 shrink-0" />
                <span className="truncate">{vendor.address}</span>
              </p>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700 flex items-start gap-2">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs font-medium text-sky-800 flex items-start gap-2">
              <Info size={14} className="text-sky-600 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-xs font-semibold text-slate-400">
              <Loader2 size={22} className="animate-spin text-emerald-700" />
              <span>QR კოდი იტვირთება...</span>
            </div>
          ) : !tokenRecord ? (
            /* Empty state: generate first QR */
            <div className="py-5 px-4 text-center space-y-4">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
                <QrCode size={26} />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-slate-800">
                  QR კოდი ჯერ არ არის შექმნილი
                </p>
                <p className="text-xs text-slate-500 leading-relaxed max-w-xs mx-auto">
                  ობიექტის პერსონალი შეძლებს სტიკერის დასკანერებით შეკვეთის სწრაფად დამატებას
                  ავტორიზაციის გარეშე.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGenerate}
                disabled={isMutating}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 active:bg-emerald-950 text-white text-xs font-extrabold rounded-xl shadow-xs transition cursor-pointer disabled:opacity-60"
              >
                {isMutating ? <Loader2 size={14} className="animate-spin" /> : <QrCode size={14} />}
                <span>QR კოდის გენერაცია</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Centered Branded QR Preview */}
              <div className="flex flex-col items-center">
                <div className="relative bg-white border border-slate-200/90 rounded-2xl p-3.5 shadow-xs">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="Vendor QR Code"
                      className={`w-52 h-52 rounded-lg transition-opacity duration-200 ${
                        tokenRecord.is_active ? 'opacity-100' : 'opacity-30'
                      }`}
                    />
                  ) : (
                    <div className="w-52 h-52 rounded-lg bg-slate-50 flex items-center justify-center">
                      <Loader2 size={22} className="animate-spin text-slate-400" />
                    </div>
                  )}

                  {!tokenRecord.is_active && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <span className="px-3 py-1 rounded-lg bg-amber-900/90 text-white text-[11px] font-extrabold tracking-wide">
                        დროებით შეჩერებულია
                      </span>
                    </div>
                  )}
                </div>

                {/* Subtle metadata line */}
                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-slate-400 font-medium">
                  <span>
                    შექმნილია:{' '}
                    <span className="font-mono text-slate-600 font-semibold">
                      {formatDateTime(tokenRecord.created_at)}
                    </span>
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>
                    ბოლო გამოყენება:{' '}
                    <span className="font-mono text-slate-600 font-semibold">
                      {tokenRecord.last_used_at
                        ? formatDateTime(tokenRecord.last_used_at)
                        : 'არასდროს'}
                    </span>
                  </span>
                </div>
              </div>

              {/* Primary Action Row (Reprint without invalidating) */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handlePrintSticker}
                  disabled={!qrDataUrl || isMutating || isPrinting}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 active:bg-emerald-950 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
                  title="არსებული QR სტიკერის ბეჭდვა ძველის გაუქმების გარეშე"
                >
                  {isPrinting ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
                  <span>ბეჭდვა</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadPng}
                  disabled={!qrDataUrl || isMutating}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  title="სტიკერის გადმოწერა PNG ფორმატში"
                >
                  <Download size={14} />
                  <span>PNG</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyLink}
                  disabled={isMutating}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  title="QR ბმულის კოპირება"
                >
                  {copied ? (
                    <>
                      <Check size={14} className="text-emerald-600" />
                      <span className="text-emerald-700">დაკოპირდა</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>ბმული</span>
                    </>
                  )}
                </button>
              </div>

              {/* Quiet Lifecycle Row */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleToggleActive}
                  disabled={isMutating}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                    tokenRecord.is_active
                      ? 'text-amber-700 hover:bg-amber-50'
                      : 'text-emerald-700 hover:bg-emerald-50'
                  }`}
                >
                  {tokenRecord.is_active ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                  <span>{tokenRecord.is_active ? 'დროებით შეჩერება' : 'გააქტიურება'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowRotateConfirm(true)}
                  disabled={isMutating}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 transition cursor-pointer disabled:opacity-50"
                  title="ძველი QR კოდის გაუქმება და ახლის შექმნა"
                >
                  <RefreshCw size={13} />
                  <span>კოდის განახლება</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </FormModal>

      {rotateConfirmModal}
      {printPortal}
    </>
  );
};
