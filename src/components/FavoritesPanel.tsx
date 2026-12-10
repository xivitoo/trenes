import { ArrowRight, Check, Pencil, Star, Trash2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  FavoriteLabelPreset,
  FavoriteRoute,
  FavoriteStation,
  RealtimeSnapshot,
  RenfeStaticDataset,
} from '../types/rail';
import { getStationDepartures } from '../services/scheduleEngine';
import { formatClockTime } from '../utils/geo';
import { ServiceBadge } from './ServiceBadge';

const PRESET_LABELS: FavoriteLabelPreset[] = ['Casa', 'Trabajo', 'Uni'];

interface FavoritesPanelProps {
  dataset: RenfeStaticDataset;
  realtime: RealtimeSnapshot | null;
  favoriteStations: FavoriteStation[];
  favoriteRoutes: FavoriteRoute[];
  onSelectStation: (stationId: string) => void;
  onSelectFavoriteRoute: (route: FavoriteRoute) => void;
  onRemoveStation: (stationId: string) => void;
  onUpdateStationLabel: (stationId: string, label: string) => void;
  onRemoveRoute: (routeId: string) => void;
  onUpdateRouteLabel: (routeId: string, label: string) => void;
}

export const FavoritesPanel: React.FC<FavoritesPanelProps> = ({
  dataset,
  realtime,
  favoriteStations,
  favoriteRoutes,
  onSelectStation,
  onSelectFavoriteRoute,
  onRemoveStation,
  onUpdateStationLabel,
  onRemoveRoute,
  onUpdateRouteLabel,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState('');

  const stationMap = useMemo(
    () => new Map(dataset.stations.map((s) => [s.id, s])),
    [dataset.stations]
  );
  const lineMap = useMemo(
    () => new Map(dataset.lines.map((l) => [l.id, l])),
    [dataset.lines]
  );

  const startEdit = (id: string, current?: string) => {
    setEditingId(id);
    setDraftLabel(current ?? '');
  };

  if (favoriteStations.length === 0 && favoriteRoutes.length === 0) {
    return (
      <div className="px-6 py-12 text-center">
        <div className="mx-auto h-11 w-11 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] flex items-center justify-center mb-3">
          <Star className="h-5 w-5 text-neutral-500" strokeWidth={2} />
        </div>
        <h2 className="text-sm font-semibold text-neutral-950 dark:text-white">
          Sin favoritos guardados
        </h2>
        <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Guarda tus estaciones habituales o trayectos entre paradas para ver sus próximas salidas al instante y etiquetarlos como Casa, Trabajo o Uni.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col divide-y divide-neutral-200 dark:divide-neutral-800">
      {favoriteStations.length > 0 && (
        <section className="py-2">
          <div className="px-4 py-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            Estaciones favoritas
          </div>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {favoriteStations.map((fav) => {
              const station = stationMap.get(fav.stationId);
              if (!station) return null;
              const nextDeps = getStationDepartures(dataset, station.id, realtime, new Date(), 2);
              const isEditing = editingId === fav.id;

              return (
                <div key={fav.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectStation(station.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-neutral-950 dark:text-white truncate">
                          {station.name}
                        </span>
                        {fav.label && (
                          <span className="font-mono-num text-[11px] font-semibold px-1.5 py-0.5 rounded bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 shrink-0">
                            {fav.label}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        {station.nucleo} · Cód. {station.code}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          isEditing ? setEditingId(null) : startEdit(fav.id, fav.label)
                        }
                        aria-label="Editar etiqueta"
                        className="h-11 w-11 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                      >
                        <Pencil className="h-4 w-4" strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveStation(station.id)}
                        aria-label="Quitar estación favorita"
                        className="h-11 w-11 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={2} />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] p-2.5 space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {PRESET_LABELS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              onUpdateStationLabel(station.id, preset);
                              setEditingId(null);
                            }}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-medium text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          onUpdateStationLabel(station.id, draftLabel);
                          setEditingId(null);
                        }}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="text"
                          maxLength={24}
                          value={draftLabel}
                          onChange={(e) => setDraftLabel(e.target.value)}
                          placeholder="Etiqueta personalizada (máx. 24)"
                          className="flex-1 min-h-[40px] rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-xs text-neutral-950 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
                        />
                        <button
                          type="submit"
                          aria-label="Guardar etiqueta"
                          className="h-10 w-10 flex items-center justify-center rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 shrink-0"
                        >
                          <Check className="h-4 w-4" strokeWidth={2} />
                        </button>
                      </form>
                    </div>
                  )}

                  {nextDeps.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {nextDeps.map((dep) => (
                        <div
                          key={dep.tripId}
                          className="flex items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-400"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ServiceBadge service={dep.service} code={dep.lineCode} compact />
                            <span className="truncate">{dep.headsign}</span>
                          </div>
                          <span className="font-mono-num font-semibold text-neutral-950 dark:text-white shrink-0">
                            {formatClockTime(dep.estimatedTime)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {favoriteRoutes.length > 0 && (
        <section className="py-2">
          <div className="px-4 py-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            Trayectos guardados
          </div>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {favoriteRoutes.map((route) => {
              const line = lineMap.get(route.lineId);
              const fromSt = stationMap.get(route.fromStationId);
              const toSt = stationMap.get(route.toStationId);
              if (!line || !fromSt || !toSt) return null;
              const isEditing = editingId === route.id;

              return (
                <div key={route.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectFavoriteRoute(route)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <ServiceBadge service={line.service} code={line.code} compact />
                        {route.label && (
                          <span className="font-mono-num text-[11px] font-semibold px-1.5 py-0.5 rounded bg-neutral-900 dark:bg-white text-white dark:text-neutral-950">
                            {route.label}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-neutral-950 dark:text-white truncate">
                        <span className="truncate">{fromSt.name}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-neutral-400" strokeWidth={2} />
                        <span className="truncate">{toSt.name}</span>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          isEditing ? setEditingId(null) : startEdit(route.id, route.label)
                        }
                        aria-label="Editar etiqueta del trayecto"
                        className="h-11 w-11 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                      >
                        <Pencil className="h-4 w-4" strokeWidth={2} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveRoute(route.id)}
                        aria-label="Eliminar trayecto favorito"
                        className="h-11 w-11 flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={2} />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] p-2.5 space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {PRESET_LABELS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              onUpdateRouteLabel(route.id, preset);
                              setEditingId(null);
                            }}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-medium text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          onUpdateRouteLabel(route.id, draftLabel);
                          setEditingId(null);
                        }}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="text"
                          maxLength={24}
                          value={draftLabel}
                          onChange={(e) => setDraftLabel(e.target.value)}
                          placeholder="Etiqueta personalizada (máx. 24)"
                          className="flex-1 min-h-[40px] rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 text-xs text-neutral-950 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
                        />
                        <button
                          type="submit"
                          aria-label="Guardar etiqueta"
                          className="h-10 w-10 flex items-center justify-center rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 shrink-0"
                        >
                          <Check className="h-4 w-4" strokeWidth={2} />
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
