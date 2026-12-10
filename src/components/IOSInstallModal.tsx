import { PlusSquare, Share, X } from 'lucide-react';
import React from 'react';

interface IOSInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const IOSInstallModal: React.FC<IOSInstallModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Instalar Trenes by XivIoT en iOS"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-sm rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}logo-nav.png`}
              alt="Trenes by XivIoT"
              className="h-11 w-11 rounded-xl grayscale-strict border border-neutral-200 dark:border-neutral-800"
            />
            <div>
              <h2 className="text-base font-bold text-neutral-950 dark:text-white">
                Instalar en iPhone / iPad
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Modo offline en pantalla de inicio
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar instrucciones"
            className="h-11 w-11 -mt-1 -mr-1 flex items-center justify-center rounded-xl text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X className="h-5 w-5" strokeWidth={2} />
          </button>
        </div>

        <ol className="mt-4 space-y-3 text-xs text-neutral-700 dark:text-neutral-300">
          <li className="flex items-center gap-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] p-3">
            <Share className="h-5 w-5 shrink-0 text-neutral-900 dark:text-white" strokeWidth={2} />
            <span>
              1. Pulsa el botón <strong>Compartir</strong> en la barra de Safari.
            </span>
          </li>
          <li className="flex items-center gap-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] p-3">
            <PlusSquare className="h-5 w-5 shrink-0 text-neutral-900 dark:text-white" strokeWidth={2} />
            <span>
              2. Desliza y selecciona <strong>Añadir a pantalla de inicio</strong>.
            </span>
          </li>
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full min-h-[44px] rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold hover:bg-neutral-800 dark:hover:bg-neutral-200 active:scale-[0.98] transition"
        >
          Entendido
        </button>
      </div>
    </div>
  );
};
