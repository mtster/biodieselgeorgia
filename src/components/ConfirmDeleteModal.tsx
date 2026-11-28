import React from 'react';
import { createPortal } from 'react-dom';
import { Trash2 } from 'lucide-react';
import { t } from '../utils/lang';

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title?: string;
  message?: React.ReactNode;
  itemName?: string;
}

export default function ConfirmDeleteModal({
  isOpen,
  onClose,
  onConfirm,
  title = "Confirm Deletion",
  message,
  itemName
}: ConfirmDeleteModalProps) {
  if (!isOpen) return null;

  const modalNode = (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] z-[110] animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-xl border border-gray-100 animate-in zoom-in-95 duration-150">
        <div className="w-12 h-12 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto">
          <Trash2 size={24} className="text-red-600" />
        </div>
        
        <div className="space-y-2 text-center">
          <h3 className="font-bold text-base text-gray-900 tracking-normal leading-snug">{t(title)}</h3>
          <div className="text-xs text-gray-500 leading-relaxed font-sans">
            {message ? (
              message
            ) : itemName ? (
              <span>
                {t("Are you sure you want to delete")} <strong>"{itemName}"</strong>? {t("This action is irreversible.")}
              </span>
            ) : (
              <span>{t("Are you sure you want to delete this item? This action is irreversible.")}</span>
            )}
          </div>
        </div>

        <div className="flex gap-2.5 pt-2 select-none">
          <button 
            type="button"
            onClick={onClose} 
            className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
          >
            {t("Cancel")}
          </button>
          <button 
            type="button"
            onClick={onConfirm} 
            className="flex-1 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-xl text-xs transition cursor-pointer shadow-sm"
          >
            {t("Delete")}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
