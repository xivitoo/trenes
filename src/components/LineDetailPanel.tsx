import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Share2,
  Star,
  TrainFront,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  Direction,
  RailLine,
  RailStation,
  RenfeStaticDataset,
  RtVehiclePosition,
} from '../types/rail';
import { calculateLineTrip } from '../services/scheduleEngine';
import { formatDistance, formatDurationMinutes, SERVICE_LABELS } from '../utils/geo';
import { ServiceBadge } from './ServiceBadge';

interface LineDetailPanelProps {
  dataset: RenfeStaticDataset;
  line: RailLine;
  direction: Direction;
  tripFromId: string | null;
  tripToId: string | null;
  activeVehicles: RtVehiclePosition[];
  isRouteFavorite: boolean;
  onBack: () => void;
  onChangeDirection: (dir: Direction) => void;
  onSetTripFrom: (stationId: string | null) => void;
  onSetTripTo: (stationId: string | null) => void;
  onSwapTrip: () => void;
  onClearTrip: () => void;
  onToggleFavoriteRoute: () => void;
  onSelectStation: (stationId: string) => void;
  onSelectTrain: (tripId: string) => void;
}

export const LineDetailPanel: React.FC<LineDetailPanelProps> = ({
  dataset,
  line,
  direction,
  tripFromId,
  tripToId,
  activeVehicles,
  isRouteFavorite,
  onBack,
  onChangeDirection,
  onSetTripFrom,
  onSetTripTo,
  onSwapTrip,
  onClearTrip,
  onToggleFavoriteRoute,
  onSelectStation,
  onSelectTrain,
}) => {
  const [copied, setCopied] = useState(false);

  const stationMap = useMemo(
    () => new Map(dataset.stations.map((s) => [s.id, s])),
    [dataset.stations]
  );

  const orderedStationIds = direction === 'ida' ? line.stationsIda : line.stationsVuelta;
  const orderedStations = useMemo(
    () =>
      orderedStationIds
        .map((id) => stationMap.get(id))
        .filter((s): s is RailStation => Boolean(s)),
    [orderedStationIds, stationMap]
  );

  const tripCalc = useMemo(() => {
    if (!tripFromId || !tripToId) return null;
    return calculateLineTrip(dataset, line, direction, tripFromId, tripToId);
  }, [dataset, line, direction, tripFromId, tripToId]);

  const handleShareLine = async () => {
    const url = `https://xiviot.com/trenes?linea=${encodeURIComponent(line.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Línea ${line.code} · Trenes by XivIoT`,
          text: `${line.name} en Trenes by XivIoT`,
          url,
        });
        return;
      } catch {
        // fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleStationRowPick = (stationId: string) => {
    if (!tripFromId) {
      onSetTripFrom(stationId);
      return;
    }
    if (!tripToId && stationId !== tripFromId) {
      const idxA = orderedStationIds.indexOf(tripFromId);
      const idxB = orderedStationIds.indexOf(stationId);
      if (idxA !== -1 && idxB !== -1 && idxB < idxA) {
        onChangeDirection(direction === 'ida' ? 'vuelta' : 'ida');
      }
      onSetTripTo(stationId);
      return;
    }
    onSelectStation(stationId);
  };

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

          <button
            type="button"
            onClick={handleShareLine}
            aria-label="Compartir línea"
            className="h-11 w-11 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
          >
            {copied ? (
              <Check className="h-4 w-4" strokeWidth={2} />
            ) : (
              <Share2 className="h-4 w-4" strokeWidth={2} />
            )}
          </button>
        </div>

        <div className="flex items-start gap-2.5">
          <ServiceBadge service={line.service} code={line.code} />
          <div className="min-w-0">
            <h1 className="text-base font-bold text-neutral-950 dark:text-white leading-snug">
              {line.name}
            </h1>
            <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              {SERVICE_LABELS[line.service]} · {line.nucleo} · {line.operator}
            </p>
          </div>
        </div>

        {/* Direction selector */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-neutral-100 dark:bg-[#0f0f0f] border border-neutral-200 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => onChangeDirection('ida')}
            className={`min-h-[40px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition truncate ${
              direction === 'ida'
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
            }`}
          >
            Ida → {line.directionIdaLabel}
          </button>
          <button
            type="button"
            onClick={() => onChangeDirection('vuelta')}
            className={`min-h-[40px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition truncate ${
              direction === 'vuelta'
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
            }`}
          >
            Vuelta → {line.directionVueltaLabel}
          </button>
        </div>
      </div>

      {/* Integrated Trip Calculator A -> B */}
      <section className="px-4 py-3.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Calculadora de trayecto (A → B)
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onSwapTrip}
              disabled={!tripFromId && !tripToId}
              aria-label="Intercambiar origen y destino"
              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2 py-1 text-[11px] font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Intercambiar</span>
            </button>
            {(tripFromId || tripToId) && (
              <button
                type="button"
                onClick={onClearTrip}
                aria-label="Limpiar calculadora"
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2 py-1 text-[11px] font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Limpiar</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <label className="block">
            <span className="sr-only">Estación inicial (A)</span>
            <select
              value={tripFromId ?? ''}
              onChange={(e) => onSetTripFrom(e.target.value || null)}
              className="w-full min-h-[44px] rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 text-xs font-medium text-neutral-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
            >
              <option value="">A · Selecciona estación inicial (o pulsa en mapa)</option>
              {orderedStations.map((st) => (
                <option key={st.id} value={st.id}>
                  A · {st.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="sr-only">Estación final (B)</span>
            <select
              value={tripToId ?? ''}
              onChange={(e) => {
                const nextTo = e.target.value || null;
                if (nextTo && tripFromId) {
                  const iA = orderedStationIds.indexOf(tripFromId);
                  const iB = orderedStationIds.indexOf(nextTo);
                  if (iA !== -1 && iB !== -1 && iB < iA) {
                    onChangeDirection(direction === 'ida' ? 'vuelta' : 'ida');
                  }
                }
                onSetTripTo(nextTo);
              }}
              className="w-full min-h-[44px] rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 text-xs font-medium text-neutral-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
            >
              <option value="">B · Selecciona estación final (o pulsa en mapa)</option>
              {orderedStations.map((st) => (
                <option key={st.id} value={st.id} disabled={st.id === tripFromId}>
                  B · {st.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {tripCalc && (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-3 space-y-2.5">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Paradas inter.
                </div>
                <div className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white">
                  {tripCalc.intermediateStops}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Distancia
                </div>
                <div className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white">
                  {formatDistance(tripCalc.distanceMeters)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Tiempo est.
                </div>
                <div className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white">
                  {formatDurationMinutes(tripCalc.estimatedMinutes)}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleFavoriteRoute}
              className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl text-xs font-semibold transition active:scale-[0.98] ${
                isRouteFavorite
                  ? 'border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-neutral-950 dark:text-white'
                  : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 hover:bg-neutral-800 dark:hover:bg-neutral-200'
              }`}
            >
              <Star className={`h-4 w-4 ${isRouteFavorite ? 'fill-current' : ''}`} strokeWidth={2} />
              <span>{isRouteFavorite ? 'Trayecto en favoritos' : 'Guardar trayecto favorito'}</span>
            </button>
          </div>
        )}
      </section>

      {/* Active trains on line */}
      {activeVehicles.length > 0 && (
        <section className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              Trenes en circulación
            </h2>
            <span className="font-mono-num text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              {activeVehicles.length} activos
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {activeVehicles.slice(0, 6).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => onSelectTrain(v.tripId)}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] px-2.5 py-1.5 text-xs font-medium text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
              >
                <TrainFront className="h-3.5 w-3.5" strokeWidth={2} />
                <span className="font-mono-num">{v.trainNumber ?? v.tripId}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Ordered stations list */}
      <section>
        <div className="px-4 py-2.5 bg-neutral-50 dark:bg-[#1c1c1c] border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Recorrido ({orderedStations.length} paradas)
          </h2>
          <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Pulsa para A/B o detalle
          </span>
        </div>

        <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {orderedStations.map((st, idx) => {
            const isA = st.id === tripFromId;
            const isB = st.id === tripToId;
            const inSegment = tripCalc?.segmentStationIds.includes(st.id) ?? false;

            return (
              <div
                key={st.id}
                className={`flex items-center justify-between gap-2 px-4 py-2.5 min-h-[52px] ${
                  inSegment ? 'bg-neutral-100/70 dark:bg-neutral-800/50' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleStationRowPick(st.id)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <span
                    className={`font-mono-num h-6 w-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                      isA || isB
                        ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950'
                        : 'border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    {isA ? 'A' : isB ? 'B' : idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-neutral-950 dark:text-white truncate">
                      {st.name}
                    </div>
                    <div className="font-mono-num text-[11px] text-neutral-500 dark:text-neutral-400">
                      Cód. {st.code}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectStation(st.id)}
                  className="min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
                >
                  Salidas
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
