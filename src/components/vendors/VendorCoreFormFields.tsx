import React, { useState, useEffect } from 'react';
import { Loader2, RefreshCw, Info, CornerDownLeft } from 'lucide-react';
import { Vendor, Warehouse } from '../../types';
import { t } from '../../utils/lang';
import { FormInput, FormSelect } from '../FormInput';

interface Props {
  editingVendor: Vendor;
  setEditingVendor: React.Dispatch<React.SetStateAction<Vendor | null>>;
  fieldErrors: Record<string, string>;
  setFieldErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  warehouses: Warehouse[];
  isNew?: boolean;
  isFetchingNextCode?: boolean;
  hasSelectedCity?: boolean;
  onAutoFillCode?: () => void;
  suggestedCompanyCode?: string | null;
  onApplySuggestedCode?: () => void;
  onClearSuggestedCode?: () => void;
}

export default function VendorCoreFormFields({
  editingVendor,
  setEditingVendor,
  fieldErrors,
  setFieldErrors,
  warehouses,
  isNew = false,
  isFetchingNextCode = false,
  hasSelectedCity = false,
  onAutoFillCode,
  suggestedCompanyCode = null,
  onApplySuggestedCode,
  onClearSuggestedCode
}: Props) {
  const [priceInput, setPriceInput] = useState<string>(() => {
    const val = editingVendor.price_per_liter;
    return val !== undefined && val !== null && val !== 0 ? String(val) : '';
  });

  useEffect(() => {
    const numVal = Number(editingVendor.price_per_liter || 0);
    const parsedLocal = parseFloat(priceInput);
    const localNum = isNaN(parsedLocal) ? 0 : parsedLocal;
    if (localNum !== numVal) {
      setPriceInput(numVal === 0 ? '' : String(numVal));
    }
  }, [editingVendor.id, editingVendor.price_per_liter]);
  return (
    <div className="bg-white p-6 rounded-2xl border border-gray-100 space-y-5 text-left">
      <span className="text-xs font-bold uppercase text-gray-400 tracking-wider block border-b border-gray-100 pb-2">
        {t("Core Parameters")}
      </span>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormInput
          label={t("Trade/Commercial Name *")}
          type="text"
          value={editingVendor.trade_name}
          onChange={(e) => {
            setEditingVendor(prev => prev ? { ...prev, trade_name: e.target.value } : null);
            if (fieldErrors.trade_name) setFieldErrors(prev => ({ ...prev, trade_name: '' }));
          }}
          error={fieldErrors.trade_name}
        />

        <FormInput
          label={t("Legal/Registered Name (Company Name)")}
          type="text"
          value={editingVendor.company_name}
          onChange={(e) => {
            setEditingVendor(prev => prev ? { ...prev, company_name: e.target.value } : null);
            if (fieldErrors.company_name) setFieldErrors(prev => ({ ...prev, company_name: '' }));
          }}
          error={fieldErrors.company_name}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormInput
          label={t("Identification Code")}
          type="text"
          fontClass="font-mono"
          value={editingVendor.id_code}
          onChange={(e) => {
            setEditingVendor(prev => prev ? { ...prev, id_code: e.target.value } : null);
            if (fieldErrors.id_code) setFieldErrors(prev => ({ ...prev, id_code: '' }));
          }}
          error={fieldErrors.id_code}
        />

        <div className="relative">
          <div
            className={`absolute -top-1.5 left-3 px-1 text-[10px] font-bold z-10 bg-white inline-flex items-center gap-1 transition-all ${
              fieldErrors.company_code ? 'text-red-500' : 'text-gray-400'
            }`}
          >
            <span className="select-none">კოდი * (უნიკალური)</span>
            <span className="relative inline-flex items-center group/codeinfo cursor-default">
              <Info
                size={11}
                className={
                  fieldErrors.company_code
                    ? 'text-red-400 group-hover/codeinfo:text-red-600 transition-colors'
                    : 'text-gray-400 group-hover/codeinfo:text-emerald-600 transition-colors'
                }
              />
              <span
                role="tooltip"
                className="pointer-events-none opacity-0 invisible group-hover/codeinfo:opacity-100 group-hover/codeinfo:visible transition-all duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-max px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-[10px] font-medium leading-snug shadow-lg whitespace-nowrap z-30"
              >
                ავტომატურად შეივსება ქალაქის არჩევისას.
                <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
              </span>
            </span>
          </div>

          <div className="relative flex items-center">
            <input
              type="text"
              value={editingVendor.company_code || ''}
              onChange={(e) => {
                setEditingVendor(prev => prev ? { ...prev, company_code: e.target.value } : null);
                if (fieldErrors.company_code) setFieldErrors(prev => ({ ...prev, company_code: '' }));
                if (suggestedCompanyCode) onClearSuggestedCode?.();
              }}
              required
              className={`block w-full px-3.5 py-4 md:py-3 text-xs border rounded-xl focus:outline-none focus:ring-1 transition-all font-mono ${
                suggestedCompanyCode || (isNew && (isFetchingNextCode || hasSelectedCity))
                  ? 'pr-10'
                  : ''
              } ${
                fieldErrors.company_code
                  ? 'border-red-500 bg-red-50/10 focus:border-red-500 focus:ring-red-500 text-red-900'
                  : 'border-gray-200 focus:border-emerald-600 focus:ring-emerald-600 bg-white text-gray-900'
              }`}
            />

            {isFetchingNextCode && (
              <span
                className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center justify-center text-emerald-600 pointer-events-none"
                aria-label="კოდის მოძიება..."
              >
                <Loader2 size={15} className="animate-spin" />
              </span>
            )}

            {!isFetchingNextCode && suggestedCompanyCode && onApplySuggestedCode && (
              <button
                type="button"
                onClick={onApplySuggestedCode}
                title={`თავისუფალი კოდის ჩასმა (${suggestedCompanyCode})`}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-7 h-7 rounded-lg text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
              >
                <CornerDownLeft size={14} />
              </button>
            )}

            {!isFetchingNextCode && !suggestedCompanyCode && isNew && hasSelectedCity && onAutoFillCode && (
              <button
                type="button"
                onClick={onAutoFillCode}
                title="თავისუფალი კოდის შევსება"
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-7 h-7 rounded-lg text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
              >
                <RefreshCw size={14} />
              </button>
            )}
          </div>

          {fieldErrors.company_code && (
            <div className="text-[10px] text-red-500 font-bold mt-1 text-left select-none animate-in fade-in duration-100 leading-relaxed">
              <div>{fieldErrors.company_code}</div>
              {suggestedCompanyCode && onApplySuggestedCode && (
                <div>
                  <span>თავისუფალი კოდი: </span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={onApplySuggestedCode}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onApplySuggestedCode();
                      }
                    }}
                    title="დააკლიკეთ კოდის ჩასასმელად"
                    className="inline-flex items-center gap-0.5 font-mono font-extrabold text-emerald-700 hover:text-emerald-800 underline underline-offset-2 transition-colors cursor-pointer whitespace-nowrap align-baseline"
                  >
                    <span>{suggestedCompanyCode}</span>
                    <CornerDownLeft size={11} className="inline-block shrink-0" />
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormInput
          label={t("Base Price per Litre (₾)")}
          type="text"
          inputMode="decimal"
          fontClass="font-mono"
          value={priceInput}
          onChange={(e) => {
            const normalized = e.target.value.replace(',', '.');
            if (normalized === '' || /^\d*\.?\d*$/.test(normalized)) {
              setPriceInput(normalized);
              const parsed = parseFloat(normalized);
              setEditingVendor(prev => prev ? { ...prev, price_per_liter: isNaN(parsed) ? 0 : parsed } : null);
              if (fieldErrors.price_per_liter) setFieldErrors(prev => ({ ...prev, price_per_liter: '' }));
            }
          }}
          error={fieldErrors.price_per_liter}
        />

        <FormSelect
          label={t("Assigned Base Warehouse *")}
          value={editingVendor.warehouse_id || ''}
          onChange={(e) => {
            setEditingVendor(prev => prev ? { ...prev, warehouse_id: e.target.value } : null);
            if (fieldErrors.warehouse_id) setFieldErrors(prev => ({ ...prev, warehouse_id: '' }));
          }}
          error={fieldErrors.warehouse_id}
        >
          <option value="" hidden></option>
          {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </FormSelect>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormInput
          label={t("IBAN / Bank Account")}
          type="text"
          fontClass="font-mono"
          value={editingVendor.bank_account}
          maxLength={22}
          onChange={(e) => {
            let clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
            let res = '';
            for(let i=0; i<clean.length && i<22; i++) {
              const c = clean[i];
              if (i < 2) {
                if (/[A-Z]/.test(c)) res += c;
              } else if (i < 4) {
                if (/[0-9]/.test(c)) res += c;
              } else if (i < 6) {
                if (/[A-Z]/.test(c)) res += c;
              } else {
                if (/[0-9]/.test(c)) res += c;
              }
            }
            setEditingVendor(prev => prev ? { ...prev, bank_account: res } : null);
            if (fieldErrors.bank_account) setFieldErrors(prev => ({ ...prev, bank_account: '' }));
          }}
          error={fieldErrors.bank_account}
        />

        <FormInput
          label={t("Email")}
          type="email"
          value={editingVendor.email || ''}
          onChange={(e) => {
            setEditingVendor(prev => prev ? { ...prev, email: e.target.value } : null);
            if (fieldErrors.email) setFieldErrors(prev => ({ ...prev, email: '' }));
          }}
          error={fieldErrors.email}
        />
      </div>
    </div>
  );
}
