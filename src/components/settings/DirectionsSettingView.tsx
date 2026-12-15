import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { City, Direction, User, Vendor } from '../../types';
import { Plus, Route, MapPin, ChevronDown, Check } from 'lucide-react';
import { FormInput } from '../FormInput';
import PageHeader from '../PageHeader';
import ConfirmDeleteModal from '../ConfirmDeleteModal';
import FormModal from '../FormModal';
import { t } from '../../utils/lang';
import { checkDirectionDeletion } from '../../utils/deletionValidation';
import { resolveCityName, resolveCityId } from '../../services/lookupService';

interface Props {
  currentUser?: User;
  directions: Direction[];
  cities?: City[];
  vendors?: Vendor[];
  trucks?: any[];
  orders?: any[];
  onSaveDirection: (d: Direction) => void;
  onDeleteDirection: (id: string, name: string) => void;
  setDeleteAlertMessage?: (msg: string | null) => void;
  onBack: () => void;
}

const UNASSIGNED_CITY_FILTER = '__unassigned__';

export default function DirectionsSettingView({
  directions,
  cities = [],
  vendors = [],
  trucks = [],
  orders = [],
  onSaveDirection,
  onDeleteDirection,
  setDeleteAlertMessage,
  onBack,
  currentUser
}: Props) {
  const canAddDirection = currentUser?.role === 'admin' || currentUser?.permissions?.['directions']?.includes('add');
  const canDeleteDirection = currentUser?.role === 'admin' || currentUser?.permissions?.['directions']?.includes('delete');

  const [selectedCityFilter, setSelectedCityFilter] = useState<string>('');
  const [selectedDirection, setSelectedDirection] = useState<Direction | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [directionNameInput, setDirectionNameInput] = useState('');
  const [directionNameError, setDirectionNameError] = useState('');
  const [directionCityIdInput, setDirectionCityIdInput] = useState('');
  const [directionCityError, setDirectionCityError] = useState('');

  // Custom downward-opening City dropdown state
  const [isCityDropdownOpen, setIsCityDropdownOpen] = useState(false);
  const [cityMenuPos, setCityMenuPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const cityTriggerRef = useRef<HTMLButtonElement>(null);
  const cityMenuRef = useRef<HTMLDivElement>(null);

  // Custom Confirmation Dialog Overlay State
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [directionToDelete, setDirectionToDelete] = useState<{ id: string; name: string } | null>(null);

  const activeCities = useMemo(
    () => cities.filter(c => !c.is_deleted).sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [cities]
  );

  const activeDirections = useMemo(
    () => directions.filter(d => !d.is_deleted),
    [directions]
  );

  const unassignedCount = useMemo(
    () => activeDirections.filter(d => !d.city_id).length,
    [activeDirections]
  );

  const countByCityId = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of activeDirections) {
      if (!d.city_id) continue;
      const cid = resolveCityId(d.city_id, activeCities);
      map.set(cid, (map.get(cid) || 0) + 1);
    }
    return map;
  }, [activeDirections, activeCities]);

  const filteredDirections = useMemo(() => {
    if (!selectedCityFilter) return activeDirections;
    if (selectedCityFilter === UNASSIGNED_CITY_FILTER) {
      return activeDirections.filter(d => !d.city_id);
    }
    return activeDirections.filter(d => d.city_id && resolveCityId(d.city_id, activeCities) === selectedCityFilter);
  }, [activeDirections, activeCities, selectedCityFilter]);

  const updateCityMenuPosition = useCallback(() => {
    const trigger = cityTriggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const availableBelow = window.innerHeight - rect.bottom - 16;
    setCityMenuPos({
      top: rect.bottom + 6,
      left: rect.left,
      width: rect.width,
      maxHeight: Math.min(240, Math.max(120, availableBelow))
    });
  }, []);

  useEffect(() => {
    if (!isCityDropdownOpen) return;
    updateCityMenuPosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        cityTriggerRef.current &&
        !cityTriggerRef.current.contains(target) &&
        cityMenuRef.current &&
        !cityMenuRef.current.contains(target)
      ) {
        setIsCityDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCityDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', updateCityMenuPosition);
    window.addEventListener('scroll', updateCityMenuPosition, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', updateCityMenuPosition);
      window.removeEventListener('scroll', updateCityMenuPosition, true);
    };
  }, [isCityDropdownOpen, updateCityMenuPosition]);

  useEffect(() => {
    if (!isModalOpen) {
      setIsCityDropdownOpen(false);
    }
  }, [isModalOpen]);

  const handleOpenDirection = (dir: Direction | null) => {
    setSelectedDirection(dir);
    setDirectionNameInput(dir ? dir.name : '');
    setDirectionNameError('');
    const initialCityId = dir
      ? (dir.city_id ? resolveCityId(dir.city_id, activeCities) : '')
      : (selectedCityFilter && selectedCityFilter !== UNASSIGNED_CITY_FILTER ? selectedCityFilter : '');
    setDirectionCityIdInput(initialCityId);
    setDirectionCityError('');
    setIsCityDropdownOpen(false);
    setShowConfirmDelete(false);
    setIsModalOpen(true);
  };

  const handleSave = () => {
    const trimmedName = directionNameInput.trim();
    const trimmedCityId = directionCityIdInput.trim();

    let hasError = false;
    if (!trimmedCityId) {
      setDirectionCityError('ქალაქი სავალდებულოა.');
      hasError = true;
    } else {
      setDirectionCityError('');
    }
    if (!trimmedName) {
      setDirectionNameError('მიმართულება სავალდებულოა.');
      hasError = true;
    } else {
      setDirectionNameError('');
    }
    if (hasError) return;

    const prevCityId = selectedDirection?.city_id ? resolveCityId(selectedDirection.city_id, activeCities) : '';
    if (
      selectedDirection &&
      trimmedName === (selectedDirection.name || '').trim() &&
      trimmedCityId === prevCityId
    ) {
      setIsModalOpen(false);
      setSelectedDirection(null);
      return;
    }

    onSaveDirection({
      ...(selectedDirection || {}),
      id: selectedDirection ? selectedDirection.id : '',
      name: trimmedName,
      city_id: trimmedCityId
    });
    setIsModalOpen(false);
    setSelectedDirection(null);
  };

  const triggerDeleteDirection = () => {
    if (selectedDirection) {
      const errorMsg = checkDirectionDeletion(selectedDirection.id, selectedDirection.name, trucks, orders, vendors);
      if (errorMsg) {
        if (setDeleteAlertMessage) setDeleteAlertMessage(errorMsg);
        return;
      }
      setDirectionToDelete({ id: selectedDirection.id, name: selectedDirection.name });
      setShowConfirmDelete(true);
    }
  };

  const handleConfirmDeleteDirection = () => {
    if (directionToDelete) {
      onDeleteDirection(directionToDelete.id, directionToDelete.name);
      setIsModalOpen(false);
      setSelectedDirection(null);
      setDirectionToDelete(null);
      setShowConfirmDelete(false);
    }
  };

  const selectedCityName = directionCityIdInput
    ? resolveCityName(directionCityIdInput, activeCities)
    : '';

  return (
    <div className="space-y-6 animate-in fade-in duration-200 text-left">
      {/* 1. STANDARDIZED PAGE HEADER */}
      <PageHeader title={t("Directions")} />

      {/* City Filter Bar */}
      <div className="flex flex-wrap items-center gap-4 w-full select-none font-sans">
        <div className="relative w-full sm:w-auto min-w-[200px]">
          <span className="absolute -top-1.5 left-3 px-1 text-[9px] font-bold text-gray-400 bg-[#f8fafc] select-none z-10 text-left font-sans uppercase tracking-wider">
            {t("City")}
          </span>
          <select
            value={selectedCityFilter}
            onChange={(e) => setSelectedCityFilter(e.target.value)}
            className="block w-full py-2.5 pl-3 pr-8 bg-slate-100/60 hover:bg-slate-100 border border-gray-200 rounded-xl text-xs font-semibold focus:outline-none cursor-pointer text-gray-900 appearance-none font-sans"
          >
            <option value="">{t("All Cities")} ({activeDirections.length})</option>
            {activeCities.map(c => (
              <option key={c.id} value={c.id}>
                {c.name} ({countByCityId.get(c.id) || 0})
              </option>
            ))}
            {unassignedCount > 0 && (
              <option value={UNASSIGNED_CITY_FILTER}>
                ქალაქის გარეშე ({unassignedCount})
              </option>
            )}
          </select>
          <div className="absolute inset-y-0 right-3 flex items-center pointer-events-none text-gray-400 text-[9px]">
            ▼
          </div>
        </div>
      </div>

      {/* Grid of Directions including the "+ Add New Window" */}
      <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 w-full">
        {filteredDirections.map((dir) => {
          const cityLabel = dir.city_id ? resolveCityName(dir.city_id, activeCities) : '';
          return (
            <button
              key={dir.id}
              onClick={() => handleOpenDirection(dir)}
              type="button"
              className="group bg-white p-5 rounded-2xl border border-gray-100 hover:border-emerald-600 hover:shadow-md transition-all duration-200 text-left cursor-pointer flex flex-col justify-between min-h-[140px]"
            >
              <div className="space-y-2">
                <div className="w-9 h-9 rounded-xl bg-slate-50 text-emerald-800 flex items-center justify-center group-hover:bg-emerald-50 transition-colors">
                  <Route size={18} />
                </div>
                <div>
                  <h4 className="font-extrabold text-sm text-gray-800 font-sans tracking-tight leading-snug truncate">
                    {dir.name}
                  </h4>
                </div>
              </div>
              <div className="pt-2 flex items-center gap-1.5 text-[11px] font-sans">
                <MapPin size={12} className={cityLabel ? 'text-emerald-700 shrink-0' : 'text-amber-500 shrink-0'} />
                <span className={cityLabel ? 'text-gray-500 font-semibold truncate' : 'text-amber-600 font-semibold truncate'}>
                  {cityLabel || 'ქალაქი არ არის მითითებული'}
                </span>
              </div>
            </button>
          );
        })}

        {/* Plus-Signed Add New Direction Window Card */}
        {canAddDirection && (
          <button
            onClick={() => handleOpenDirection(null)}
            type="button"
            className="bg-amber-50/10 border-2 border-dashed border-amber-500/20 hover:border-emerald-600/50 hover:bg-emerald-50/5 p-5 rounded-2xl lg:min-h-[140px] flex flex-col items-center justify-center text-center cursor-pointer group transition-all duration-200"
          >
            <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-gray-400 group-hover:bg-emerald-800 group-hover:text-white transition-all">
              <Plus size={20} />
            </div>
            <span className="text-xs font-black text-gray-500 group-hover:text-emerald-850 transition-colors mt-2">
              {t("Add New Direction")}
            </span>
          </button>
        )}
      </div>

      {/* Main detailed editor Modal */}
      <FormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={selectedDirection ? t('Direction Details') : t('Create New Direction')}
        maxWidthClass="max-w-lg"
        onDelete={selectedDirection && canDeleteDirection ? triggerDeleteDirection : undefined}
        deleteLabel={t("Delete")}
        onCancel={() => setIsModalOpen(false)}
        onSave={handleSave}
        saveLabel={t("Save Changes")}
      >
        <div className="space-y-5">
          {/* Bound City custom downward-opening dropdown */}
          <div className="relative">
            <span
              className={`absolute -top-1.5 left-3 px-1 text-[10px] font-bold select-none z-10 text-left transition-all font-sans bg-white ${
                directionCityError ? 'text-red-500' : 'text-gray-400'
              }`}
            >
              {`${t("City")} *`}
            </span>
            <button
              ref={cityTriggerRef}
              type="button"
              onClick={() => {
                if (!isCityDropdownOpen) {
                  updateCityMenuPosition();
                }
                setIsCityDropdownOpen(prev => !prev);
              }}
              aria-haspopup="listbox"
              aria-expanded={isCityDropdownOpen}
              className={`flex items-center justify-between w-full px-3.5 py-4 md:py-3 text-xs border rounded-xl focus:outline-none transition-all cursor-pointer text-left font-sans ${
                directionCityError
                  ? 'border-red-500 bg-red-50/10 focus:ring-1 focus:ring-red-500 text-red-900'
                  : isCityDropdownOpen
                    ? 'border-emerald-600 ring-1 ring-emerald-600 bg-white text-gray-900'
                    : 'border-transparent bg-gray-50 hover:bg-gray-100/80 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 text-gray-900'
              }`}
            >
              <span className={`truncate ${selectedCityName ? 'text-gray-900 font-medium' : 'text-gray-400'}`}>
                {selectedCityName || t("Select a City")}
              </span>
              <ChevronDown
                size={15}
                className={`text-gray-400 shrink-0 ml-2 transition-transform duration-150 ${
                  isCityDropdownOpen ? 'rotate-180 text-emerald-700' : ''
                }`}
              />
            </button>
            {directionCityError && (
              <p className="text-[10px] text-red-500 font-bold mt-1 text-left select-none animate-in fade-in duration-100">
                {directionCityError}
              </p>
            )}
          </div>

          {/* Direction Name Form field */}
          <FormInput
            label={`${t("Direction")} *`}
            type="text"
            value={directionNameInput}
            onChange={(e) => {
              setDirectionNameInput(e.target.value);
              if (directionNameError) setDirectionNameError('');
            }}
            placeholder={t("e.g. East Route")}
            error={directionNameError}
          />
        </div>
      </FormModal>

      {/* Portaled downward-opening City dropdown menu (never clipped by modal) */}
      {isModalOpen &&
        isCityDropdownOpen &&
        cityMenuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={cityMenuRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: `${cityMenuPos.top}px`,
              left: `${cityMenuPos.left}px`,
              width: `${cityMenuPos.width}px`,
              maxHeight: `${cityMenuPos.maxHeight}px`
            }}
            className="z-[130] overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-xl py-1.5 divide-y divide-gray-50 animate-in fade-in slide-in-from-top-1 duration-100 font-sans text-left"
          >
            {activeCities.length === 0 ? (
              <div className="px-3.5 py-2.5 text-xs text-gray-400 text-center">
                ქალაქები არ მოიძებნა
              </div>
            ) : (
              activeCities.map(city => {
                const isSelected = city.id === directionCityIdInput;
                return (
                  <button
                    key={city.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setDirectionCityIdInput(city.id);
                      if (directionCityError) setDirectionCityError('');
                      setIsCityDropdownOpen(false);
                    }}
                    className={`w-full px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer text-left ${
                      isSelected
                        ? 'bg-emerald-50 text-emerald-900 font-bold'
                        : 'text-gray-700 hover:bg-slate-50 font-medium'
                    }`}
                  >
                    <span className="truncate">{city.name}</span>
                    {isSelected && <Check size={14} className="text-emerald-700 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}

      {/* Standardized Confirmation Overlay for Deleting Directions */}
      <ConfirmDeleteModal
        isOpen={showConfirmDelete}
        onClose={() => setShowConfirmDelete(false)}
        onConfirm={handleConfirmDeleteDirection}
        title={t("Delete Direction?")}
        message={
          <span>
            {t("Are you sure you want to delete direction")} <strong>"{directionToDelete?.name}"</strong>? {t("It will hide it from the UI immediately. This action is soft-deleted in the database.")}
          </span>
        }
      />

    </div>
  );
}
