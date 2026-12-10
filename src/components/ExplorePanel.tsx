import { ArrowRight, ChevronRight, MapPin, Navigation, Star } from 'lucide-react';
import React, { useMemo } from 'react';
import type {
  FavoriteRoute,
  FavoriteStation,
  RailLine,
  RailStation,
  RealtimeSnapshot,
  RenfeStaticDataset,
} from '../types/rail';
import { getStationDepartures } from '../services/scheduleEngine';
import {
  calculateDistanceMeters,
  formatClockTime,
  formatDistance,
  SERVICE_BG_CLASS,
  SERVICE_LABELS,
} from '../utils/geo';
import { ServiceBadge } from './ServiceBadge';

interface ExplorePanelProps {
  dataset: RenfeStaticDataset;
  visibleStations: RailStation[];
  realtime: RealtimeSnapshot | null;
  userLocation: { lat: number; lon: number } | null;
  geolocating: boolean;
  geoError: string | null;
  favoriteStations: FavoriteStation[];
  favoriteRoutes: FavoriteRoute[];
  onRequestGeolocation: () => void;
  onSelectStation: (stationId: string) => void;
  onSelectFavoriteRoute: (route: FavoriteRoute) => void;
  onOpenFavoritesTab: () => void;
}

export const ExplorePanel: React.FC<ExplorePanelProps> = ({
  dataset,
  visibleStations,
  realtime,
  userLocation,
  geolocating,
  geoError,
  favoriteStations,
  favoriteRoutes,
  onRequestGeolocation,
  onSelectStation,
  onSelectFavoriteRoute,
  onOpenFavoritesTab,
}) => {
  const stationMap = useMemo(
    () => new Map(dataset.stations.map((s) => [s.id, s])),
    [dataset.stations]
  );
  const lineMap = useMemo(
    () => new Map<string, RailLine>(dataset.lines.map((l) => [l.id, l])),
    [dataset.lines]
  );

  const nearbyStations = useMemo(() => {
    const base = visibleStations.length > 0 ? visibleStations : dataset.stations;
    if (!userLocation) {
      return base.slice(0, 24).map((s) => ({ station: s, distanceMeters: null as number | null }));
    }
    return [...base]
      .map((station) => ({
        station,
        distanceMeters: calculateDistanceMeters(
          userLocation.lat,
          userLocation.lon,
          station.lat,
          station.lon
        ),
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 24);
  }, [visibleStations, dataset.stations, userLocation]);

  const favStationPreviews = useMemo(() => {
    const now = new Date();
    return favoriteStations.slice(0, 3).map((fav) => {
      const station = stationMap.get(fav.stationId);
      const nextDeps = station
        ? getStationDepartures(dataset, station.id, realtime, now, 2)
        : [];
      return { fav, station, nextDeps };
    });
  }, [favoriteStations, stationMap, dataset, realtime]);

  return (
    <div className="flex flex-col">
      {/* Quick favorites shortcuts */}
      {(favStationPreviews.length > 0 || favoriteRoutes.length > 0) && (
        <section className="px-4 py-3.5 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              Accesos rápidos
            </h2>
            <button
              type="button"
              onClick={onOpenFavoritesTab}
              className="text-xs font-medium text-neutral-900 dark:text-neutral-100 hover:underline min-h-[32px] px-1"
            >
              Ver todos
            </button>
          </div>

          <div className="space-y-2">
            {favStationPreviews.map(({ fav, station, nextDeps }) => {
              if (!station) return null;
              const firstDep = nextDeps[0];
              return (
                <button
                  key={fav.id}
                  type="button"
                  onClick={() => onSelectStation(station.id)}
                  className="w-full min-h-[48px] flex items-center justify-between gap-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] px-3 py-2.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Star className="h-3.5 w-3.5 shrink-0 fill-current text-neutral-900 dark:text-white" strokeWidth={2} />
                      <span className="text-sm font-semibold text-neutral-950 dark:text-white truncate">
                        {fav.label ? `${fav.label} · ${station.name}` : station.name}
                      </span>
                    </div>
                    {firstDep ? (
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400 truncate">
                        <ServiceBadge service={firstDep.service} code={firstDep.lineCode} compact />
                        <span className="truncate">{firstDep.headsign}</span>
                      </div>
                    ) : (
                      <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                        {station.nucleo}
                      </div>
                    )}
                  </div>
                  {firstDep && (
                    <div className="text-right shrink-0">
                      <div className="font-mono-num text-sm font-bold text-neutral-950 dark:text-white">
                        {formatClockTime(firstDep.estimatedTime)}
                      </div>
                      <div className="font-mono-num text-[11px] text-neutral-500 dark:text-neutral-400">
                        {firstDep.isImminent ? 'Inminente' : `${firstDep.minutesRemaining} min`}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}

            {favoriteRoutes.slice(0, 2).map((route) => {
              const line = lineMap.get(route.lineId);
              const fromSt = stationMap.get(route.fromStationId);
              const toSt = stationMap.get(route.toStationId);
              if (!line || !fromSt || !toSt) return null;
              return (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => onSelectFavoriteRoute(route)}
                  className="w-full min-h-[48px] flex items-center justify-between gap-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <ServiceBadge service={line.service} code={line.code} compact />
                      <span className="text-xs font-semibold text-neutral-950 dark:text-white truncate">
                        {route.label ?? 'Trayecto guardado'}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-400 truncate">
                      <span className="truncate">{fromSt.name}</span>
                      <ArrowRight className="h-3 w-3 shrink-0" strokeWidth={2} />
                      <span className="truncate">{toSt.name}</span>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-neutral-400 shrink-0" strokeWidth={2} />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Geolocation bar + Nearby Stations */}
      <section className="px-4 pt-3.5 pb-2">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-neutral-950 dark:text-white">
              {userLocation ? 'Estaciones cercanas' : 'Estaciones destacadas'}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {userLocation
                ? 'Ordenadas por distancia real (Haversine)'
                : 'Activa tu ubicación para ordenar por cercanía'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRequestGeolocation}
            disabled={geolocating}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 px-3 py-2 text-xs font-semibold hover:bg-neutral-800 dark:hover:bg-neutral-200 active:scale-[0.98] transition shrink-0 whitespace-nowrap disabled:opacity-60"
          >
            <Navigation className="h-3.5 w-3.5" strokeWidth={2} />
            <span>{geolocating ? 'Ubicando…' : userLocation ? 'Actualizar' : 'Cerca de mí'}</span>
          </button>
        </div>

        {geoError && (
          <p className="mb-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-700 dark:text-neutral-300">
            {geoError}
          </p>
        )}
      </section>

      <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
        {nearbyStations.map(({ station, distanceMeters }) => (
          <button
            key={station.id}
            type="button"
            onClick={() => onSelectStation(station.id)}
            className="w-full min-h-[56px] flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 active:scale-[0.99] transition"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="h-9 w-9 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0">
                <MapPin className="h-4 w-4 text-neutral-700 dark:text-neutral-300" strokeWidth={2} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-neutral-950 dark:text-white truncate">
                  {station.name}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  <span>{station.nucleo}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    {station.services.map((srv) => (
                      <span
                        key={srv}
                        className={`inline-block h-2 w-2 rounded-full ${SERVICE_BG_CLASS[srv]}`}
                        title={SERVICE_LABELS[srv]}
                      />
                    ))}
                    <span>
                      {station.services.map((s) => SERVICE_LABELS[s]).join(' / ')}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {distanceMeters !== null && (
                <span className="font-mono-num text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  {formatDistance(distanceMeters)}
                </span>
              )}
              <ChevronRight className="h-4 w-4 text-neutral-400" strokeWidth={2} />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
