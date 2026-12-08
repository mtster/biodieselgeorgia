import React, { useState } from 'react';
import { City, District } from '../../types';
import { Plus, Trash2, MapPin, X, Building } from 'lucide-react';
import { FormInput } from '../FormInput';
import PageHeader from '../PageHeader';
import ConfirmDeleteModal from '../ConfirmDeleteModal';
import FormModal from '../FormModal';
import { t } from '../../utils/lang';

import { User } from '../../types';

import { checkCityDeletion, checkDistrictDeletion } from '../../utils/deletionValidation';
import { normalizeCityCodePrefix } from '../../services/lookupService';

interface Props {
  currentUser?: User;
  cities: City[];
  districts: District[];
  vendors?: any[];
  trucks?: any[];
  onSaveCity: (c: City) => void;
  onDeleteCity: (id: string, name: string) => void;
  onSaveDistrict: (d: District) => void;
  onDeleteDistrict: (id: string, name: string) => void;
  setDeleteAlertMessage?: (msg: string | null) => void;
  onBack: () => void;
}

export default function CitiesSettingView({
  cities,
  districts,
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
  const canAddCity = currentUser?.role === 'admin' || currentUser?.permissions?.['cities']?.includes('add');
  const canDeleteCity = currentUser?.role === 'admin' || currentUser?.permissions?.['cities']?.includes('delete');

  const [selectedCity, setSelectedCity] = useState<City | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [cityNameInput, setCityNameInput] = useState('');
  const [cityPrefixInput, setCityPrefixInput] = useState('');
  
  // Inline actions inside City detailed modal
  const [newDistrictName, setNewDistrictName] = useState('');
  
  // Custom Confirmation Dialog Overlay State
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [cityToDelete, setCityToDelete] = useState<{ id: string; name: string } | null>(null);

  const activeCities = cities.filter(c => !c.is_deleted);

  const handleOpenCity = (city: City | null) => {
    setSelectedCity(city);
    setCityNameInput(city ? city.name : '');
    setCityPrefixInput(normalizeCityCodePrefix(city?.code_prefix));
    setNewDistrictName('');
    setShowConfirmDelete(false);
    setIsModalOpen(true);
  };

  const handleSave = () => {
    if (!cityNameInput.trim()) return;
    const normalizedPrefix = normalizeCityCodePrefix(cityPrefixInput);
    onSaveCity({
      ...(selectedCity ? selectedCity : {}),
      id: selectedCity ? selectedCity.id : '',
      name: cityNameInput.trim(),
      code_prefix: normalizedPrefix || null
    });
    setIsModalOpen(false);
    setSelectedCity(null);
  };

  const triggerDeleteCity = () => {
    if (selectedCity) {
      const errorMsg = checkCityDeletion(selectedCity.id, selectedCity.name, vendors, trucks, districts);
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

  const handleAddDistrict = () => {
    if (!selectedCity || !newDistrictName.trim()) return;
    onSaveDistrict({
      id: '',
      city_id: selectedCity.id,
      name: newDistrictName.trim()
    });
    setNewDistrictName('');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200 text-left">
      {/* 1. STANDARDIZED PAGE HEADER */}
      <PageHeader title={t("Cities")} />

      {/* Grid of Cities including the "+ Add New Window" */}
      <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 w-full">
        {activeCities.map((city) => {
          const count = districts.filter(d => d.city_id === city.id).length;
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
                  {normalizeCityCodePrefix(city.code_prefix) && (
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
        saveLabel={t("Save Changes")}
      >
        <div className="space-y-5">
          {/* City Name Form field */}
          <FormInput
            label={`${t("City")} *`}
            type="text"
            value={cityNameInput}
            onChange={(e) => setCityNameInput(e.target.value)}
            placeholder={t("e.g. Tbilisi")}
          />

          {/* City Company Code Prefix Form field */}
          <div className="space-y-1.5">
            <FormInput
              label="მომწოდებლის კოდის პრეფიქსი"
              type="text"
              fontClass="font-mono"
              value={cityPrefixInput}
              onChange={(e) => setCityPrefixInput(e.target.value.toLowerCase().replace(/\s+/g, ''))}
              placeholder="მაგ: b (ცარიელი = მხოლოდ ციფრები)"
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

          {/* Districts inline sub-management if City exists */}
          {selectedCity && (
            <div className="border border-slate-100 rounded-xl p-4 bg-slate-50/50 space-y-3">
              <h4 className="text-[11px] font-black uppercase text-gray-400 tracking-wider">
                {t("Districts")}
              </h4>

              {canAddCity && (
                <div className="flex gap-2">
                  <input 
                    type="text"
                    value={newDistrictName}
                    onChange={(e) => setNewDistrictName(e.target.value)}
                    placeholder={t("New district name...")}
                    className="flex-1 px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-600 focus:border-emerald-600 bg-white"
                  />
                  <button 
                    onClick={handleAddDistrict}
                    type="button"
                    className="px-3.5 py-2 bg-slate-800 text-white rounded-lg text-xs font-bold hover:bg-emerald-950 transition cursor-pointer"
                  >
                    {t("Add")}
                  </button>
                </div>
              )}

              <div className="space-y-1.5 max-h-44 overflow-y-auto pt-1">
                {districts.filter(d => d.city_id === selectedCity.id).map(d => (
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
                        className="p-1 hover:text-red-650 rounded text-gray-400 hover:bg-red-50"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
                {districts.filter(d => d.city_id === selectedCity.id).length === 0 && (
                  <p className="text-[10px] text-gray-405 font-sans italic text-center py-2">
                    {t("No districts registered yet.")}
                  </p>
                )}
              </div>
            </div>
          )}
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

    </div>
  );
}
