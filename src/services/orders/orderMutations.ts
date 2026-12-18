import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { Order, AuditFieldDiff } from '../../types';
import { logAuditEvent, diffAuditFields, diffNotesOrComments } from '../historyService';
import { KEY_ORDERS, KEY_TRUCKS as KEY_VEHICLES, getLocal, setLocal } from '../localStorage';
import { notifyDbChange, patchOrderInQueryCaches } from '../../lib/realtime';
import { appCache } from '../../utils/cache';
import { generateUuid, cleanUserUuid } from '../vendorService';
import { isValidUuid } from './orderUtils';
import { getRankBetween, sortOrdersByRouteRank } from '../../utils/lexorank';
import { ensureOrderDocNumberForDate, generateOrderDocNumber, isDocNumberUniqueViolation } from '../../utils/docNumber';
import { clearDriverOrdersCache } from '../roleDataService';

const ORDER_AUDIT_FIELDS = [
  'doc_number',
  'status',
  'order_date',
  'vendor_id',
  'warehouse_id',
  'vehicle_id',
  'driver_id',
  'companion_id',
  'qty_requested',
  'fact_qty',
  'tanks_to_bring',
  'tanks_to_leave',
  'fact_tank_pickup',
  'fact_tank_dropoff',
  'contact_id',
];

export interface SaveOrderOptions {
  isNew?: boolean;
  previousOrder?: Partial<Order> | null;
  skipShiftFinishCheck?: boolean;
}

const normalizeOrderDate = (dateVal?: string | null): string => {
  if (!dateVal) return new Date().toISOString();
  if (typeof dateVal === 'string' && !dateVal.includes('Z') && !dateVal.includes('+') && !/-\d\d:\d\d$/.test(dateVal)) {
    if (dateVal.includes('T')) {
      const [datePart, timePart] = dateVal.split('T');
      const [y, m, day] = datePart.split('-').map(Number);
      const [h, min] = (timePart || '00:00').split(':').map(Number);
      const local = new Date(y, (m || 1) - 1, day || 1, h || 0, min || 0);
      return !isNaN(local.getTime()) ? local.toISOString() : dateVal;
    } else {
      const [y, m, day] = dateVal.split('-').map(Number);
      const local = new Date(y, (m || 1) - 1, day || 1, 0, 0);
      return !isNaN(local.getTime()) ? local.toISOString() : dateVal;
    }
  }
  const d = new Date(dateVal);
  return !isNaN(d.getTime()) ? d.toISOString() : dateVal;
};

const normalizeNullableNumber = (val: any): number | null => {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return isNaN(n) ? null : n;
};

const normalizeNullableStr = (val: any): string | null => {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
};

export async function saveOrder(
  order: Order,
  loggerName: string,
  currentUserId?: string,
  options?: SaveOrderOptions
): Promise<Order> {
  const isNew = options?.isNew !== undefined ? options.isNew : !order.id;

  const createdByUuid = cleanUserUuid(isNew ? (currentUserId || order.created_by) : order.created_by);

  // When order is new and assigned to a vehicle/driver, position on TOP of vehicle's active orders via LexoRank
  let calculatedRank = order.route_rank;
  if (isNew && !calculatedRank && (order.vehicle_id || order.truck_plate || order.driver_id)) {
    try {
      const allOrders = getLocal<Order[]>(KEY_ORDERS, []);
      const vMatch = (order.truck_plate || order.vehicle_id || '').trim().toLowerCase();
      const vOrders = allOrders.filter(o => 
        !o.is_deleted && 
        o.status !== 'completed' && o.status !== 'cancelled' &&
        ((vMatch && (
          (o.vehicle_id && o.vehicle_id.toLowerCase() === vMatch) || 
          (o.truck_plate && o.truck_plate.toLowerCase() === vMatch)
        )) || (order.driver_id && o.driver_id === order.driver_id))
      );
      const sorted = sortOrdersByRouteRank(vOrders);
      const firstRank = sorted.length > 0 ? sorted[0].route_rank : null;
      calculatedRank = getRankBetween(null, firstRank);
    } catch {}
  }

  const finalOrder: Order & Record<string, any> = {
    ...order,
    id: isNew ? (order.id || generateUuid()) : order.id,
    route_rank: calculatedRank,
    operator_id: cleanUserUuid(order.operator_id),
    createdByUuid,
    created_by: createdByUuid,
    driver_id: cleanUserUuid(order.driver_id),
    companion_id: cleanUserUuid(order.companion_id),
    notes: Array.isArray(order.notes) ? order.notes : (order.note ? [{ id: 'c-1', comment: order.note, date: new Date().toISOString(), user_name: 'System' }] : [])
  };

  let previousDbOrder: Record<string, any> | null = null;
  let changedFieldKeys = new Set<string>();
  let shouldSyncVehicle = false;
  let transitionedToCompleted = false;
  let prevStatus: string | null = null;

  if (isSupabaseConfigured && supabase) {
    try {
      const normalizedOrderDate = normalizeOrderDate(finalOrder.order_date);
      finalOrder.order_date = normalizedOrderDate;

      // Resolve vehicle_id to valid UUID if plate or non-uuid identifier is present
      let resolvedVehicleId = isValidUuid(finalOrder.vehicle_id) ? finalOrder.vehicle_id : null;
      if (!resolvedVehicleId && (finalOrder.truck_plate || finalOrder.vehicle_id)) {
        const plateCandidate = (finalOrder.truck_plate || finalOrder.vehicle_id || '').trim().toUpperCase();
        const vList = getLocal<any[]>(KEY_VEHICLES, []);
        const matched = vList.find(v => (v.plate_number && v.plate_number.toUpperCase() === plateCandidate) || v.id === plateCandidate);
        if (matched && isValidUuid(matched.id)) {
          resolvedVehicleId = matched.id;
          finalOrder.vehicle_id = matched.id;
          if (matched.plate_number) finalOrder.truck_plate = matched.plate_number;
        } else if (isSupabaseConfigured && supabase) {
          try {
            const { data: vRow } = await supabase
              .from('vehicles')
              .select('id, plate_number')
              .eq('plate_number', plateCandidate)
              .maybeSingle();
            if (vRow && isValidUuid(vRow.id)) {
              resolvedVehicleId = vRow.id;
              finalOrder.vehicle_id = vRow.id;
              if (vRow.plate_number) finalOrder.truck_plate = vRow.plate_number;
            }
          } catch (_) {}
        }
      }

      // Build previousDbOrder from caller snapshot when available (avoids redundant pre-save SELECT)
      if (!isNew) {
        if (options?.previousOrder) {
          const prev = options.previousOrder as Record<string, any>;
          const prevVehicleId = isValidUuid(prev.vehicle_id) ? prev.vehicle_id : null;
          previousDbOrder = {
            order_date: prev.order_date ? normalizeOrderDate(prev.order_date) : null,
            doc_number: prev.doc_number ?? '',
            vendor_id: prev.vendor_id || null,
            warehouse_id: prev.warehouse_id || null,
            qty_requested: normalizeNullableNumber(prev.qty_requested),
            tanks_to_leave: Number(prev.tanks_to_leave) || 0,
            tanks_to_bring: Number(prev.tanks_to_bring) || 0,
            pickup_date_time: prev.pickup_date_time ? normalizeOrderDate(prev.pickup_date_time) : null,
            completed_at: prev.completed_at ? normalizeOrderDate(prev.completed_at) : null,
            operator_id: isValidUuid(cleanUserUuid(prev.operator_id)) ? cleanUserUuid(prev.operator_id) : null,
            created_by: isValidUuid(cleanUserUuid(prev.created_by)) ? cleanUserUuid(prev.created_by) : null,
            driver_id: isValidUuid(cleanUserUuid(prev.driver_id)) ? cleanUserUuid(prev.driver_id) : null,
            companion_id: isValidUuid(cleanUserUuid(prev.companion_id)) ? cleanUserUuid(prev.companion_id) : null,
            vehicle_id: prevVehicleId,
            fact_qty: Number(prev.fact_qty) || 0,
            fact_tank_dropoff: Number(prev.fact_tank_dropoff) || 0,
            fact_tank_pickup: Number(prev.fact_tank_pickup) || 0,
            status: prev.status || 'registered',
            sms_sent: Boolean(prev.sms_sent),
            is_deleted: Boolean(prev.is_deleted),
            contact_id: prev.contact_id || null,
            route_rank: prev.route_rank || null,
            notes: Array.isArray(prev.notes) ? prev.notes : [],
            truck_plate: prev.truck_plate || '',
          };
          Object.keys(prev).forEach(k => {
            if (k.startsWith('custom_')) {
              previousDbOrder![k] = prev[k] ?? null;
            }
          });
        } else {
          try {
            const { data: prevRow } = await supabase
              .from('orders')
              .select('doc_number, status, order_date, pickup_date_time, completed_at, vendor_id, warehouse_id, vehicle_id, driver_id, companion_id, operator_id, created_by, qty_requested, fact_qty, tanks_to_bring, tanks_to_leave, fact_tank_pickup, fact_tank_dropoff, contact_id, route_rank, sms_sent, is_deleted, notes')
              .eq('id', finalOrder.id)
              .maybeSingle();
            previousDbOrder = prevRow || null;
          } catch {
            previousDbOrder = null;
          }
        }
      }

      prevStatus = previousDbOrder?.status || null;
      transitionedToCompleted = finalOrder.status === 'completed' && (isNew || prevStatus !== 'completed');

      const completionTimestamp = finalOrder.status === 'completed'
        ? (
            finalOrder.completed_at
              ? normalizeOrderDate(finalOrder.completed_at)
              : (transitionedToCompleted
                  ? new Date().toISOString()
                  : (previousDbOrder?.completed_at ? normalizeOrderDate(previousDbOrder.completed_at) : null))
          )
        : null;
      finalOrder.completed_at = completionTimestamp;

      // Whitelist only columns that exist in the Supabase `orders` table schema (plus dynamic custom_* columns)
      const dbOrder: Record<string, any> = {
        id: finalOrder.id,
        order_date: normalizedOrderDate,
        doc_number: finalOrder.doc_number,
        vendor_id: finalOrder.vendor_id,
        warehouse_id: finalOrder.warehouse_id || null,
        qty_requested: normalizeNullableNumber(finalOrder.qty_requested),
        tanks_to_leave: Number(finalOrder.tanks_to_leave) || 0,
        tanks_to_bring: Number(finalOrder.tanks_to_bring) || 0,
        pickup_date_time: finalOrder.pickup_date_time ? normalizeOrderDate(finalOrder.pickup_date_time) : null,
        completed_at: completionTimestamp,
        operator_id: isValidUuid(finalOrder.operator_id) ? finalOrder.operator_id : null,
        created_by: isValidUuid(finalOrder.created_by) ? finalOrder.created_by : null,
        driver_id: isValidUuid(finalOrder.driver_id) ? finalOrder.driver_id : null,
        companion_id: isValidUuid(finalOrder.companion_id) ? finalOrder.companion_id : null,
        vehicle_id: resolvedVehicleId,
        fact_qty: Number(finalOrder.fact_qty) || 0,
        fact_tank_dropoff: Number(finalOrder.fact_tank_dropoff) || 0,
        fact_tank_pickup: Number(finalOrder.fact_tank_pickup) || 0,
        status: finalOrder.status || 'registered',
        sms_sent: Boolean(finalOrder.sms_sent),
        is_deleted: Boolean(finalOrder.is_deleted),
        contact_id: finalOrder.contact_id || null,
        route_rank: finalOrder.route_rank || null,
        notes: Array.isArray(finalOrder.notes) ? finalOrder.notes : []
      };

      // Include any dynamic custom_* columns present on order or previousOrder
      const customKeys = new Set<string>();
      Object.keys(finalOrder).forEach(k => { if (k.startsWith('custom_')) customKeys.add(k); });
      if (previousDbOrder) {
        Object.keys(previousDbOrder).forEach(k => { if (k.startsWith('custom_')) customKeys.add(k); });
      }
      customKeys.forEach(k => {
        dbOrder[k] = finalOrder[k] ?? null;
      });

      let shiftFinishedVehicleId: string | null = null;

      if (isNew) {
        dbOrder.order_source = finalOrder.order_source || 'internal';
        dbOrder.doc_number = ensureOrderDocNumberForDate(dbOrder.doc_number, dbOrder.order_date);
        finalOrder.doc_number = dbOrder.doc_number;
        Object.keys(dbOrder).forEach(k => { if (k !== 'id') changedFieldKeys.add(k); });

        let insertError: any = null;
        for (let attempt = 0; attempt < 6; attempt++) {
          const { error } = await supabase.from('orders').insert([dbOrder]);
          if (!error) {
            insertError = null;
            break;
          }
          if (isDocNumberUniqueViolation(error) && attempt < 5) {
            dbOrder.doc_number = generateOrderDocNumber(dbOrder.order_date, attempt >= 3 ? 8 : 6);
            finalOrder.doc_number = dbOrder.doc_number;
            continue;
          }
          insertError = error;
          break;
        }
        if (insertError) throw insertError;
      } else if (previousDbOrder) {
        // Compute minimal partial PATCH payload containing only modified columns
        const patchPayload: Record<string, any> = {};
        const dateKeys = new Set(['order_date', 'pickup_date_time', 'completed_at']);
        const numberKeys = new Set(['tanks_to_leave', 'tanks_to_bring', 'fact_qty', 'fact_tank_dropoff', 'fact_tank_pickup']);
        const boolKeys = new Set(['sms_sent', 'is_deleted']);

        for (const key of Object.keys(dbOrder)) {
          if (key === 'id') continue;
          const nextVal = dbOrder[key];
          const prevVal = previousDbOrder[key];

          let isDifferent = false;
          if (key === 'notes') {
            isDifferent = JSON.stringify(prevVal || []) !== JSON.stringify(nextVal || []);
          } else if (dateKeys.has(key)) {
            const pNorm = prevVal ? normalizeOrderDate(prevVal) : null;
            const nNorm = nextVal ? normalizeOrderDate(nextVal) : null;
            isDifferent = pNorm !== nNorm;
          } else if (key === 'qty_requested') {
            isDifferent = normalizeNullableNumber(prevVal) !== normalizeNullableNumber(nextVal);
          } else if (numberKeys.has(key)) {
            isDifferent = (Number(prevVal) || 0) !== (Number(nextVal) || 0);
          } else if (boolKeys.has(key)) {
            isDifferent = Boolean(prevVal) !== Boolean(nextVal);
          } else {
            isDifferent = normalizeNullableStr(prevVal) !== normalizeNullableStr(nextVal);
          }

          if (isDifferent) {
            patchPayload[key] = nextVal;
            changedFieldKeys.add(key);
          }
        }

        if (normalizeNullableStr(previousDbOrder.truck_plate) !== normalizeNullableStr(finalOrder.truck_plate)) {
          changedFieldKeys.add('truck_plate');
        }

        if (Object.keys(patchPayload).length > 0) {
          const { error } = await supabase.from('orders').update(patchPayload).eq('id', dbOrder.id);
          if (error) throw error;
        }
      } else {
        Object.keys(dbOrder).forEach(k => { if (k !== 'id') changedFieldKeys.add(k); });
        const { error } = await supabase.from('orders').update(dbOrder).eq('id', dbOrder.id);
        if (error) throw error;
      }

      // Synchronize vehicle record ONLY when crew, vehicle, status, or explicit shift finish actually changed
      const vehicleChanged = isNew || !previousDbOrder || changedFieldKeys.has('vehicle_id') || changedFieldKeys.has('truck_plate');
      const crewChanged = isNew || !previousDbOrder || changedFieldKeys.has('driver_id') || changedFieldKeys.has('companion_id');
      const statusChanged = isNew || !previousDbOrder || changedFieldKeys.has('status');
      const explicitShiftFinish = Boolean(finalOrder.last_shift_finished_at);

      shouldSyncVehicle = Boolean(resolvedVehicleId || finalOrder.truck_plate) &&
        (isNew || vehicleChanged || crewChanged || statusChanged || explicitShiftFinish);

      if (shouldSyncVehicle) {
        try {
          const vehicleUpdates: Record<string, any> = {};
          const isCompletingOrCancelling = finalOrder.status === 'completed' || finalOrder.status === 'cancelled';
          const explicitCrewOrVehicleChange = previousDbOrder
            ? (changedFieldKeys.has('vehicle_id') || changedFieldKeys.has('truck_plate') || changedFieldKeys.has('driver_id') || changedFieldKeys.has('companion_id'))
            : !isCompletingOrCancelling;
          if (isNew || explicitCrewOrVehicleChange) {
            vehicleUpdates.driver_id = isValidUuid(finalOrder.driver_id) ? finalOrder.driver_id : null;
            vehicleUpdates.companion_id = isValidUuid(finalOrder.companion_id) ? finalOrder.companion_id : null;
          }

          // Only check/set shift finish when explicitly passed or when transitioning INTO 'completed'
          if (finalOrder.status === 'completed' && (explicitShiftFinish || (transitionedToCompleted && !options?.skipShiftFinishCheck))) {
            let finishTimestamp = finalOrder.last_shift_finished_at;
            if (!finishTimestamp) {
              try {
                const todayTbilisi = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi' }).format(new Date());
                if (resolvedVehicleId) {
                  const { count, error: countErr } = await supabase
                    .from('orders')
                    .select('id', { count: 'exact', head: true })
                    .eq('is_deleted', false)
                    .neq('id', finalOrder.id)
                    .in('status', ['registered', 'driver_assigned', 'picked_up', 'uncompleted'])
                    .eq('vehicle_id', resolvedVehicleId)
                    .gte('order_date', `${todayTbilisi}T00:00:00+04:00`)
                    .lte('order_date', `${todayTbilisi}T23:59:59.999+04:00`);

                  if (!countErr && (count === 0 || count === null)) {
                    finishTimestamp = new Date().toISOString();
                  }
                }
              } catch (_) {}
            }

            if (finishTimestamp) {
              vehicleUpdates.last_shift_finished_at = finishTimestamp;
              finalOrder.last_shift_finished_at = finishTimestamp;
              shiftFinishedVehicleId = resolvedVehicleId || finalOrder.truck_plate || null;
            }
          } else if (finalOrder.status !== 'completed' && finalOrder.status !== 'cancelled' && (isNew || vehicleChanged || statusChanged)) {
            // New or reactivated order assigned to vehicle -> clear finished shift timestamp
            vehicleUpdates.last_shift_finished_at = null;
          }

          if (Object.keys(vehicleUpdates).length > 0) {
            if (resolvedVehicleId) {
              await supabase.from('vehicles').update(vehicleUpdates).eq('id', resolvedVehicleId);
            } else if (finalOrder.truck_plate) {
              await supabase.from('vehicles').update(vehicleUpdates).eq('plate_number', finalOrder.truck_plate.trim().toUpperCase());
            }

            appCache.clear('vehicles');
            appCache.clear('trucks');
            notifyDbChange('vehicles', 'UPDATE', resolvedVehicleId || finalOrder.truck_plate);
          }
        } catch (vSyncErr) {
          console.warn('Sync vehicle driver in saveOrder failed:', vSyncErr);
        }
      }

      // Log structured audit event (non-blocking)
      if (isNew) {
        logAuditEvent({
          entityType: 'order',
          entityId: finalOrder.id,
          action: 'create',
          actorId: currentUserId,
          metadata: dbOrder.vendor_id ? { vendor_id: dbOrder.vendor_id } : null,
        });
      } else {
        const beforeSnapshot = previousDbOrder || getLocal<Order[]>(KEY_ORDERS, []).find(o => o.id === finalOrder.id) || null;
        const fieldDiffs = diffAuditFields(beforeSnapshot, dbOrder, ORDER_AUDIT_FIELDS) || {};
        const notesDiff = diffNotesOrComments(beforeSnapshot?.notes, dbOrder.notes);
        if (notesDiff) {
          fieldDiffs.notes = notesDiff;
        }
        if (Object.keys(fieldDiffs).length > 0) {
          logAuditEvent({
            entityType: 'order',
            entityId: finalOrder.id,
            action: 'update',
            actorId: currentUserId,
            changes: fieldDiffs,
            metadata: dbOrder.vendor_id ? { vendor_id: dbOrder.vendor_id } : null,
          });
        }
      }

      if (shiftFinishedVehicleId) {
        logAuditEvent({
          entityType: 'vehicle',
          entityId: shiftFinishedVehicleId,
          action: 'shift_finish',
          actorId: currentUserId,
          metadata: { order_id: finalOrder.id },
        });
      }
    } catch (e) {
      console.error('Supabase saveOrder failed', e);
      throw e;
    }
  } else {
    // Local-only fallback audit
    const localList = getLocal<Order[]>(KEY_ORDERS, []);
    if (isNew) {
      logAuditEvent({
        entityType: 'order',
        entityId: finalOrder.id,
        action: 'create',
        actorId: currentUserId,
        metadata: finalOrder.vendor_id ? { vendor_id: finalOrder.vendor_id } : null,
      });
    } else {
      const oldOrder = localList.find(o => o.id === finalOrder.id) || null;
      prevStatus = oldOrder?.status || null;
      transitionedToCompleted = finalOrder.status === 'completed' && prevStatus !== 'completed';
      const fieldDiffs = diffAuditFields(oldOrder, finalOrder, ORDER_AUDIT_FIELDS) || {};
      const notesDiff = diffNotesOrComments(oldOrder?.notes, finalOrder.notes);
      if (notesDiff) fieldDiffs.notes = notesDiff;
      if (Object.keys(fieldDiffs).length > 0) {
        logAuditEvent({
          entityType: 'order',
          entityId: finalOrder.id,
          action: 'update',
          actorId: currentUserId,
          changes: fieldDiffs,
        });
      }
    }
  }

  // Only clear order-specific in-memory cache entries (preserve cached vehicles, vendor contacts, and vendor searches!)
  appCache.clear('orders');
  clearDriverOrdersCache();

  // Synchronize local storage vehicle cache only when vehicle/crew/status actually changed
  if (shouldSyncVehicle && (finalOrder.vehicle_id || finalOrder.truck_plate)) {
    const vList = getLocal<any[]>(KEY_VEHICLES, []);
    const cleanPlate = (finalOrder.truck_plate || '').trim().toUpperCase();
    const vIdx = vList.findIndex(t => 
      (finalOrder.vehicle_id && t.id === finalOrder.vehicle_id) || 
      (cleanPlate && (t.plate_number === cleanPlate || t.id === cleanPlate))
    );
    if (vIdx >= 0) {
      const shiftFinishVal = finalOrder.status === 'completed'
        ? (finalOrder.last_shift_finished_at || vList[vIdx].last_shift_finished_at)
        : (finalOrder.status !== 'cancelled' ? null : vList[vIdx].last_shift_finished_at);

      vList[vIdx] = {
        ...vList[vIdx],
        driver_id: finalOrder.driver_id || null,
        companion_id: finalOrder.companion_id || null,
        last_shift_finished_at: shiftFinishVal
      };
      setLocal(KEY_VEHICLES, vList);
    }
  }

  const list = getLocal<Order[]>(KEY_ORDERS, []);
  if (isNew) {
    setLocal(KEY_ORDERS, [finalOrder, ...list]);
  } else {
    // Check if status changed to completed to trigger SMS simulation
    const oldOrder = list.find(o => o.id === finalOrder.id);
    if ((oldOrder && oldOrder.status !== 'completed' && finalOrder.status === 'completed') || transitionedToCompleted) {
      finalOrder.sms_sent = true;
      triggerSMS(finalOrder);
    }
    
    setLocal(KEY_ORDERS, list.map(item => item.id === finalOrder.id ? finalOrder : item));
  }

  // Update vendor's last_order_date ONLY when completing an order or changing vendor/date of a completed order
  const shouldUpdateVendorLastOrderDate =
    finalOrder.status === 'completed' &&
    Boolean(finalOrder.vendor_id) &&
    (isNew || !previousDbOrder || transitionedToCompleted || changedFieldKeys.has('vendor_id') || changedFieldKeys.has('order_date'));

  if (shouldUpdateVendorLastOrderDate) {
    const orderDate = finalOrder.order_date || finalOrder.pickup_date_time || new Date().toISOString();
    if (isSupabaseConfigured && supabase) {
      void (async () => {
        try {
          await supabase.from('vendors').update({ last_order_date: orderDate }).eq('id', finalOrder.vendor_id);
        } catch {
          // Ignore background update errors
        }
      })();
    }
  }

  const affectsActiveOrderCount = isNew
    ? finalOrder.status === 'registered'
    : (!previousDbOrder || prevStatus === 'registered' || finalOrder.status === 'registered');

  const affectsOverdueReport = isNew
    ? finalOrder.status === 'completed'
    : (!previousDbOrder || prevStatus === 'completed' || finalOrder.status === 'completed');

  if (!isNew && previousDbOrder) {
    const ordersPatchedInPlace = patchOrderInQueryCaches(finalOrder, changedFieldKeys);
    const skipLocalKeys: string[] = [];
    if (ordersPatchedInPlace) skipLocalKeys.push('orders');
    if (!affectsOverdueReport) skipLocalKeys.push('overdue_vendors_report');
    notifyDbChange('orders', 'UPDATE', finalOrder.id, {
      skipLocalKeys: skipLocalKeys.length > 0 ? skipLocalKeys : undefined,
      affectsActiveOrderCount,
    });
  } else {
    notifyDbChange('orders', isNew ? 'CREATE' : 'UPDATE', finalOrder.id, {
      skipLocalKeys: !affectsOverdueReport ? ['overdue_vendors_report'] : undefined,
      affectsActiveOrderCount,
    });
  }

  return finalOrder;
}

function triggerSMS(order: Order) {
  const logs = getLocal<any[]>('biodiesel_sms_logs', []);
  const newSMS = {
    id: 'sms-' + Math.random().toString(36).substring(2, 9),
    date_time: new Date().toISOString(),
    recipient: 'Accounting / Directors',
    message: `Biodiesel Georgia: Order doc #${order.doc_number} completed. Quantity: ${order.fact_qty || order.qty_requested} liters.`,
    status: 'Sent (Simulated)',
  };
  setLocal('biodiesel_sms_logs', [newSMS, ...logs]);
}

export async function createDatabaseOrderColumn(columnName: string): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    try {
      console.log('Provisioning order custom column via RPC:', columnName);
      const { error } = await supabase.rpc('add_custom_column_to_orders', { column_name: columnName, column_type: 'TEXT' });
      if (error) {
        console.error('Database column provisioning RPC error:', error);
      } else {
        console.log('Successfully completed dynamic database column RPC for:', columnName);
      }
    } catch (e) {
      console.error('Dynamic column creation exception:', e);
    }
  }
}

export async function deleteOrder(id: string, _docNum: string, _loggerName: string, currentUserId?: string): Promise<boolean> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase.from('orders').update({ is_deleted: true }).eq('id', id);
      if (error) {
        console.error('Supabase deleteOrder error:', error);
        throw error;
      }
    } catch (e) {
      console.error('Supabase deleteOrder failed', e);
      throw e;
    }
  }

  const list = getLocal<Order[]>(KEY_ORDERS, []);
  setLocal(KEY_ORDERS, list.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  logAuditEvent({
    entityType: 'order',
    entityId: id,
    action: 'delete',
    actorId: currentUserId,
  });
  notifyDbChange('orders', 'DELETE', id);
  return true;
}

export interface BatchAssignCrewParams {
  orderIds: string[];
  driverId?: string;
  companionId?: string;
  truckPlate?: string;
  vehicleId?: string;
  loggerName: string;
  actorId?: string;
}

/**
 * Batches crew & vehicle assignment into a single database update query.
 * Eliminates sequential N-round-trip writes, repeated vehicle updates, and refetch cascades.
 */
export async function batchAssignCrewToOrders(params: BatchAssignCrewParams): Promise<void> {
  const { orderIds, driverId, companionId, truckPlate, vehicleId, actorId } = params;
  if (!orderIds || orderIds.length === 0) return;

  const cleanDriverId = isValidUuid(driverId) ? cleanUserUuid(driverId) : null;
  const cleanCompanionId = isValidUuid(companionId) ? cleanUserUuid(companionId) : null;
  let resolvedVehicleId = isValidUuid(vehicleId) ? vehicleId : null;
  const cleanPlate = (truckPlate || '').trim().toUpperCase();

  // If vehicleId not provided or not valid UUID, attempt resolution from local cache or Supabase
  if (!resolvedVehicleId && (cleanPlate || vehicleId)) {
    const vList = getLocal<any[]>(KEY_VEHICLES, []);
    const matched = vList.find(v => (v.plate_number && v.plate_number.toUpperCase() === cleanPlate) || v.id === vehicleId);
    if (matched && isValidUuid(matched.id)) {
      resolvedVehicleId = matched.id;
    } else if (isSupabaseConfigured && supabase && cleanPlate) {
      try {
        const { data: vRow } = await supabase
          .from('vehicles')
          .select('id, plate_number')
          .eq('plate_number', cleanPlate)
          .maybeSingle();
        if (vRow && isValidUuid(vRow.id)) {
          resolvedVehicleId = vRow.id;
        }
      } catch (_) {}
    }
  }

  const idSet = new Set(orderIds);
  const localOrders = getLocal<Order[]>(KEY_ORDERS, []);

  // Compute LexoRank on top of vehicle's active orders
  const vOrders = localOrders.filter(o => 
    !o.is_deleted && 
    o.status !== 'completed' && o.status !== 'cancelled' &&
    ((resolvedVehicleId && o.vehicle_id === resolvedVehicleId) ||
     (cleanPlate && o.truck_plate === cleanPlate)) &&
    !idSet.has(o.id)
  );
  const sorted = sortOrdersByRouteRank(vOrders);
  let currentTopRank = sorted.length > 0 ? sorted[0].route_rank : null;

  const orderRankMap = new Map<string, string>();
  for (let i = orderIds.length - 1; i >= 0; i--) {
    const rank = getRankBetween(null, currentTopRank);
    orderRankMap.set(orderIds[i], rank);
    currentTopRank = rank;
  }

  // 1. Update Supabase for all selected orders with top LexoRanks
  if (isSupabaseConfigured && supabase) {
    try {
      const updatePromises = orderIds.map(oid => 
        supabase
          .from('orders')
          .update({
            driver_id: cleanDriverId,
            companion_id: cleanCompanionId,
            vehicle_id: resolvedVehicleId,
            status: 'driver_assigned',
            route_rank: orderRankMap.get(oid) || null
          })
          .eq('id', oid)
      );
      await Promise.all(updatePromises);

      // 2. Synchronize vehicle record once and clear last_shift_finished_at
      if (resolvedVehicleId) {
        await supabase
          .from('vehicles')
          .update({
            driver_id: cleanDriverId,
            companion_id: cleanCompanionId,
            last_shift_finished_at: null
          })
          .eq('id', resolvedVehicleId);
      } else if (cleanPlate) {
        await supabase
          .from('vehicles')
          .update({
            driver_id: cleanDriverId,
            companion_id: cleanCompanionId,
            last_shift_finished_at: null
          })
          .eq('plate_number', cleanPlate);
      }
    } catch (e) {
      console.error('Batch assign crew failed in Supabase:', e);
      throw e;
    }
  }

  // 3. Atomically update local storage orders
  const updatedOrders = localOrders.map(o => {
    if (idSet.has(o.id)) {
      return {
        ...o,
        driver_id: driverId || undefined,
        companion_id: companionId || undefined,
        vehicle_id: resolvedVehicleId || o.vehicle_id,
        truck_plate: cleanPlate || undefined,
        route_rank: orderRankMap.get(o.id) || o.route_rank,
        status: 'driver_assigned' as const
      };
    }
    return o;
  });
  setLocal(KEY_ORDERS, updatedOrders);

  // 4. Update local storage vehicle
  if (resolvedVehicleId || cleanPlate) {
    const vList = getLocal<any[]>(KEY_VEHICLES, []);
    const vIdx = vList.findIndex(t => 
      (resolvedVehicleId && t.id === resolvedVehicleId) || 
      (cleanPlate && (t.plate_number === cleanPlate || t.id === cleanPlate))
    );
    if (vIdx >= 0) {
      vList[vIdx] = {
        ...vList[vIdx],
        driver_id: driverId || null,
        companion_id: companionId || null,
        last_shift_finished_at: null
      };
      setLocal(KEY_VEHICLES, vList);
    }
  }

  // 5. Track single change history record for the entire batch
  logAuditEvent({
    entityType: 'order',
    action: 'bulk_assign',
    actorId,
    metadata: {
      count: orderIds.length,
      order_ids: orderIds.slice(0, 50),
      vehicle_id: resolvedVehicleId || null,
      driver_id: cleanDriverId || null,
      companion_id: cleanCompanionId || null,
    },
  });

  // 6. Clear only order & vehicle caches and send exactly ONE notifyDbChange
  appCache.clear('orders');
  appCache.clear('vehicles');
  appCache.clear('trucks');
  notifyDbChange('orders', 'UPDATE');
}

/**
 * Batches order deletions into a single database update query.
 */
export async function batchDeleteOrders(orderIds: string[], _docNums: string[], _loggerName: string, actorId?: string): Promise<boolean> {
  if (!orderIds || orderIds.length === 0) return true;

  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase
        .from('orders')
        .update({ is_deleted: true })
        .in('id', orderIds);
      if (error) {
        console.error('Supabase batchDeleteOrders error:', error);
        throw error;
      }
    } catch (e) {
      console.error('Supabase batchDeleteOrders failed', e);
      throw e;
    }
  }

  const idSet = new Set(orderIds);
  const list = getLocal<Order[]>(KEY_ORDERS, []);
  setLocal(KEY_ORDERS, list.map(item => idSet.has(item.id) ? { ...item, is_deleted: true } : item));

  logAuditEvent({
    entityType: 'order',
    action: 'bulk_delete',
    actorId,
    metadata: {
      count: orderIds.length,
      order_ids: orderIds.slice(0, 50),
    },
  });

  appCache.clear('orders');
  notifyDbChange('orders', 'DELETE');
  return true;
}

/**
 * Unassigns driver, assistant, and vehicle from selected orders.
 * If an order's status was 'driver_assigned', resets it to 'registered'.
 * Otherwise preserves its current status.
 */
export async function batchUnassignCrewFromOrders(params: {
  orderIds: string[];
  orders?: Order[];
  loggerName: string;
  actorId?: string;
}): Promise<void> {
  const { orderIds, orders: providedOrders, actorId } = params;
  if (!orderIds || orderIds.length === 0) return;

  const localOrders = getLocal<Order[]>(KEY_ORDERS, []);
  const allOrders = providedOrders && providedOrders.length > 0 ? providedOrders : localOrders;
  const idSet = new Set(orderIds);

  const targetOrders = allOrders.filter(o => idSet.has(o.id));
  const driverAssignedIds = targetOrders.filter(o => o.status === 'driver_assigned').map(o => o.id);
  const otherStatusIds = targetOrders.filter(o => o.status !== 'driver_assigned').map(o => o.id);

  orderIds.forEach(id => {
    if (!driverAssignedIds.includes(id) && !otherStatusIds.includes(id)) {
      const match = localOrders.find(o => o.id === id);
      if (match?.status === 'driver_assigned') {
        driverAssignedIds.push(id);
      } else {
        otherStatusIds.push(id);
      }
    }
  });

  if (isSupabaseConfigured && supabase) {
    try {
      if (driverAssignedIds.length > 0) {
        const { error: err1 } = await supabase
          .from('orders')
          .update({
            driver_id: null,
            companion_id: null,
            vehicle_id: null,
            status: 'registered'
          })
          .in('id', driverAssignedIds);
        if (err1) throw err1;
      }

      if (otherStatusIds.length > 0) {
        const { error: err2 } = await supabase
          .from('orders')
          .update({
            driver_id: null,
            companion_id: null,
            vehicle_id: null
          })
          .in('id', otherStatusIds);
        if (err2) throw err2;
      }
    } catch (e) {
      console.error('Supabase batchUnassignCrewFromOrders error:', e);
      throw e;
    }
  }

  // Atomically update local storage
  const driverAssignedSet = new Set(driverAssignedIds);
  const updatedOrders = localOrders.map(o => {
    if (idSet.has(o.id)) {
      const newStatus = driverAssignedSet.has(o.id) ? ('registered' as const) : o.status;
      return {
        ...o,
        driver_id: undefined,
        companion_id: undefined,
        vehicle_id: undefined,
        truck_plate: undefined,
        status: newStatus
      };
    }
    return o;
  });
  setLocal(KEY_ORDERS, updatedOrders);

  logAuditEvent({
    entityType: 'order',
    action: 'bulk_unassign',
    actorId,
    metadata: {
      count: orderIds.length,
      order_ids: orderIds.slice(0, 50),
    },
  });

  appCache.clear('orders');
  notifyDbChange('orders', 'UPDATE');
}

export async function updateOrdersRouteRanks(updates: { id: string; route_rank: string }[]): Promise<void> {
  if (!updates || updates.length === 0) return;

  // 1. Instantly update client local storage cache
  const list = getLocal<Order[]>(KEY_ORDERS, []);
  const updateMap = new Map(updates.map(u => [u.id, u.route_rank]));
  const updatedList = list.map(o => {
    if (updateMap.has(o.id)) {
      return { ...o, route_rank: updateMap.get(o.id)! };
    }
    return o;
  });
  setLocal(KEY_ORDERS, updatedList);
  appCache.clear('orders');

  // 2. Persist to database via server API (bypasses RLS) or direct Supabase fallback
  let persisted = false;
  try {
    const res = await fetch('/api/update-route-ranks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates })
    });
    if (res.ok) {
      persisted = true;
    }
  } catch (err) {
    console.warn('Server /api/update-route-ranks failed, falling back to direct Supabase:', err);
  }

  if (!persisted && isSupabaseConfigured && supabase) {
    try {
      await Promise.all(
        updates.map(u =>
          supabase
            .from('orders')
            .update({ route_rank: u.route_rank })
            .eq('id', u.id)
        )
      );
    } catch (e) {
      console.warn('Supabase direct updateOrdersRouteRanks error:', e);
    }
  }

  clearDriverOrdersCache();
  notifyDbChange('orders', 'UPDATE');
}

/**
 * Checks whether an active (non-deleted) order already exists for a vendor on the specified calendar date.
 */
export async function checkDuplicateOrder(
  vendorId: string,
  orderDate: string,
  excludeOrderId?: string
): Promise<boolean> {
  if (!vendorId || !orderDate) return false;

  const normalizedTarget = normalizeOrderDate(orderDate);
  const targetDateStr = normalizedTarget.includes('T') ? normalizedTarget.split('T')[0] : normalizedTarget.substring(0, 10);

  // 1. Check Supabase (bounded to target calendar date with limit(1))
  if (isSupabaseConfigured && supabase) {
    try {
      let q = supabase
        .from('orders')
        .select('id')
        .eq('vendor_id', vendorId)
        .eq('is_deleted', false)
        .gte('order_date', `${targetDateStr}T00:00:00.000Z`)
        .lte('order_date', `${targetDateStr}T23:59:59.999Z`)
        .limit(1);

      if (excludeOrderId) {
        q = q.neq('id', excludeOrderId);
      }

      const { data, error } = await q;
      if (!error && data && data.length > 0) {
        return true;
      }
    } catch (e) {
      console.warn('Supabase checkDuplicateOrder warning:', e);
    }
  }

  // 2. Local storage cache check
  const localOrders = getLocal<Order[]>(KEY_ORDERS, []);
  const localMatch = localOrders.some(o => {
    if (o.is_deleted === true) return false;
    if (excludeOrderId && o.id === excludeOrderId) return false;
    if (o.vendor_id !== vendorId) return false;
    const oDateStr = o.order_date
      ? (o.order_date.includes('T') ? o.order_date.split('T')[0] : o.order_date.substring(0, 10))
      : '';
    return oDateStr === targetDateStr;
  });

  return localMatch;
}
