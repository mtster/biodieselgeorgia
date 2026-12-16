import React, { useState, useRef, useEffect } from 'react';
import { User, Vendor, Order, Warehouse } from '../../types';
import { t, formatDate } from '../../utils/lang';
import { LogOut, Loader2, Plus, ChevronLeft } from 'lucide-react';
import CentralSearchBar from '../CentralSearchBar';
import PeriodFilter from '../PeriodFilter';
import { StandardTable } from '../StandardTable';
import { FormInput, FormSelect } from '../FormInput';
import { checkDuplicateOrder } from '../../services/orderService';
import { generateOrderDocNumber } from '../../utils/docNumber';

interface SupplierViewProps {
  currentUser: User;
  vendor?: Vendor | null;
  orders: Order[];
  warehouses: Warehouse[];
  isLoading?: boolean;
  onSaveOrder: (order: Order) => void;
  onLogOut: () => void;
  isLoggingOut?: boolean;
}

export default function SupplierView({
  currentUser,
  vendor = null,
  orders,
  warehouses,
  isLoading = false,
  onSaveOrder,
  onLogOut,
  isLoggingOut = false
}: SupplierViewProps) {
  const effectiveVendorId = (vendor?.id || currentUser.vendor_id || '').trim();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Editing state
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const toDisplayFormat = (dateVal: string) => {
    if (!dateVal) return '';
    const clean = dateVal.split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      const [y, m, d] = clean.split('-');
      return `${d}/${m}/${y}`;
    }
    return dateVal;
  };

  const toStateFormat = (displayVal: string) => {
    if (!displayVal) return '';
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(displayVal)) {
      const [d, m, y] = displayVal.split('/');
      return `${y}-${m}-${d}`;
    }
    return displayVal;
  };

  const [localDateInput, setLocalDateInput] = useState('');

  useEffect(() => {
    if (editingOrder) {
      setLocalDateInput(toDisplayFormat(editingOrder.order_date));
    } else {
      setLocalDateInput('');
    }
  }, [editingOrder]);

  // Profile menu popup state
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const clickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', clickOutside);
    return () => document.removeEventListener('mousedown', clickOutside);
  }, []);

  const getOrderCalendarDate = (dateVal?: string | null): string => {
    if (!dateVal) return '';
    if (typeof dateVal === 'string' && !dateVal.includes('Z') && !dateVal.includes('+') && !/-\d\d:\d\d$/.test(dateVal)) {
      return dateVal.split('T')[0];
    }
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal).split('T')[0];
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  // Filter supplier orders
  const supplierOrders = orders
    .filter(order => {
      // Only show orders belonging to the logged in supplier
      if (effectiveVendorId && (order.vendor_id || '').trim().toLowerCase() !== effectiveVendorId.toLowerCase()) {
        return false;
      }
      if (order.is_deleted) return false;

      // Search term filter on document number
      if (searchTerm.trim()) {
        const doc = (order.doc_number || '').toLowerCase();
        const s = searchTerm.trim().toLowerCase();
        if (!doc.includes(s)) return false;
      }

      // Status filter
      if (statusFilter && order.status !== statusFilter) return false;

      // Period filter (normalize ISO timestamps so orders on endDate are never excluded)
      if (startDate || endDate) {
        const orderDateStr = getOrderCalendarDate(order.order_date);
        if (startDate && (!orderDateStr || orderDateStr < startDate)) return false;
        if (endDate && (!orderDateStr || orderDateStr > endDate)) return false;
      }

      return true;
    })
    .sort((a, b) => (b.order_date || '').localeCompare(a.order_date || ''));

  // Table Columns Setup
  const columns = [
    {
      header: "თარიღი",
      key: "order_date",
      render: (item: Order) => <span className="font-mono font-medium">{formatDate(item.order_date)}</span>
    },
    {
      header: "დოკუმენტის კოდი",
      key: "doc_number",
      render: (item: Order) => <span className="font-mono font-bold text-gray-900">{item.doc_number}</span>
    },
    {
      header: "სტატუსი",
      key: "status",
      render: (item: Order) => {
        let bg = 'bg-slate-100 text-slate-800';
        let label: string = item.status;
        if (item.status === 'registered') {
          bg = 'bg-sky-50 text-sky-700 border-sky-100';
          label = 'რეგისტრირებული';
        } else if (item.status === 'driver_assigned') {
          bg = 'bg-indigo-50 text-indigo-700 border-indigo-100';
          label = 'მძღოლი მინიჭებულია';
        } else if (item.status === 'completed') {
          bg = 'bg-emerald-50 text-emerald-700 border-emerald-100';
          label = 'დასრულებული';
        } else if (item.status === 'uncompleted') {
          bg = 'bg-amber-50 text-amber-700 border-amber-100';
          label = 'დაუსრულებელი';
        } else if (item.status === 'cancelled') {
          bg = 'bg-rose-50 text-rose-700 border-rose-100';
          label = 'გაუქმებული';
        } else {
          label = item.status;
        }
        return (
          <span className={`px-2.5 py-1 text-[11px] font-bold rounded-full border ${bg} tracking-tight`}>
            {label}
          </span>
        );
      }
    },
    {
      header: "ფაქტობრივი რაოდენობა",
      key: "fact_qty",
      render: (item: Order) => (
        <span className="font-mono font-semibold text-slate-800">
          {item.fact_qty !== undefined && item.fact_qty !== null ? `${item.fact_qty} ლ` : '-'}
        </span>
      )
    },
    {
      header: "ფაქტობრივი ჩაბარება",
      key: "fact_tank_dropoff",
      render: (item: Order) => (
        <span className="font-mono text-slate-700">
          {item.fact_tank_dropoff !== undefined && item.fact_tank_dropoff !== null ? item.fact_tank_dropoff : '-'}
        </span>
      )
    },
    {
      header: "ფაქტობრივი წამოღება",
      key: "fact_tank_pickup",
      render: (item: Order) => (
        <span className="font-mono text-slate-700">
          {item.fact_tank_pickup !== undefined && item.fact_tank_pickup !== null ? item.fact_tank_pickup : '-'}
        </span>
      )
    }
  ];

  // Initialize a new scheduled order
  const handleAddNewOrder = () => {
    const todayIso = new Date().toISOString().split('T')[0];
    const newOrder: Order = {
      id: '',
      order_date: todayIso,
      doc_number: generateOrderDocNumber(todayIso),
      status: 'registered',
      vendor_id: effectiveVendorId,
      warehouse_id: vendor?.warehouse_id || warehouses[0]?.id || '',
      operator_id: currentUser.id,
      qty_requested: undefined as any,
      tanks_to_leave: undefined as any,
      tanks_to_bring: undefined as any,
      fact_qty: undefined,
      fact_tank_dropoff: undefined,
      fact_tank_pickup: undefined,
    };
    setEditingOrder(newOrder);
    setFieldErrors({});
  };

  // Save modified or added order
  const handleSaveOrder = async () => {
    if (!editingOrder) return;
    const errors: Record<string, string> = {};

    if (!localDateInput) {
      errors.order_date = "თარიღი სავალდებულოა";
    } else if (!/^\d{2}\/\d{2}\/\d{4}$/.test(localDateInput)) {
      errors.order_date = "ფორმატი არასწორია (დდ/თთ/წწწწ)";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    const updatedDate = toStateFormat(localDateInput);
    const targetVendorId = effectiveVendorId || editingOrder.vendor_id || '';

    // Block duplicate order on the same calendar date (matches internal & QR rule)
    if (targetVendorId) {
      const localDuplicate = orders.some(o =>
        !o.is_deleted &&
        o.id !== editingOrder.id &&
        (o.vendor_id || '').trim().toLowerCase() === targetVendorId.trim().toLowerCase() &&
        getOrderCalendarDate(o.order_date) === updatedDate
      );
      const dbDuplicate = localDuplicate
        ? true
        : await checkDuplicateOrder(targetVendorId, updatedDate, editingOrder.id || undefined);
      if (dbDuplicate) {
        setFieldErrors({
          order_date: "არჩეულ თარიღზე შეკვეთა უკვე დარეგისტრირებულია"
        });
        return;
      }
    }

    setFieldErrors({});

    // Ensure state values are aligned and fallbacks exist
    const savedOrder: Order = {
      ...editingOrder,
      order_date: updatedDate,
      vendor_id: targetVendorId,
      warehouse_id: editingOrder.warehouse_id || vendor?.warehouse_id || warehouses[0]?.id || '',
      qty_requested: editingOrder.qty_requested || 0,
      tanks_to_leave: editingOrder.tanks_to_leave || 0,
      tanks_to_bring: editingOrder.tanks_to_bring || 0,
      order_source: editingOrder.id ? editingOrder.order_source : 'supplier_portal',
    };

    onSaveOrder(savedOrder);
    setEditingOrder(null);
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-800 font-sans flex flex-col">
      {/* 1. SINGLE PAGE HEADER (No sidebar) */}
      <header className="bg-white border-b border-slate-200 min-h-16 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 shrink-0 px-6 flex items-center justify-between sticky top-0 z-50 select-none">
        <div className="flex items-center gap-3">
          <h1 className="text-base font-black tracking-tight text-emerald-800 uppercase font-sans">
            ბიოდიზელი ჯორჯია
          </h1>
        </div>

        {/* Profile indicator & dropdown */}
        <div className="relative" ref={profileRef}>
          <button
            onClick={() => setProfileOpen(!profileOpen)}
            className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 font-extrabold flex items-center justify-center text-xs text-slate-700 uppercase transition cursor-pointer"
          >
            {currentUser.name.slice(0, 2)}
          </button>

          {profileOpen && (
            <div className="absolute right-0 mt-2 bg-white border border-slate-200 rounded-2xl shadow-lg w-56 py-3 px-4 space-y-3 z-50 text-left">
              <div>
                <p className="text-sm font-bold text-slate-800 truncate">{currentUser.name}</p>
                <span className="text-[11px] text-emerald-600 font-bold font-mono">
                  მომწოდებელი
                </span>
              </div>
              <div className="border-t border-slate-100"></div>
              <button
                onClick={onLogOut}
                disabled={isLoggingOut}
                type="button"
                className="w-full py-2 bg-slate-50 hover:bg-red-50 hover:text-red-600 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-wait"
              >
                {isLoggingOut ? <Loader2 size={14} className="animate-spin text-emerald-700" /> : <LogOut size={14} />}
                გამოსვლა
              </button>
            </div>
          )}
        </div>
      </header>

      {/* 2. BODY CONTAINER */}
      <main className="flex-1 overflow-y-auto p-6 md:p-8 pb-[calc(3rem+env(safe-area-inset-bottom,0px))]">
        <div className="max-w-6xl mx-auto space-y-6">
          
          {editingOrder ? (
            /* ------------------ RESTRICTED 6-FIELD FORM VIEW ------------------ */
            <div className="space-y-6 max-w-2xl mx-auto">
              <div className="flex items-center justify-between">
                <button
                  onClick={() => setEditingOrder(null)}
                  className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl border border-gray-200 bg-white hover:bg-slate-50 text-xs font-bold text-gray-700 transition cursor-pointer select-none"
                >
                  <ChevronLeft size={14} />
                  <span>უკან</span>
                </button>

                <h2 className="text-lg font-black text-slate-850">
                  {!editingOrder.id ? "შეკვეთის დამატება" : "შეკვეთის რედაქტირება"}
                </h2>

                <button
                  onClick={handleSaveOrder}
                  className="px-5 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold rounded-xl text-xs shadow-xs transition cursor-pointer select-none"
                >
                  შენახვა
                </button>
              </div>

              <div className="bg-white border border-slate-200 p-6 rounded-2xl space-y-5 text-left">
                <span className="text-xs font-black uppercase text-gray-400 tracking-wider block border-b border-gray-100 pb-2">
                  შეკვეთის დეტალები
                </span>

                {/* Date field */}
                <FormInput
                  label="თარიღი *"
                  type="text"
                  placeholder="DD/MM/YYYY"
                  fontClass="font-mono"
                  value={localDateInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLocalDateInput(val);
                    if (/^\d{2}\/\d{2}\/\d{4}$/.test(val)) {
                      const dbVal = toStateFormat(val);
                      setEditingOrder(prev => prev ? { ...prev, order_date: dbVal } : null);
                    }
                  }}
                  error={fieldErrors.order_date}
                />

                {/* Doc Number field (ReadOnly / Assigned Automatically) */}
                <FormInput
                  label="დოკუმენტის კოდი"
                  type="text"
                  fontClass="font-mono font-bold text-slate-500"
                  value={editingOrder.doc_number}
                  onChange={() => {}}
                  disabled={true}
                />

                {/* Status field (ReadOnly / Not Changeable by Supplier) */}
                <FormSelect
                  label="შესრულების სტატუსი"
                  value={editingOrder.status}
                  onChange={() => {}}
                  disabled={true}
                  className="bg-slate-50 text-slate-500 font-bold"
                >
                  <option value="registered">რეგისტრირებული</option>
                  <option value="driver_assigned">მძღოლი მინიჭებულია</option>
                  <option value="completed">დასრულებული</option>
                  <option value="uncompleted">დაუსრულებელი</option>
                  <option value="cancelled">გაუქმებული</option>
                </FormSelect>

                {/* Planned Qty field */}
                <FormInput
                  label="გეგმიური რაოდენობა (ლ)"
                  type="number"
                  step="0.01"
                  fontClass="font-mono font-bold"
                  value={editingOrder.qty_requested === undefined || editingOrder.qty_requested === null ? '' : editingOrder.qty_requested}
                  onChange={(e) => setEditingOrder(prev => prev ? { ...prev, qty_requested: e.target.value === '' ? undefined as any : parseFloat(e.target.value) } : null)}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Tanks to leave field */}
                  <FormInput
                    label="დასატოვებელი ავზები"
                    type="number"
                    fontClass="font-mono"
                    value={editingOrder.tanks_to_leave === undefined || editingOrder.tanks_to_leave === null ? '' : editingOrder.tanks_to_leave}
                    onChange={(e) => setEditingOrder(prev => prev ? { ...prev, tanks_to_leave: e.target.value === '' ? undefined as any : parseInt(e.target.value, 10) } : null)}
                  />

                  {/* Tanks to bring field */}
                  <FormInput
                    label="წამოსაღები ავზები"
                    type="number"
                    fontClass="font-mono"
                    value={editingOrder.tanks_to_bring === undefined || editingOrder.tanks_to_bring === null ? '' : editingOrder.tanks_to_bring}
                    onChange={(e) => setEditingOrder(prev => prev ? { ...prev, tanks_to_bring: e.target.value === '' ? undefined as any : parseInt(e.target.value, 10) } : null)}
                  />
                </div>
              </div>
            </div>
          ) : (
            /* ------------------ TABLE VIEW ------------------ */
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-black text-slate-800 tracking-tight">შეკვეთები</h2>
                </div>

                <button
                  onClick={handleAddNewOrder}
                  className="flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold rounded-xl text-xs shadow-xs transition cursor-pointer select-none"
                >
                  <Plus size={14} strokeWidth={3} />
                  <span>შეკვეთის დამატება</span>
                </button>
              </div>

              {/* Standardized Search Bar & Filters */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                  {/* Period date filter */}
                  <div className="shrink-0">
                    <PeriodFilter
                      startDate={startDate}
                      setStartDate={setStartDate}
                      endDate={endDate}
                      setEndDate={setEndDate}
                      labelBgClass="bg-white"
                    />
                  </div>

                  {/* Search and status filter */}
                  <div className="flex-1 min-w-0">
                    <CentralSearchBar
                      searchTerm={searchTerm}
                      onSearchChange={setSearchTerm}
                      onClear={() => setSearchTerm('')}
                      searchPlaceholder="ძებნა დოკუმენტის კოდით..."
                      filters={[
                        {
                          label: "სტატუსი",
                          value: statusFilter,
                          onChange: setStatusFilter,
                          placeholder: "ყველა სტატუსი",
                          options: [
                            { value: 'registered', label: 'რეგისტრირებული' },
                            { value: 'driver_assigned', label: 'მძღოლი მინიჭებულია' },
                            { value: 'completed', label: 'დასრულებული' },
                            { value: 'uncompleted', label: 'დაუსრულებელი' },
                            { value: 'cancelled', label: 'გაუქმებული' },
                          ]
                        }
                      ]}
                    />
                  </div>
                </div>
              </div>

              {/* Standardized Table list */}
              <StandardTable
                data={supplierOrders}
                columns={columns}
                isLoading={isLoading}
                onRowClick={(item) => {
                  setEditingOrder({ ...item });
                  setFieldErrors({});
                }}
                emptyMessage="შეკვეთები ვერ მოიძებნა."
              />
            </div>
          )}

        </div>
      </main>
    </div>
  );
}
