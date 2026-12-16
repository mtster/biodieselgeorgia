import React, { useState, useRef } from 'react';
import { t } from '../../utils/lang';
import { User, Warehouse } from '../../types';
import { Plus, Loader2 } from 'lucide-react';
import PageHeader from '../PageHeader';
import ConfirmDeleteModal from '../ConfirmDeleteModal';
import DeleteButton from '../DeleteButton';
import CentralSearchBar from '../CentralSearchBar';
import { StandardTable, ColumnConfig } from '../StandardTable';
import { usePaginatedUsers } from '../../hooks/usePaginatedModuleQuery';
import { useDebouncedSearch } from '../../hooks/useDebounce';

import UserForm from '../users/UserForm';

import { checkUserDeletion } from '../../utils/deletionValidation';

interface Props {
  users: User[];
  currentUser: User;
  warehouses: Warehouse[];
  suppliers?: any[];
  orders?: any[];
  communications?: any[];
  onSave: (user: User) => Promise<User | void> | void;
  onDelete: (id: string, name: string) => void;
  setDeleteAlertMessage?: (msg: string | null) => void;
}

export default function UsersView({ users, currentUser, warehouses, suppliers = [], orders = [], communications = [], onSave, onDelete, setDeleteAlertMessage }: Props) {

  const canAdd = currentUser?.role === 'admin' || currentUser?.permissions?.['users']?.includes('add');
  const canModify = currentUser?.role === 'admin' || currentUser?.permissions?.['users']?.includes('modify');
  const canDelete = currentUser?.role === 'admin' || currentUser?.permissions?.['users']?.includes('delete');

  const [page, setPage] = useState(1);
  const [selectedRole, setSelectedRole] = useState('');
  const {
    searchTerm,
    setSearchTerm,
    debouncedSearchTerm,
    triggerImmediateSearch,
    clearSearch
  } = useDebouncedSearch('', 350, () => setPage(1));

  const {
    data: paginatedData,
    isLoading: isUsersLoading,
    isFetching: isUsersFetching
  } = usePaginatedUsers(
    page,
    { searchTerm: debouncedSearchTerm, role: selectedRole },
    currentUser
  );

  const isUsersSearching = isUsersFetching && Boolean(debouncedSearchTerm.trim());
  const isUsersTableFetching = isUsersFetching && !isUsersLoading;
  const displayUsers = paginatedData?.users || [];
  const totalUsersCount = paginatedData?.totalCount || 0;

  // States
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Action triggers for child forms
  const formRef = useRef<{ save: () => void; fillDummy: () => void }>(null);

  // Delete confirmation modal states
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState<string | null>(null);

  const roleFilterOptions = [
    { value: 'admin', label: t('Admin') },
    { value: 'purchasing_head', label: t('Purchasing Group Leader') },
    { value: 'purchasing_manager', label: t('Purchasing Manager') },
    { value: 'operator', label: t('Operator') },
    { value: 'logistics_manager', label: t('Logistics Manager') },
    { value: 'driver', label: t('Logistics/Driver') },
    { value: 'driver_assistant', label: t('Driver Assistant') }
  ];

  const scrollMainToTop = () => {
    setTimeout(() => {
      const mainElement = document.querySelector('main');
      if (mainElement) {
        mainElement.scrollTop = 0;
      }
    }, 0);
  };

  const startNew = () => {
    const defaultUser: User = {
      id: '',
      name: '',
      personal_id: '',
      email: '',
      password: '',
      phone: '',
      role: '' as any, // Default to empty
      permissions: {},
      created_at: new Date().toISOString()
    };
    setEditingUser(defaultUser);
    setIsNew(true);
    scrollMainToTop();
  };

  const startEdit = (usr: User) => {
    setEditingUser(usr);
    setIsNew(false);
    scrollMainToTop();
  };

  const handleSaveFromForm = async (payload: User) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const saved = await onSave(payload);
      if (saved !== undefined) {
        setEditingUser(null);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const askDelete = (id: string, name: string) => {
    const targetUser = displayUsers.find(u => u.id === id) || users.find(u => u.id === id) || (editingUser?.id === id ? editingUser : undefined);
    const errorMsg = checkUserDeletion(id, name, orders, suppliers, communications, targetUser?.role, currentUser?.role);
    if (errorMsg) {
      if (setDeleteAlertMessage) setDeleteAlertMessage(errorMsg);
      return;
    }
    setDeleteConfirmId(id);
    setDeleteConfirmName(name);
  };

  const confirmDelete = () => {
    if (deleteConfirmId) {
      onDelete(deleteConfirmId, deleteConfirmName || '');
    }
    setDeleteConfirmId(null);
    setDeleteConfirmName(null);
  };

  const showSave = isNew ? canAdd : canModify;
  const showDelete = !isNew && canDelete && editingUser && editingUser.id !== currentUser.id;

  const headerActions = editingUser ? (
    <>
      {showDelete && (
        <DeleteButton
          onClick={() => {
            askDelete(editingUser.id, editingUser.name);
            setEditingUser(null);
          }}
          label="Delete"
        />
      )}
      {showSave && (
        <button 
          type="button"
          disabled={isSaving}
          onClick={() => {
            formRef.current?.fillDummy();
          }}
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed font-bold rounded-xl text-xs text-slate-700 transition cursor-pointer select-none"
        >
          {t("Fill Dummy")}
        </button>
      )}
      {showSave && (
        <button 
          type="button"
          disabled={isSaving}
          onClick={() => {
            formRef.current?.save();
          }}
          className="px-5 py-2 bg-emerald-800 hover:bg-emerald-900 active:bg-emerald-950 disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold rounded-xl text-xs shadow-xs transition cursor-pointer select-none flex items-center gap-1.5"
        >
          {isSaving && <Loader2 size={13} className="animate-spin shrink-0" />}
          <span>{t("Save")}</span>
        </button>
      )}
    </>
  ) : (
    canAdd ? (
      <button
        onClick={startNew}
        className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-800 text-white rounded-xl text-xs font-bold hover:bg-emerald-900 active:bg-emerald-950 transition-all duration-150 cursor-pointer shadow-sm select-none"
      >
        <Plus size={15} />
        {t("Add New User")}
      </button>
    ) : undefined
  );

  const userColumns: ColumnConfig<User>[] = [
    {
      header: t("სახელი"),
      key: 'name',
      className: 'max-w-[200px] truncate',
      render: (u) => (
        <div className="font-bold text-gray-900 truncate" title={u.name}>{u.name}</div>
      )
    },
    {
      header: t("Role"),
      key: 'role',
      className: 'min-w-[260px]',
      render: (usr) => (
        <span className={`text-[10px] font-bold tracking-wide uppercase font-sans px-2.5 py-1 inline-block rounded ${
          usr.role === 'admin' ? 'bg-red-50 text-red-700' :
          (usr.role === 'manager' || usr.role === 'purchasing_head') ? 'bg-indigo-50 text-indigo-700' :
          (usr.role === 'driver' || usr.role === 'driver_assistant') ? 'bg-emerald-50 text-emerald-700' :
          'bg-amber-50 text-amber-700'
        }`} title={usr.role}>
          {usr.role === 'admin' ? t('Admin') :
           (usr.role === 'manager' || usr.role === 'purchasing_head') ? t('Purchasing Group Leader') :
           usr.role === 'logistics_manager' ? t('Logistics Manager') :
           usr.role === 'purchasing_manager' ? t('Purchasing Manager') :
           usr.role === 'driver' ? t('Logistics/Driver') :
           usr.role === 'driver_assistant' ? t('Driver Assistant') :
           usr.role === 'operator' ? t('Operator') : t('Unknown')}
        </span>
      )
    },
    {
      header: t("Personal ID"),
      key: 'personal_id',
      className: 'max-w-[120px] truncate',
      render: (u) => <span className="font-mono text-gray-500 text-xs truncate block" title={u.personal_id}>{u.personal_id}</span>
    },
    {
      header: t("Email"),
      key: 'email',
      className: 'max-w-[200px] truncate',
      render: (u) => <span className="font-mono text-gray-500 text-xs truncate block" title={u.email}>{u.email || '-'}</span>
    },
    {
      header: t("Phone"),
      key: 'phone',
      className: 'max-w-[120px] truncate',
      render: (u) => <span className="font-mono font-bold text-emerald-900 text-xs truncate block" title={u.phone}>{u.phone}</span>
    }
  ];

  return (
    <div className="space-y-6">
      
      {/* 1. STANDARDIZED PAGE HEADER */}
      <PageHeader 
        title={t("Users")}
        onBack={editingUser ? () => { if (!isSaving) setEditingUser(null); } : undefined}
        backButtonId="user-form-back-arrow"
        actions={headerActions}
      />

      {/* 2. FORM OR GRID VIEW */}
      {editingUser ? (
        <UserForm
          editingUser={editingUser}
          setEditingUser={setEditingUser}
          isNew={isNew}
          currentUser={currentUser}
          warehouses={warehouses}
          suppliers={suppliers}
          onSave={handleSaveFromForm}
          onCancel={() => setEditingUser(null)}
          formRef={formRef}
        />
      ) : (
        <div className="space-y-6">
          {/* Role Dropdown Filter + Search Bar */}
          <CentralSearchBar
            idPrefix="users-search"
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            onSearchSubmit={triggerImmediateSearch}
            onClear={clearSearch}
            isSearching={isUsersSearching}
            searchPlaceholder="ძებნა სახელით, პირადი ნომრით ან ტელეფონით..."
            filters={[
              {
                label: 'თანამდებობა',
                value: selectedRole,
                onChange: (val) => {
                  setSelectedRole(val);
                  setPage(1);
                },
                placeholder: 'ყველა თანამდებობა',
                minWidth: '210px',
                options: roleFilterOptions
              }
            ]}
          />

          {/* List display */}
          <StandardTable
            data={displayUsers}
            columns={userColumns}
            onRowClick={startEdit}
            serverTotalCount={totalUsersCount}
            page={page}
            onPageChange={setPage}
            isLoading={isUsersLoading}
            isSearching={isUsersTableFetching}
          />
        </div>
      )}

      {/* SYSTEM CUSTOM DELETE CONFIRMATION MODAL */}
      <ConfirmDeleteModal
        isOpen={!!deleteConfirmId}
        onClose={() => {
          setDeleteConfirmId(null);
          setDeleteConfirmName(null);
        }}
        onConfirm={confirmDelete}
        title={t("Remove User?")}
        message={
          <span>
            {t("Are you sure you want to completely delete user account profile for")} <strong>"{deleteConfirmName}"</strong>?
          </span>
        }
      />

    </div>
  );
}
