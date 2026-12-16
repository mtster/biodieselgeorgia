import React, { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2 } from 'lucide-react';
import DeleteButton from './DeleteButton';
import { t } from '../utils/lang';

interface FormModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  onDelete?: () => void;
  deleteLabel?: string;
  onCancel?: () => void;
  cancelLabel?: string;
  hideCancel?: boolean;
  leftAction?: {
    label: string;
    onClick: () => void;
    className?: string;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
    className?: string;
  };
  onSave?: () => void;
  saveLabel?: string;
  isSaving?: boolean;
  saveDisabled?: boolean;
  maxWidthClass?: string; // e.g. "max-w-md", "max-w-sm", etc.
}

export default function FormModal({
  isOpen,
  onClose,
  title,
  children,
  onDelete,
  deleteLabel = 'Delete',
  onCancel,
  cancelLabel = 'Cancel',
  hideCancel = false,
  leftAction,
  secondaryAction,
  onSave,
  saveLabel = 'Save Changes',
  isSaving = false,
  saveDisabled = false,
  maxWidthClass = 'max-w-md',
}: FormModalProps) {
  if (!isOpen) return null;

  const modalNode = (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] z-[100] animate-in fade-in duration-150">
      <div className={`bg-white rounded-2xl w-full ${maxWidthClass} shadow-xl border border-slate-200 overflow-hidden p-6 relative flex flex-col max-h-[calc(92dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] animate-in zoom-in-95 duration-150`}>
        {/* Modal Header without border-b */}
        <div className="flex items-center justify-between pb-3 mb-4 shrink-0">
          <h3 className="text-sm font-black text-gray-800 uppercase tracking-wide">
            {t(title)}
          </h3>
          <button 
            type="button"
            onClick={onClose}
            className="text-gray-450 hover:text-gray-700 cursor-pointer p-1 rounded-lg hover:bg-slate-50 transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto pr-1 py-1 text-left">
          {children}
        </div>

        {/* Modal Bottom row without border-t */}
        {(onDelete || leftAction || !hideCancel || secondaryAction || onSave) && (
          <div className="pt-4 mt-4 flex items-center justify-between w-full gap-3 shrink-0 select-none">
            {onDelete && (
              <div className="flex items-center">
                <DeleteButton
                  onClick={onDelete}
                  label={t(deleteLabel)}
                />
              </div>
            )}

            {leftAction && (
              <div className={`flex items-center ${!onDelete ? 'mr-auto' : ''}`}>
                <button
                  type="button"
                  onClick={leftAction.onClick}
                  className={leftAction.className || "px-4 py-2 border border-emerald-700 text-emerald-800 hover:bg-emerald-50 active:bg-emerald-100 font-bold rounded-xl text-xs transition cursor-pointer select-none"}
                >
                  {t(leftAction.label)}
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 ml-auto">
              {!hideCancel && (
                <button
                  type="button"
                  onClick={onCancel || onClose}
                  className="px-4 py-2 border border-gray-200 hover:bg-slate-50 font-bold rounded-xl text-xs text-gray-700 transition cursor-pointer select-none"
                >
                  {t(cancelLabel)}
                </button>
              )}
              {secondaryAction && (
                <button
                  type="button"
                  onClick={secondaryAction.onClick}
                  className={secondaryAction.className || "px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition cursor-pointer select-none"}
                >
                  {t(secondaryAction.label)}
                </button>
              )}
              {onSave && (
                <button
                  type="button"
                  onClick={onSave}
                  disabled={isSaving || saveDisabled}
                  className="px-5 py-2 bg-emerald-800 hover:bg-emerald-900 active:bg-emerald-950 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black rounded-xl text-xs transition cursor-pointer select-none flex items-center gap-1.5"
                >
                  {isSaving && <Loader2 size={13} className="animate-spin shrink-0" />}
                  <span>{t(saveLabel)}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
