import React from 'react';
import { t } from '../../utils/lang';
import { 
  Order, Vendor, Warehouse, User, Truck, Direction, Communication, City, District 
} from '../../types';
import { SaveOrderOptions } from '../../services/orderService';

// Modular child components
import OrderForm from '../orders/OrderForm';
import SMSLogsModal from '../orders/SMSLogsModal';
import AssignDriverModal from '../orders/AssignDriverModal';
import OrdersList from '../orders/OrdersList';
import PageHeader from '../PageHeader';
import ConfirmDeleteModal from '../ConfirmDeleteModal';
import ColumnsManagerModal from '../ColumnsManagerModal';
import { useOrdersViewState } from '../orders/useOrdersViewState';
import { OrdersViewFilters } from '../orders/OrdersViewFilters';
import { OrdersViewHeaderActions } from '../orders/OrdersViewHeaderActions';
import { OrderBulkDeleteModal } from '../orders/OrderBulkDeleteModal';

interface Props {
  orders: Order[];
  suppliers: Vendor[];
  warehouses: Warehouse[];
  employees: User[];
  trucks: Truck[];
  directions: Direction[];
  cities?: City[];
  districts?: District[];
  currentEmployee: User;
  onSave: (order: Order, options?: SaveOrderOptions) => Promise<any> | void;
  onDelete: (id: string, docNum: string) => void;
  onSaveCommunication?: (comm: Communication, options?: any) => Promise<any> | void;
  onDeleteCommunication?: (id: string, metadataHint?: { vendor_id?: string | null; type?: string | null }) => Promise<void> | void;
  initialOrderVendorId?: string;
  onClearInitialOrderVendorId?: () => void;
  initialVendorId?: string;
  onClearInitialVendorId?: () => void;
  initialOrderId?: string;
  onClearInitialOrderId?: () => void;
  onNavigateToNewOrderWithVendor?: (vendorId: string) => void;
  onNavigateToCommunicationsWithVendor?: (vendorId: string) => void;
}

export default function OrdersView({
  orders, suppliers, warehouses, employees, trucks, directions, cities = [], districts = [],
  currentEmployee, onSave, onDelete, onSaveCommunication, onDeleteCommunication,
  initialOrderVendorId, onClearInitialOrderVendorId,
  initialVendorId, onClearInitialVendorId,
  initialOrderId, onClearInitialOrderId,
  onNavigateToCommunicationsWithVendor
}: Props) {
  const effectiveInitialVendorId = initialOrderVendorId || initialVendorId;
  const effectiveClearInitialVendorId = onClearInitialOrderVendorId || onClearInitialVendorId;

  const {
    canAdd,
    canDelete,
    canAddComm,
    searchTerm,
    setSearchTerm,
    triggerImmediateSearch,
    clearSearch,
    isOrdersSearching,
    isOrdersTableFetching,
    selectedStatus,
    setSelectedStatus,
    selectedCity,
    setSelectedCity,
    selectedDistrict,
    setSelectedDistrict,
    selectedDirection,
    setSelectedDirection,
    selectedVehicle,
    setSelectedVehicle,
    selectedManager,
    setSelectedManager,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    isLogisticsManager,
    page,
    setPage,
    displayOrders,
    totalOrdersCount,
    isOrdersLoading,
    editingOrder,
    setEditingOrder,
    isReadOnly,
    isFormSaving,
    setIsFormSaving,
    showSMSLogs,
    setShowSMSLogs,
    smsLogs,
    loadSMSLogs,
    showAssignDriverModal,
    setShowAssignDriverModal,
    selectedOrders,
    setSelectedOrders,
    showBulkDeleteConfirm,
    setShowBulkDeleteConfirm,
    isColModalOpen,
    setIsColModalOpen,
    managedCols,
    handleSaveColumns,
    defaultOrdersColumns,
    deleteConfirmId,
    setDeleteConfirmId,
    deleteConfirmDocNum,
    setDeleteConfirmDocNum,
    deleteConfirmVendorName,
    setDeleteConfirmVendorName,
    formRef,
    startNew,
    startEdit,
    handleBulkDeleteExecute,
    handleSaveFromForm,
    handleSaveAndReminder,
    askDelete,
    confirmDelete,
    handleAssignDriverSave,
    handleUnassignDriverSave
  } = useOrdersViewState({
    orders,
    suppliers,
    warehouses,
    trucks,
    currentEmployee,
    onSave,
    onDelete,
    initialOrderVendorId: effectiveInitialVendorId,
    onClearInitialOrderVendorId: effectiveClearInitialVendorId,
    initialOrderId,
    onClearInitialOrderId,
    onNavigateToCommunicationsWithVendor
  });

  return (
    <div className="space-y-6">
      {/* 1. STANDARDIZED PAGE HEADER */}
      <PageHeader 
        title={editingOrder ? (editingOrder.id ? `${t("Order")}: ${editingOrder.doc_number}` : t("New Order")) : t("Orders")}
        onBack={editingOrder ? () => setEditingOrder(null) : undefined}
        backButtonId="order-form-back-arrow"
        actions={
          <OrdersViewHeaderActions
            editingOrder={editingOrder}
            canDelete={canDelete}
            canAdd={canAdd}
            canAddComm={canAddComm}
            isFormSaving={isFormSaving}
            selectedOrders={selectedOrders}
            smsLogsCount={smsLogs.length}
            handleSaveAndReminder={handleSaveAndReminder}
            formRef={formRef}
            askDelete={askDelete}
            loadSMSLogs={loadSMSLogs}
            setShowSMSLogs={setShowSMSLogs}
            setShowBulkDeleteConfirm={setShowBulkDeleteConfirm}
            setShowAssignDriverModal={setShowAssignDriverModal}
            setIsColModalOpen={setIsColModalOpen}
            startNew={startNew}
          />
        }
      />

      {/* 2. FORM OR LIST VIEW */}
      {editingOrder ? (
        <OrderForm
          editingOrder={editingOrder}
          setEditingOrder={setEditingOrder}
          suppliers={suppliers}
          warehouses={warehouses}
          employees={employees}
          trucks={trucks}
          currentEmployee={currentEmployee}
          isReadOnly={isReadOnly}
          onSave={handleSaveFromForm}
          onCancel={() => setEditingOrder(null)}
          formRef={formRef}
          onDeleteCommunication={onDeleteCommunication}
          onSaveCommunication={onSaveCommunication}
          onSavingStateChange={setIsFormSaving}
        />
      ) : (
        <div className="space-y-6 text-left">
          <OrdersViewFilters
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            triggerImmediateSearch={triggerImmediateSearch}
            clearSearch={clearSearch}
            isSearching={isOrdersSearching}
            isLogisticsManager={isLogisticsManager}
            startDate={startDate}
            setStartDate={setStartDate}
            endDate={endDate}
            setEndDate={setEndDate}
            selectedStatus={selectedStatus}
            setSelectedStatus={setSelectedStatus}
            selectedCity={selectedCity}
            setSelectedCity={setSelectedCity}
            selectedDistrict={selectedDistrict}
            setSelectedDistrict={setSelectedDistrict}
            selectedDirection={selectedDirection}
            setSelectedDirection={setSelectedDirection}
            selectedVehicle={selectedVehicle}
            setSelectedVehicle={setSelectedVehicle}
            selectedManager={selectedManager}
            setSelectedManager={setSelectedManager}
            suppliers={suppliers}
            directions={directions}
            trucks={trucks}
            employees={employees}
            cities={cities}
            districts={districts}
            setPage={setPage}
          />

          <OrdersList 
            currentEmployee={currentEmployee}
            filteredOrders={displayOrders} 
            suppliers={suppliers} 
            warehouses={warehouses}
            employees={employees}
            directions={directions}
            trucks={trucks}
            cities={cities}
            districts={districts}
            startEdit={startEdit} 
            askDelete={askDelete}
            selectedOrders={selectedOrders}
            setSelectedOrders={setSelectedOrders} 
            managedCols={managedCols}
            serverTotalCount={totalOrdersCount}
            page={page}
            onPageChange={setPage}
            isLoading={isOrdersLoading}
            isSearching={isOrdersTableFetching}
          />
        </div>
      )}

      <ColumnsManagerModal
        isOpen={isColModalOpen}
        onClose={() => setIsColModalOpen(false)}
        columns={managedCols}
        onSave={handleSaveColumns}
        storageKey="orders_columns_managed"
        defaultColumns={defaultOrdersColumns}
      />

      {/* SMS DISPATCH LOG LOGGER POPUP */}
      <SMSLogsModal
        isOpen={showSMSLogs}
        onClose={() => setShowSMSLogs(false)}
        smsLogs={smsLogs}
      />

      <AssignDriverModal
        isOpen={showAssignDriverModal}
        onClose={() => setShowAssignDriverModal(false)}
        onSave={handleAssignDriverSave}
        onUnassign={handleUnassignDriverSave}
        orders={selectedOrders.map(id => (displayOrders || []).find(o => o.id === id) || orders.find(o => o.id === id)!).filter(Boolean)}
        employees={employees}
        trucks={trucks}
        suppliers={suppliers}
        warehouses={warehouses}
      />

      {/* SINGLE ORDER DELETE MODAL (NEW DESIGN) */}
      <OrderBulkDeleteModal
        isOpen={!!deleteConfirmId}
        onClose={() => {
          setDeleteConfirmId(null);
          setDeleteConfirmDocNum(null);
          setDeleteConfirmVendorName(null);
        }}
        onConfirm={confirmDelete}
        vendorName={deleteConfirmVendorName || deleteConfirmDocNum || ''}
      />

      {/* BULK DELETE CONFIRMATION MODAL */}
      <OrderBulkDeleteModal
        isOpen={showBulkDeleteConfirm}
        selectedCount={selectedOrders.length}
        onClose={() => setShowBulkDeleteConfirm(false)}
        onConfirm={handleBulkDeleteExecute}
      />
    </div>
  );
}
