import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Footprints,
  MapPin,
  Navigation,
  Share2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  searchLocalMadridPlaces,
  searchOnlineMadridStreets,
  type MadridPlaceSuggestion,
} from '../services/madridPlaces';
import { formatItinerarySummaryText } from '../services/routePlanner';
import type {
  MapPickMode,
  PlannedItinerary,
  RenfeStaticDataset,
  RoutePoint,
} from '../types/rail';
import { formatDistance, formatDurationMinutes } from '../utils/geo';
import { ServiceBadge } from './ServiceBadge';

interface RoutePlannerPanelProps {
  dataset: RenfeStaticDataset;
  origin: RoutePoint | null;
  destination: RoutePoint | null;
  mapPickMode: MapPickMode;
  itineraries: PlannedItinerary[];
  selectedItineraryId: string | null;
  geolocating: boolean;
  onChangeOrigin: (point: RoutePoint | null) => void;
  onChangeDestination: (point: RoutePoint | null) => void;
  onSwapPoints: () => void;
  onStartMapPick: (mode: Exclude<MapPickMode, 'none'>) => void;
  onCancelMapPick: () => void;
  onUseGpsForOrigin: () => void;
  onUseGpsForDestination: () => void;
  onSelectItinerary: (id: string) => void;
  onSelectStation: (stationId: string) => void;
}

interface PointInputProps {
  id: string;
  label: string;
  placeholder: string;
  value: RoutePoint | null;
  dataset: RenfeStaticDataset;
  isPickingOnMap: boolean;
  geolocating: boolean;
  onSelect: (point: RoutePoint | null) => void;
  onUseGps: () => void;
  onToggleMapPick: () => void;
}

const RoutePointInput: React.FC<PointInputProps> = ({
  id,
  label,
  placeholder,
  value,
  dataset,
  isPickingOnMap,
  geolocating,
  onSelect,
  onUseGps,
  onToggleMapPick,
}) => {
  const [query, setQuery] = useState(value?.label ?? '');
  const [focused, setFocused] = useState(false);
  const [onlineItems, setOnlineItems] = useState<MadridPlaceSuggestion[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(value?.label ?? '');
  }, [value?.label, value?.lat, value?.lon]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (!focused || query.trim().length < 3 || (value && query === value.label)) {
      setOnlineItems([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const streets = await searchOnlineMadridStreets(query, controller.signal);
      if (!controller.signal.aborted) {
        setOnlineItems(streets);
      }
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [focused, query, value]);

  const localItems = useMemo(
    () => searchLocalMadridPlaces(query, dataset, 6),
    [query, dataset]
  );

  const suggestions = useMemo(() => {
    const seen = new Set<string>();
    const combined: MadridPlaceSuggestion[] = [];
    for (const item of [...localItems, ...onlineItems]) {
      const key = `${item.point.label.toLowerCase()}-${item.point.lat.toFixed(3)}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(item);
      }
    }
    return combined.slice(0, 8);
  }, [localItems, onlineItems]);

  return (
    <div ref={containerRef} className="relative">
      <label
        htmlFor={id}
        className="block text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 mb-1"
      >
        {label}
      </label>

      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            id={id}
            type="text"
            value={query}
            onFocus={() => setFocused(true)}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              setFocused(true);
              if (!next.trim() && value) {
                onSelect(null);
              }
            }}
            placeholder={placeholder}
            autoComplete="off"
            className="w-full min-h-[44px] rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0f0f0f] pl-3 pr-8 text-xs font-medium text-neutral-950 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                onSelect(null);
                setOnlineItems([]);
              }}
              aria-label={`Limpiar ${label.toLowerCase()}`}
              className="h-8 w-8 flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onUseGps}
          disabled={geolocating}
          title="Usar mi ubicación GPS"
          aria-label={`Usar GPS para ${label.toLowerCase()}`}
          className="h-11 w-11 shrink-0 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#1c1c1c] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition disabled:opacity-50"
        >
          <Navigation className={`h-4 w-4 ${geolocating ? 'animate-pulse' : ''}`} strokeWidth={2} />
        </button>

        <button
          type="button"
          onClick={onToggleMapPick}
          title="Señalar en mapa"
          aria-label={`Señalar ${label.toLowerCase()} en mapa`}
          aria-pressed={isPickingOnMap}
          className={`h-11 w-11 shrink-0 flex items-center justify-center rounded-xl border transition active:scale-[0.98] ${
            isPickingOnMap
              ? 'border-neutral-900 dark:border-white bg-neutral-900 dark:bg-white text-white dark:text-neutral-950'
              : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#1c1c1c] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
        >
          <Crosshair className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>

      {focused && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-[68px] z-40 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] shadow-2xl max-h-60 overflow-y-auto native-scroll divide-y divide-neutral-200 dark:divide-neutral-800">
          {suggestions.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.point);
                setQuery(item.point.label);
                setFocused(false);
              }}
              className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <MapPin className="h-3.5 w-3.5 text-neutral-400 shrink-0" strokeWidth={2} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-neutral-950 dark:text-white truncate">
                    {item.point.label}
                  </div>
                  {item.point.subtitle && (
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      {item.point.subtitle}
                    </div>
                  )}
                </div>
              </div>
              <span className="text-[10px] font-medium text-neutral-400 shrink-0">
                {item.kindLabel}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const RoutePlannerPanel: React.FC<RoutePlannerPanelProps> = ({
  dataset,
  origin,
  destination,
  mapPickMode,
  itineraries,
  selectedItineraryId,
  geolocating,
  onChangeOrigin,
  onChangeDestination,
  onSwapPoints,
  onStartMapPick,
  onCancelMapPick,
  onUseGpsForOrigin,
  onUseGpsForDestination,
  onSelectItinerary,
  onSelectStation,
}) => {
  const [expandedLegs, setExpandedLegs] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selectedItinerary = useMemo(
    () =>
      itineraries.find((it) => it.id === selectedItineraryId) ?? itineraries[0] ?? null,
    [itineraries, selectedItineraryId]
  );

  const handleShareItinerary = async (itinerary: PlannedItinerary) => {
    if (!origin || !destination) return;
    const summary = formatItinerarySummaryText(itinerary, origin, destination);

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Ruta ${origin.label} → ${destination.label} · Trenes by XivIoT`,
          text: summary,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }

    try {
      await navigator.clipboard.writeText(summary);
      setCopiedId(itinerary.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="flex flex-col">
      {/* Madrid Door-to-Door Origin & Destination Inputs */}
      <section className="px-4 py-3.5 border-b border-neutral-200 dark:border-neutral-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-neutral-950 dark:text-white">
              Cómo llegar en Madrid
            </h2>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Cercanías, Metro y Metro Ligero puerta a puerta
            </p>
          </div>
          <button
            type="button"
            onClick={onSwapPoints}
            disabled={!origin && !destination}
            aria-label="Intercambiar origen y destino"
            className="h-11 w-11 shrink-0 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition disabled:opacity-40"
          >
            <ArrowUpDown className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        {mapPickMode !== 'none' && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-neutral-900 dark:border-white bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 px-3 py-2 text-xs font-medium">
            <span className="truncate">
              Toca el mapa para fijar el{' '}
              {mapPickMode === 'origin' ? 'origen' : 'destino'}
            </span>
            <button
              type="button"
              onClick={onCancelMapPick}
              className="shrink-0 underline font-semibold"
            >
              Cancelar
            </button>
          </div>
        )}

        <RoutePointInput
          id="route-origin-input"
          label="Origen"
          placeholder="Parada, calle o lugar en Madrid…"
          value={origin}
          dataset={dataset}
          isPickingOnMap={mapPickMode === 'origin'}
          geolocating={geolocating}
          onSelect={onChangeOrigin}
          onUseGps={onUseGpsForOrigin}
          onToggleMapPick={() =>
            mapPickMode === 'origin' ? onCancelMapPick() : onStartMapPick('origin')
          }
        />

        <RoutePointInput
          id="route-destination-input"
          label="Destino"
          placeholder="Parada, calle o lugar en Madrid…"
          value={destination}
          dataset={dataset}
          isPickingOnMap={mapPickMode === 'destination'}
          geolocating={geolocating}
          onSelect={onChangeDestination}
          onUseGps={onUseGpsForDestination}
          onToggleMapPick={() =>
            mapPickMode === 'destination'
              ? onCancelMapPick()
              : onStartMapPick('destination')
          }
        />
      </section>

      {/* Results Section */}
      {!origin || !destination ? (
        <div className="px-5 py-8 text-center space-y-2">
          <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Elige origen y destino para calcular tu ruta
          </p>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
            Puedes buscar una estación o calle de Madrid, usar tu GPS o pulsar el icono de mira para señalar cualquier punto directamente en el mapa.
          </p>
        </div>
      ) : itineraries.length === 0 ? (
        <div className="px-5 py-8 text-center space-y-2">
          <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
            No encontramos ruta en transporte ferroviario
          </p>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
            Asegúrate de que ambos puntos están dentro del área de Madrid cubierta por Cercanías, Metro o Metro Ligero (máx. 2 transbordos).
          </p>
        </div>
      ) : (
        <div className="flex flex-col">
          {/* Up to 3 Alternative Option Cards */}
          <section className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                Alternativas ({itineraries.length})
              </span>
              {selectedItinerary && (
                <button
                  type="button"
                  onClick={() => handleShareItinerary(selectedItinerary)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 px-2.5 py-1 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
                >
                  {copiedId === selectedItinerary.id ? (
                    <>
                      <Check className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>Compartir ruta</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="space-y-2">
              {itineraries.map((itin) => {
                const isSelected = selectedItinerary?.id === itin.id;
                const transitLegs = itin.legs.filter((l) => l.type === 'transit');
                return (
                  <button
                    key={itin.id}
                    type="button"
                    onClick={() => onSelectItinerary(itin.id)}
                    className={`w-full min-h-[60px] rounded-2xl border p-3 text-left transition active:scale-[0.99] ${
                      isSelected
                        ? 'border-neutral-900 dark:border-white bg-neutral-100/90 dark:bg-[#1f1f1f]'
                        : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] hover:bg-neutral-50 dark:hover:bg-neutral-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-neutral-900 dark:bg-white text-white dark:text-neutral-950">
                          {itin.badge}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {transitLegs.map((leg, i) => (
                            <React.Fragment key={`${leg.lineId}-${i}`}>
                              {i > 0 && (
                                <span className="text-[11px] text-neutral-400">→</span>
                              )}
                              <ServiceBadge
                                service={leg.service}
                                code={leg.lineCode}
                                compact
                              />
                            </React.Fragment>
                          ))}
                        </div>
                      </div>

                      <span className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white shrink-0">
                        {formatDurationMinutes(itin.totalMin)}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num">
                      <span>
                        {itin.transfers === 0
                          ? 'Sin transbordos'
                          : `${itin.transfers} ${itin.transfers === 1 ? 'transbordo' : 'transbordos'}`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {itin.walkMin} min a pie ({formatDistance(itin.walkMeters)})
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Step-by-step Detail for Selected Itinerary */}
          {selectedItinerary && (
            <section className="px-4 py-3.5 space-y-2.5">
              <h3 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                Detalle del recorrido
              </h3>

              <div className="space-y-2.5">
                {selectedItinerary.legs.map((leg, idx) => {
                  if (leg.type === 'walk') {
                    return (
                      <div
                        key={`walk-${idx}`}
                        className="flex items-start gap-3 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50/70 dark:bg-[#141414] px-3 py-2.5"
                      >
                        <div className="h-8 w-8 rounded-lg bg-neutral-200/80 dark:bg-neutral-800 flex items-center justify-center shrink-0 mt-0.5">
                          <Footprints
                            className="h-4 w-4 text-neutral-700 dark:text-neutral-300"
                            strokeWidth={2}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                              A pie · {formatDistance(leg.distanceMeters)}
                            </span>
                            <span className="font-mono-num text-xs font-bold text-neutral-700 dark:text-neutral-300 shrink-0">
                              {leg.durationMin} min
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            {leg.fromLabel} → {leg.toLabel}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const expandKey = `${selectedItinerary.id}-${idx}`;
                  const isExpanded = Boolean(expandedLegs[expandKey]);

                  return (
                    <div
                      key={`transit-${leg.lineId}-${idx}`}
                      className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <ServiceBadge
                            service={leg.service}
                            code={leg.lineCode}
                            compact
                          />
                          <span className="text-xs font-bold text-neutral-950 dark:text-white truncate">
                            {leg.directionLabel}
                          </span>
                        </div>
                        <span className="font-mono-num text-xs font-bold text-neutral-950 dark:text-white shrink-0">
                          {leg.durationMin} min
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-500 dark:text-neutral-400">
                            Sube en
                          </span>
                          <button
                            type="button"
                            onClick={() => onSelectStation(leg.boardStationId)}
                            className="font-semibold text-neutral-950 dark:text-white hover:underline text-right truncate"
                          >
                            {leg.boardStationName}
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-500 dark:text-neutral-400">
                            Baja en
                          </span>
                          <button
                            type="button"
                            onClick={() => onSelectStation(leg.alightStationId)}
                            className="font-semibold text-neutral-950 dark:text-white hover:underline text-right truncate"
                          >
                            {leg.alightStationName}
                          </button>
                        </div>
                      </div>

                      <div className="pt-1 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                        <span className="font-mono-num">
                          {leg.stopCount} {leg.stopCount === 1 ? 'parada' : 'paradas'} · espera ~
                          {leg.waitMin} min
                        </span>

                        {leg.intermediateStops.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLegs((prev) => ({
                                ...prev,
                                [expandKey]: !prev[expandKey],
                              }))
                            }
                            className="inline-flex items-center gap-1 font-medium text-neutral-700 dark:text-neutral-300 hover:underline"
                          >
                            <span>
                              {leg.intermediateStops.length} intermedias
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" strokeWidth={2} />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
                            )}
                          </button>
                        )}
                      </div>

                      {isExpanded && leg.intermediateStops.length > 0 && (
                        <ul className="pl-3 border-l border-neutral-200 dark:border-neutral-700 space-y-1 text-[11px] text-neutral-600 dark:text-neutral-400">
                          {leg.intermediateStops.map((stopName, sIdx) => (
                            <li key={`${stopName}-${sIdx}`}>{stopName}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
