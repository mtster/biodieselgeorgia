import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { User, Order, Vendor, Warehouse, Truck } from '../../types';
import { ClipboardList, List, CheckCircle2, Clock } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { MobileLogisticsHeader } from '../mobile-logistics/MobileLogisticsHeader';
import { MobileLogisticsDrawer } from '../mobile-logistics/MobileLogisticsDrawer';
import { ActiveOrderCard } from '../mobile-logistics/ActiveOrderCard';
import { CompletedOrderCard } from '../mobile-logistics/CompletedOrderCard';
import { OrderCompletionModal } from '../mobile-logistics/OrderCompletionModal';
import { OrderSequenceModal } from '../logistics/OrderSequenceModal';
import { sortOrdersByRouteRank } from '../../utils/lexorank';
import { 
  cleanStr, normalizeText, findUserAssignedTruck, isVehicleMatchingUser, 
  checkOrderPickupDateIsToday, isOrderAssignedToVehicle, getDriverOrdersAndVendors 
} from '../../services/roleDataService';
import { resolveCityName, resolveDistrictName } from '../../services/lookupService';
import { onRealtimeDbChange, notifyDbChange } from '../../lib/realtime';
import { appCache } from '../../utils/cache';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { SaveOrderOptions } from '../../services/orders/orderMutations';

interface Props {
  currentUser: User;
  orders: Order[];
  suppliers: Vendor[];
  warehouses: Warehouse[];
  employees: User[];
  trucks: Truck[];
  onSaveOrder: (order: Order, saveOptions?: SaveOrderOptions) => Promise<Order | null | void> | void;
  onLogOut: () => void;
}

export default function MobileLogisticsView({
  currentUser, orders, suppliers, warehouses, employees, trucks, onSaveOrder, onLogOut
}: Props) {
  const [activeTab, setActiveTab] = useState<'active' | 'completed'>('active');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [showSequenceModal, setShowSequenceModal] = useState<boolean>(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [localOrders, setLocalOrders] = useState<Order[]>(orders);
  const [localSuppliers, setLocalSuppliers] = useState<Vendor[]>(suppliers);
  const [localShiftFinishedAt, setLocalShiftFinishedAt] = useState<string | null>(null);

  // Tracking unacknowledged incoming orders for this vehicle
  const [unacknowledgedOrders, setUnacknowledgedOrders] = useState<Order[]>([]);
  const [activeBanner, setActiveBanner] = useState<{
    count: number;
    vendorName: string;
    address: string;
  } | null>(null);

  const [touchStartY, setTouchStartY] = useState<number | null>(null);

  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef<boolean>(false);
  const suppressRealtimeUntilRef = useRef<number>(0);
  const lastSavedOrderIdRef = useRef<string | null>(null);
  const realtimeDebounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // Only update from parent props if not currently in a local sequence/save suppression window
    if (Date.now() > suppressRealtimeUntilRef.current) {
      if (orders && orders.length > 0) {
        setLocalOrders(prev => {
          // Guard against parent orders having only the single newly-saved order when parent state was previously empty/out-of-sync
          if (
            orders.length === 1 &&
            lastSavedOrderIdRef.current &&
            orders[0].id === lastSavedOrderIdRef.current &&
            prev.length > 1
          ) {
            const updated = orders[0];
            return prev.some(o => o.id === updated.id)
              ? prev.map(o => o.id === updated.id ? updated : o)
              : [updated, ...prev];
          }
          return orders;
        });
      }
    }
  }, [orders]);

  useEffect(() => {
    if (suppliers && suppliers.length > 0) {
      setLocalSuppliers(suppliers);
    }
  }, [suppliers]);

  // Initial fetch on mount to guarantee orders appear immediately on load
  const initialFetchDoneRef = useRef<boolean>(false);

  useEffect(() => {
    // If orders already provided from parent on mount, avoid immediate duplicate fetch
    if (orders && orders.length > 0 && !initialFetchDoneRef.current) {
      initialFetchDoneRef.current = true;
      return;
    }

    if (initialFetchDoneRef.current) return;

    let isMounted = true;
    const fetchInitial = async () => {
      try {
        const { orders: freshOrders, suppliers: freshSuppliers, fetchFailed } = await getDriverOrdersAndVendors(
          currentUser,
          trucks,
          employees,
          localSuppliers.length > 0 ? localSuppliers : suppliers
        );
        // Only mark initial fetch complete once trucks are available or orders were found
        if (!fetchFailed && (trucks.length > 0 || freshOrders.length > 0)) {
          initialFetchDoneRef.current = true;
        }
        if (isMounted && !fetchFailed) {
          if (freshOrders && freshOrders.length > 0) {
            setLocalOrders(freshOrders);
          }
          if (freshSuppliers && freshSuppliers.length > 0) {
            setLocalSuppliers(freshSuppliers);
          }
        }
      } catch (err) {
        console.warn('Initial fetch in MobileLogisticsView error:', err);
      }
    };

    fetchInitial();

    return () => {
      isMounted = false;
    };
  }, [currentUser?.id, trucks.length, employees.length]);

  // Scaleproof realtime sync for changes triggered by other users
  useEffect(() => {
    const unsub = onRealtimeDbChange(async (table) => {
      // Suppress when local sequence reordering or order completion save is in progress
      if (Date.now() < suppressRealtimeUntilRef.current) return;

      const t = (table || '').toLowerCase();
      if (t === 'orders' || t === 'vehicles' || t === 'trucks' || t === 'vendors') {
        if (realtimeDebounceTimerRef.current) {
          clearTimeout(realtimeDebounceTimerRef.current);
        }

        realtimeDebounceTimerRef.current = setTimeout(async () => {
          if (Date.now() < suppressRealtimeUntilRef.current) return;
          try {
            const { orders: freshOrders, suppliers: freshSuppliers, fetchFailed } = await getDriverOrdersAndVendors(
              currentUser,
              trucks,
              employees,
              localSuppliers.length > 0 ? localSuppliers : suppliers,
              true
            );
            if (!fetchFailed && freshOrders && freshOrders.length > 0) {
              setLocalOrders(freshOrders);
            }
            if (!fetchFailed && freshSuppliers && freshSuppliers.length > 0) {
              setLocalSuppliers(freshSuppliers);
            }
          } catch (err) {
            console.warn('Realtime fetch in MobileLogisticsView error:', err);
          }
        }, 1200);
      }
    });

    return () => {
      unsub();
      if (realtimeDebounceTimerRef.current) {
        clearTimeout(realtimeDebounceTimerRef.current);
      }
    };
  }, [currentUser, trucks, employees, suppliers]);

  const uEmail = currentUser.email || '';
  const uEmailPart = uEmail.includes('@') ? uEmail.split('@')[0] : uEmail;

  // Match user's assigned vehicle (truck)
  const myTruck = useMemo(() => findUserAssignedTruck(currentUser, trucks), [currentUser, trucks]);
  const userTrucks = useMemo(() => {
    const list = trucks.filter(t => isVehicleMatchingUser(t, currentUser));
    if (myTruck && !list.some(ut => ut.id === myTruck.id)) {
      list.push(myTruck);
    }
    return list;
  }, [trucks, currentUser, myTruck]);

  // Helper to match an employee from employees list
  const findEmp = useCallback((idOrName?: string) => {
    if (!idOrName || !idOrName.trim()) return undefined;
    const trimmed = idOrName.trim();
    
    const exactMatch = employees.find(e => 
      e && (
        (e.id && e.id.toLowerCase() === trimmed.toLowerCase()) || 
        (e.personal_id && e.personal_id.toLowerCase() === trimmed.toLowerCase())
      )
    );
    if (exactMatch) return exactMatch;

    const nameMatch = employees.find(e => e && e.name && normalizeText(e.name) === normalizeText(trimmed));
    if (nameMatch) return nameMatch;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    if (!isUuid) {
      const targetClean = cleanStr(trimmed);
      if (targetClean.length >= 2) {
        return employees.find(e => {
          if (!e) return false;
          if (e.name && cleanStr(e.name) === targetClean) return true;
          if (e.email && cleanStr(e.email.split('@')[0]) === targetClean) return true;
          return false;
        });
      }
    }
    return undefined;
  }, [employees]);

  const driverObj = useMemo(() => findEmp(myTruck?.driver_id) || findEmp(myTruck?.driver_name), [findEmp, myTruck]);
  const companionObj = useMemo(() => findEmp(myTruck?.companion_id) || findEmp(myTruck?.companion_name), [findEmp, myTruck]);

  let assignedDriverName = driverObj?.name || myTruck?.driver_name;
  if (!assignedDriverName && myTruck?.driver_id) {
    if (!myTruck.driver_id.includes('-') && myTruck.driver_id.length < 20) {
      assignedDriverName = myTruck.driver_id;
    }
  }
  if (!assignedDriverName && (myTruck?.driver_id === currentUser.id || myTruck?.driver_id === currentUser.personal_id)) {
    assignedDriverName = currentUser.name;
  }
  if (!assignedDriverName) assignedDriverName = 'არ არის მინიჭებული';

  let assignedCompanionName = companionObj?.name || myTruck?.companion_name;
  if (!assignedCompanionName && myTruck?.companion_id) {
    if (!myTruck.companion_id.includes('-') && myTruck.companion_id.length < 20) {
      assignedCompanionName = myTruck.companion_id;
    }
  }
  if (!assignedCompanionName && (myTruck?.companion_id === currentUser.id || myTruck?.companion_id === currentUser.personal_id)) {
    assignedCompanionName = currentUser.name;
  }
  if (!assignedCompanionName) assignedCompanionName = 'არ არის მინიჭებული';

  const vehiclePlateText = myTruck?.plate_number || (uEmailPart ? uEmailPart.toUpperCase() : '') || currentUser.name || '';
  const vehicleId = myTruck?.id || '';

  // Strict current date helper for Asia/Tbilisi timezone
  const todayStr = useMemo(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(new Date()), []);

  const isTodayOrder = (o: Order): boolean => {
    return checkOrderPickupDateIsToday(o, todayStr);
  };

  // Filter orders assigned specifically to this vehicle (or driver) and with pickup date set as current date
  const myOrders = useMemo(() => {
    return localOrders.filter(o => {
      if (!o || o.is_deleted) return false;
      if (!isTodayOrder(o)) return false;
      return isOrderAssignedToVehicle(o, currentUser, trucks);
    });
  }, [localOrders, todayStr, currentUser, trucks]);

  const activeOrders = useMemo(() => {
    return myOrders.filter(o => 
      o.status === 'registered' || 
      o.status === 'driver_assigned' || 
      o.status === 'picked_up' || 
      o.status === 'uncompleted'
    );
  }, [myOrders]);

  // When active orders exist, clear localShiftFinishedAt so active orders take precedence
  useEffect(() => {
    if (activeOrders.length > 0) {
      setLocalShiftFinishedAt(null);
    }
  }, [activeOrders.length]);

  const sortedActiveOrders = useMemo(() => {
    return sortOrdersByRouteRank(activeOrders);
  }, [activeOrders]);

  const completedOrders = useMemo(() => {
    return myOrders.filter(o => o.status === 'completed');
  }, [myOrders]);

  // Rearrangement page: shows exactly the same orders as active orders page
  const sequenceOrders = sortedActiveOrders;

  // Detect incoming orders dynamically for notification banner & unacknowledged count
  useEffect(() => {
    const currentActiveIds = new Set(activeOrders.map(o => o.id));

    // 1. Prune known IDs that are no longer active for this vehicle
    for (const id of Array.from(knownOrderIdsRef.current)) {
      if (!currentActiveIds.has(id)) {
        knownOrderIdsRef.current.delete(id);
      }
    }

    // 2. Initial load: memorize existing orders so we don't spam banner on first open
    if (!initialLoadDoneRef.current) {
      activeOrders.forEach(o => knownOrderIdsRef.current.add(o.id));
      initialLoadDoneRef.current = true;
      return;
    }

    // 3. Prune unacknowledged orders only if something actually changed
    setUnacknowledgedOrders(prev => {
      const filtered = prev.filter(o => currentActiveIds.has(o.id));
      if (filtered.length !== prev.length) {
        if (filtered.length === 0) setActiveBanner(null);
        return filtered;
      }
      return prev;
    });

    // 4. Identify genuine incoming newly assigned orders
    const incoming = activeOrders.filter(o => !knownOrderIdsRef.current.has(o.id));
    if (incoming.length > 0) {
      incoming.forEach(o => knownOrderIdsRef.current.add(o.id));
      setUnacknowledgedOrders(prev => {
        const combined = [...incoming, ...prev].filter(o => currentActiveIds.has(o.id));
        const unique = Array.from(new Map(combined.map(o => [o.id, o])).values());

        const latest = incoming[0];
        const activeSuppliers = localSuppliers.length > 0 ? localSuppliers : suppliers;
        const supplierObj = activeSuppliers.find(s => s.id === latest.vendor_id);
        const vendorName = supplierObj?.trade_name || supplierObj?.company_name || latest.vendor_name || 'მომწოდებელი';
        const resolvedCity = resolveCityName(supplierObj?.city || latest.city);
        const resolvedDistrict = resolveDistrictName(supplierObj?.district || latest.district);
        const addressParts = [resolvedCity, resolvedDistrict, supplierObj?.address || latest.address].filter(Boolean);
        const address = addressParts.length > 0 ? addressParts.join(', ') : 'მისამართი მითითებული არ არის';

        setActiveBanner({
          count: unique.length,
          vendorName,
          address
        });

        return unique;
      });
    }
  }, [activeOrders, localSuppliers, suppliers]);

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartY(e.touches[0].clientY);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartY !== null) {
      const deltaY = e.changedTouches[0].clientY - touchStartY;
      if (deltaY < -25) {
        // Swiped up: dismiss banner
        setActiveBanner(null);
      }
      setTouchStartY(null);
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'registered': return 'რეგისტრირებული';
      case 'driver_assigned': return 'მძღოლი მინიჭებულია';
      case 'picked_up': return 'წაღებულია';
      case 'uncompleted': return 'შეუსრულებელი';
      case 'completed': return 'დასრულებული';
      case 'cancelled': return 'გაუქმებული';
      default: return status;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans relative" id="mobile-logistics-portal">
      {/* Sleek Modern Whitish Incoming Order Notification Banner */}
      <AnimatePresence>
        {activeBanner && (
          <motion.div
            initial={{ opacity: 0, y: -40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -40, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 450, damping: 30 }}
            drag="y"
            dragConstraints={{ top: -100, bottom: 0 }}
            dragElastic={{ top: 0.5, bottom: 0.05 }}
            onDragEnd={(_, info) => {
              if (info.offset.y < -25 || info.velocity.y < -150) {
                setActiveBanner(null);
              }
            }}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="fixed top-3 left-4 right-4 z-[90] max-w-md mx-auto touch-pan-y"
          >
            <div 
              onClick={() => {
                setShowSequenceModal(true);
                setActiveBanner(null);
              }}
              className="bg-white text-slate-800 px-4 py-3.5 rounded-2xl shadow-2xl border border-slate-200/90 cursor-pointer flex items-center justify-between gap-3 select-none active:scale-[0.99] transition-transform"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center flex-shrink-0 self-center shadow-xs">
                  <ClipboardList size={18} className="text-emerald-700" />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black tracking-wide text-emerald-800 uppercase">
                      {activeBanner.count > 1 ? `${activeBanner.count} ახალი შეკვეთა` : 'ახალი შეკვეთა'}
                    </span>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                  </div>
                  <p className="text-sm font-bold text-slate-900 truncate leading-snug">
                    {activeBanner.vendorName}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate leading-snug">
                    {activeBanner.address}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <MobileLogisticsHeader
        currentUser={currentUser}
        vehiclePlateText={vehiclePlateText}
        assignedDriverName={assignedDriverName}
        assignedCompanionName={assignedCompanionName}
        onOpenMenu={() => setIsDrawerOpen(true)}
        onLogOut={onLogOut}
      />

      {/* Sleek Right-Side Drawer */}
      <MobileLogisticsDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        onLogOut={onLogOut}
        vehiclePlateText={vehiclePlateText}
        assignedDriverName={assignedDriverName}
        assignedCompanionName={assignedCompanionName}
      />

      {/* Primary list space */}
      <main className="flex-1 p-4 max-w-md mx-auto w-full space-y-4 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]">
        {/* Toggle active / completed and sequence order button */}
        <div className="flex items-center gap-2">
          <button
            id="btn-open-order-sequence"
            onClick={() => setShowSequenceModal(true)}
            className="w-10 h-9.5 bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-700 hover:text-emerald-900 rounded-xl border border-gray-200/90 shadow-xs transition flex items-center justify-center cursor-pointer select-none flex-shrink-0"
            title="შეკვეთების თანმიმდევრობა"
          >
            <List size={20} className="stroke-[2.3]" />
          </button>

          <div className="flex-1 flex bg-gray-200/70 p-1 rounded-xl shadow-inner">
            <button
              onClick={() => { setActiveTab('active'); setSelectedOrder(null); }}
              className={`flex-1 py-2 text-xs font-extrabold rounded-lg transition tracking-tight cursor-pointer relative flex items-center justify-center gap-1.5 ${
                activeTab === 'active' 
                  ? 'bg-white text-emerald-900 shadow-sm border border-gray-100' 
                  : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              <span>აქტიური შეკვეთები ({activeOrders.length})</span>
              {unacknowledgedOrders.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-black leading-none bg-emerald-600 text-white rounded-full shadow-xs animate-pulse">
                  {unacknowledgedOrders.length}
                </span>
              )}
            </button>
            <button
              onClick={() => { setActiveTab('completed'); setSelectedOrder(null); }}
              className={`flex-1 py-2 text-xs font-extrabold rounded-lg transition tracking-tight cursor-pointer ${
                activeTab === 'completed' 
                  ? 'bg-white text-emerald-900 shadow-sm border border-gray-100' 
                  : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              დასრულებული ({completedOrders.length})
            </button>
          </div>
        </div>

        {/* Current task form if an order is selected */}
        {(() => {
          const activeSuppliers = localSuppliers.length > 0 ? localSuppliers : suppliers;
          return selectedOrder ? (
            <OrderCompletionModal
              selectedOrder={selectedOrder}
              supplier={activeSuppliers.find(s => s.id === selectedOrder.vendor_id)}
              currentUser={currentUser}
              vehiclePlateText={vehiclePlateText}
              onClose={() => setSelectedOrder(null)}
              onSaveOrder={async (updatedOrder) => {
                const previousSnapshot = selectedOrder;
                const remainingActive = activeOrders.filter(o => o.id !== updatedOrder.id);
                const isShiftFinished = updatedOrder.status === 'completed' && remainingActive.length === 0;
                const finishTimestamp = isShiftFinished ? new Date().toISOString() : undefined;

                const orderToSave: Order = {
                  ...updatedOrder,
                  last_shift_finished_at: finishTimestamp
                };

                // Protect local active orders list from racing self-echoes / partial parent sync during save
                lastSavedOrderIdRef.current = updatedOrder.id;
                suppressRealtimeUntilRef.current = Date.now() + 2500;

                // 1. Instantly update local orders state (keeping all remaining active orders intact)
                setLocalOrders(prev => prev.map(o => o.id === updatedOrder.id ? orderToSave : o));

                // 2. Pass to parent saveOrder with previousOrder snapshot so vehicle crew is never overwritten
                let savedResult: Order | null | void = null;
                try {
                  savedResult = await onSaveOrder(orderToSave, {
                    previousOrder: previousSnapshot,
                    skipShiftFinishCheck: !isShiftFinished,
                  });
                } catch (saveErr) {
                  console.warn('onSaveOrder error in MobileLogisticsView:', saveErr);
                }

                // 3. If completing the last active order for today, record vehicle shift finish time
                if (isShiftFinished && finishTimestamp) {
                  const targetPlate = (orderToSave.truck_plate || vehiclePlateText || myTruck?.plate_number || '').trim().toUpperCase();
                  let targetVehicleId = orderToSave.vehicle_id || myTruck?.id || vehicleId;

                  if (!targetVehicleId && targetPlate) {
                    const matched = trucks.find(t => (t.plate_number || '').trim().toUpperCase() === targetPlate);
                    if (matched?.id) targetVehicleId = matched.id;
                  }

                  // Immediately update local state so driver screen shows completion
                  setLocalShiftFinishedAt(finishTimestamp);
                  if (myTruck) {
                    myTruck.last_shift_finished_at = finishTimestamp;
                  }

                  // Only fallback to direct Supabase update if saveOrder didn't already persist last_shift_finished_at
                  const shiftFinishPersisted = Boolean(
                    savedResult && typeof savedResult === 'object' && 'last_shift_finished_at' in savedResult && savedResult.last_shift_finished_at
                  );
                  if (!shiftFinishPersisted && isSupabaseConfigured && supabase) {
                    try {
                      if (targetVehicleId) {
                        await supabase
                          .from('vehicles')
                          .update({ last_shift_finished_at: finishTimestamp })
                          .eq('id', targetVehicleId);
                      } else if (targetPlate) {
                        await supabase
                          .from('vehicles')
                          .update({ last_shift_finished_at: finishTimestamp })
                          .eq('plate_number', targetPlate);
                      }
                      appCache.clear('vehicles');
                      appCache.clear('trucks');
                      notifyDbChange('vehicles', 'UPDATE', targetVehicleId || targetPlate);
                    } catch (sErr) {
                      console.warn('Direct Supabase shift finish update note:', sErr);
                    }
                  }
                }
              }}
            />
          ) : (
            <div className="space-y-3">
              {activeTab === 'active' ? (
                activeOrders.length === 0 ? (
                  (() => {
                    const shiftFinishTime = localShiftFinishedAt || myTruck?.last_shift_finished_at;
                    let isFinishedToday = false;
                    let formattedFinishTime = '';

                    if (shiftFinishTime) {
                      try {
                        const shiftDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(new Date(shiftFinishTime));
                        if (shiftDate === todayStr) {
                          isFinishedToday = true;
                          formattedFinishTime = new Intl.DateTimeFormat('ka-GE', {
                            timeZone: 'Asia/Tbilisi',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false
                          }).format(new Date(shiftFinishTime));
                        }
                      } catch {}
                    }

                    return isFinishedToday ? (
                      <div className="text-center bg-white border border-emerald-200/90 rounded-2xl py-10 px-5 shadow-xs space-y-3 animate-in fade-in zoom-in-95 duration-200">
                        <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center mx-auto shadow-inner">
                          <CheckCircle2 size={32} className="stroke-[2.5]" />
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-sm font-black text-slate-900 tracking-tight">
                            ცვლა დასრულდა {formattedFinishTime}-ზე
                          </h4>
                          <p className="text-xs text-slate-500 font-medium max-w-xs mx-auto">
                            დღევანდელი ყველა შეკვეთა წარმატებით შესრულებულია
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center bg-white border border-dashed rounded-2xl py-12 p-5 text-gray-400 space-y-2">
                        <ClipboardList size={30} className="mx-auto text-gray-300" />
                        <p className="text-xs font-medium">თქვენთვის მინიჭებული აქტიური შეკვეთები არ არის.</p>
                      </div>
                    );
                  })()
                ) : (
                  sortedActiveOrders.map(order => (
                    <ActiveOrderCard
                      key={order.id}
                      order={order}
                      supplier={activeSuppliers.find(s => s.id === order.vendor_id)}
                      getStatusLabel={getStatusLabel}
                      onSelectOrder={setSelectedOrder}
                    />
                  ))
                )
              ) : (
                completedOrders.length === 0 ? (
                  <div className="text-center bg-white border border-dashed rounded-2xl py-12 p-5 text-gray-400 space-y-2">
                    <ClipboardList size={30} className="mx-auto text-gray-300" />
                    <p className="text-xs font-medium">თქვენს ანგარიშზე დასრულებული შეკვეთები ჯერ არ არის.</p>
                  </div>
                ) : (
                  completedOrders.map(order => (
                    <CompletedOrderCard
                      key={order.id}
                      order={order}
                      supplier={activeSuppliers.find(s => s.id === order.vendor_id)}
                    />
                  ))
                )
              )}
            </div>
          );
        })()}
      </main>

      {/* Reordering Modal (slides in from left) */}
      <AnimatePresence>
        {showSequenceModal && (
          <OrderSequenceModal
            isOpen={showSequenceModal}
            onClose={() => {
              setShowSequenceModal(false);
              setUnacknowledgedOrders([]);
              setActiveBanner(null);
            }}
            orders={sequenceOrders}
            suppliers={localSuppliers.length > 0 ? localSuppliers : suppliers}
            vehiclePlateText={vehiclePlateText}
            vehicleId={vehicleId}
            driverId={currentUser.id}
            dateStr={todayStr}
            newOrderIds={unacknowledgedOrders.map(o => o.id)}
            onOrdersReordered={(reorderedItems) => {
              suppressRealtimeUntilRef.current = Date.now() + 8000;
              const reorderedMap = new Map(reorderedItems.map(i => [i.id, i]));
              setLocalOrders(prev => {
                const rest = prev.filter(o => !reorderedMap.has(o.id));
                return [...reorderedItems, ...rest];
              });
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
