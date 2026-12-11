import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  Moon,
  Navigation,
  Search,
  Sun,
  WifiOff,
} from 'lucide-react';
import React, { useState } from 'react';
import type { ThemeMode } from '../hooks/useTheme';
import type { CercaniasNucleo, RtAlert, ServiceFilter } from '../types/rail';
import { NUCLEOS_CERCANIAS } from '../utils/geo';

interface FloatingMapControlsProps {
  theme: ThemeMode;
  nucleo: CercaniasNucleo;
  serviceFilter: ServiceFilter;
  showOfflineBanner: boolean;
  alerts: RtAlert[];
  canShowInstall: boolean;
  geolocating: boolean;
  onOpenSearch: () => void;
  onChangeNucleo: (nucleo: CercaniasNucleo) => void;
  onChangeService: (service: ServiceFilter) => void;
  onGeolocate: () => void;
  onInstallPWA: () => void;
  onToggleTheme: () => void;
}

const SERVICE_TABS: Array<{ id: ServiceFilter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'cercanias', label: 'Cercanías' },
  { id: 'metro', label: 'Metro' },
  { id: 'metro_ligero', label: 'Metro Ligero' },
  { id: 'media_distancia', label: 'Media Distancia' },
  { id: 'alta_velocidad', label: 'AVE / LD' },
];

export const FloatingMapControls: React.FC<FloatingMapControlsProps> = ({
  theme,
  nucleo,
  serviceFilter,
  showOfflineBanner,
  alerts,
  canShowInstall,
  geolocating,
  onOpenSearch,
  onChangeNucleo,
  onChangeService,
  onGeolocate,
  onInstallPWA,
  onToggleTheme,
}) => {
  const [alertsExpanded, setAlertsExpanded] = useState(false);

  return (
    <div className="pointer-events-none absolute inset-x-0 top-14 lg:top-3 z-30 px-3 pt-safe">
      <div className="mx-auto max-w-4xl flex flex-col gap-2">
        {/* Row 1: Search trigger + Nucleo selector + square 44x44 utility buttons */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex-1 min-w-0 min-h-[44px] flex items-center gap-2.5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl px-3.5 text-left text-xs text-neutral-500 dark:text-neutral-400 shadow-sm hover:bg-neutral-50 dark:hover:bg-neutral-800 active:scale-[0.99] transition"
          >
            <Search className="h-4 w-4 shrink-0 text-neutral-600 dark:text-neutral-300" strokeWidth={2} />
            <span className="truncate">Buscar estación, línea o tren…</span>
          </button>

          <label className="shrink-0">
            <span className="sr-only">Núcleo de Cercanías</span>
            <select
              value={nucleo}
              onChange={(e) => onChangeNucleo(e.target.value as CercaniasNucleo)}
              className="min-h-[44px] max-w-[140px] sm:max-w-[170px] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl px-3 text-xs font-semibold text-neutral-950 dark:text-white shadow-sm focus:outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
            >
              {NUCLEOS_CERCANIAS.map((n) => (
                <option key={n} value={n}>
                  {n === 'Todos' ? 'Todos los núcleos' : n}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={onGeolocate}
            disabled={geolocating}
            aria-label="Geolocalizar mi ubicación"
            className="h-11 w-11 shrink-0 flex items-center justify-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl text-neutral-900 dark:text-white shadow-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition disabled:opacity-50"
          >
            <Navigation className={`h-4 w-4 ${geolocating ? 'animate-pulse' : ''}`} strokeWidth={2} />
          </button>

          {canShowInstall && (
            <button
              type="button"
              onClick={onInstallPWA}
              aria-label="Instalar aplicación PWA"
              className="h-11 w-11 shrink-0 flex items-center justify-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl text-neutral-900 dark:text-white shadow-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
            >
              <Download className="h-4 w-4" strokeWidth={2} />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="h-11 w-11 shrink-0 flex items-center justify-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl text-neutral-900 dark:text-white shadow-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" strokeWidth={2} />
            ) : (
              <Moon className="h-4 w-4" strokeWidth={2} />
            )}
          </button>
        </div>

        {/* Row 2: Horizontal segmented service filter */}
        <div className="pointer-events-auto flex items-center gap-1 overflow-x-auto native-scroll rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl p-1 shadow-sm w-fit max-w-full">
          {SERVICE_TABS.map((tab) => {
            const active = serviceFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeService(tab.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  active
                    ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Smart #offline-banner: ONLY shown if !navigator.onLine or proxy failed/timed out */}
        {showOfflineBanner && (
          <div
            id="offline-banner"
            role="status"
            className="pointer-events-auto flex items-center justify-between gap-2 rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 px-3.5 py-2 text-xs font-medium shadow-md"
          >
            <div className="flex items-center gap-2 min-w-0">
              <WifiOff className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="truncate">
                Modo Offline · Mostrando horarios programados desde caché local
              </span>
            </div>
          </div>
        )}

        {/* Monochrome collapsible incident banner (alerts.json) */}
        {alerts.length > 0 && (
          <div className="pointer-events-auto rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setAlertsExpanded((v) => !v)}
              className="w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs font-semibold text-neutral-950 dark:text-white hover:bg-neutral-50 dark:hover:bg-neutral-800 transition"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="truncate">Avisos del servicio</span>
              </span>
              <span className="inline-flex items-center gap-1.5 shrink-0 font-mono-num">
                <span className="px-1.5 py-0.5 rounded bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 text-[11px]">
                  {alerts.length}
                </span>
                {alertsExpanded ? (
                  <ChevronUp className="h-4 w-4" strokeWidth={2} />
                ) : (
                  <ChevronDown className="h-4 w-4" strokeWidth={2} />
                )}
              </span>
            </button>

            {alertsExpanded && (
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800 border-t border-neutral-200 dark:border-neutral-800 max-h-48 overflow-y-auto native-scroll">
                {alerts.map((alert) => (
                  <div key={alert.id} className="px-3.5 py-2.5 text-xs">
                    <div className="font-semibold text-neutral-950 dark:text-white">
                      {alert.headerText}
                    </div>
                    {alert.descriptionText && (
                      <p className="mt-1 text-neutral-600 dark:text-neutral-400 leading-relaxed">
                        {alert.descriptionText}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
