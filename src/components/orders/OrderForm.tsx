import React, { useState, useEffect, useRef } from 'react';
import { Order, Vendor, Warehouse, User, Truck, VendorComment, Communication } from '../../types';
import OrderFormFields from './OrderFormFields';
import SupplierCommentsSidePanel from './SupplierCommentsSidePanel';
import OrderCommunicationsSection from './OrderCommunicationsSection';
import { t } from '../../utils/lang';
import { getVendorById } from '../../lib/db';
import { checkDuplicateOrder, SaveOrderOptions } from '../../services/orderService';
import { appCache } from '../../utils/cache';
import ErrorModal from '../ErrorModal';

interface Props {
  editingOrder: Order;
  setEditingOrder: React.Dispatch<React.SetStateAction<Order | null>>;
  suppliers: Vendor[];
  warehouses: Warehouse[];
  employees: User[];
  trucks: Truck[];
  currentEmployee: User;
  onSave: (order: Order, options?: SaveOrderOptions) => Promise<any> | void;
  onCancel: () => void;
  formRef?: React.RefObject<{ 
    save: (onSuccess?: (vendorId: string) => void) => void; 
    fillDummy: () => void;
    saveAndReminder?: (onSuccess?: (vendorId: string) => void) => void;
  }>;
  isReadOnly?: boolean;
  onSavingStateChange?: (isSaving: boolean) => void;
  onSaveCommunication?: (comm: Communication, options?: any) => Promise<any> | void;
  onDeleteCommunication?: (id: string, metadataHint?: { vendor_id?: string | null; type?: string | null }) => Promise<void> | void;
}

export default function OrderForm({
  editingOrder,
  setEditingOrder,
  suppliers,
  warehouses,
  employees,
  trucks,
  currentEmployee,
  onSave,
  onCancel,
  formRef,
  isReadOnly = false,
  onSavingStateChange,
  onSaveCommunication,
  onDeleteCommunication
}: Props) {
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorModal, setErrorModal] = useState<{ isOpen: boolean; title: string; errorMsg: string }>({
    isOpen: false,
    title: '',
    errorMsg: ''
  });

  // Search state for autocomplete select
  const [vendorSearch, setVendorSearch] = useState('');
  const [showVendorSuggestions, setShowVendorSuggestions] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState<Vendor | null>(null);

  const initialSnapshotRef = useRef<{
    isNew: boolean;
    order: Partial<Order>;
  } | null>(null);

  useEffect(() => {
    if (editingOrder) {
      initialSnapshotRef.current = {
        isNew: !editingOrder.id || editingOrder.id.startsWith('order-temp-'),
        order: JSON.parse(JSON.stringify(editingOrder))
      };
    }
  }, [editingOrder?.id]);

  // Pre-fill vendorSearch term and resolve selectedSupplier with its comments
  useEffect(() => {
    if (!editingOrder.vendor_id) {
      setVendorSearch('');
      setSelectedSupplier(null);
      return;
    }
    const cleanVendorId = String(editingOrder.vendor_id).trim().toLowerCase();
    const vendorObj = ((editingOrder as any).vendor as Vendor | undefined) || suppliers.find(s => s.id === editingOrder.vendor_id || (s.id && String(s.id).trim().toLowerCase() === cleanVendorId));
    if (vendorObj) {
      setSelectedSupplier(vendorObj);
      const name = vendorObj.trade_name || vendorObj.company_name || '';
      setVendorSearch(name);
      if (!editingOrder.vendor_name || !editingOrder.address) {
        setEditingOrder(prev => prev ? { 
          ...prev, 
          vendor_name: prev.vendor_name || name,
          address: prev.address || vendorObj.address,
          city: prev.city || vendorObj.city,
          district: prev.district || vendorObj.district
        } : null);
      }
      if (!Array.isArray(vendorObj.comments)) {
        getVendorById(editingOrder.vendor_id).then(v => {
          if (v) {
            setSelectedSupplier({
              ...v,
              comments: Array.isArray(v.comments) ? v.comments : []
            });
          }
        });
      }
    } else if (editingOrder.vendor_name) {
      setVendorSearch(editingOrder.vendor_name);
      getVendorById(editingOrder.vendor_id).then(v => {
        if (v) {
          setSelectedSupplier(v);
        }
      });
    } else {
      getVendorById(editingOrder.vendor_id).then(v => {
        if (v) {
          setSelectedSupplier(v);
          const name = v.trade_name || v.company_name || '';
          setVendorSearch(name);
          setEditingOrder(prev => prev ? { 
            ...prev, 
            vendor_name: name,
            address: prev.address || v.address,
            city: prev.city || v.city,
            district: prev.district || v.district,
            warehouse_id: prev.warehouse_id || v.warehouse_id
          } : null);
        }
      });
    }
  }, [editingOrder.vendor_id, suppliers]);

  const normalizeNullableNum = (v: any): number | null => {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return isNaN(n) ? null : n;
  };

  const extractCalendarDate = (dateVal?: string | null): string => {
    if (!dateVal) return '';
    const d = new Date(dateVal);
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return dateVal.includes('T') ? dateVal.split('T')[0] : dateVal.substring(0, 10);
  };

  const hasOrderChanges = (): boolean => {
    if (!initialSnapshotRef.current || initialSnapshotRef.current.isNew) {
      return true;
    }
    const initO = initialSnapshotRef.current.order as Record<string, any>;
    const currO = editingOrder as Record<string, any>;
    if (!initO) return true;

    const fieldsToCompare: (keyof Order)[] = [
      'vendor_id', 'order_date', 'warehouse_id', 'contact_id',
      'driver_id', 'companion_id', 'truck_plate', 'direction_id',
      'status', 'note', 'address', 'city', 'district', 'vehicle_id',
      'doc_number', 'operator_id', 'created_by', 'pickup_date_time'
    ];

    for (const f of fieldsToCompare) {
      const v1 = (editingOrder[f] ?? '').toString().trim();
      const v2 = (initO[f] ?? '').toString().trim();
      if (v1 !== v2) return true;
    }

    if (normalizeNullableNum(editingOrder.qty_requested) !== normalizeNullableNum(initO.qty_requested)) return true;
    if (Number(editingOrder.tanks_to_bring || 0) !== Number(initO.tanks_to_bring || 0)) return true;
    if (Number(editingOrder.tanks_to_leave || 0) !== Number(initO.tanks_to_leave || 0)) return true;
    if (Number(editingOrder.fact_qty || 0) !== Number(initO.fact_qty || 0)) return true;
    if (Number(editingOrder.fact_tank_dropoff || 0) !== Number(initO.fact_tank_dropoff || 0)) return true;
    if (Number(editingOrder.fact_tank_pickup || 0) !== Number(initO.fact_tank_pickup || 0)) return true;

    // Check dynamic custom_* columns
    const customKeys = new Set<string>();
    Object.keys(currO).forEach(k => { if (k.startsWith('custom_')) customKeys.add(k); });
    Object.keys(initO).forEach(k => { if (k.startsWith('custom_')) customKeys.add(k); });
    for (const k of customKeys) {
      const v1 = (currO[k] ?? '').toString().trim();
      const v2 = (initO[k] ?? '').toString().trim();
      if (v1 !== v2) return true;
    }

    // Check notes / comments array changes (add, edit, delete)
    const currentNotes = editingOrder.notes || [];
    const initNotes = initO.notes || [];
    if (currentNotes.length !== initNotes.length) return true;
    if (JSON.stringify(currentNotes) !== JSON.stringify(initNotes)) return true;

    return false;
  };

  const handleSaveAll = async (onSuccessCallback?: (vendorId: string) => void) => {
    const errs: Record<string, string> = {};

    if (!editingOrder.vendor_id) {
      errs.vendor_id = 'გთხოვთ აირჩიოთ მომწოდებელი.';
    }
    if (!editingOrder.warehouse_id) {
      errs.warehouse_id = 'გთხოვთ აირჩიოთ დანიშნულების საწყობი.';
    }

    const cleanVendorId = String(editingOrder.vendor_id || '').trim().toLowerCase();
    const supplierObj =
      (selectedSupplier && selectedSupplier.id === editingOrder.vendor_id ? selectedSupplier : null) ||
      suppliers.find(s => s.id === editingOrder.vendor_id || (s.id && String(s.id).trim().toLowerCase() === cleanVendorId));
    const effectiveContactId = editingOrder.contact_id || supplierObj?.contacts?.find(c => c.is_default)?.id || supplierObj?.contacts?.[0]?.id || '';
    if (!effectiveContactId && supplierObj?.contacts && supplierObj.contacts.length > 0) {
      errs.contact_id = 'გთხოვთ აირჩიოთ კონტაქტი.';
    }

    if (editingOrder.tanks_to_bring === undefined || editingOrder.tanks_to_bring === null || isNaN(editingOrder.tanks_to_bring) || (editingOrder.tanks_to_bring as any) === '') {
      errs.tanks_to_bring = 'ავზების წამოღება სავალდებულოა.';
    }
    if (editingOrder.tanks_to_leave === undefined || editingOrder.tanks_to_leave === null || isNaN(editingOrder.tanks_to_leave) || (editingOrder.tanks_to_leave as any) === '') {
      errs.tanks_to_leave = 'ავზების დატოვება სავალდებულოა.';
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setFieldErrors({});

    // If no changes were made to an existing order, skip duplicate check and save completely
    if (!hasOrderChanges()) {
      onSavingStateChange?.(false);
      if (onSuccessCallback) {
        onSuccessCallback(editingOrder.vendor_id);
      } else {
        onCancel();
      }
      return;
    }

    const isNewOrder = !initialSnapshotRef.current || initialSnapshotRef.current.isNew;
    const initO = initialSnapshotRef.current?.order;
    const vendorChanged = isNewOrder || (editingOrder.vendor_id || '') !== (initO?.vendor_id || '');
    const rawDateChanged = (editingOrder.order_date || '') !== (initO?.order_date || '');
    const orderCalendarDateChanged = isNewOrder || (rawDateChanged && extractCalendarDate(editingOrder.order_date) !== extractCalendarDate(initO?.order_date));

    onSavingStateChange?.(true);

    // Only run duplicate order DB check when creating a new order or changing vendor / calendar date
    if (isNewOrder || vendorChanged || orderCalendarDateChanged) {
      const isDuplicate = await checkDuplicateOrder(
        editingOrder.vendor_id,
        editingOrder.order_date,
        editingOrder.id || undefined
      );

      if (isDuplicate) {
        onSavingStateChange?.(false);
        setErrorModal({
          isOpen: true,
          title: 'შეკვეთა უკვე არსებობს',
          errorMsg: 'აღნიშნული მომწოდებლისთვის ამ თარიღში შეკვეთა უკვე არსებობს.'
        });
        return;
      }
    }

    try {
      // Build pickup date/time ISO value only when transitioning into completed
      let finalOrder = { ...editingOrder };
      if (finalOrder.status === 'completed' && !finalOrder.pickup_date_time && (isNewOrder || initO?.status !== 'completed')) {
        finalOrder.pickup_date_time = new Date().toISOString();
      }

      const warehouseObj = warehouses.find(w => w.id === finalOrder.warehouse_id);
      const operatorObj = employees.find(e => e.id === finalOrder.operator_id);
      const driverObj = employees.find(e => e.id === finalOrder.driver_id);
      const companionObj = employees.find(e => e.id === finalOrder.companion_id);
      const truckObj = trucks.find(t => 
        (finalOrder.vehicle_id && (t.id === finalOrder.vehicle_id || t.plate_number === finalOrder.vehicle_id)) || 
        (finalOrder.truck_plate && (t.plate_number === finalOrder.truck_plate || t.id === finalOrder.truck_plate))
      );

      const finalVendorId = finalOrder.vendor_id || editingOrder.vendor_id;
      const finalContactId = effectiveContactId || finalOrder.contact_id;
      const resolvedContactObj = finalContactId
        ? (
            supplierObj?.contacts?.find(c => c.id === finalContactId) ||
            appCache.get<any>(`vendor_contact_item_${finalContactId}`) ||
            (finalOrder.contact?.id === finalContactId ? finalOrder.contact : undefined)
          )
        : undefined;

      const final: Order = {
        ...finalOrder,
        vendor_id: finalVendorId,
        contact_id: finalContactId,
        ...(resolvedContactObj ? {
          contact: resolvedContactObj,
          contact_name: resolvedContactObj.name || '',
          contact_phone: resolvedContactObj.phone || ''
        } : {}),
        qty_requested: (finalOrder.qty_requested !== undefined && finalOrder.qty_requested !== null && (finalOrder.qty_requested as any) !== '' && !isNaN(Number(finalOrder.qty_requested))) ? Number(finalOrder.qty_requested) : undefined,
        tanks_to_bring: (finalOrder.tanks_to_bring !== undefined && finalOrder.tanks_to_bring !== null && !isNaN(finalOrder.tanks_to_bring)) ? Number(finalOrder.tanks_to_bring) : 0,
        tanks_to_leave: (finalOrder.tanks_to_leave !== undefined && finalOrder.tanks_to_leave !== null && !isNaN(finalOrder.tanks_to_leave)) ? Number(finalOrder.tanks_to_leave) : 0,
        vehicle_id: truckObj?.id || finalOrder.vehicle_id || undefined,
        truck_plate: truckObj?.plate_number || finalOrder.truck_plate || '',
        vendor_name: (supplierObj?.trade_name || supplierObj?.company_name) || finalOrder.vendor_name || vendorSearch || '',
        warehouse_name: warehouseObj?.name || '',
        operator_name: operatorObj?.name || currentEmployee.name,
        driver_name: driverObj?.name || finalOrder.driver_name || '',
        companion_name: companionObj?.name || finalOrder.companion_name || ''
      };

      const saveOptions: SaveOrderOptions = {
        isNew: isNewOrder,
        previousOrder: isNewOrder ? null : (initO || null),
      };

      const savedRes = await onSave(final, saveOptions);
      if (savedRes === null) {
        onSavingStateChange?.(false);
        return;
      }
      const targetVendorId = finalVendorId;
      onSavingStateChange?.(false);
      if (onSuccessCallback) {
        onSuccessCallback(targetVendorId);
      }
    } catch (err) {
      onSavingStateChange?.(false);
      console.error('Error in handleSaveAll:', err);
    }
  };

  React.useImperativeHandle(formRef, () => ({
    save: (onSuccess?: (vendorId: string) => void) => handleSaveAll(onSuccess),
    fillDummy: fillDummyOrder,
    saveAndReminder: (onSuccess?: (vendorId: string) => void) => handleSaveAll(onSuccess)
  }));

  const fillDummyOrder = () => {
    setEditingOrder({
        ...editingOrder,
        vendor_id: suppliers[0]?.id || '',
        warehouse_id: warehouses[0]?.id || '',
        qty_requested: Math.floor(Math.random() * 1000),
        driver_id: employees.find(e => e.role === 'driver')?.id || '',
        truck_plate: trucks[0]?.plate_number || '',
        note: 'Dummy note',
    });
    setVendorSearch(suppliers[0]?.trade_name || '');
  };

  const handleAddCommentToOrder = (comment: VendorComment) => {
    setEditingOrder(prev => {
      if (!prev) return null;
      const currentNotes = prev.notes || [];
      const newNote: VendorComment = {
        id: 'c-' + Math.random().toString(36).substring(2, 9),
        comment: comment.comment,
        date: new Date().toISOString(),
        user_id: currentEmployee?.id || comment.user_id,
        user_name: currentEmployee?.name || comment.user_name || 'System',
        before_leaving_base: Boolean(comment.before_leaving_base)
      };
      return {
        ...prev,
        notes: [newNote, ...currentNotes]
      };
    });
  };

  const handleRemoveCommentFromOrder = (commentText: string) => {
    setEditingOrder(prev => {
      if (!prev) return null;
      const currentNotes = prev.notes || [];
      return {
        ...prev,
        notes: currentNotes.filter(n => n.comment?.trim() !== commentText.trim())
      };
    });
  };

  return (
    <div className="animate-in fade-in duration-200 flex flex-col xl:flex-row items-start gap-6 text-left w-full" id="orders-form-panel">
      {/* Primary Form Container */}
      <div className="w-full max-w-2xl flex-shrink-0">
        <fieldset disabled={isReadOnly} className="border-0 p-0 m-0 min-w-0 w-full block disabled:opacity-95">
          <OrderFormFields
            editingOrder={editingOrder}
            setEditingOrder={setEditingOrder}
            fieldErrors={fieldErrors}
            setFieldErrors={setFieldErrors}
            suppliers={suppliers}
            warehouses={warehouses}
            employees={employees}
            trucks={trucks}
            vendorSearch={vendorSearch}
            setVendorSearch={setVendorSearch}
            showVendorSuggestions={showVendorSuggestions}
            setShowVendorSuggestions={setShowVendorSuggestions}
            currentEmployee={currentEmployee}
          />
        </fieldset>
      </div>

      {/* Supplier Comments & Communications Side Wrapper - appears when supplier is selected */}
      {selectedSupplier && (
        <div className="w-full min-w-0 max-w-2xl xl:max-w-none xl:flex-1 xl:min-w-[300px] 2xl:max-w-xl xl:sticky xl:top-24 self-start space-y-4 max-h-[calc(100vh-7rem)] overflow-y-auto pr-0.5 pt-0 mt-0">
          <SupplierCommentsSidePanel
            supplier={selectedSupplier}
            orderNotes={editingOrder.notes || []}
            onAddCommentToOrder={handleAddCommentToOrder}
            onRemoveCommentFromOrder={handleRemoveCommentFromOrder}
            users={employees}
          />
          <OrderCommunicationsSection
            vendorId={selectedSupplier.id}
            vendor={selectedSupplier}
            currentUser={currentEmployee}
            users={employees}
            onSaveCommunication={onSaveCommunication}
            onDeleteCommunication={onDeleteCommunication}
          />
        </div>
      )}

      <ErrorModal
        isOpen={errorModal.isOpen}
        onClose={() => setErrorModal(prev => ({ ...prev, isOpen: false }))}
        title={errorModal.title}
        errorMsg={errorModal.errorMsg}
      />
    </div>
  );
}
