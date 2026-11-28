import { useRef, useCallback } from 'react';
import { Vendor, VendorContact, Communication } from '../../../types';

export function getCleanUsername(u: string | undefined): string {
  if (!u) return '';
  const trimmed = u.trim();
  if (trimmed.endsWith('@biodiesel.ge')) {
    return trimmed.substring(0, trimmed.length - '@biodiesel.ge'.length);
  }
  return trimmed;
}

export interface VendorSnapshot {
  vendor: Vendor;
  username: string;
  contacts: VendorContact[];
}

export interface VendorChangeFlags {
  vendorFieldsChanged: boolean;
  companyCodeChanged: boolean;
  contactsChanged: boolean;
  accountChanged: boolean;
  isUnlinkingAccount: boolean;
  communicationsChanged: boolean;
  hasAnyChange: boolean;
}

function normalizeNullableNum(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return isNaN(num) ? null : num;
}

export function useVendorValidation(
  editingVendor: Vendor,
  tempContacts: VendorContact[],
  usernameInput: string,
  passwordInput: string,
  isNew: boolean,
  tempCommunications: Communication[] = []
) {
  const initialSnapshotRef = useRef<VendorSnapshot>({
    vendor: JSON.parse(JSON.stringify(editingVendor)),
    username: getCleanUsername(editingVendor.username),
    contacts: editingVendor.contacts ? JSON.parse(JSON.stringify(editingVendor.contacts)) : []
  });

  const updateSnapshot = useCallback((vendor: Vendor, contacts?: VendorContact[]) => {
    const defaultHours = vendor.working_hours || '10:00 - 19:00';
    initialSnapshotRef.current = {
      vendor: {
        ...JSON.parse(JSON.stringify(vendor)),
        working_hours: defaultHours
      },
      username: getCleanUsername(vendor.username),
      contacts: contacts ? JSON.parse(JSON.stringify(contacts)) : (vendor.contacts ? JSON.parse(JSON.stringify(vendor.contacts)) : [])
    };
  }, []);

  const getVendorChangeFlags = useCallback((): VendorChangeFlags => {
    const initV = initialSnapshotRef.current.vendor;
    const trimmedUsername = usernameInput.trim();
    const initialUsername = initialSnapshotRef.current.username.trim();
    const hasPasswordInput = passwordInput.trim() !== '';
    const isUsernameChanged = trimmedUsername !== initialUsername;
    const isUnlinkingAccount =
      !trimmedUsername && !hasPasswordInput && Boolean(initialUsername || initV?.user_id);
    const accountChanged = isUsernameChanged || hasPasswordInput || isUnlinkingAccount;
    const communicationsChanged = Boolean(tempCommunications && tempCommunications.length > 0);

    if (!editingVendor.id || isNew) {
      return {
        vendorFieldsChanged: true,
        companyCodeChanged: true,
        contactsChanged: tempContacts.length > 0,
        accountChanged,
        isUnlinkingAccount: false,
        communicationsChanged,
        hasAnyChange: true,
      };
    }

    const companyCodeChanged =
      (editingVendor.company_code ?? '').toString().trim() !==
      (initV.company_code ?? '').toString().trim();

    // 1. Check all columns stored on the `vendors` table
    let vendorFieldsChanged = false;
    const fieldsToCompare: (keyof Vendor)[] = [
      'trade_name', 'company_name', 'id_code', 'company_code',
      'city', 'district', 'address', 'warehouse_id', 'direction_id',
      'manager_id', 'operator_id', 'bank_account', 'email',
      'working_hours'
    ];

    for (const f of fieldsToCompare) {
      if (f === 'working_hours') {
        const v1 = (editingVendor[f] || '10:00 - 19:00').trim();
        const v2 = (initV[f] || '10:00 - 19:00').trim();
        if (v1 !== v2) {
          vendorFieldsChanged = true;
          break;
        }
        continue;
      }
      const v1 = (editingVendor[f] ?? '').toString().trim();
      const v2 = (initV[f] ?? '').toString().trim();
      if (v1 !== v2) {
        vendorFieldsChanged = true;
        break;
      }
    }

    if (!vendorFieldsChanged) {
      const pwd1 = Array.isArray(editingVendor.planned_weekday) ? [...editingVendor.planned_weekday].sort((a, b) => a - b).join(',') : '';
      const pwd2 = Array.isArray(initV.planned_weekday) ? [...initV.planned_weekday].sort((a, b) => a - b).join(',') : '';
      if (pwd1 !== pwd2) vendorFieldsChanged = true;
    }

    if (!vendorFieldsChanged) {
      if ((editingVendor.status || 'Active') !== (initV.status || 'Active')) vendorFieldsChanged = true;
      else if (Number(editingVendor.price_per_liter || 0) !== Number(initV.price_per_liter || 0)) vendorFieldsChanged = true;
      else if (normalizeNullableNum(editingVendor.overdue_threshold_days) !== normalizeNullableNum(initV.overdue_threshold_days)) vendorFieldsChanged = true;
      else if (Boolean(editingVendor.is_planned) !== Boolean(initV.is_planned)) vendorFieldsChanged = true;
      else if (Number(editingVendor.frequency_weeks || 1) !== Number(initV.frequency_weeks || 1)) vendorFieldsChanged = true;
      else if (Number(editingVendor.tanks_to_bring || 0) !== Number(initV.tanks_to_bring || 0)) vendorFieldsChanged = true;
      else if (Number(editingVendor.tanks_to_leave || 0) !== Number(initV.tanks_to_leave || 0)) vendorFieldsChanged = true;
      else if (normalizeNullableNum(editingVendor.latitude) !== normalizeNullableNum(initV.latitude)) vendorFieldsChanged = true;
      else if (normalizeNullableNum(editingVendor.longitude) !== normalizeNullableNum(initV.longitude)) vendorFieldsChanged = true;
    }

    if (!vendorFieldsChanged) {
      const allKeys = Array.from(new Set([...Object.keys(editingVendor), ...Object.keys(initV)]));
      for (const k of allKeys) {
        if (k.startsWith('custom_')) {
          const val1 = ((editingVendor as any)[k] ?? '').toString().trim();
          const val2 = ((initV as any)[k] ?? '').toString().trim();
          if (val1 !== val2) {
            vendorFieldsChanged = true;
            break;
          }
        }
      }
    }

    if (!vendorFieldsChanged) {
      const initComments = JSON.stringify(initV.comments || []);
      const currComments = JSON.stringify(editingVendor.comments || []);
      if (initComments !== currComments) vendorFieldsChanged = true;
    }

    // 2. Check all `vendor_contacts` changes (add, delete, edit, primary toggle, reorder)
    let contactsChanged = false;
    const initContacts = initialSnapshotRef.current.contacts || [];
    const hasOnlyLoadedExistingContacts =
      initContacts.length === 0 &&
      tempContacts.length > 0 &&
      tempContacts.every(c => !c.id.startsWith('cont-') && !c.id.startsWith('main-cont-'));

    if (!hasOnlyLoadedExistingContacts) {
      if (tempContacts.length !== initContacts.length) {
        contactsChanged = true;
      } else {
        for (let i = 0; i < tempContacts.length; i++) {
          const tc = tempContacts[i];
          if (tc.id.startsWith('cont-') || tc.id.startsWith('main-cont-')) {
            contactsChanged = true;
            break;
          }
          // Check array order change (drag-and-drop reorder)
          if (initContacts[i]?.id !== tc.id) {
            contactsChanged = true;
            break;
          }
          const matchedInit = initContacts[i];
          if (!matchedInit) {
            contactsChanged = true;
            break;
          }
          if (
            (tc.name || '').trim() !== (matchedInit.name || '').trim() ||
            (tc.phone || '').trim() !== (matchedInit.phone || '').trim() ||
            (tc.position || '').toString() !== (matchedInit.position || '').toString() ||
            (tc.email || '').trim() !== (matchedInit.email || '').trim() ||
            (tc.note || '').trim() !== (matchedInit.note || '').trim() ||
            Boolean(tc.is_active ?? true) !== Boolean(matchedInit.is_active ?? true) ||
            Boolean(tc.is_default) !== Boolean(matchedInit.is_default)
          ) {
            contactsChanged = true;
            break;
          }
        }
      }
    }

    const hasAnyChange =
      vendorFieldsChanged || contactsChanged || accountChanged || communicationsChanged;

    return {
      vendorFieldsChanged,
      companyCodeChanged,
      contactsChanged,
      accountChanged,
      isUnlinkingAccount,
      communicationsChanged,
      hasAnyChange,
    };
  }, [editingVendor, tempContacts, usernameInput, passwordInput, isNew, tempCommunications]);

  const hasVendorChanges = useCallback((): boolean => {
    return getVendorChangeFlags().hasAnyChange;
  }, [getVendorChangeFlags]);

  const validateVendorForm = useCallback((): { errs: Record<string, string>; needsUserCreationOrUpdate: boolean } => {
    const errs: Record<string, string> = {};

    if (!editingVendor.trade_name?.trim()) {
      errs.trade_name = 'სავაჭრო სახელი სავალდებულოა.';
    }
    if (!editingVendor.company_code?.trim()) {
      errs.company_code = 'კოდი სავალდებულო და უნიკალურია.';
    }
    if (!editingVendor.city) {
      errs.city = 'ქალაქი სავალდებულოა.';
    }
    if (!editingVendor.district) {
      errs.district = 'რაიონი სავალდებულოა.';
    }
    if (!editingVendor.address?.trim()) {
      errs.address = 'მისამართი სავალდებულოა.';
    }
    if (!editingVendor.warehouse_id) {
      errs.warehouse_id = 'მინიჭებული საწყობი სავალდებულოა.';
    }

    const effectiveContacts = tempContacts.length > 0 ? tempContacts : (editingVendor.contacts || []);
    if (isNew && effectiveContacts.length === 0) {
      errs.contacts = 'სულ მცირე ერთი კონტაქტი უნდა იყოს დამატებული.';
    }

    const cleanCurrentUsername = getCleanUsername(initialSnapshotRef.current?.vendor?.username || editingVendor.username || '');
    const trimmedUsername = usernameInput.trim();
    const trimmedPassword = passwordInput.trim();
    const isUsernameChanged = trimmedUsername !== cleanCurrentUsername;
    const hasPasswordInput = trimmedPassword.length > 0;
    const hasExistingUser = !!editingVendor.user_id;

    let needsUserCreationOrUpdate = false;
    if (isUsernameChanged || hasPasswordInput) {
      if (trimmedUsername || hasPasswordInput) {
        if (!trimmedUsername) {
          errs.username = 'მომხმარებლის სახელი სავალდებულოა.';
        } else if (!hasPasswordInput && (!hasExistingUser || isUsernameChanged)) {
          errs.password = 'პაროლი სავალდებულოა.';
        } else if (hasPasswordInput && trimmedPassword.length < 6) {
          errs.password = 'პაროლი უნდა შედგებოდეს მინიმუმ 6 სიმბოლოსგან.';
        } else {
          needsUserCreationOrUpdate = true;
        }
      }
    }

    return { errs, needsUserCreationOrUpdate };
  }, [editingVendor, tempContacts, usernameInput, passwordInput, isNew]);

  return {
    initialSnapshotRef,
    updateSnapshot,
    getVendorChangeFlags,
    hasVendorChanges,
    validateVendorForm
  };
}
