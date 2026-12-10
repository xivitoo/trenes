import { ArrowLeft, MapPin, Search, TrainFront, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { RenfeStaticDataset, RtVehiclePosition } from '../types/rail';
import { SERVICE_LABELS } from '../utils/geo';
import { ServiceBadge } from './ServiceBadge';

interface QuickSearchModalProps {
  isOpen: boolean;
  dataset: RenfeStaticDataset;
  vehicles: RtVehiclePosition[];
  onClose: () => void;
  onSelectStation: (stationId: string) => void;
  onSelectLine: (lineId: string) => void;
  onSelectTrain: (tripId: string) => void;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  isOpen,
  dataset,
  vehicles,
  onClose,
  onSelectStation,
  onSelectLine,
  onSelectTrain,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    } else {
      setQuery('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const stations = dataset.stations
      .filter((s) =>
        !q
          ? true
          : s.name.toLowerCase().includes(q) ||
            s.nucleo.toLowerCase().includes(q) ||
            s.code.toLowerCase().includes(q)
      )
      .slice(0, q ? 12 : 6);

    const lines = dataset.lines
      .filter((l) =>
        !q
          ? true
          : l.code.toLowerCase().includes(q) ||
            l.name.toLowerCase().includes(q) ||
            l.nucleo.toLowerCase().includes(q)
      )
      .slice(0, q ? 8 : 4);

    const matchedTrains: Array<{ id: string; code: string; label: string }> = [];
    if (q) {
      for (const v of vehicles) {
        const num = (v.trainNumber ?? v.tripId).toLowerCase();
        if (num.includes(q)) {
          matchedTrains.push({
            id: v.tripId,
            code: v.trainNumber ?? v.tripId,
            label: v.label ?? 'Tren en circulación',
          });
        }
      }
      if (matchedTrains.length < 4) {
        for (const tpl of dataset.schedules) {
          if (
            tpl.trainPrefix.toLowerCase().includes(q) ||
            tpl.headsign.toLowerCase().includes(q)
          ) {
            const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
            const occMin =
              Math.ceil(Math.max(tpl.firstDepartureMin, nowMin) / tpl.headwayMin) *
              tpl.headwayMin;
            const clampedMin = Math.min(tpl.lastDepartureMin, occMin);
            matchedTrains.push({
              id: `${tpl.id}__D0__${clampedMin}`,
              code: `${tpl.trainPrefix}`,
              label: `Hacia ${tpl.headsign}`,
            });
            if (matchedTrains.length >= 6) break;
          }
        }
      }
    }

    return { stations, lines, matchedTrains };
  }, [query, dataset, vehicles]);

  if (!isOpen) return null;

  return (
    <div
      id="quick-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Búsqueda rápida de estaciones, líneas y trenes"
      className="fixed inset-0 z-50 flex flex-col bg-neutral-50/98 dark:bg-[#0f0f0f]/98 backdrop-blur-md"
    >
      {/* Modal Header */}
      <header className="px-4 py-3 pt-safe border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src={`${import.meta.env.BASE_URL}logo-nav.png`}
            alt="Trenes by XivIoT"
            className="h-11 w-11 rounded-xl object-cover grayscale-strict border border-neutral-200 dark:border-neutral-800"
          />
          <a
            href="https://xiviot.com/"
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] px-3 py-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            <span>Volver a la Suite</span>
          </a>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar búsqueda"
          className="h-11 w-11 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] text-neutral-900 dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
        >
          <X className="h-5 w-5" strokeWidth={2} />
        </button>
      </header>

      {/* Search bar + Grid results */}
      <div className="flex-1 overflow-y-auto native-scroll px-4 py-5">
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="relative">
            <Search
              className="h-4 w-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={2}
            />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Busca estación, línea (C-1, R2, AVE…) o número de tren…"
              className="w-full min-h-[48px] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] pl-10 pr-4 text-sm text-neutral-950 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white shadow-sm"
            />
          </div>

          {results.lines.length > 0 && (
            <section>
              <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2.5">
                Líneas y corredores
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {results.lines.map((line) => (
                  <button
                    key={line.id}
                    type="button"
                    onClick={() => {
                      onSelectLine(line.id);
                      onClose();
                    }}
                    className="min-h-[56px] flex items-center gap-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-3 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
                  >
                    <ServiceBadge service={line.service} code={line.code} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-neutral-950 dark:text-white truncate">
                        {line.name}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        {SERVICE_LABELS[line.service]} · {line.nucleo}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.stations.length > 0 && (
            <section>
              <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2.5">
                Estaciones
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {results.stations.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      onSelectStation(st.id);
                      onClose();
                    }}
                    className="min-h-[56px] flex items-center gap-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-3 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
                  >
                    <div className="h-9 w-9 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0">
                      <MapPin className="h-4 w-4 text-neutral-700 dark:text-neutral-300" strokeWidth={2} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-neutral-950 dark:text-white truncate">
                        {st.name}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        {st.nucleo} · <span className="font-mono-num">{st.code}</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.matchedTrains.length > 0 && (
            <section>
              <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2.5">
                Trenes
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {results.matchedTrains.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onSelectTrain(t.id);
                      onClose();
                    }}
                    className="min-h-[56px] flex items-center gap-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-3 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
                  >
                    <div className="h-9 w-9 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0">
                      <TrainFront className="h-4 w-4 text-neutral-700 dark:text-neutral-300" strokeWidth={2} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white truncate">
                        {t.code}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                        {t.label}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {results.stations.length === 0 &&
            results.lines.length === 0 &&
            results.matchedTrains.length === 0 && (
              <div className="py-12 text-center text-sm text-neutral-500 dark:text-neutral-400">
                No se encontraron estaciones, líneas ni trenes para «{query}».
              </div>
            )}
        </div>
      </div>
    </div>
  );
};
