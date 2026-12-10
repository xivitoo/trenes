import { ArrowLeft, LocateFixed, RefreshCw } from 'lucide-react';
import React from 'react';
import type { ActiveTrainDetail } from '../types/rail';
import { formatClockTime } from '../utils/geo';
import { ServiceBadge } from './ServiceBadge';

interface TrainDetailPanelProps {
  train: ActiveTrainDetail;
  refreshing: boolean;
  onBack: () => void;
  onCenterMap: () => void;
  onRefresh: () => void;
  onSelectStation: (stationId: string) => void;
  onSelectLine: (lineId: string) => void;
}

export const TrainDetailPanel: React.FC<TrainDetailPanelProps> = ({
  train,
  refreshing,
  onBack,
  onCenterMap,
  onRefresh,
  onSelectStation,
  onSelectLine,
}) => {
  return (
    <div className="flex flex-col">
      {/* Header */}
      <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl px-2.5 -ml-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            <span>Volver</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Actualizar posición del tren"
              className="h-11 w-11 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={onCenterMap}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 px-3 py-2 text-xs font-semibold hover:bg-neutral-800 dark:hover:bg-neutral-200 active:scale-[0.98] transition"
            >
              <LocateFixed className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Centrar GPS</span>
            </button>
          </div>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => onSelectLine(train.line.id)}>
                <ServiceBadge service={train.service} code={train.line.code} />
              </button>
              <span className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white">
                Tren {train.trainNumber}
              </span>
            </div>
            <h1 className="mt-1 text-base font-bold text-neutral-950 dark:text-white truncate">
              Destino {train.headsign}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-500 dark:text-neutral-400">
              <span>{train.isRealtime ? 'Tiempo real GPS' : 'Horario programado'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{train.speedKmh ?? 0} km/h</span>
            </div>
          </div>

          <div className="shrink-0 text-right">
            {train.delayMinutes > 0 ? (
              <span className="font-mono-num inline-block text-xs font-bold px-2 py-1 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-950">
                +{train.delayMinutes} min
              </span>
            ) : (
              <span className="font-mono-num inline-block text-xs font-medium px-2 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300">
                En hora
              </span>
            )}
          </div>
        </div>

        {/* Monochrome progress bar */}
        <div>
          <div className="flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400 mb-1">
            <span>Progreso del recorrido</span>
            <span className="font-mono-num font-semibold text-neutral-900 dark:text-white">
              {train.progressPercent}%
            </span>
          </div>
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            className="h-1.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden"
            role="progressbar"
            aria-valuenow={train.progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <rect
              x="0"
              y="0"
              height="4"
              width={Math.max(2, train.progressPercent)}
              className="fill-neutral-900 dark:fill-white"
            />
          </svg>
        </div>
      </div>

      {/* Chronological stop list */}
      <section>
        <div className="px-4 py-2.5 bg-neutral-50 dark:bg-[#1c1c1c] border-b border-neutral-200 dark:border-neutral-800">
          <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Itinerario de paradas ({train.stops.length})
          </h2>
        </div>

        <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {train.stops.map((stop) => {
            const isPassed = stop.status === 'passed';
            const isNext = stop.status === 'next';

            return (
              <button
                key={stop.stationId}
                type="button"
                onClick={() => onSelectStation(stop.stationId)}
                className={`w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left transition ${
                  isNext
                    ? 'bg-neutral-100 dark:bg-neutral-800/80 ring-1 ring-inset ring-neutral-900 dark:ring-white'
                    : isPassed
                    ? 'opacity-55 hover:opacity-85'
                    : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span
                    className={`h-3 w-3 rounded-full shrink-0 ${
                      isNext
                        ? 'bg-neutral-900 dark:bg-white ring-4 ring-neutral-900/15 dark:ring-white/20'
                        : isPassed
                        ? 'bg-neutral-400 dark:bg-neutral-600'
                        : 'border-2 border-neutral-900 dark:border-white bg-white dark:bg-neutral-900'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-neutral-950 dark:text-white truncate">
                        {stop.stationName}
                      </span>
                      {isNext && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 shrink-0">
                          Próxima
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                      <span>
                        {isPassed ? 'Pasada' : isNext ? 'Próxima parada' : 'Pendiente'}
                      </span>
                      {stop.platform && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">Vía {stop.platform}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white">
                    {formatClockTime(stop.estimatedTime)}
                  </div>
                  {stop.delayMinutes > 0 && (
                    <div className="font-mono-num text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                      +{stop.delayMinutes} min
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
