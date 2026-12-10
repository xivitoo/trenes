import {
  ArrowLeft,
  Check,
  Clock,
  MessageCircle,
  RefreshCw,
  Share2,
  Star,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  RailLine,
  RailStation,
  RealtimeSnapshot,
  RenfeStaticDataset,
} from '../types/rail';
import { getStationDepartures } from '../services/scheduleEngine';
import { formatClockTime, SERVICE_LABELS } from '../utils/geo';
import { ServiceBadge } from './ServiceBadge';

interface StationDetailPanelProps {
  dataset: RenfeStaticDataset;
  station: RailStation;
  realtime: RealtimeSnapshot | null;
  refreshing: boolean;
  isFavorite: boolean;
  onBack: () => void;
  onToggleFavorite: () => void;
  onRefreshRealtime: () => void;
  onSelectTrain: (tripId: string) => void;
  onSelectLine: (lineId: string) => void;
}

export const StationDetailPanel: React.FC<StationDetailPanelProps> = ({
  dataset,
  station,
  realtime,
  refreshing,
  isFavorite,
  onBack,
  onToggleFavorite,
  onRefreshRealtime,
  onSelectTrain,
  onSelectLine,
}) => {
  const [copied, setCopied] = useState(false);

  const departures = useMemo(
    () => getStationDepartures(dataset, station.id, realtime, new Date(), 18),
    [dataset, station.id, realtime]
  );

  const linesAtStation = useMemo<RailLine[]>(
    () => dataset.lines.filter((l) => l.stationsIda.includes(station.id)),
    [dataset.lines, station.id]
  );

  const shareUrl = `https://xiviot.com/trenes?estacion=${encodeURIComponent(station.id)}`;
  const shareText = `Salidas y horarios en tiempo real desde ${station.name} en Trenes by XivIoT: ${shareUrl}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${station.name} · Trenes by XivIoT`,
          text: `Consulta los próximos trenes desde ${station.name}`,
          url: shareUrl,
        });
        return;
      } catch {
        // User canceled or unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const lastUpdateStr = realtime?.fetchedAt
    ? formatClockTime(new Date(realtime.fetchedAt))
    : formatClockTime(new Date());

  return (
    <div className="flex flex-col">
      {/* Header */}
      <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl px-2.5 -ml-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            <span>Volver</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
              className={`h-11 w-11 flex items-center justify-center rounded-xl border transition active:scale-[0.98] ${
                isFavorite
                  ? 'border-neutral-900 dark:border-white bg-neutral-900 dark:bg-white text-white dark:text-neutral-950'
                  : 'border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Star className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} strokeWidth={2} />
            </button>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Compartir estación por WhatsApp"
              className="h-11 w-11 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
            >
              <MessageCircle className="h-4 w-4" strokeWidth={2} />
            </a>

            <button
              type="button"
              onClick={handleNativeShare}
              aria-label="Copiar o compartir enlace de estación"
              className="h-11 w-11 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
            >
              {copied ? (
                <Check className="h-4 w-4" strokeWidth={2} />
              ) : (
                <Share2 className="h-4 w-4" strokeWidth={2} />
              )}
            </button>
          </div>
        </div>

        <div>
          <h1 className="text-base font-bold text-neutral-950 dark:text-white leading-snug">
            {station.name}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            <span>{station.nucleo}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">Cód. {station.code}</span>
            <span aria-hidden="true">·</span>
            <span>{station.services.map((s) => SERVICE_LABELS[s]).join(', ')}</span>
          </div>
        </div>

        {/* Refresh bar */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            <Clock className="h-3.5 w-3.5" strokeWidth={2} />
            <span className="font-mono-num">Actualizado {lastUpdateStr}</span>
            <span aria-hidden="true">·</span>
            <span>{realtime?.isLive ? 'Tiempo real' : 'Horario programado'}</span>
          </div>
          <button
            type="button"
            onClick={onRefreshRealtime}
            disabled={refreshing}
            aria-label="Actualizar salidas"
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 px-2.5 py-1 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} strokeWidth={2} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* Departures */}
      <section className="border-b border-neutral-200 dark:border-neutral-800">
        <div className="px-4 py-2.5 bg-neutral-50 dark:bg-[#1c1c1c] border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Próximas salidas
          </h2>
          <span className="font-mono-num text-[11px] text-neutral-500 dark:text-neutral-400">
            {departures.length} trenes
          </span>
        </div>

        {departures.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
            No hay salidas programadas en las próximas horas para esta estación.
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {departures.map((dep) => {
              const hasDelay = dep.delayMinutes > 0;
              return (
                <button
                  key={dep.tripId}
                  type="button"
                  onClick={() => onSelectTrain(dep.tripId)}
                  className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 active:scale-[0.99] transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <ServiceBadge service={dep.service} code={dep.lineCode} compact />
                      <span className="text-sm font-semibold text-neutral-950 dark:text-white truncate">
                        {dep.headsign}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                      <span className="font-mono-num">{dep.trainNumber}</span>
                      {dep.platform && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num font-medium text-neutral-700 dark:text-neutral-300">
                            Vía {dep.platform}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{dep.isRealtime ? 'Tiempo real' : 'Horario programado'}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex flex-col items-end gap-1">
                    <div className="flex items-baseline gap-1.5">
                      {hasDelay && (
                        <span className="font-mono-num text-[11px] line-through text-neutral-400">
                          {formatClockTime(dep.scheduledTime)}
                        </span>
                      )}
                      <span className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white">
                        {formatClockTime(dep.estimatedTime)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {hasDelay ? (
                        <span className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded bg-neutral-900 dark:bg-white text-white dark:text-neutral-950">
                          +{dep.delayMinutes} min
                        </span>
                      ) : dep.isImminent ? (
                        <span className="font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded bg-neutral-900 dark:bg-white text-white dark:text-neutral-950">
                          {dep.minutesRemaining === 0 ? 'Ahora' : `${dep.minutesRemaining} min`}
                        </span>
                      ) : (
                        <span className="font-mono-num text-[11px] text-neutral-500 dark:text-neutral-400">
                          En hora · {dep.minutesRemaining} min
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Lines passing through station */}
      {linesAtStation.length > 0 && (
        <section className="px-4 py-3.5">
          <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2.5">
            Líneas en esta estación
          </h2>
          <div className="space-y-1.5">
            {linesAtStation.map((line) => (
              <button
                key={line.id}
                type="button"
                onClick={() => onSelectLine(line.id)}
                className="w-full min-h-[44px] flex items-center justify-between gap-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <ServiceBadge service={line.service} code={line.code} compact />
                  <span className="text-xs font-medium text-neutral-900 dark:text-neutral-100 truncate">
                    {line.name}
                  </span>
                </div>
                <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
                  Ver línea
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
