import React, { useState, useEffect } from 'react';
import { Communication, User, VendorContact, Vendor } from '../../types';
import FormModal from '../FormModal';
import { FormInput, FormSelect } from '../FormInput';
import { t, translateContactPosition } from '../../utils/lang';
import type { SaveCommunicationOptions } from '../../services/communicationService';
import { X } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  activeComm: Communication | null;
  currentUser: User;
  users: User[];
  tempContacts: VendorContact[];
  editingVendor: Vendor;
  onSaveCommunication: (payload: Communication, options?: SaveCommunicationOptions) => Promise<any> | void;
  onDeleteCommunication?: (id: string) => Promise<void> | void;
}

const toDisplayDateTime = (val: string | undefined | null): string => {
  if (!val) return '';
  if (/^\d{2}\/\d{2}\/\d{4}\s\d{2}:\d{2}$/.test(val)) return val;
  const d = new Date(val);
  if (isNaN(d.getTime())) return val;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hours}:${minutes}`;
};

const toLocalDatetimeValue = (isoString: string | undefined | null): string => {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${h}:${min}`;
};

const fromLocalDatetimeValue = (localString: string): string => {
  if (!localString) return '';
  const d = new Date(localString);
  if (isNaN(d.getTime())) return '';
  return d.toISOString();
};

const toDbDateTime = (val: string): string => {
  if (!val) return '';
  const match = val.match(/^(\d{2})\/(\d{2})\/(\d{4})\s(\d{2}):(\d{2})$/);
  if (match) {
    const [_, d, m, y, h, min] = match;
    const dateObj = new Date(parseInt(y), parseInt(m) - 1, parseInt(d), parseInt(h), parseInt(min));
    if (!isNaN(dateObj.getTime())) {
      return dateObj.toISOString();
    }
  }
  return val;
};

export default function VendorCommunicationModal({
  isOpen,
  onClose,
  activeComm,
  currentUser,
  users,
  tempContacts,
  editingVendor,
  onSaveCommunication,
  onDeleteCommunication
}: Props) {
  const [newCommType, setNewCommType] = useState<'action' | 'reminder' | 'task'>('action');
  const [reminderDate, setReminderDate] = useState('');
  const [reminderTime, setReminderTime] = useState('');
  const [newCommContactId, setNewCommContactId] = useState('');
  const [newCommUserId, setNewCommUserId] = useState(currentUser.id);
  const [newCommComment, setNewCommComment] = useState('');
  const [newCommResponsibleUserId, setNewCommResponsibleUserId] = useState(currentUser.id);
  const [newCommIsCompleted, setNewCommIsCompleted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const initialSnapshotRef = React.useRef<{
    isNew: boolean;
    type: string;
    reminderDate: string;
    reminderTime: string;
    contactId: string;
    responsibleUserId: string;
    comment: string;
    isCompleted: boolean;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (activeComm) {
        setNewCommType(activeComm.type);
        let parsedRDate = '';
        let parsedRTime = '';
        if (activeComm.reminder_time) {
          const raw = activeComm.reminder_time;
          if (activeComm.has_time) {
            const d = new Date(raw);
            if (!isNaN(d.getTime())) {
              const y = d.getFullYear();
              const m = String(d.getMonth() + 1).padStart(2, '0');
              const day = String(d.getDate()).padStart(2, '0');
              parsedRDate = `${y}-${m}-${day}`;
              const h = String(d.getHours()).padStart(2, '0');
              const min = String(d.getMinutes()).padStart(2, '0');
              parsedRTime = `${h}:${min}`;
            } else {
              const parts = raw.split('T');
              parsedRDate = parts[0];
              parsedRTime = (parts[1] || '').substring(0, 5);
            }
          } else {
            parsedRDate = raw.includes('T') ? raw.split('T')[0] : raw;
            parsedRTime = '';
          }
          setReminderDate(parsedRDate);
          setReminderTime(parsedRTime);
        } else {
          setReminderDate('');
          setReminderTime('');
        }
        setNewCommContactId(activeComm.vendor_contact_id || '');
        const respId = activeComm.responsible_user_id || activeComm.user_id || currentUser.id;
        setNewCommUserId(respId);
        setNewCommResponsibleUserId(respId);
        setNewCommComment(activeComm.comment);
        const isDone = typeof activeComm.is_completed === 'boolean' ? activeComm.is_completed : activeComm.task_status === 'completed';
        setNewCommIsCompleted(isDone);

        initialSnapshotRef.current = {
          isNew: false,
          type: activeComm.type,
          reminderDate: parsedRDate,
          reminderTime: parsedRTime,
          contactId: activeComm.vendor_contact_id || '',
          responsibleUserId: respId,
          comment: (activeComm.comment || '').trim(),
          isCompleted: isDone
        };
      } else {
        setNewCommType('action');
        setReminderDate('');
        setReminderTime('');
        let defaultContact = '';
        const primary = tempContacts.find(c => c.is_default);
        if (primary) {
          defaultContact = primary.id;
        } else if (tempContacts.length > 0) {
          defaultContact = tempContacts[0].id;
        }
        setNewCommContactId(defaultContact);
        setNewCommUserId(currentUser.id);
        setNewCommResponsibleUserId(currentUser.id);
        setNewCommComment('');
        setNewCommIsCompleted(false);

        initialSnapshotRef.current = {
          isNew: true,
          type: 'action',
          reminderDate: '',
          reminderTime: '',
          contactId: defaultContact,
          responsibleUserId: currentUser.id,
          comment: '',
          isCompleted: false
        };
      }
      setFieldErrors({});
    }
  }, [isOpen, activeComm, currentUser.id, tempContacts]);

  const hasCommChanges = (respId: string): boolean => {
    if (!activeComm?.id || !initialSnapshotRef.current || initialSnapshotRef.current.isNew) {
      return true;
    }
    const snap = initialSnapshotRef.current;
    if (newCommType !== snap.type) return true;
    if (reminderDate.trim() !== snap.reminderDate.trim()) return true;
    if (reminderTime.trim() !== snap.reminderTime.trim()) return true;
    if (newCommContactId !== snap.contactId) return true;
    if (respId !== snap.responsibleUserId) return true;
    if (newCommComment.trim() !== snap.comment) return true;
    if (newCommIsCompleted !== snap.isCompleted) return true;
    return false;
  };

  const handleSave = () => {
    const errors: Record<string, string> = {};

    if (newCommType === 'reminder' && !reminderDate.trim()) {
      errors.reminder_date = t("Date is required");
    }

    const respId = newCommResponsibleUserId || newCommUserId || currentUser.id;
    if (!respId) {
      errors.responsible_user_id = t("Responsible user is required");
    }

    if (newCommType !== 'reminder' && !newCommComment.trim()) {
      errors.comment = t("Please enter a comment");
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    
    const assignedUser = users.find(u => u.id === respId);
    const assignedContact = tempContacts.find(c => c.id === newCommContactId);

    let finalReminderTime: string | undefined = undefined;
    let hasTimeSelected = false;

    if (newCommType === 'reminder' && reminderDate.trim()) {
      if (reminderTime.trim()) {
        try {
          const localDt = new Date(`${reminderDate.trim()}T${reminderTime.trim()}`);
          if (!isNaN(localDt.getTime())) {
            finalReminderTime = localDt.toISOString();
            hasTimeSelected = true;
          } else {
            finalReminderTime = `${reminderDate.trim()}T${reminderTime.trim()}:00`;
            hasTimeSelected = true;
          }
        } catch {
          finalReminderTime = `${reminderDate.trim()}T${reminderTime.trim()}:00`;
          hasTimeSelected = true;
        }
      } else {
        finalReminderTime = `${reminderDate.trim()}T00:00:00.000Z`;
        hasTimeSelected = false;
      }
    }

    const commPayload: Communication = {
      id: activeComm ? activeComm.id : '',
      date_time: activeComm ? activeComm.date_time : new Date().toISOString(),
      type: newCommType,
      reminder_time: finalReminderTime,
      has_time: hasTimeSelected,
      user_id: respId,
      user_name: assignedUser ? assignedUser.name : currentUser.name,
      vendor_id: editingVendor.id || '',
      vendor_name: editingVendor.trade_name || editingVendor.company_name || '',
      vendor: editingVendor,
      vendor_contact_id: newCommContactId,
      vendor_contact_name: assignedContact ? assignedContact.name : 'Direct Interaction',
      comment: newCommComment.trim(),
      responsible_user_id: respId,
      responsible_user_name: assignedUser ? assignedUser.name : currentUser.name,
      is_completed: newCommIsCompleted,
      task_status: newCommIsCompleted ? 'completed' : 'pending',
      created_by: activeComm ? activeComm.created_by : currentUser.id
    };

    if (!hasCommChanges(respId)) {
      onClose();
      return;
    }

    const isCreate = !activeComm?.id;
    const saveOptions: SaveCommunicationOptions = {
      isNew: isCreate,
      previousComm: isCreate ? null : activeComm,
    };

    try {
      // Save instantly in the background and close modal
      onSaveCommunication(commPayload, saveOptions);
      onClose();
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <FormModal
      isOpen={isOpen}
      onClose={onClose}
      title={activeComm ? t("Edit Communication") : t("New Communication")}
      maxWidthClass="max-w-md"
      hideCancel={true}
      onDelete={activeComm && onDeleteCommunication ? () => {
          onDeleteCommunication(activeComm.id);
          onClose();
      } : undefined}
      deleteLabel={t("Delete")}
      onSave={handleSave}
      saveLabel={activeComm ? t("Save Communication") : t("Add Communication")}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormSelect
            label={t("Interaction Type")}
            value={newCommType}
            onChange={(e) => setNewCommType(e.target.value as any)}
          >
            <option value="action">{t("Action")}</option>
            <option value="reminder">{t("Reminder")}</option>
            <option value="task">{t("Task")}</option>
          </FormSelect>

          <FormSelect
            label={t("Task Status *")}
            value={newCommIsCompleted ? 'completed' : 'active'}
            onChange={(e) => setNewCommIsCompleted(e.target.value === 'completed')}
          >
            <option value="active">{t("Active")}</option>
            <option value="completed">{t("Completed")}</option>
          </FormSelect>
        </div>

        {newCommType === 'reminder' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-in fade-in duration-150">
            <FormInput
              label={`${t("Date")} *`}
              type="date"
              fontClass="font-mono"
              value={reminderDate}
              onChange={(e) => {
                setReminderDate(e.target.value);
                if (fieldErrors.reminder_date) {
                  setFieldErrors(prev => ({ ...prev, reminder_date: '' }));
                }
              }}
              error={fieldErrors.reminder_date}
              required
            />
            <FormInput
              label={t("Time")}
              type="time"
              fontClass="font-mono"
              value={reminderTime}
              onChange={(e) => setReminderTime(e.target.value)}
            >
              {reminderTime && (
                <button
                  type="button"
                  id="clear-vendor-reminder-time-btn"
                  onClick={() => setReminderTime('')}
                  title={t("Clear time")}
                  aria-label={t("Clear time")}
                  className="absolute right-11 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-red-500 hover:bg-gray-100 rounded-lg transition-colors z-10 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </FormInput>
          </div>
        )}

        <FormSelect
          label={t("Responsible User *")}
          value={newCommResponsibleUserId}
          error={fieldErrors.responsible_user_id}
          onChange={(e) => {
            setNewCommResponsibleUserId(e.target.value);
            setNewCommUserId(e.target.value);
            if (fieldErrors.responsible_user_id) {
              setFieldErrors(prev => ({ ...prev, responsible_user_id: '' }));
            }
          }}
        >
          {users.map(u => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </FormSelect>

        <FormSelect
          label={t("Contact Person")}
          value={newCommContactId}
          onChange={(e) => setNewCommContactId(e.target.value)}
        >
          <option value="">{t("Direct / No contact selected")}</option>
          {tempContacts.map(c => {
            const posLabel = translateContactPosition(c.position);
            return (
              <option key={c.id} value={c.id}>
                {c.name}{posLabel ? ` (${posLabel})` : ''}
              </option>
            );
          })}
        </FormSelect>

        <div className="relative">
          <span className={`absolute -top-1.5 left-3 px-1 text-[10px] font-bold bg-white select-none z-10 text-left ${fieldErrors.comment ? 'text-red-500' : 'text-gray-400'}`}>
            {t("Comment")} {newCommType !== 'reminder' && '*'}
          </span>
          <textarea
            rows={4}
            placeholder=""
            value={newCommComment}
            onChange={(e) => {
              setNewCommComment(e.target.value);
              if (fieldErrors.comment) {
                setFieldErrors(prev => ({ ...prev, comment: '' }));
              }
            }}
            className={`block w-full px-3.5 py-4 md:py-3 text-xs border rounded-xl focus:outline-none focus:ring-1 font-sans transition-all bg-white text-gray-900 ${
              fieldErrors.comment 
                ? 'border-red-500 focus:border-red-500 focus:ring-red-500' 
                : 'border-gray-200 focus:border-emerald-600 focus:ring-emerald-600'
            }`}
          />
          {fieldErrors.comment && (
            <p className="text-[10px] text-red-600 mt-1">{fieldErrors.comment}</p>
          )}
        </div>
      </div>
    </FormModal>
  );
}
