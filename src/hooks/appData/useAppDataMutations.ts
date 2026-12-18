import React from 'react';
import { 
  User, Vendor, Order, Communication, Vehicle as Truck, 
  ChangeHistory, Warehouse, City, District, Direction 
} from '../../types';
import { t } from '../../utils/lang';
import { 
  saveUser, deleteUser,
  saveVendor, deleteVendor,
  saveOrder, deleteOrder,
  saveCommunication, deleteCommunication,
  saveVehicle as saveTruck, deleteVehicle as deleteTruck,
  saveWarehouse, deleteWarehouse,
  saveCity, deleteCity,
  saveDistrict, deleteDistrict,
  saveDirection, deleteDirection,
  revertChange
} from '../../lib/db';
import type { SaveVendorOptions } from '../../services/vendorService';
import type { SaveOrderOptions } from '../../services/orderService';
import type { SaveCommunicationOptions } from '../../services/communicationService';
import { saveSupplierOrder } from '../../services/roleDataService';

interface UseAppDataMutationsParams {
  currentUser: User | null;
  setCurrentUser: (u: User | null) => void;
  users: User[];
  setUsers: React.Dispatch<React.SetStateAction<User[]>>;
  vendors: Vendor[];
  setVendors: React.Dispatch<React.SetStateAction<Vendor[]>>;
  orders: Order[];
  setOrders: React.Dispatch<React.SetStateAction<Order[]>>;
  communications: Communication[];
  setCommunications: React.Dispatch<React.SetStateAction<Communication[]>>;
  trucks: Truck[];
  setTrucks: React.Dispatch<React.SetStateAction<Truck[]>>;
  setWarehouses: React.Dispatch<React.SetStateAction<Warehouse[]>>;
  setCities: React.Dispatch<React.SetStateAction<City[]>>;
  setDistricts: React.Dispatch<React.SetStateAction<District[]>>;
  setDirections: React.Dispatch<React.SetStateAction<Direction[]>>;
  refreshTable: (table?: string) => Promise<void>;
  refreshAllData: () => Promise<void>;
  setErrorModal: React.Dispatch<React.SetStateAction<{ isOpen: boolean; title: string; errorMsg: string }>>;
}

export function useAppDataMutations({
  currentUser,
  setCurrentUser,
  users,
  setUsers,
  vendors,
  setVendors,
  orders,
  setOrders,
  communications,
  setCommunications,
  trucks,
  setTrucks,
  setWarehouses,
  setCities,
  setDistricts,
  setDirections,
  refreshTable,
  refreshAllData,
  setErrorModal
}: UseAppDataMutationsParams) {

  const handleUserSave = async (user: User) => {
    try {
      const saved = await saveUser(user, currentUser?.name || 'System');
      setUsers(prev => {
        const exists = prev.some(u => u.id === saved.id);
        return exists ? prev.map(u => u.id === saved.id ? saved : u) : [saved, ...prev];
      });
      if (currentUser && saved.id === currentUser.id) {
        setCurrentUser(saved);
      }
      return saved;
    } catch (e: any) {
      console.error('Error saving user:', e);
      setErrorModal({
        isOpen: true,
        title: 'Authentication / Sync Error',
        errorMsg: e.message || 'Check your permissions.'
      });
    }
  };

  const handleUserDelete = async (id: string, name: string) => {
    try {
      await deleteUser(id, name, currentUser?.name || 'System', currentUser?.role);
      setUsers(prev => prev.filter(u => u.id !== id));
    } catch (e: any) {
      console.error('Error deleting user:', e);
      setErrorModal({
        isOpen: true,
        title: 'Delete Error',
        errorMsg: e.message || 'Permissions denied.'
      });
    }
  };

  const handleVendorSave = async (vnd: Vendor, saveOptions?: SaveVendorOptions) => {
    try {
      const saved = await saveVendor(vnd, currentUser?.name || 'System', currentUser?.id, currentUser?.role, saveOptions);
      setVendors(prev => {
        const exists = prev.some(v => v.id === saved.id);
        return exists ? prev.map(v => v.id === saved.id ? saved : v) : [saved, ...prev];
      });
      return saved;
    } catch (e: any) {
      console.error('Error saving supplier:', e);
      setErrorModal({
        isOpen: true,
        title: 'Supplier Save Error',
        errorMsg: e.message || 'Check connection / permissions.'
      });
      return null;
    }
  };

  const handleVendorDelete = async (id: string, tradeName: string) => {
    const canDelete = currentUser?.role === 'admin' || currentUser?.permissions?.['suppliers']?.includes('delete');
    if (!canDelete) {
      setErrorModal({
        isOpen: true,
        title: 'წვდომა შეზღუდულია',
        errorMsg: 'მომწოდებლის წაშლის უფლება არ გაქვთ.'
      });
      return;
    }
    try {
      await deleteVendor(id, tradeName, currentUser?.name || 'System', currentUser?.id);
      setVendors(prev => prev.filter(v => v.id !== id));
    } catch (e: any) {
      console.error('Error deleting supplier:', e);
      setErrorModal({
        isOpen: true,
        title: 'Supplier Delete Error',
        errorMsg: e.message || 'Check permissions.'
      });
    }
  };

  const handleOrderSave = async (ord: Order, saveOptions?: SaveOrderOptions) => {
    try {
      let saved: Order | null = null;
      if (currentUser?.role === 'vendor') {
        saved = await saveSupplierOrder(ord);
      }
      if (!saved) {
        saved = await saveOrder(ord, currentUser?.name || 'System', currentUser?.id, saveOptions);
      }
      setOrders(prev => {
        const exists = prev.some(o => o.id === saved.id);
        return exists ? prev.map(o => o.id === saved.id ? saved : o) : [saved, ...prev];
      });

      // Synchronize local React `trucks` state ONLY when vehicle, crew, status, or shift finish changed
      // (saveOrder already persists vehicle changes to Supabase when needed — no duplicate saveTruck DB call!)
      const prevO = saveOptions?.previousOrder;
      const isNewOrder = saveOptions?.isNew ?? !ord.id;
      const crewOrVehicleOrStatusChanged =
        isNewOrder ||
        !prevO ||
        (prevO.vehicle_id || null) !== (saved.vehicle_id || null) ||
        (prevO.truck_plate || '') !== (saved.truck_plate || '') ||
        (prevO.driver_id || null) !== (saved.driver_id || null) ||
        (prevO.companion_id || null) !== (saved.companion_id || null) ||
        (prevO.status || '') !== (saved.status || '') ||
        Boolean(saved.last_shift_finished_at);

      if (crewOrVehicleOrStatusChanged) {
        const targetTruck = trucks.find(t => 
          (saved.vehicle_id && t.id === saved.vehicle_id) || 
          (saved.truck_plate && (t.plate_number === saved.truck_plate || t.id === saved.truck_plate))
        );
        if (targetTruck) {
          const isCompleted = saved.status === 'completed';
          const isCancelled = saved.status === 'cancelled';
          const isActiveOrder = !isCompleted && !isCancelled;
          const newDriverId = saved.driver_id || null;
          const newCompanionId = saved.companion_id || null;
          const dObj = users.find(u => u.id === newDriverId);
          const cObj = users.find(u => u.id === newCompanionId);

          setTrucks(prev => prev.map(t => {
            if (t.id !== targetTruck.id && t.plate_number !== targetTruck.plate_number) return t;
            const crewUpdated = prevO
              ? (
                  (prevO.vehicle_id || null) !== (saved.vehicle_id || null) ||
                  (prevO.driver_id || null) !== (saved.driver_id || null) ||
                  (prevO.companion_id || null) !== (saved.companion_id || null)
                )
              : (isNewOrder || isActiveOrder);
            return {
              ...t,
              ...(crewUpdated ? {
                driver_id: newDriverId,
                driver_name: dObj?.name || (newDriverId ? t.driver_name : ''),
                companion_id: newCompanionId,
                companion_name: cObj?.name || (newCompanionId ? t.companion_name : ''),
              } : {}),
              last_shift_finished_at: isActiveOrder
                ? null
                : (isCompleted && saved.last_shift_finished_at ? saved.last_shift_finished_at : t.last_shift_finished_at),
            };
          }));
        }
      }

      return saved;
    } catch (e: any) {
      console.error('Error saving order:', e);
      setErrorModal({
        isOpen: true,
        title: 'Order Save Error',
        errorMsg: e.message || 'Check connection / permissions.'
      });
      return null;
    }
  };

  const handleOrderDelete = async (id: string, docNum: string) => {
    const canDelete = currentUser?.role === 'admin' || currentUser?.permissions?.['orders']?.includes('delete');
    if (!canDelete) {
      setErrorModal({
        isOpen: true,
        title: 'წვდომა შეზღუდულია',
        errorMsg: 'შეკვეთის წაშლის უფლება არ გაქვთ.'
      });
      return;
    }
    try {
      await deleteOrder(id, docNum, currentUser?.name || 'System', currentUser?.id);
      setOrders(prev => prev.filter(o => o.id !== id));
    } catch (e: any) {
      console.error('Error deleting order:', e);
      setErrorModal({
        isOpen: true,
        title: 'Order Delete Error',
        errorMsg: e.message || 'Check permissions.'
      });
    }
  };

  const handleCommunicationSave = async (
    comm: Communication,
    options?: SaveCommunicationOptions
  ): Promise<Communication | null> => {
    try {
      const saved = await saveCommunication(comm, currentUser?.name || 'System', currentUser?.id, options);
      setCommunications(prev => {
        const exists = prev.some(c => c.id === saved.id);
        return exists ? prev.map(c => c.id === saved.id ? saved : c) : [saved, ...prev];
      });
      return saved;
    } catch (e: any) {
      console.error('Error saving communication:', e);
      return null;
    }
  };

  const handleCommunicationDelete = async (
    id: string,
    metadataHint?: { vendor_id?: string | null; type?: string | null }
  ) => {
    const canDelete = currentUser?.role === 'admin' || currentUser?.permissions?.['communications']?.includes('delete');
    if (!canDelete) {
      setErrorModal({
        isOpen: true,
        title: 'წვდომა შეზღუდულია',
        errorMsg: 'კომუნიკაციის წაშლის უფლება არ გაქვთ.'
      });
      return;
    }
    try {
      const localMatch = communications.find(c => c.id === id);
      const effectiveHint = metadataHint || (localMatch ? { vendor_id: localMatch.vendor_id, type: localMatch.type } : undefined);
      await deleteCommunication(id, currentUser?.name || 'System', currentUser?.id, effectiveHint);
      setCommunications(prev => prev.filter(c => c.id !== id));
    } catch (e: any) {
      console.error('Error deleting communication:', e);
      setErrorModal({
        isOpen: true,
        title: 'წვდომა შეზღუდულია',
        errorMsg: e.message || 'კომუნიკაციის წაშლის უფლება არ გაქვთ.'
      });
    }
  };

  // Lookups updates (update local state directly — avoids redundant full-table refetches)
  const sortByName = <T extends { name: string }>(arr: T[]) =>
    [...arr].sort((a, b) => (a.name || '').localeCompare(b.name || ''));

  const sortByPlate = (arr: Truck[]) =>
    [...arr].sort((a, b) => (a.plate_number || '').localeCompare(b.plate_number || ''));

  const handleSaveCity = async (c: City): Promise<City> => {
    const saved = await saveCity(c, currentUser?.name || 'System', currentUser?.id);
    setCities(prev => {
      const exists = prev.some(item => item.id === saved.id);
      const next = exists ? prev.map(item => item.id === saved.id ? saved : item) : [...prev, saved];
      return sortByName(next.filter(item => !item.is_deleted));
    });
    return saved;
  };
  const handleDeleteCity = async (id: string, name: string) => {
    await deleteCity(id, name, currentUser?.name || 'System', currentUser?.id);
    setCities(prev => prev.filter(item => item.id !== id));
  };

  const handleSaveDistrict = async (d: District): Promise<District> => {
    const saved = await saveDistrict(d, currentUser?.name || 'System', currentUser?.id);
    setDistricts(prev => {
      const exists = prev.some(item => item.id === saved.id);
      const next = exists ? prev.map(item => item.id === saved.id ? saved : item) : [...prev, saved];
      return sortByName(next);
    });
    return saved;
  };
  const handleDeleteDistrict = async (id: string, name: string) => {
    await deleteDistrict(id, name, currentUser?.name || 'System', currentUser?.id);
    setDistricts(prev => prev.map(item => item.id === id ? { ...item, is_deleted: true } : item));
  };

  const handleSaveDirection = async (d: Direction) => {
    const saved = await saveDirection(d, currentUser?.name || 'System', currentUser?.id);
    setDirections(prev => {
      const exists = prev.some(item => item.id === saved.id);
      const next = exists ? prev.map(item => item.id === saved.id ? saved : item) : [...prev, saved];
      return sortByName(next.filter(item => !item.is_deleted));
    });
  };
  const handleDeleteDirection = async (id: string, name: string) => {
    await deleteDirection(id, name, currentUser?.name || 'System', currentUser?.id);
    setDirections(prev => prev.filter(item => item.id !== id));
  };

  const handleSaveTruck = async (truck: Truck & { original_plate_number?: string }) => {
    try {
      const saved = await saveTruck(truck, currentUser?.name || 'System', currentUser?.id);
      const origPlate = (truck.original_plate_number || '').trim().toUpperCase();
      setTrucks(prev => {
        const exists = prev.some(
          item =>
            (saved.id && item.id === saved.id) ||
            (origPlate && item.plate_number.toUpperCase() === origPlate) ||
            item.plate_number.toUpperCase() === saved.plate_number.toUpperCase()
        );
        const next = exists
          ? prev.map(item =>
              (saved.id && item.id === saved.id) ||
              (origPlate && item.plate_number.toUpperCase() === origPlate) ||
              item.plate_number.toUpperCase() === saved.plate_number.toUpperCase()
                ? saved
                : item
            )
          : [...prev, saved];
        return sortByPlate(next.filter(item => !item.is_deleted));
      });
    } catch (err: any) {
      console.error('handleSaveTruck error:', err);
      setErrorModal({
        isOpen: true,
        title: t('Vehicle Specifications') || 'ავტომობილი',
        errorMsg: err?.message || 'ავტომობილის შენახვა ვერ მოხერხდა'
      });
      throw err;
    }
  };
  const handleDeleteTruck = async (plate: string) => {
    await deleteTruck(plate, currentUser?.name || 'System', currentUser?.id);
    const cleanPlate = (plate || '').trim().toUpperCase();
    setTrucks(prev => prev.filter(item => item.plate_number.toUpperCase() !== cleanPlate));
  };

  const handleAddCityDirect = async (name: string) => {
    const newCity: City = {
      id: '',
      name,
      created_by: currentUser?.id
    };
    await handleSaveCity(newCity);
  };

  const handleAddDistrictDirect = async (cityId: string, name: string) => {
    const newDst: District = {
      id: '',
      city_id: cityId,
      name,
      created_by: currentUser?.id
    };
    await handleSaveDistrict(newDst);
  };

  const handleAddWarehouseDirect = async (name: string) => {
    const newWh: Warehouse = {
      id: '',
      name,
      created_by: currentUser?.id
    };
    await handleSaveWarehouse(newWh);
  };

  const handleSaveWarehouse = async (wh: Warehouse) => {
    const saved = await saveWarehouse(wh, currentUser?.name || 'System', currentUser?.id);
    setWarehouses(prev => {
      const exists = prev.some(item => item.id === saved.id);
      const next = exists ? prev.map(item => item.id === saved.id ? saved : item) : [...prev, saved];
      return sortByName(next.filter(item => !item.is_deleted));
    });
  };

  const handleDeleteWarehouse = async (id: string, name: string) => {
    await deleteWarehouse(id, name, currentUser?.name || 'System', currentUser?.id);
    setWarehouses(prev => prev.filter(item => item.id !== id));
  };

  const handleRevertChange = async (log: ChangeHistory): Promise<boolean> => {
    try {
      const success = await revertChange(log, currentUser?.name || 'System');
      if (success) {
        await refreshAllData();
      }
      return success;
    } catch (e) {
      console.error('Rollback error:', e);
      return false;
    }
  };

  return {
    handleUserSave,
    handleUserDelete,
    handleVendorSave,
    handleVendorDelete,
    handleOrderSave,
    handleOrderDelete,
    handleCommunicationSave,
    handleCommunicationDelete,
    handleSaveCity,
    handleDeleteCity,
    handleSaveDistrict,
    handleDeleteDistrict,
    handleSaveDirection,
    handleDeleteDirection,
    handleSaveTruck,
    handleDeleteTruck,
    handleAddCityDirect,
    handleAddDistrictDirect,
    handleAddWarehouseDirect,
    handleSaveWarehouse,
    handleDeleteWarehouse,
    handleRevertChange
  };
}
