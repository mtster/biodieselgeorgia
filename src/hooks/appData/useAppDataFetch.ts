import { useState, useEffect, useRef } from 'react';
import { 
  User, Vendor, Order, Communication, Vehicle as Truck, 
  ChangeHistory, Warehouse, City, District, Direction 
} from '../../types';
import { 
  getUsers, getVendors, getOrders, getActiveOrdersCount,
  getCommunications, getVehicles as getTrucks, getChangeHistory,
  getWarehouses, getCities, getDistricts, getDirections,
  setCurrentAuditActorId
} from '../../lib/db';
import { onRealtimeDbChange } from '../../lib/realtime';
import { 
  getDriverLogisticsData, 
  getDriverOrdersAndVendors, 
  getSupplierAppData 
} from '../../services/roleDataService';

export function useAppDataFetch(currentUser: User | null, isLoadingAuth: boolean) {
  // Database Live Models
  const [users, setUsers] = useState<User[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeOrdersCount, setActiveOrdersCount] = useState<number>(0);
  const [communications, setCommunications] = useState<Communication[]>([]);
  const [trucks, setTrucks] = useState<Truck[]>([]);
  const [changeHistory, setChangeHistory] = useState<ChangeHistory[]>([]);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [directions, setDirections] = useState<Direction[]>([]);
  const [isLoading, setIsLoading] = useState(() => !!currentUser);


  const isRefreshingRef = useRef(false);
  const lastLoadedUserIdRef = useRef<string | null>(null);
  const trucksRef = useRef<Truck[]>([]);
  const usersRef = useRef<User[]>([]);
  const vendorsRef = useRef<Vendor[]>([]);

  useEffect(() => {
    trucksRef.current = trucks;
  }, [trucks]);
  useEffect(() => {
    usersRef.current = users;
  }, [users]);
  useEffect(() => {
    vendorsRef.current = vendors;
  }, [vendors]);
  useEffect(() => {
    setCurrentAuditActorId(currentUser?.id || null);
  }, [currentUser?.id]);

  // Sync data function
  const refreshAllData = async () => {
    if (isRefreshingRef.current) {
      return;
    }
    isRefreshingRef.current = true;
    try {
      // 1. Specialized lightweight loader for Drivers / Mobile Logistics
      if (currentUser?.role === 'driver' || currentUser?.role === 'driver_assistant') {
        const driverData = await getDriverLogisticsData(currentUser);
        setTrucks(driverData.trucks);
        setUsers(driverData.employees);
        setWarehouses(driverData.warehouses);
        setOrders(driverData.orders);
        setVendors(driverData.suppliers);
        setCommunications([]);
        setChangeHistory([]);
        setCities([]);
        setDistricts([]);
        setDirections([]);
        return;
      }

      // 2. Specialized lightweight loader for Suppliers / Vendors
      if (currentUser?.role === 'vendor') {
        const supplierData = await getSupplierAppData(currentUser);
        setVendors(supplierData.vendor ? [supplierData.vendor] : []);
        setOrders(supplierData.orders);
        setWarehouses(supplierData.warehouses);
        setTrucks([]);
        setUsers([]);
        setCommunications([]);
        setChangeHistory([]);
        setCities([]);
        setDistricts([]);
        setDirections([]);
        return;
      }

      // 3. Full management system data sync for admin / managers (clean, lightweight initial load)
      // Note: Change History is loaded strictly on-demand via React Query in HistoryView.
      const [usrs, activeOrdCount, trks, whs, cts, dsts, dirs] = await Promise.all([
        getUsers(),
        getActiveOrdersCount(currentUser),
        getTrucks(),
        getWarehouses(),
        getCities(),
        getDistricts(),
        getDirections()
      ]);

      setHistoryOffset(0);
      setUsers(usrs);
      setVendors([]);
      setOrders([]);
      setActiveOrdersCount(activeOrdCount);
      setCommunications([]);
      setTrucks(trks);
      setChangeHistory([]);
      setWarehouses(whs);
      setCities(cts);
      setDistricts(dsts);
      setDirections(dirs);
    } catch (e) {
      console.error('Error synchronizing database:', e);
    } finally {
      isRefreshingRef.current = false;
      setIsLoading(false);
    }
  };

  const handleLoadMoreHistory = async () => {
    setIsLoadingMore(true);
    try {
      const nextOffset = historyOffset + 50;
      const moreHist = await getChangeHistory(50, nextOffset);
      if (moreHist && moreHist.length > 0) {
        setChangeHistory(prev => [...prev, ...moreHist]);
        setHistoryOffset(nextOffset);
      }
    } catch (e) {
      console.error('Error fetching more history:', e);
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Targeted sync data function
  const refreshTable = async (table?: string, meta?: { affectsActiveOrderCount?: boolean }) => {
    try {
      if (!table) {
        await refreshAllData();
        return;
      }

      // Role-specific targeted refreshes
      if (currentUser?.role === 'driver' || currentUser?.role === 'driver_assistant') {
        const t = table.toLowerCase();
        if (t === 'orders' || t === 'vendors' || t === 'vendor_contacts' || t === 'vehicles' || t === 'trucks' || t === 'profiles' || t === 'users') {
          const trks = (t === 'vehicles' || t === 'trucks') ? await getTrucks() : (trucksRef.current.length > 0 ? trucksRef.current : await getTrucks());
          if (t === 'vehicles' || t === 'trucks') {
            setTrucks(trks);
          }
          const { orders: dOrders, suppliers: dSuppliers, fetchFailed } = await getDriverOrdersAndVendors(
            currentUser,
            trks,
            usersRef.current.length > 0 ? usersRef.current : await getUsers(),
            vendorsRef.current,
            true
          );
          if (!fetchFailed) {
            setOrders(dOrders);
          }
          if (dSuppliers.length > 0) {
            setVendors(dSuppliers);
          }
          return;
        }
        return;
      }

      if (currentUser?.role === 'vendor') {
        const t = table.toLowerCase();
        if (t === 'orders' || t === 'vendors' || t === 'warehouses') {
          const supplierData = await getSupplierAppData(currentUser);
          setVendors(supplierData.vendor ? [supplierData.vendor] : []);
          setOrders(supplierData.orders);
          setWarehouses(supplierData.warehouses);
        }
        return;
      }

      const t = table.toLowerCase();
      if (t === 'vehicles' || t === 'trucks') {
        const trks = await getTrucks();
        setTrucks(trks);
      } else if (t === 'cities') {
        const cts = await getCities();
        setCities(cts);
      } else if (t === 'districts') {
        const dsts = await getDistricts();
        setDistricts(dsts);
      } else if (t === 'directions') {
        const dirs = await getDirections();
        setDirections(dirs);
      } else if (t === 'warehouses') {
        const whs = await getWarehouses();
        setWarehouses(whs);
      } else if (t === 'profiles' || t === 'users') {
        const usrs = await getUsers();
        setUsers(usrs);
      } else if (t === 'orders') {
        if (meta?.affectsActiveOrderCount !== false) {
          const activeOrdCount = await getActiveOrdersCount(currentUser);
          setActiveOrdersCount(activeOrdCount);
        }
      } else if (t === 'vendors') {
        // VendorsView is paginated (12/page) and cache invalidation is handled via queryClient
      } else if (t === 'communications' || t === 'vendor_communications') {
        // CommunicationsView is paginated (12/page) via React Query, DashboardView reloads its own reminders,
        // and local state is updated directly by mutations
      } else if (t === 'change_history') {
        // HistoryView loads paginated data on-demand via React Query (['change_history'])
      }
    } catch (e) {
      console.error(`Error refreshing table ${table}:`, e);
    }
  };

  useEffect(() => {
    if (currentUser) {
      const userLoadKey = `${currentUser.id}:${currentUser.vendor_id || ''}`;
      if (lastLoadedUserIdRef.current !== userLoadKey) {
        lastLoadedUserIdRef.current = userLoadKey;
        refreshAllData();
      }
      // Listen for database broadcasts and live changes across the system
      const refreshTimers: Record<string, NodeJS.Timeout> = {};
      const pendingOrderAffectsCount: { current: boolean } = { current: false };

      const unsubscribe = onRealtimeDbChange((table, _action, _recordId, meta) => {
        const t = (table || '').toLowerCase();
        if (t === 'orders') {
          if (meta?.affectsActiveOrderCount !== false) {
            pendingOrderAffectsCount.current = true;
          } else if (!refreshTimers[t]) {
            pendingOrderAffectsCount.current = false;
          }
        }
        if (refreshTimers[t]) {
          clearTimeout(refreshTimers[t]);
        }
        refreshTimers[t] = setTimeout(() => {
          const nextMeta = t === 'orders' ? { affectsActiveOrderCount: pendingOrderAffectsCount.current } : meta;
          if (t === 'orders') {
            pendingOrderAffectsCount.current = false;
          }
          refreshTable(table, nextMeta);
          delete refreshTimers[t];
        }, 200);
      });
      return () => {
        Object.values(refreshTimers).forEach(clearTimeout);
        unsubscribe();
      };
    } else {
      lastLoadedUserIdRef.current = null;
      setIsLoading(false);
    }
  }, [currentUser?.id, currentUser?.vendor_id]);

  // If initial driver load raced before IndexedDB/Supabase session finished rehydrating, re-sync once auth settles
  useEffect(() => {
    if (
      !isLoadingAuth &&
      currentUser &&
      (currentUser.role === 'driver' || currentUser.role === 'driver_assistant') &&
      trucksRef.current.length === 0 &&
      !isRefreshingRef.current
    ) {
      refreshAllData();
    }
  }, [isLoadingAuth, currentUser?.id]);

  useEffect(() => {
    if (!currentUser) {
      setIsLoading(false);
    }
    // Failsafe timeout to prevent infinite data loading spinner
    const timer = setTimeout(() => {
      setIsLoading(false);
    }, 3500);
    return () => clearTimeout(timer);
  }, [currentUser]);


  return {
    users,
    setUsers,
    vendors,
    setVendors,
    orders,
    setOrders,
    activeOrdersCount,
    setActiveOrdersCount,
    communications,
    setCommunications,
    trucks,
    setTrucks,
    changeHistory,
    setChangeHistory,
    historyOffset,
    isLoadingMore,
    warehouses,
    setWarehouses,
    cities,
    setCities,
    districts,
    setDistricts,
    directions,
    setDirections,
    isLoading,
    refreshAllData,
    refreshTable,
    handleLoadMoreHistory
  };
}
