import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { City, District, Direction } from '../../types';
import { Plus, Trash2, MapPin, Loader2, ArrowLeftRight, AlertTriangle } from 'lucide-react';
import { FormInput } from '../FormInput';
import PageHeader from '../PageHeader';
import ConfirmDeleteModal from '../ConfirmDeleteModal';
import FormModal from '../FormModal';
import { t } from '../../utils/lang';

import { User } from '../../types';

import { checkCityDeletion, checkDistrictDeletion } from '../../utils/deletionValidation';
import {
  isUnprefixedDefaultCity,
  cleanCityCodePrefix,
  normalizeCityCodePrefix,
  resolveEffectiveCityCodePrefix,
  findCityVendorsWithPrefix,
  hasActiveVendorsWithPrefix,
  replaceCityVendorCodePrefix,
  PrefixedCityVendorMatch
} from '../../services/lookupService';

interface Props {
  currentUser?: User;
  cities: City[];
  districts: District[];
  directions?: Direction[];
  vendors?: any[];
  trucks?: any[];
  onSaveCity: (c: City) => Promise<City | void> | void;
  onDeleteCity: (id: string, name: string) => void;
  onSaveDistrict: (d: District) => Promise<District | void> | void;
  onDeleteDistrict: (id: string, name: string) => void;
  setDeleteAlertMessage?: (msg: string | null) => void;
  onBack: () => void;
}

export default function CitiesSettingView({
  cities,
  districts,
  directions = [],
  vendors = [],
  trucks = [],
  onSaveCity,
  onDeleteCity,
  onSaveDistrict,
  onDeleteDistrict,
  setDeleteAlertMessage,
  onBack,
  currentUser
}: Props) {
  const queryClient = useQueryClient();
  const canAddCity = currentUser?.role === 'admin' || currentUser?.permissions?.['cities']?.includes('add');
  const canDeleteCity = currentUser?.role === 'admin' || currentUser?.permissions?.['cities']?.includes('delete');

  const [selectedCity, setSelectedCity] = useState<City | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [cityNameInput, setCityNameInput] = useState('');
  const [cityNameError, setCityNameError] = useState('');
  const [cityPrefixInput, setCityPrefixInput] = useState('');
  const [isSavingCity, setIsSavingCity] = useState(false);
  
  // Inline actions inside City detailed modal (works for both existing and new cities)
  const [newDistrictName, setNewDistrictName] = useState('');
  const [pendingDistricts, setPendingDistricts] = useState<string[]>([]);
  const [isAddingDistrict, setIsAddingDistrict] = useState(false);
  
  // Custom Confirmation Dialog Overlay State
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [cityToDelete, setCityToDelete] = useState<{ id: string; name: string } | null>(null);

  // Prefix Change Confirmation Modal State
  const [prefixChangeConfirm, setPrefixChangeConfirm] = useState<{
    oldPrefix: string;
    newPrefix: string;
    matchedVendors: PrefixedCityVendorMatch[];
  } | null>(null);
  const [prefixErrorModal, setPrefixErrorModal] = useState<{
    title: string;
    message: React.ReactNode;
  } | null>(null);
  const [isRewritingPrefix, setIsRewritingPrefix] = useState(false);

  const activeCities = cities.filter(c => !c.is_deleted);
  const isTbilisiCity = isUnprefixedDefaultCity(cityNameInput) || isUnprefixedDefaultCity(selectedCity?.name);

  const handleOpenCity = (city: City | null) => {
    setSelectedCity(city);
    setCityNameInput(city ? city.name : '');
    setCityNameError('');
    setCityPrefixInput(isUnprefixedDefaultCity(city?.name) ? '' : cleanCityCodePrefix(city?.code_prefix));
    setNewDistrictName('');
    setPendingDistricts([]);
    setIsAddingDistrict(false);
    setIsSavingCity(false);
    setShowConfirmDelete(false);
    setPrefixChangeConfirm(null);
    setPrefixErrorModal(null);
    setIsRewritingPrefix(false);
    setIsModalOpen(true);
  };

  const finalizeCitySave = async (cleanPrefix: string) => {
    const savedCity = await onSaveCity({
      ...(selectedCity ? selectedCity : {}),
      id: selectedCity ? selectedCity.id : '',
      name: cityNameInput.trim(),
      code_prefix: cleanPrefix || null
    });

    // When creating a new city, also persist any districts queued in the modal
    if (!selectedCity) {
      const queued = [...pendingDistricts];
      const uncommittedInput = newDistrictName.trim();
      if (
        uncommittedInput &&
        !queued.some(d => d.toLowerCase() === uncommittedInput.toLowerCase())
      ) {
        queued.push(uncommittedInput);
      }

      const targetCityId = (savedCity && (savedCity as City).id) || '';
      if (targetCityId && queued.length > 0) {
        for (const distName of queued) {
          await onSaveDistrict({
            id: '',
            city_id: targetCityId,
            name: distName
          });
        }
      }
    }

    setIsModalOpen(false);
    setSelectedCity(null);
    setPendingDistricts([]);
    setNewDistrictName('');
  };

  const handleSave = async () => {
    if (isSavingCity || isRewritingPrefix) return;
    const trimmedName = cityNameInput.trim();
    if (!trimmedName) {
      setCityNameError('ქალაქი სავალდებულოა.');
      return;
    }
    setCityNameError('');
    const isUnprefixedTarget = isUnprefixedDefaultCity(trimmedName) || isUnprefixedDefaultCity(selectedCity?.name);
    const cleanPrefix = isUnprefixedTarget ? '' : cleanCityCodePrefix(cityPrefixInput);

    // If editing an existing city and nothing changed, close without sending any requests
    if (selectedCity) {
      const prevName = (selectedCity.name || '').trim();
      const prevExplicitPrefix = isUnprefixedTarget ? '' : cleanCityCodePrefix(selectedCity.code_prefix);
      if (trimmedName === prevName && cleanPrefix === prevExplicitPrefix) {
        setIsModalOpen(false);
        setSelectedCity(null);
        setPendingDistricts([]);
        setNewDistrictName('');
        return;
      }
    }

    setIsSavingCity(true);
    try {
      const prevExplicitPrefix = selectedCity ? cleanCityCodePrefix(selectedCity.code_prefix) : '';
      const prefixChanged = isUnprefixedTarget
        ? false
        : !selectedCity
          ? Boolean(cleanPrefix)
          : cleanPrefix !== prevExplicitPrefix;

      if (prefixChanged) {
        // 1. Prevent assigning a prefix already configured on another active city
        if (cleanPrefix) {
          const conflictingCity = activeCities.find(
            c => c.id !== selectedCity?.id && cleanCityCodePrefix(c.code_prefix) === cleanPrefix
          );
          if (conflictingCity) {
            setPrefixErrorModal({
              title: selectedCity ? 'კოდის პრეფიქსის შეცვლა' : 'კოდის პრეფიქსი',
              message: (
                <span>
                  პრეფიქსი (<strong>{cleanPrefix}</strong>) უკვე გამოიყენება ქალაქის მიერ: <strong>{conflictingCity.name}</strong>.
                </span>
              )
            });
            return;
          }
        }

        if (!selectedCity && cleanPrefix) {
          // 2. For a new city, ensure no active vendors in DB already use this prefix
          const hasVendorConflict = await hasActiveVendorsWithPrefix(cleanPrefix, {
            fallbackVendors: vendors
          });
          if (hasVendorConflict) {
            setPrefixErrorModal({
              title: 'კოდის პრეფიქსი',
              message: (
                <span>
                  პრეფიქსით (<strong>{cleanPrefix}</strong>) უკვე არსებობს ჩანაწერები ბაზაში. გთხოვთ აირჩიოთ სხვა პრეფიქსი.
                </span>
              )
            });
            return;
          }
        } else if (selectedCity) {
          let oldPrefix = prevExplicitPrefix;
          if (!oldPrefix) {
            const inferred = await resolveEffectiveCityCodePrefix(selectedCity.id, cities, vendors);
            oldPrefix = cleanCityCodePrefix(inferred);
          }

          // 3. Block removing an existing prefix if active vendors exist with that prefix
          if (oldPrefix && !cleanPrefix) {
            const matchedVendors = await findCityVendorsWithPrefix(selectedCity, oldPrefix, vendors);
            if (matchedVendors.length > 0) {
              setPrefixErrorModal({
                title: 'კოდის პრეფიქსის წაშლა',
                message: (
                  <span>
                    წინა პრეფიქსით (<strong>{oldPrefix}</strong>) არსებობს{' '}
                    <strong>{matchedVendors.length}</strong> ჩანაწერი. შესაძლებელია მხოლოდ პრეფიქსის შეცვლა.
                  </span>
                )
              });
              return;
            }
          } else if (cleanPrefix) {
            // 4. Prevent colliding with any existing active vendor codes using the target prefix
            const hasVendorConflict = await hasActiveVendorsWithPrefix(cleanPrefix, {
              excludeCity: cleanPrefix === oldPrefix ? selectedCity : null,
              fallbackVendors: vendors
            });
            if (hasVendorConflict) {
              setPrefixErrorModal({
                title: 'კოდის პრეფიქსის შეცვლა',
                message: (
                  <span>
                    პრეფიქსით (<strong>{cleanPrefix}</strong>) უკვე არსებობს ჩანაწერები ბაზაში. გთხოვთ აირჩიოთ სხვა პრეფიქსი.
                  </span>
                )
              });
              return;
            }

            // 5. If replacing an old prefix with a new valid prefix and active vendors exist, confirm bulk rewrite
            if (oldPrefix && oldPrefix !== cleanPrefix) {
              const matchedVendors = await findCityVendorsWithPrefix(selectedCity, oldPrefix, vendors);
              if (matchedVendors.length > 0) {
                setPrefixChangeConfirm({
                  oldPrefix,
                  newPrefix: cleanPrefix,
                  matchedVendors
                });
                return;
              }
            }
          }
        }
      }

      await finalizeCitySave(cleanPrefix);
    } finally {
      setIsSavingCity(false);
    }
  };

  const handleConfirmPrefixRewrite = async () => {
    if (!selectedCity || !prefixChangeConfirm || isRewritingPrefix) return;
    setIsRewritingPrefix(true);
    try {
      await replaceCityVendorCodePrefix(
        selectedCity,
        prefixChangeConfirm.oldPrefix,
        prefixChangeConfirm.newPrefix,
        prefixChangeConfirm.matchedVendors
      );
      await finalizeCitySave(prefixChangeConfirm.newPrefix);
      await queryClient.invalidateQueries({ queryKey: ['vendors'] });
      setPrefixChangeConfirm(null);
    } finally {
      setIsRewritingPrefix(false);
    }
  };

  const triggerDeleteCity = () => {
    if (selectedCity) {
      const errorMsg = checkCityDeletion(selectedCity.id, selectedCity.name, vendors, trucks, districts, directions);
      if (errorMsg) {
        if (setDeleteAlertMessage) setDeleteAlertMessage(errorMsg);
        return;
      }
      setCityToDelete({ id: selectedCity.id, name: selectedCity.name });
      setShowConfirmDelete(true);
    }
  };

  const handleConfirmDeleteCity = () => {
    if (cityToDelete) {
      onDeleteCity(cityToDelete.id, cityToDelete.name);
      setIsModalOpen(false);
      setSelectedCity(null);
      setCityToDelete(null);
      setShowConfirmDelete(false);
    }
  };

  const handleAddDistrict = async () => {
    const trimmed = newDistrictName.trim();
    if (!trimmed || isAddingDistrict) return;

    if (!selectedCity) {
      // New city mode: stage districts locally and persist together with city creation
      if (!pendingDistricts.some(d => d.toLowerCase() === trimmed.toLowerCase())) {
        setPendingDistricts(prev => [...prev, trimmed]);
      }
      setNewDistrictName('');
      return;
    }

    setIsAddingDistrict(true);
    try {
      await onSaveDistrict({
        id: '',
        city_id: selectedCity.id,
        name: trimmed
      });
      setNewDistrictName('');
    } finally {
      setIsAddingDistrict(false);
    }
  };

  const handleRemovePendingDistrict = (nameToRemove: string) => {
    setPendingDistricts(prev => prev.filter(d => d !== nameToRemove));
  };

  const existingCityDistricts = selectedCity
    ? districts.filter(d => !d.is_deleted && d.city_id === selectedCity.id)
    : [];

  return (
    <div className="space-y-6 animate-in fade-in duration-200 text-left">
      {/* 1. STANDARDIZED PAGE HEADER */}
      <PageHeader title={t("Cities")} />

      {/* Grid of Cities including the "+ Add New Window" */}
      <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 w-full">
        {activeCities.map((city) => {
          const count = districts.filter(d => !d.is_deleted && d.city_id === city.id).length;
          return (
            <button
              key={city.id}
              onClick={() => handleOpenCity(city)}
              type="button"
              className="group bg-white p-5 rounded-2xl border border-gray-100 hover:border-emerald-600 hover:shadow-md transition-all duration-200 text-left cursor-pointer flex flex-col justify-between min-h-[140px]"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 h-9 rounded-xl bg-slate-50 text-emerald-800 flex items-center justify-center group-hover:bg-emerald-50 transition-colors">
                    <MapPin size={18} />
                  </div>
                  {!isUnprefixedDefaultCity(city.name) && normalizeCityCodePrefix(city.code_prefix) && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/70 text-[11px] font-mono font-bold text-emerald-800">
                      {normalizeCityCodePrefix(city.code_prefix)}#
                    </span>
                  )}
                </div>
                <div>
                  <h4 className="font-extrabold text-sm text-gray-800 font-sans tracking-tight leading-snug truncate">
                    {city.name}
                  </h4>
                  <p className="text-[11px] font-mono text-gray-450 mt-1">
                    {count} {t("districts active")}
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-bold text-emerald-700 opacity-0 group-hover:opacity-100 transition-opacity">
                {t("Manage")} &rarr;
              </span>
            </button>
          );
        })}

        {/* Plus-Signed Add New City Window Card */}
        {canAddCity && (
          <button
            onClick={() => handleOpenCity(null)}
            type="button"
            className="bg-amber-50/10 border-2 border-dashed border-amber-500/20 hover:border-emerald-600/50 hover:bg-emerald-50/5 p-5 rounded-2xl lg:min-h-[140px] flex flex-col items-center justify-center text-center cursor-pointer group transition-all duration-200"
          >
            <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-gray-400 group-hover:bg-emerald-800 group-hover:text-white transition-all">
              <Plus size={20} />
            </div>
            <span className="text-xs font-black text-gray-500 group-hover:text-emerald-850 transition-colors mt-2">
              {t("Add New City")}
            </span>
          </button>
        )}
      </div>

      {/* Main detailed editor Modal */}
      <FormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={selectedCity ? t('City Details') : t('Create New City')}
        maxWidthClass="max-w-lg"
        onDelete={selectedCity && canDeleteCity ? triggerDeleteCity : undefined}
        deleteLabel={t("Delete")}
        onCancel={() => setIsModalOpen(false)}
        onSave={handleSave}
        isSaving={isSavingCity}
        saveLabel={t("Save Changes")}
      >
        <div className="space-y-5">
          {/* City Name Form field */}
          <FormInput
            label={`${t("City")} *`}
            type="text"
            value={cityNameInput}
            onChange={(e) => {
              setCityNameInput(e.target.value);
              if (cityNameError) setCityNameError('');
            }}
            placeholder={t("e.g. Tbilisi")}
            error={cityNameError}
          />

          {/* City Company Code Prefix Form field (disabled and hidden for თბილისი) */}
          {!isTbilisiCity && (
            <div className="space-y-1.5">
              <FormInput
                label="კოდის პრეფიქსი"
                type="text"
                fontClass="font-mono"
                value={cityPrefixInput}
                onChange={(e) => setCityPrefixInput(cleanCityCodePrefix(e.target.value))}
                placeholder="მაგ: b"
              />
              <p className="text-[11px] text-gray-500 px-1 font-sans">
                {normalizeCityCodePrefix(cityPrefixInput)
                  ? (
                    <>
                      კოდის ფორმატი:{' '}
                      <span className="font-mono font-bold text-emerald-700">
                        {normalizeCityCodePrefix(cityPrefixInput)}1, {normalizeCityCodePrefix(cityPrefixInput)}2, {normalizeCityCodePrefix(cityPrefixInput)}3...
                      </span>
                    </>
                  )
                  : (
                    <>
                      კოდის ფორმატი:{' '}
                      <span className="font-mono font-bold text-gray-700">
                        1, 2, 3...
                      </span>{' '}
                      (პრეფიქსის გარეშე)
                    </>
                  )}
              </p>
            </div>
          )}

          {/* Districts inline sub-management (unified for both existing and new cities) */}
          <div className="border border-slate-100 rounded-xl p-4 bg-slate-50/50 space-y-3">
            <h4 className="text-[11px] font-black uppercase text-gray-400 tracking-wider">
              {t("Districts")}
            </h4>

            {canAddCity && (
              <div className="flex gap-2">
                <input 
                  type="text"
                  value={newDistrictName}
                  disabled={isAddingDistrict}
                  onChange={(e) => setNewDistrictName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddDistrict();
                    }
                  }}
                  placeholder={t("New district name...")}
                  className="flex-1 px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600 bg-white disabled:opacity-60"
                />
                <button 
                  onClick={handleAddDistrict}
                  disabled={isAddingDistrict || !newDistrictName.trim()}
                  type="button"
                  className="px-4 py-2 bg-emerald-800 hover:bg-emerald-900 active:bg-emerald-950 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black rounded-xl text-xs transition cursor-pointer select-none shrink-0 flex items-center gap-1.5"
                >
                  {isAddingDistrict && <Loader2 size={13} className="animate-spin shrink-0" />}
                  <span>{t("Add")}</span>
                </button>
              </div>
            )}

            <div className="space-y-1.5 max-h-44 overflow-y-auto pt-1">
              {selectedCity ? (
                <>
                  {existingCityDistricts.map(d => (
                    <div key={d.id} className="p-2 bg-white border border-gray-100 rounded-lg flex items-center justify-between text-xs sm:px-3">
                      <span className="font-bold text-gray-750">{d.name}</span>
                      {canDeleteCity && (
                        <button 
                          onClick={() => {
                            const errorMsg = checkDistrictDeletion(d.id, d.name, vendors);
                            if (errorMsg) {
                              if (setDeleteAlertMessage) setDeleteAlertMessage(errorMsg);
                              return;
                            }
                            onDeleteDistrict(d.id, d.name);
                          }}
                          type="button"
                          className="p-1 hover:text-red-650 rounded text-gray-400 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                  {existingCityDistricts.length === 0 && (
                    <p className="text-[10px] text-gray-405 font-sans italic text-center py-2">
                      რაიონი არ არის დამატებული
                    </p>
                  )}
                </>
              ) : (
                <>
                  {pendingDistricts.map(distName => (
                    <div key={distName} className="p-2 bg-white border border-gray-100 rounded-lg flex items-center justify-between text-xs sm:px-3">
                      <span className="font-bold text-gray-750">{distName}</span>
                      {canDeleteCity && (
                        <button 
                          onClick={() => handleRemovePendingDistrict(distName)}
                          type="button"
                          className="p-1 hover:text-red-650 rounded text-gray-400 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                  {pendingDistricts.length === 0 && (
                    <p className="text-[10px] text-gray-405 font-sans italic text-center py-2">
                      რაიონი არ არის დამატებული
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </FormModal>

      {/* Standardized Confirmation Overlay for Deleting Cities */}
      <ConfirmDeleteModal
        isOpen={showConfirmDelete}
        onClose={() => setShowConfirmDelete(false)}
        onConfirm={handleConfirmDeleteCity}
        title={t("Delete City?")}
        message={
          <span>
            {t("Are you sure you want to delete city")} <strong>"{cityToDelete?.name}"</strong>? {t("It will hide it from the UI immediately. This action is soft-deleted in the database.")}
          </span>
        }
      />

      {/* Prefix Change Confirmation & Bulk Rewrite Modal */}
      {prefixChangeConfirm &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] z-[120] animate-in fade-in duration-200">
            <div
              className="bg-white rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-xl border border-gray-100 animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto">
                {isRewritingPrefix ? (
                  <Loader2 size={24} className="animate-spin text-emerald-700" />
                ) : (
                  <ArrowLeftRight size={24} className="text-amber-600" />
                )}
              </div>

              <div className="space-y-2 text-center">
                <h3 className="font-bold text-base text-gray-900 tracking-normal leading-snug">
                  კოდის პრეფიქსის შეცვლა
                </h3>
                <div className="text-xs text-gray-500 leading-relaxed font-sans">
                  <span>
                    წინა პრეფიქსით (<strong>{prefixChangeConfirm.oldPrefix}</strong>) არსებობს{' '}
                    <strong>{prefixChangeConfirm.matchedVendors.length}</strong> ჩანაწერი. გსურთ მათი პრეფიქსების (<strong>{prefixChangeConfirm.newPrefix}</strong>)-ით ჩანაცვლება?
                  </span>
                </div>
              </div>

              <div className="flex gap-2.5 pt-2 select-none">
                <button
                  onClick={() => {
                    if (!isRewritingPrefix) {
                      setPrefixChangeConfirm(null);
                    }
                  }}
                  disabled={isRewritingPrefix}
                  type="button"
                  className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  onClick={handleConfirmPrefixRewrite}
                  disabled={isRewritingPrefix}
                  type="button"
                  className="flex-1 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 active:bg-emerald-950 disabled:opacity-70 disabled:cursor-not-allowed text-white font-extrabold rounded-xl text-xs transition cursor-pointer shadow-sm flex items-center justify-center gap-2"
                >
                  {isRewritingPrefix && <Loader2 size={14} className="animate-spin shrink-0" />}
                  <span>{isRewritingPrefix ? 'მიმდინარეობს...' : 'ჩანაცვლება'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Prefix Error Modal (removal blocked / cross-city collision) */}
      {prefixErrorModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] z-[120] animate-in fade-in duration-200"
            onClick={() => setPrefixErrorModal(null)}
          >
            <div
              className="bg-white rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-xl border border-gray-100 animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto">
                <AlertTriangle size={24} className="text-red-600" />
              </div>

              <div className="space-y-2 text-center">
                <h3 className="font-bold text-base text-gray-900 tracking-normal leading-snug">
                  {prefixErrorModal.title}
                </h3>
                <div className="text-xs text-gray-500 leading-relaxed font-sans">
                  {prefixErrorModal.message}
                </div>
              </div>

              <div className="flex gap-2.5 pt-2 select-none">
                <button
                  onClick={() => setPrefixErrorModal(null)}
                  type="button"
                  className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  გასაგებია
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

    </div>
  );
}
