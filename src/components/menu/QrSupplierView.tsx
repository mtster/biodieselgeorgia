import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  fetchQrPortalData,
  createQrOrder,
  mapQrErrorMessage,
  QrPortalData,
  QrPortalOrder,
} from '../../services/qrService';
import { formatDate } from '../../utils/lang';
import CentralSearchBar from '../CentralSearchBar';
import PeriodFilter from '../PeriodFilter';
import { StandardTable } from '../StandardTable';
import { FormInput } from '../FormInput';
import {
  Plus,
  ChevronLeft,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  CalendarX2,
} from 'lucide-react';

interface QrSupplierViewProps {
  token: string;
}

function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getOrderCalendarDate(dateVal?: string | null): string {
  if (!dateVal) return '';
  if (
    typeof dateVal === 'string' &&
    !dateVal.includes('Z') &&
    !dateVal.includes('+') &&
    !/-\d\d:\d\d$/.test(dateVal)
  ) {
    return dateVal.split('T')[0];
  }
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return String(dateVal).split('T')[0];
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(d);
  } catch {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}

export default function QrSupplierView({ token }: QrSupplierViewProps) {
  const [portalData, setPortalData] = useState<QrPortalData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fatalError, setFatalError] = useState<string | null>(null);

  // Filters (read-only table)
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Create-only order form state
  const [isCreating, setIsCreating] = useState(false);
  const [orderDate, setOrderDate] = useState('');
  const [qtyRequested, setQtyRequested] = useState('');
  const [tanksToLeave, setTanksToLeave] = useState('');
  const [tanksToBring, setTanksToBring] = useState('');
  const [note, setNote] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Confirmation banner after successful creation
  const [createdConfirmation, setCreatedConfirmation] = useState<{
    doc_number: string;
    order_date: string;
  } | null>(null);

  // Enforce noindex + no-referrer meta tags on QR capability URLs
  useEffect(() => {
    const robotsMeta = document.createElement('meta');
    robotsMeta.name = 'robots';
    robotsMeta.content = 'noindex, nofollow';

    const referrerMeta = document.createElement('meta');
    referrerMeta.name = 'referrer';
    referrerMeta.content = 'no-referrer';

    document.head.appendChild(robotsMeta);
    document.head.appendChild(referrerMeta);

    const prevTitle = document.title;
    document.title = 'ბიოდიზელი ჯორჯია — შეკვეთის პორტალი';

    return () => {
      document.head.removeChild(robotsMeta);
      document.head.removeChild(referrerMeta);
      document.title = prevTitle;
    };
  }, []);

  const loadPortal = useCallback(
    async (silent = false) => {
      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      const res = await fetchQrPortalData(token);
      if (res.ok && res.data) {
        setPortalData(res.data);
        setFatalError(null);
      } else {
        setPortalData(null);
        setFatalError(mapQrErrorMessage(res.error_code));
      }

      setIsLoading(false);
      setIsRefreshing(false);
    },
    [token]
  );

  useEffect(() => {
    loadPortal(false);
  }, [loadPortal]);

  const todayDate = portalData?.today_date || getOrderCalendarDate(new Date().toISOString());
  const maxDate = useMemo(() => addDaysToIsoDate(todayDate, 30), [todayDate]);

  const bookedDatesSet = useMemo(() => {
    const set = new Set<string>(portalData?.booked_dates || []);
    (portalData?.orders || []).forEach((o) => {
      const cal = getOrderCalendarDate(o.order_date);
      if (cal) set.add(cal);
    });
    return set;
  }, [portalData]);

  const isSelectedDateBooked = Boolean(orderDate && bookedDatesSet.has(orderDate));

  const openCreateForm = () => {
    setOrderDate(todayDate);
    setQtyRequested('');
    setTanksToLeave('');
    setTanksToBring('');
    setNote('');
    setFieldErrors({});
    setSubmitError(null);
    setCreatedConfirmation(null);
    setIsCreating(true);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const errs: Record<string, string> = {};
    if (!orderDate || !/^\d{4}-\d{2}-\d{2}$/.test(orderDate)) {
      errs.order_date = 'თარიღი სავალდებულოა';
    } else if (orderDate < todayDate || orderDate > maxDate) {
      errs.order_date = 'თარიღი უნდა იყოს დღეიდან მომდევნო 30 დღის ფარგლებში';
    } else if (bookedDatesSet.has(orderDate)) {
      errs.order_date = 'არჩეულ თარიღზე შეკვეთა უკვე დარეგისტრირებულია';
    }

    let parsedQty: number | null = null;
    if (qtyRequested.trim() !== '') {
      const n = Number(qtyRequested);
      if (!Number.isFinite(n) || n < 0 || n > 10000) {
        errs.qty_requested = 'მიუთითეთ სწორი რაოდენობა (0 - 10,000)';
      } else {
        parsedQty = Math.round(n * 100) / 100;
      }
    }

    const parsedLeave = tanksToLeave.trim() === '' ? 0 : parseInt(tanksToLeave, 10);
    if (isNaN(parsedLeave) || parsedLeave < 0 || parsedLeave > 500) {
      errs.tanks_to_leave = 'მიუთითეთ სწორი რაოდენობა (0 - 500)';
    }

    const parsedBring = tanksToBring.trim() === '' ? 0 : parseInt(tanksToBring, 10);
    if (isNaN(parsedBring) || parsedBring < 0 || parsedBring > 500) {
      errs.tanks_to_bring = 'მიუთითეთ სწორი რაოდენობა (0 - 500)';
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setIsSubmitting(true);

    const res = await createQrOrder(token, {
      order_date: orderDate,
      qty_requested: parsedQty,
      tanks_to_leave: parsedLeave,
      tanks_to_bring: parsedBring,
      note: note.trim() ? note.trim().slice(0, 300) : undefined,
    });

    setIsSubmitting(false);

    if (res.ok && res.order) {
      const created = res.order;
      const createdCalDate = getOrderCalendarDate(created.order_date) || orderDate;
      setPortalData((prev) =>
        prev
          ? {
              ...prev,
              booked_dates: Array.from(new Set([...prev.booked_dates, createdCalDate])),
              orders: [created, ...prev.orders],
            }
          : prev
      );
      setCreatedConfirmation({
        doc_number: created.doc_number,
        order_date: created.order_date,
      });
      setIsCreating(false);
    } else {
      if (res.error_code === 'DUPLICATE_ORDER_FOR_DATE') {
        setPortalData((prev) =>
          prev
            ? {
                ...prev,
                booked_dates: Array.from(new Set([...prev.booked_dates, orderDate])),
              }
            : prev
        );
      }
      setSubmitError(mapQrErrorMessage(res.error_code));
    }
  };

  const filteredOrders = useMemo(() => {
    const list = portalData?.orders || [];
    return list
      .filter((order) => {
        if (searchTerm.trim()) {
          const doc = (order.doc_number || '').toLowerCase();
          if (!doc.includes(searchTerm.trim().toLowerCase())) return false;
        }
        if (statusFilter && order.status !== statusFilter) return false;
        if (startDate || endDate) {
          const orderDateStr = getOrderCalendarDate(order.order_date);
          if (startDate && (!orderDateStr || orderDateStr < startDate)) return false;
          if (endDate && (!orderDateStr || orderDateStr > endDate)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.order_date || '').localeCompare(a.order_date || ''));
  }, [portalData, searchTerm, statusFilter, startDate, endDate]);

  const columns = [
    {
      header: 'თარიღი',
      key: 'order_date',
      render: (item: QrPortalOrder) => (
        <span className="font-mono font-medium">{formatDate(item.order_date)}</span>
      ),
    },
    {
      header: 'დოკუმენტის კოდი',
      key: 'doc_number',
      render: (item: QrPortalOrder) => (
        <span className="font-mono font-bold text-gray-900">{item.doc_number}</span>
      ),
    },
    {
      header: 'სტატუსი',
      key: 'status',
      render: (item: QrPortalOrder) => {
        let bg = 'bg-slate-100 text-slate-800 border-slate-200';
        let label: string = item.status;
        if (item.status === 'registered') {
          bg = 'bg-sky-50 text-sky-700 border-sky-100';
          label = 'რეგისტრირებული';
        } else if (item.status === 'driver_assigned') {
          bg = 'bg-indigo-50 text-indigo-700 border-indigo-100';
          label = 'მძღოლი მინიჭებულია';
        } else if (item.status === 'picked_up') {
          bg = 'bg-indigo-50 text-indigo-700 border-indigo-100';
          label = 'აყვანილი';
        } else if (item.status === 'completed') {
          bg = 'bg-emerald-50 text-emerald-700 border-emerald-100';
          label = 'დასრულებული';
        } else if (item.status === 'uncompleted') {
          bg = 'bg-amber-50 text-amber-700 border-amber-100';
          label = 'დაუსრულებელი';
        } else if (item.status === 'cancelled') {
          bg = 'bg-rose-50 text-rose-700 border-rose-100';
          label = 'გაუქმებული';
        }
        return (
          <span
            className={`px-2.5 py-1 text-[11px] font-bold rounded-full border ${bg} tracking-tight whitespace-nowrap`}
          >
            {label}
          </span>
        );
      },
    },
    {
      header: 'გეგმიური რაოდენობა',
      key: 'qty_requested',
      render: (item: QrPortalOrder) => (
        <span className="font-mono font-semibold text-slate-700">
          {item.qty_requested !== undefined && item.qty_requested !== null
            ? `${item.qty_requested} ლ`
            : '-'}
        </span>
      ),
    },
    {
      header: 'ფაქტობრივი რაოდენობა',
      key: 'fact_qty',
      render: (item: QrPortalOrder) => (
        <span className="font-mono font-semibold text-slate-800">
          {item.fact_qty !== undefined && item.fact_qty !== null ? `${item.fact_qty} ლ` : '-'}
        </span>
      ),
    },
    {
      header: 'ფაქტობრივი ჩაბარება',
      key: 'fact_tank_dropoff',
      render: (item: QrPortalOrder) => (
        <span className="font-mono text-slate-700">
          {item.fact_tank_dropoff !== undefined && item.fact_tank_dropoff !== null
            ? item.fact_tank_dropoff
            : '-'}
        </span>
      ),
    },
    {
      header: 'ფაქტობრივი წამოღება',
      key: 'fact_tank_pickup',
      render: (item: QrPortalOrder) => (
        <span className="font-mono text-slate-700">
          {item.fact_tank_pickup !== undefined && item.fact_tank_pickup !== null
            ? item.fact_tank_pickup
            : '-'}
        </span>
      ),
    },
  ];

  // Initial loading view
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-6 space-y-3.5">
        <div className="w-10 h-10 border-4 border-emerald-800 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-bold font-mono text-slate-400 tracking-widest uppercase">
          ბიოდიზელი ჯორჯია — იტვირთება...
        </p>
      </div>
    );
  }

  // Revoked / Paused / Invalid QR view
  if (fatalError || !portalData) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm max-w-md w-full p-7 text-center space-y-5">
          <div className="flex items-center justify-center gap-2.5">
            <img
              src="/icon-192.png"
              alt="ბიოდიზელი ჯორჯია"
              className="w-9 h-9 rounded-xl object-contain"
            />
            <span className="text-sm font-black tracking-tight text-emerald-800 uppercase">
              ბიოდიზელი ჯორჯია
            </span>
          </div>

          <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
            <ShieldAlert size={28} />
          </div>

          <div className="space-y-2">
            <h1 className="text-base font-black text-slate-900">QR ბმული მიუწვდომელია</h1>
            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {fatalError || mapQrErrorMessage('INVALID_OR_INACTIVE')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => loadPortal(false)}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer"
          >
            <RefreshCw size={14} />
            თავიდან ცდა
          </button>
        </div>
      </div>
    );
  }

  const todayAlreadyBooked = bookedDatesSet.has(todayDate);

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-800 font-sans flex flex-col">
      {/* Header (mirrors SupplierView without auth/profile menu) */}
      <header className="bg-white border-b border-slate-200 min-h-16 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 shrink-0 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-50 select-none">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/icon-192.png"
            alt="ბიოდიზელი ჯორჯია"
            className="w-8 h-8 rounded-lg object-contain shrink-0"
          />
          <h1 className="text-sm sm:text-base font-black tracking-tight text-emerald-800 uppercase font-sans truncate">
            ბიოდიზელი ჯორჯია
          </h1>
        </div>

        <button
          type="button"
          onClick={() => loadPortal(true)}
          disabled={isRefreshing}
          title="განახლება"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-600 transition cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={13} className={isRefreshing ? 'animate-spin text-emerald-700' : ''} />
          <span className="hidden sm:inline">განახლება</span>
        </button>
      </header>

      {/* Main Container */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 pb-[calc(3rem+env(safe-area-inset-bottom,0px))]">
        <div className="max-w-6xl mx-auto space-y-5">
          {/* Vendor Identity Card (Strictly trade_name + address ONLY) */}
          <div className="bg-white border border-slate-200 rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight truncate">
                {portalData.vendor.trade_name || 'მომწოდებელი'}
              </h2>
              {portalData.vendor.address && (
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-500">
                  <MapPin size={14} className="text-emerald-700 shrink-0" />
                  <span className="truncate">{portalData.vendor.address}</span>
                </div>
              )}
            </div>

            {!isCreating && (
              <button
                type="button"
                onClick={openCreateForm}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold rounded-xl text-xs shadow-xs transition cursor-pointer select-none shrink-0"
              >
                <Plus size={15} strokeWidth={3} />
                <span>შეკვეთის დამატება</span>
              </button>
            )}
          </div>

          {/* Success confirmation banner */}
          {createdConfirmation && !isCreating && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-5 py-4 flex items-start gap-3">
              <CheckCircle2 size={20} className="text-emerald-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5 text-left">
                <p className="text-sm font-extrabold text-emerald-900">
                  შეკვეთა წარმატებით დარეგისტრირდა
                </p>
                <p className="text-xs text-emerald-800 font-medium">
                  დოკუმენტის კოდი:{' '}
                  <span className="font-mono font-bold">{createdConfirmation.doc_number}</span> •
                  თარიღი:{' '}
                  <span className="font-mono font-bold">
                    {formatDate(createdConfirmation.order_date)}
                  </span>
                </p>
              </div>
            </div>
          )}

          {isCreating ? (
            /* ------------------ CREATE-ONLY ORDER FORM ------------------ */
            <form onSubmit={handleSubmitOrder} className="space-y-5 max-w-2xl mx-auto">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreating(false);
                    setSubmitError(null);
                  }}
                  disabled={isSubmitting}
                  className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-slate-50 text-xs font-bold text-gray-700 transition cursor-pointer select-none disabled:opacity-60"
                >
                  <ChevronLeft size={14} />
                  <span>უკან</span>
                </button>

                <h3 className="text-base sm:text-lg font-black text-slate-900">
                  შეკვეთის დამატება
                </h3>

                <button
                  type="submit"
                  disabled={isSubmitting || isSelectedDateBooked}
                  className="inline-flex items-center gap-1.5 px-5 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold rounded-xl text-xs shadow-xs transition cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmitting && <Loader2 size={13} className="animate-spin" />}
                  <span>{isSubmitting ? 'იგზავნება...' : 'შენახვა'}</span>
                </button>
              </div>

              {submitError && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3.5 flex items-start gap-2.5 text-left">
                  <AlertCircle size={17} className="text-rose-600 shrink-0 mt-0.5" />
                  <p className="text-xs font-bold text-rose-800 leading-relaxed">{submitError}</p>
                </div>
              )}

              <div className="bg-white border border-slate-200 p-5 sm:p-6 rounded-2xl space-y-5 text-left">
                <span className="text-xs font-black uppercase text-gray-400 tracking-wider block border-b border-gray-100 pb-2">
                  შეკვეთის დეტალები
                </span>

                {/* Order Date */}
                <div className="space-y-2">
                  <FormInput
                    label="თარიღი *"
                    type="date"
                    min={todayDate}
                    max={maxDate}
                    fontClass="font-mono font-semibold"
                    value={orderDate}
                    onChange={(e) => {
                      setOrderDate(e.target.value);
                      setSubmitError(null);
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.order_date;
                        return next;
                      });
                    }}
                    error={fieldErrors.order_date}
                  />

                  {isSelectedDateBooked && !fieldErrors.order_date && (
                    <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-bold text-amber-800">
                      <CalendarX2 size={15} className="text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        არჩეულ თარიღზე შეკვეთა უკვე დარეგისტრირებულია. იმავე თარიღზე განმეორებითი
                        შეკვეთის დამატება შეუძლებელია.
                      </span>
                    </div>
                  )}
                </div>

                {/* Planned Qty */}
                <FormInput
                  label="გეგმიური რაოდენობა (ლ)"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={10000}
                  step="0.01"
                  placeholder="0"
                  fontClass="font-mono font-bold"
                  value={qtyRequested}
                  onChange={(e) => {
                    setQtyRequested(e.target.value);
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next.qty_requested;
                      return next;
                    });
                  }}
                  error={fieldErrors.qty_requested}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Tanks to leave */}
                  <FormInput
                    label="დასატოვებელი ავზები"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={500}
                    placeholder="0"
                    fontClass="font-mono"
                    value={tanksToLeave}
                    onChange={(e) => {
                      setTanksToLeave(e.target.value);
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.tanks_to_leave;
                        return next;
                      });
                    }}
                    error={fieldErrors.tanks_to_leave}
                  />

                  {/* Tanks to bring */}
                  <FormInput
                    label="წამოსაღები ავზები"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={500}
                    placeholder="0"
                    fontClass="font-mono"
                    value={tanksToBring}
                    onChange={(e) => {
                      setTanksToBring(e.target.value);
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.tanks_to_bring;
                        return next;
                      });
                    }}
                    error={fieldErrors.tanks_to_bring}
                  />
                </div>

                {/* Optional Note */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">
                    შენიშვნა (არასავალდებულო)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={300}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="დამატებითი ინფორმაცია მძღოლისთვის ან ოპერატორისთვის..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15 transition resize-none"
                  />
                  <div className="flex justify-end">
                    <span className="text-[10px] font-mono text-slate-400">
                      {note.length}/300
                    </span>
                  </div>
                </div>

                <div className="pt-1 flex sm:hidden">
                  <button
                    type="submit"
                    disabled={isSubmitting || isSelectedDateBooked}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold rounded-xl text-sm shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting && <Loader2 size={15} className="animate-spin" />}
                    <span>{isSubmitting ? 'იგზავნება...' : 'შეკვეთის გაგზავნა'}</span>
                  </button>
                </div>
              </div>
            </form>
          ) : (
            /* ------------------ READ-ONLY ORDERS HISTORY ------------------ */
            <div className="space-y-5">
              {todayAlreadyBooked && !createdConfirmation && (
                <div className="bg-sky-50/80 border border-sky-200/80 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-sky-900">
                  <CheckCircle2 size={16} className="text-sky-600 shrink-0" />
                  <span>
                    დღევანდელ თარიღზე ({formatDate(todayDate)}) შეკვეთა უკვე დარეგისტრირებულია.
                    შეგიძლიათ დაამატოთ შეკვეთა მომდევნო დღეებისთვის.
                  </span>
                </div>
              )}

              {/* Filters Card */}
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                  <div className="shrink-0">
                    <PeriodFilter
                      startDate={startDate}
                      setStartDate={setStartDate}
                      endDate={endDate}
                      setEndDate={setEndDate}
                      labelBgClass="bg-white"
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <CentralSearchBar
                      searchTerm={searchTerm}
                      onSearchChange={setSearchTerm}
                      onClear={() => setSearchTerm('')}
                      searchPlaceholder="ძებნა დოკუმენტის კოდით..."
                      filters={[
                        {
                          label: 'სტატუსი',
                          value: statusFilter,
                          onChange: setStatusFilter,
                          placeholder: 'ყველა სტატუსი',
                          options: [
                            { value: 'registered', label: 'რეგისტრირებული' },
                            { value: 'driver_assigned', label: 'მძღოლი მინიჭებულია' },
                            { value: 'completed', label: 'დასრულებული' },
                            { value: 'uncompleted', label: 'დაუსრულებელი' },
                            { value: 'cancelled', label: 'გაუქმებული' },
                          ],
                        },
                      ]}
                    />
                  </div>
                </div>
              </div>

              {/* Strictly read-only table (no onRowClick, no edit/delete controls) */}
              <StandardTable
                data={filteredOrders}
                columns={columns}
                isLoading={false}
                emptyMessage="შეკვეთები ვერ მოიძებნა."
              />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
