import React from 'react';
import { Order, Vendor, User, Warehouse, Direction, Truck, City, District } from '../../types';
import { Edit2, Trash2, Check, CalendarClock, QrCode } from 'lucide-react';
import { StandardTable, ColumnConfig } from '../StandardTable';
import { ManagedColumn } from '../ColumnsManagerModal';
import { t, formatDate, formatDateTime, formatPhone, formatOrderCompletionTime } from '../../utils/lang';
import { SelectAllHeaderCheckbox } from '../common/SelectAllHeaderCheckbox';
import { KEY_CITIES, KEY_DISTRICTS, getLocal } from '../../services/localStorage';

interface Props {
  currentEmployee: User;
  filteredOrders: Order[];
  suppliers: Vendor[];
  warehouses: Warehouse[];
  employees: User[];
  directions: Direction[];
  trucks?: Truck[];
  cities?: City[];
  districts?: District[];
  startEdit: (ord: Order, readOnly?: boolean) => void;
  askDelete: (id: string, docNum: string, vendorName?: string) => void;
  selectedOrders?: string[];
  setSelectedOrders?: React.Dispatch<React.SetStateAction<string[]>>;
  managedCols: ManagedColumn[];
  serverTotalCount?: number;
  page?: number;
  onPageChange?: (newPage: number) => void;
  isLoading?: boolean;
  isSearching?: boolean;
}

export default function OrdersList({
  currentEmployee,
  filteredOrders,
  suppliers,
  warehouses,
  employees,
  directions,
  trucks = [],
  cities = [],
  districts = [],
  startEdit,
  askDelete,
  selectedOrders = [],
  setSelectedOrders,
  managedCols = [],
  serverTotalCount,
  page,
  onPageChange,
  isLoading,
  isSearching
}: Props) {
  const cityMap = new Map<string, string>();
  (cities || []).forEach(c => {
    if (c.id) cityMap.set(c.id, c.name);
    if (c.name) cityMap.set(c.name, c.name);
  });
  getLocal<City[]>(KEY_CITIES, []).forEach(c => {
    if (c.id && !cityMap.has(c.id)) cityMap.set(c.id, c.name);
  });

  const districtMap = new Map<string, string>();
  (districts || []).forEach(d => {
    if (d.id) districtMap.set(d.id, d.name);
    if (d.name) districtMap.set(d.name, d.name);
  });
  getLocal<District[]>(KEY_DISTRICTS, []).forEach(d => {
    if (d.id && !districtMap.has(d.id)) districtMap.set(d.id, d.name);
  });

  const handleRowClick = (ord: Order) => {
    startEdit(ord, false);
  };

  const toggleSelect = (ordId: string) => {
    if (!setSelectedOrders) return;
    if (selectedOrders.includes(ordId)) {
      setSelectedOrders(selectedOrders.filter(id => id !== ordId));
    } else {
      setSelectedOrders([...selectedOrders, ordId]);
    }
  };

  const findSupplier = (vendorId?: string, ord?: Order) => {
    if (ord && (ord as any).vendor) {
      return (ord as any).vendor;
    }
    if (!vendorId) return null;
    const cleanId = String(vendorId).trim().toLowerCase();
    return suppliers.find(s => s.id === vendorId || (s.id && String(s.id).trim().toLowerCase() === cleanId)) || null;
  };

  const columnMap: Record<string, ColumnConfig<Order>> = {
    order_date: {
      header: t('Order Date'),
      key: 'order_date',
      render: (ord) => formatDate(ord.order_date)
    },
    status: {
      header: t('Status'),
      key: 'status',
      className: 'whitespace-nowrap',
      render: (ord) => {
        const s = ord.status;
        let label = t(s);
        if (s === 'driver_assigned') label = t('Driver Assigned');
        else if (s === 'picked_up') label = t('Picked Up');
        else if (s === 'completed') label = t('Completed');
        else if (s === 'cancelled') label = t('cancelled');
        else if (s === 'uncompleted') label = t('uncompleted');
        else if (s === 'registered') label = t('registered');

        const statusStyles: Record<string, string> = {
          completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          driver_assigned: 'bg-blue-50 text-blue-800 border-blue-200',
          picked_up: 'bg-indigo-50 text-indigo-800 border-indigo-200',
          registered: 'bg-slate-100 text-slate-700 border-slate-200',
          cancelled: 'bg-rose-50 text-rose-800 border-rose-200',
          uncompleted: 'bg-amber-50 text-amber-800 border-amber-200',
        };

        const badgeClass = statusStyles[s] || 'bg-slate-50 text-slate-700 border-slate-200';

        return (
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[10px] font-bold tracking-wide whitespace-nowrap ${badgeClass}`}>
            {label}
          </span>
        );
      }
    },
    completed_at: {
      header: t('Completion Time'),
      key: 'completed_at',
      render: (ord) => ord.completed_at ? formatOrderCompletionTime(ord.completed_at) : '-'
    },
    vendor_id: {
      header: t('Supplier'),
      key: 'supplier',
      className: 'max-w-[200px] xl:max-w-[260px]',
      render: (ord) => {
        const supplierObj = findSupplier(ord.vendor_id, ord);
        const name = (supplierObj?.trade_name || supplierObj?.company_name) || ord.vendor_name || t('Supplier');
        return (
          <div className="max-w-[200px] xl:max-w-[260px] truncate" title={name}>
            <span className="font-semibold text-gray-800">{name}</span>
          </div>
        );
      }
    },
    city: {
      header: t('City'),
      key: 'city',
      render: (ord) => {
        const vendor = findSupplier(ord.vendor_id, ord);
        const raw = vendor?.city || ord.city || '';
        const name = cityMap.get(raw) || raw || '-';
        return <div className="max-w-[140px] truncate" title={name}>{name}</div>;
      }
    },
    address: {
      header: t('Address'),
      key: 'address',
      render: (ord) => {
        const vendor = findSupplier(ord.vendor_id, ord);
        const val = vendor?.address || ord.address || '-';
        return <div className="max-w-[220px] truncate" title={val}>{val}</div>;
      }
    },
    contacts: {
      header: t('Contact'),
      key: 'contacts',
      render: (ord) => {
        let contact: any = (ord as any).contact || null;
        if (!contact) {
          const vendor = findSupplier(ord.vendor_id, ord);
          if (vendor?.contacts && vendor.contacts.length > 0) {
            const assignedContact = ord.contact_id 
              ? vendor.contacts.find((c: any) => c.id === ord.contact_id) 
              : null;
            contact = assignedContact || vendor.contacts.find((c: any) => c.is_default) || vendor.contacts[0];
          }
        }
        const name = contact?.name || (ord as any).contact_name || '';
        const phone = contact?.phone || (ord as any).contact_phone || '';
        if (!name && !phone) return '-';
        const phoneFormatted = phone ? formatPhone(phone) : '';
        const val = phoneFormatted ? `${name}(${phoneFormatted})` : (name || '-');
        return <div className="max-w-[200px] truncate" title={val}>{val}</div>;
      }
    },
    note: {
      header: t('Comment'),
      key: 'comment',
      render: (ord) => {
        const notes = ord.notes && ord.notes.length > 0 ? ord.notes : null;
        if (notes && notes.length > 0) {
          const hasImportant = notes.some(n => n.before_leaving_base);
          const priorityNote = notes.find(n => n.before_leaving_base) || notes[0];
          const author = (employees?.find(e => e.id === priorityNote.user_id)?.name) || priorityNote.user_name || '';

          return (
            <div 
              className="flex items-center gap-1.5 max-w-[240px]" 
              title={notes.map(n => {
                const a = (employees?.find(e => e.id === n.user_id)?.name) || n.user_name || '';
                return `${a ? a + ': ' : ''}${n.comment}${n.before_leaving_base ? ' [ბაზიდან გასვლამდე საყურადღებო]' : ''}`;
              }).join('\n')}
            >
              {hasImportant && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold shrink-0 border border-rose-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse shrink-0" />
                  საყურადღებო
                </span>
              )}
              <span className={`truncate text-xs ${hasImportant ? 'text-rose-700 font-semibold' : 'text-gray-700'}`}>
                {priorityNote.comment}
              </span>
              {notes.length > 1 && (
                <span className="text-[10px] px-1.5 py-0.2 bg-gray-100 text-gray-500 rounded font-mono shrink-0">
                  +{notes.length - 1}
                </span>
              )}
            </div>
          );
        }
        return ord.note ? (
          <span className="truncate text-xs text-gray-700 max-w-[200px] block" title={ord.note}>{ord.note}</span>
        ) : '-';
      }
    },
    planned: {
      header: (
        <div className="flex flex-col items-center justify-center leading-[1.05] tracking-tight py-0 select-none">
          <span className="text-[9px] font-bold text-amber-800">შეკვ.</span>
          <span className="text-[9px] font-extrabold text-amber-950">რაოდენობა</span>
        </div>
      ),
      key: 'planned',
      className: 'bg-amber-50/70 font-semibold text-gray-950 px-1 text-center w-16 max-w-[72px]',
      render: (ord) => ord.qty_requested != null ? `${ord.qty_requested} ლ` : '-'
    },
    tanks_to_bring: {
      header: (
        <div className="flex flex-col items-center justify-center leading-[1.05] tracking-tight py-0 select-none">
          <span className="text-[9px] font-bold text-amber-800">შეკვ.</span>
          <span className="text-[9px] font-extrabold text-amber-950">გამოტანა</span>
        </div>
      ),
      key: 'tanks_to_bring',
      className: 'bg-amber-50/70 font-semibold text-gray-950 px-1 text-center w-14 max-w-[64px]',
      render: (ord) => ord.tanks_to_bring != null ? `${ord.tanks_to_bring}` : '-'
    },
    tanks_to_leave: {
      header: (
        <div className="flex flex-col items-center justify-center leading-[1.05] tracking-tight py-0 select-none">
          <span className="text-[9px] font-bold text-amber-800">შეკვ.</span>
          <span className="text-[9px] font-extrabold text-amber-950">დატოვება</span>
        </div>
      ),
      key: 'tanks_to_leave',
      className: 'bg-amber-50/70 font-semibold text-gray-950 px-1 text-center w-14 max-w-[64px]',
      render: (ord) => ord.tanks_to_leave != null ? `${ord.tanks_to_leave}` : '-'
    },
    fact_qty: {
      header: (
        <div className="flex flex-col items-center justify-center leading-[1.05] tracking-tight py-0 select-none">
          <span className="text-[9px] font-bold text-sky-800">ფაქტ.</span>
          <span className="text-[9px] font-extrabold text-sky-950">რაოდენობა</span>
        </div>
      ),
      key: 'fact_qty',
      className: 'bg-sky-100/75 font-semibold text-sky-950 px-1 text-center w-16 max-w-[72px]',
      render: (ord) => ord.fact_qty != null ? `${ord.fact_qty} ლ` : '-'
    },
    fact_tank_pickup: {
      header: (
        <div className="flex flex-col items-center justify-center leading-[1.05] tracking-tight py-0 select-none">
          <span className="text-[9px] font-bold text-sky-800">ფაქტ.</span>
          <span className="text-[9px] font-extrabold text-sky-950">გამოტანა</span>
        </div>
      ),
      key: 'fact_tank_pickup',
      className: 'bg-sky-100/75 font-semibold text-sky-950 px-1 text-center w-14 max-w-[64px]',
      render: (ord) => ord.fact_tank_pickup === undefined || ord.fact_tank_pickup === null ? '-' : ord.fact_tank_pickup
    },
    fact_tank_dropoff: {
      header: (
        <div className="flex flex-col items-center justify-center leading-[1.05] tracking-tight py-0 select-none">
          <span className="text-[9px] font-bold text-sky-800">ფაქტ.</span>
          <span className="text-[9px] font-extrabold text-sky-950">დატოვება</span>
        </div>
      ),
      key: 'fact_tank_dropoff',
      className: 'bg-sky-100/75 font-semibold text-sky-950 px-1 text-center w-14 max-w-[64px]',
      render: (ord) => ord.fact_tank_dropoff === undefined || ord.fact_tank_dropoff === null ? '-' : ord.fact_tank_dropoff
    },
    district: {
      header: t('District'),
      key: 'district',
      render: (ord) => {
        const vendor = findSupplier(ord.vendor_id, ord);
        const raw = vendor?.district || ord.district || '';
        const name = districtMap.get(raw) || raw || '-';
        return <div className="max-w-[140px] truncate" title={name}>{name}</div>;
      }
    },
    direction: {
      header: t('Direction'),
      key: 'direction',
      render: (ord) => {
        const vendor = findSupplier(ord.vendor_id, ord);
        const dirId = vendor?.direction_id || ord.direction_id;
        if (!dirId) return '-';
        const d = directions.find(dir => dir.id === dirId);
        return d ? d.name : '-';
      }
    },
    truck_plate: {
      header: t('Vehicle'),
      key: 'truck_plate',
      render: (ord) => {
        const isValidUuid = (val?: string) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
        if (ord.truck_plate && !isValidUuid(ord.truck_plate) && ord.truck_plate.trim()) {
          return ord.truck_plate;
        }
        if (ord.vehicle_id && trucks && trucks.length > 0) {
          const matched = trucks.find(t => t.id === ord.vehicle_id || t.plate_number === ord.vehicle_id);
          if (matched?.plate_number) return matched.plate_number;
        }
        if (ord.truck_plate && trucks && trucks.length > 0) {
          const matched = trucks.find(t => t.id === ord.truck_plate || t.plate_number === ord.truck_plate);
          if (matched?.plate_number) return matched.plate_number;
        }
        return ord.truck_plate || '-';
      }
    },
    driver_id: {
      header: t('Driver'),
      key: 'driver_id',
      render: (ord) => {
        if (!ord.driver_id) return '-';
        const emp = employees.find(e => e.id === ord.driver_id);
        return emp ? emp.name : '-';
      }
    },
    companion_id: {
      header: t('Assistant'),
      key: 'companion_id',
      render: (ord) => {
        if (!ord.companion_id) return '-';
        const emp = employees.find(e => e.id === ord.companion_id);
        return emp ? emp.name : '-';
      }
    },
    doc_number: {
      header: t('Doc Num'),
      key: 'doc_number',
      render: (ord) => (
        <div className="inline-flex items-center gap-1.5">
          <span>{ord.doc_number}</span>
          {ord.order_source === 'qr' && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-teal-50 text-teal-800 border border-teal-200/80 uppercase tracking-wider select-none"
              title="შეკვეთა დაემატა QR კოდით"
            >
              <QrCode size={10} className="text-teal-600 shrink-0" />
              QR
            </span>
          )}
        </div>
      )
    },
    warehouse_id: {
      header: t('Warehouse'),
      key: 'warehouse_name',
      render: (ord) => {
        const wh = warehouses.find(w => w.id === ord.warehouse_id);
        return wh ? wh.name : (ord.warehouse_name || 'Unassigned Warehouse');
      }
    },
    operator_id: {
      header: t('Created By') || 'შექმნა',
      key: 'operator_id',
      render: (ord) => {
        if (ord.order_source === 'qr') {
          return (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200/80 shadow-2xs tracking-wide select-none"
              title="შეკვეთა დაემატა QR პორტალიდან"
            >
              <QrCode size={12} className="text-teal-600 shrink-0" />
              <span>QR პორტალი</span>
            </span>
          );
        }
        const isPlanned =
          ord.order_source === 'planned' ||
          (!ord.operator_id && !ord.created_by) ||
          (Array.isArray(ord.notes) && ord.notes.some(n => n?.comment?.includes('გეგმიური') || n?.comment?.toLowerCase().includes('automated scheduled')));
        if (isPlanned) {
          return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/70 shadow-2xs tracking-wide select-none" title="ავტომატური გეგმიური შეკვეთა">
              <CalendarClock size={12} className="text-emerald-600 shrink-0" />
              <span>გეგმიური</span>
            </span>
          );
        }
        const creatorId = ord.operator_id || ord.created_by;
        if (!creatorId) return <span className="text-gray-400 text-xs">-</span>;
        const emp = employees.find(e => e.id === creatorId);
        return <span className="text-gray-800 text-xs font-normal">{emp ? emp.name : (ord.operator_name || '-')}</span>;
      }
    },
    created_at: {
      header: t('Created At') || 'შეიქმნა',
      key: 'created_at',
      render: (ord) => ord.created_at ? formatDateTime(ord.created_at) : '-'
    }
  };

  // Aliases for backward compatibility with any custom/legacy IDs
  columnMap['vendor_name'] = columnMap['vendor_id'];
  columnMap['vendor_address'] = columnMap['address'];
  columnMap['vendor_location'] = columnMap['district'];
  columnMap['qty_requested'] = columnMap['planned'];
  columnMap['driver_name'] = columnMap['driver_id'];
  columnMap['companion_name'] = columnMap['companion_id'];
  columnMap['operator_name'] = columnMap['operator_id'];
  columnMap['notes'] = columnMap['note'];
  columnMap['warehouse_name'] = columnMap['warehouse_id'];

  const columns: ColumnConfig<Order>[] = [];

  const visibleIds = filteredOrders.map(o => o.id);
  const isAllVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedOrders.includes(id));
  const isSomeVisibleSelected = visibleIds.some(id => selectedOrders.includes(id));

  const handleToggleAll = () => {
    if (!setSelectedOrders) return;
    if (isAllVisibleSelected) {
      setSelectedOrders(selectedOrders.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedOrders(Array.from(new Set([...selectedOrders, ...visibleIds])));
    }
  };

  // Prepend select checkbox column
  columns.push({
    header: (
      <SelectAllHeaderCheckbox
        allSelected={isAllVisibleSelected}
        someSelected={isSomeVisibleSelected}
        onToggle={handleToggleAll}
        disabled={filteredOrders.length === 0}
      />
    ),
    key: 'select',
    className: 'w-12 text-center',
    render: (ord) => {
      const isChecked = selectedOrders.includes(ord.id);
      return (
        <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-center w-full h-full bg-transparent">
          <button
            type="button"
            onClick={() => toggleSelect(ord.id)}
            className={`w-4 h-4 rounded-[4px] border flex items-center justify-center p-0 shrink-0 mx-auto cursor-pointer transition-colors ${
              isChecked
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-gray-300 bg-white hover:border-gray-400'
            }`}
          >
            {isChecked && (
              <Check size={12} strokeWidth={3.5} className="block shrink-0 translate-y-[0.5px]" />
            )}
          </button>
        </div>
      );
    }
  });

  // Map dynamic visible columns
  managedCols.forEach((col) => {
    if (col.visible) {
      if (columnMap[col.id]) {
        columns.push(columnMap[col.id]);
      } else {
        columns.push({
          header: t(col.label),
          key: col.id,
          render: (item: any) => item[col.id] ?? '-'
        });
      }
    }
  });

  // Append action button column at the end
  // columns.push({
  //   header: 'Actions',
  //   key: 'actions',
  //   className: 'text-right',
  //   render: (ord) => (
  //     <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-end gap-1 select-none">
  //       <button 
  //         onClick={() => startEdit(ord, false)}
  //         className="p-1 px-1.5 text-gray-400 hover:text-emerald-800 hover:bg-slate-100 rounded-lg cursor-pointer transition-all"
  //         title="Modify details"
  //       >
  //         <Edit2 size={13} />
  //       </button>
  //       <button 
  //         onClick={() => askDelete(ord.id, ord.doc_number)}
  //         className="p-1 px-1.5 text-gray-400 hover:text-red-700 hover:bg-slate-100 rounded-lg cursor-pointer transition-all"
  //         title="Delete coordinate"
  //       >
  //         <Trash2 size={13} />
  //       </button>
  //     </div>
  //   )
  // });

  const rowClassName = (ord: Order) => {
    const isChecked = selectedOrders.includes(ord.id);
    return isChecked ? 'bg-emerald-50/70 hover:bg-emerald-100/70' : 'hover:bg-slate-50';
  };

  return (
    <StandardTable
      data={filteredOrders}
      columns={columns}
      onRowClick={handleRowClick}
      rowClassName={rowClassName}
      emptyMessage={t("No active collection order entries were located.")}
      serverTotalCount={serverTotalCount}
      page={page}
      onPageChange={onPageChange}
      isLoading={isLoading}
      isSearching={isSearching}
    />
  );
}
