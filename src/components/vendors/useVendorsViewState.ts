import { useState, useRef, useEffect } from 'react';
import { Vendor, User } from '../../types';
import { usePaginatedVendors } from '../../hooks/usePaginatedModuleQuery';
import { useQueryClient } from '@tanstack/react-query';
import { useDebouncedSearch } from '../../hooks/useDebounce';
import { useVendorColumns } from './useVendorColumns';
import { getVendorById, batchDeleteVendors, SaveVendorOptions } from '../../services/vendorService';

interface UseVendorsViewStateParams {
  vendors: Vendor[];
  currentUser: User;
  onSave: (vendor: Vendor, saveOptions?: SaveVendorOptions) => Promise<any> | void;
  onDelete: (id: string, tradeName: string) => void;
  initialVendorId?: string;
  initialVendor?: Vendor;
  onClearInitialVendorId?: () => void;
  onNavigateToOrdersWithVendor?: (vendorId: string) => void;
}

export function useVendorsViewState({
  vendors,
  currentUser,
  onSave,
  onDelete,
  initialVendorId,
  initialVendor,
  onClearInitialVendorId,
  onNavigateToOrdersWithVendor
}: UseVendorsViewStateParams) {
  const canAdd = currentUser?.role === 'admin' || currentUser?.permissions?.['suppliers']?.includes('add');
  const canModify = currentUser?.role === 'admin' || currentUser?.permissions?.['suppliers']?.includes('modify');
  const canDelete = currentUser?.role === 'admin' || currentUser?.permissions?.['suppliers']?.includes('delete');
  const canAddOrder = currentUser?.role === 'admin' || currentUser?.permissions?.['orders']?.includes('add');

  const [selectedCity, setSelectedCity] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedSalesManager, setSelectedSalesManager] = useState('');
  const [selectedOperationManager, setSelectedOperationManager] = useState('');
  const [selectedDirection, setSelectedDirection] = useState('');
  const [selectedBankAccountFilter, setSelectedBankAccountFilter] = useState('');
  const [page, setPage] = useState(1);
  const [showGeolocationModal, setShowGeolocationModal] = useState(false);
  const queryClient = useQueryClient();

  const {
    searchTerm,
    setSearchTerm,
    debouncedSearchTerm,
    triggerImmediateSearch,
    clearSearch
  } = useDebouncedSearch('', 850, () => setPage(1));

  // Reset page to 1 when dropdown filters change
  useEffect(() => {
    setPage(1);
  }, [selectedCity, selectedDistrict, selectedSalesManager, selectedOperationManager, selectedDirection, selectedBankAccountFilter]);

  // Fetch suppliers per page via TanStack Query
  const filters = {
    searchTerm: debouncedSearchTerm,
    city: selectedCity,
    district: selectedDistrict,
    managerId: selectedSalesManager,
    operatorId: selectedOperationManager,
    directionId: selectedDirection,
    hasBankAccount: selectedBankAccountFilter
  };

  const { data: paginatedData, isLoading: isVendorsLoading, isFetching: isVendorsFetching, refetch: refetchVendors } = usePaginatedVendors(page, filters, currentUser);
  const displayVendors = paginatedData?.vendors || [];
  const totalVendorsCount = paginatedData?.totalCount || 0;
  const isVendorsSearching = isVendorsFetching && Boolean(debouncedSearchTerm.trim());
  const isVendorsTableFetching = isVendorsFetching && !isVendorsLoading;

  // Auto-select purchasing manager's own name in Sales Manager filter on login/visit
  useEffect(() => {
    if (currentUser?.role === 'purchasing_manager' && currentUser?.id) {
      setSelectedSalesManager(currentUser.id);
    }
  }, [currentUser]);

  // Active edit state (On-screen form) - initialized synchronously for instant rendering without lag
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(() => {
    if (initialVendor) return initialVendor;
    if (initialVendorId) {
      const cleanId = String(initialVendorId).trim();
      const local = (vendors || []).find(v => v.id === cleanId || String(v.id).trim().toLowerCase() === cleanId.toLowerCase());
      if (local) return local;
    }
    return null;
  });
  const [isLoadingInitialVendor, setIsLoadingInitialVendor] = useState<boolean>(() => {
    if (initialVendor || !initialVendorId) return false;
    const cleanId = String(initialVendorId).trim();
    const local = (vendors || []).find(v => v.id === cleanId || String(v.id).trim().toLowerCase() === cleanId.toLowerCase());
    return !local;
  });
  const [isFormSaving, setIsFormSaving] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [selectedVendors, setSelectedVendors] = useState<string[]>([]);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);

  const handledInitialVendorIdRef = useRef<string | null>(null);

  // Auto-open and enrich vendor form if initialVendor or initialVendorId is supplied
  useEffect(() => {
    if (initialVendor) {
      setIsLoadingInitialVendor(false);
      setEditingVendor(initialVendor);
      setIsNew(false);
      setIsReadOnly(false);
      scrollMainToTop();
      return;
    }
    if (!initialVendorId) {
      handledInitialVendorIdRef.current = null;
      setIsLoadingInitialVendor(false);
      return;
    }

    const cleanId = String(initialVendorId).trim();
    if (handledInitialVendorIdRef.current === cleanId) {
      return;
    }

    let isMounted = true;
    const existing = (vendors || []).find(v => v.id === cleanId || String(v.id).trim().toLowerCase() === cleanId.toLowerCase()) ||
                     (displayVendors || []).find(v => v.id === cleanId || String(v.id).trim().toLowerCase() === cleanId.toLowerCase());
    if (existing) {
      handledInitialVendorIdRef.current = cleanId;
      setIsLoadingInitialVendor(false);
      setEditingVendor(JSON.parse(JSON.stringify(existing)));
      setIsNew(false);
      setIsReadOnly(false);
      scrollMainToTop();
    } else {
      setIsLoadingInitialVendor(true);
      getVendorById(cleanId).then(v => {
        if (!isMounted) return;
        handledInitialVendorIdRef.current = cleanId;
        if (v) {
          setEditingVendor(JSON.parse(JSON.stringify(v)));
          setIsNew(false);
          setIsReadOnly(false);
          scrollMainToTop();
        } else {
          onClearInitialVendorId?.();
        }
      }).catch(err => {
        console.warn('Could not auto-open vendor form:', err);
        if (isMounted) {
          onClearInitialVendorId?.();
        }
      }).finally(() => {
        if (isMounted) {
          setIsLoadingInitialVendor(false);
        }
      });
    }
    return () => {
      isMounted = false;
    };
  }, [initialVendorId, initialVendor, vendors, displayVendors]);

  const handleCloseForm = () => {
    setEditingVendor(null);
    onClearInitialVendorId?.();
  };

  // Columns Manager State
  const {
    isColModalOpen,
    setIsColModalOpen,
    managedCols,
    handleSaveColumns,
    defaultSuppliersColumns
  } = useVendorColumns();

  // Single delete state
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState<string | null>(null);

  const formRef = useRef<{ save: (onSuccess?: (savedVendorId: string) => void) => void; fillDummy: () => void; saveAndOrder?: (onSuccess?: (savedVendorId: string) => void) => void }>(null);

  const scrollMainToTop = () => {
    setTimeout(() => {
      const mainElement = document.querySelector('main');
      if (mainElement) {
        mainElement.scrollTop = 0;
      }
    }, 0);
  };

  const startNew = () => {
    const defaultVendor: Vendor = {
      id: '',
      id_code: '',
      company_name: '',
      trade_name: '',
      company_code: '',
      bank_account: '',
      status: 'Active',
      city: '',
      district: '',
      address: '',
      price_per_liter: 0,
      warehouse_id: '',
      manager_id: '',
      operator_id: '',
      contacts: [],
      comments: [],
      working_hours: '',
      barrels_amount: 0,
      created_at: new Date().toISOString()
    };
    setEditingVendor(defaultVendor);
    setIsNew(true);
    setIsReadOnly(false);
    scrollMainToTop();
  };

  const startEdit = (vendor: Vendor, readOnly = false) => {
    setEditingVendor(JSON.parse(JSON.stringify(vendor)));
    setIsNew(false);
    setIsReadOnly(readOnly);
    scrollMainToTop();
  };

  const handleSaveAndOrder = () => {
    const vendorIdFromEditing = editingVendor?.id;
    const navCallback = (savedVendorId?: string) => {
      const targetVendorId = savedVendorId || vendorIdFromEditing || '';
      setEditingVendor(null);
      if (targetVendorId) {
        onNavigateToOrdersWithVendor?.(targetVendorId);
      }
    };
    if (formRef.current?.saveAndOrder) {
      formRef.current.saveAndOrder(navCallback);
    } else if (formRef.current?.save) {
      formRef.current.save(navCallback);
    } else if (vendorIdFromEditing) {
      navCallback(vendorIdFromEditing);
    }
  };

  const handleSaveFromForm = async (finalVendor: Vendor, saveOptions?: SaveVendorOptions) => {
    const res = await onSave(finalVendor, saveOptions);
    return res;
  };

  const askDelete = (id: string, name: string) => {
    setDeleteConfirmId(id);
    setDeleteConfirmName(name);
  };

  const confirmDelete = () => {
    if (deleteConfirmId) {
      onDelete(deleteConfirmId, deleteConfirmName || '');
      if (editingVendor && editingVendor.id === deleteConfirmId) {
        setEditingVendor(null);
        onClearInitialVendorId?.();
      }
    }
    setDeleteConfirmId(null);
    setDeleteConfirmName(null);
  };

  const handleBulkDeleteExecute = async () => {
    if (!canDelete || selectedVendors.length === 0) return;
    try {
      await batchDeleteVendors(selectedVendors, currentUser?.name || 'System', currentUser?.id);
      queryClient.invalidateQueries({ queryKey: ['vendors'] });
      queryClient.invalidateQueries({ queryKey: ['vendors_count'] });
    } catch (err) {
      console.error('Failed to batch delete vendors:', err);
    } finally {
      setSelectedVendors([]);
      setShowBulkDeleteConfirm(false);
    }
  };

  const refreshVendorsQuery = () => {
    queryClient.invalidateQueries({ queryKey: ['vendors'] });
  };

  return {
    canAdd,
    canModify,
    canDelete,
    canAddOrder,
    searchTerm,
    setSearchTerm,
    triggerImmediateSearch,
    clearSearch,
    isVendorsSearching,
    isVendorsTableFetching,
    selectedCity,
    setSelectedCity,
    selectedDistrict,
    setSelectedDistrict,
    selectedSalesManager,
    setSelectedSalesManager,
    selectedOperationManager,
    setSelectedOperationManager,
    selectedDirection,
    setSelectedDirection,
    selectedBankAccountFilter,
    setSelectedBankAccountFilter,
    page,
    setPage,
    displayVendors,
    totalVendorsCount,
    isVendorsLoading,
    isLoadingInitialVendor,
    editingVendor,
    setEditingVendor,
    isFormSaving,
    setIsFormSaving,
    isNew,
    isImporting,
    setIsImporting,
    isReadOnly,
    selectedVendors,
    setSelectedVendors,
    showBulkDeleteConfirm,
    setShowBulkDeleteConfirm,
    isColModalOpen,
    setIsColModalOpen,
    managedCols,
    handleSaveColumns,
    defaultSuppliersColumns,
    deleteConfirmId,
    setDeleteConfirmId,
    deleteConfirmName,
    setDeleteConfirmName,
    showGeolocationModal,
    setShowGeolocationModal,
    formRef,
    startNew,
    startEdit,
    handleCloseForm,
    handleSaveAndOrder,
    handleSaveFromForm,
    askDelete,
    confirmDelete,
    handleBulkDeleteExecute,
    refreshVendorsQuery
  };
}
