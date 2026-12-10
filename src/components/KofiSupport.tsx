import { Coffee, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';

const KOFI_URL = 'https://ko-fi.com/U1D02BMLEE';
const INITIAL_DELAY_MS = 120_000; // 2 minutos
const REPEAT_DELAY_MS = 600_000; // 10 minutos

export const KofiFooterButton: React.FC = () => {
  return (
    <a
      href={KOFI_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Apoyar con una donación en Ko-fi"
      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] px-2.5 py-1 text-xs font-semibold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition whitespace-nowrap"
    >
      <Coffee className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
      <span>Donación</span>
    </a>
  );
};

export const KofiFloatingToast: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<number | null>(null);
  const nextDueRef = useRef<number>(Date.now() + INITIAL_DELAY_MS);

  useEffect(() => {
    const scheduleCheck = (delayMs: number) => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
      nextDueRef.current = Date.now() + delayMs;
      timerRef.current = window.setTimeout(() => {
        if (document.visibilityState === 'visible') {
          setVisible(true);
        }
      }, delayMs);
    };

    scheduleCheck(INITIAL_DELAY_MS);

    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        !visible &&
        Date.now() >= nextDueRef.current
      ) {
        setVisible(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [visible]);

  const dismissAndReschedule = () => {
    setVisible(false);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    nextDueRef.current = Date.now() + REPEAT_DELAY_MS;
    timerRef.current = window.setTimeout(() => {
      if (document.visibilityState === 'visible') {
        setVisible(true);
      }
    }, REPEAT_DELAY_MS);
  };

  if (!visible) return null;

  return (
    <aside
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:w-[340px] z-50 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl p-4 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0">
            <Coffee className="h-5 w-5 text-neutral-900 dark:text-white" strokeWidth={2} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
              ¿Te ayuda Trenes by XivIoT?
            </h3>
            <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Proyecto independiente y sin anuncios. Puedes invitar a un café para mantener los servidores en marcha.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissAndReschedule}
          aria-label="Cerrar aviso de donación"
          className="h-11 w-11 -mt-2 -mr-2 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0 transition"
        >
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <a
          href={KOFI_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={dismissAndReschedule}
          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 px-4 py-2 text-xs font-semibold hover:bg-neutral-800 dark:hover:bg-neutral-200 active:scale-[0.98] transition"
        >
          <Coffee className="h-4 w-4" strokeWidth={2} />
          <span>Donación</span>
        </a>
        <button
          type="button"
          onClick={dismissAndReschedule}
          className="min-h-[44px] rounded-xl border border-neutral-200 dark:border-neutral-800 px-3.5 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
        >
          Ahora no
        </button>
      </div>
    </aside>
  );
};
