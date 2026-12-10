import { useCallback, useEffect, useState } from 'react';
import type { FavoriteRoute, FavoriteStation } from '../types/rail';

const STATIONS_KEY = 'trenes-fav-stations-v1';
const ROUTES_KEY = 'trenes-fav-routes-v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function useFavorites() {
  const [favoriteStations, setFavoriteStations] = useState<FavoriteStation[]>(() =>
    readJson<FavoriteStation[]>(STATIONS_KEY, [])
  );
  const [favoriteRoutes, setFavoriteRoutes] = useState<FavoriteRoute[]>(() =>
    readJson<FavoriteRoute[]>(ROUTES_KEY, [])
  );

  useEffect(() => {
    try {
      localStorage.setItem(STATIONS_KEY, JSON.stringify(favoriteStations));
    } catch {
      // ignore storage quota errors
    }
  }, [favoriteStations]);

  useEffect(() => {
    try {
      localStorage.setItem(ROUTES_KEY, JSON.stringify(favoriteRoutes));
    } catch {
      // ignore storage quota errors
    }
  }, [favoriteRoutes]);

  const isStationFavorite = useCallback(
    (stationId: string) => favoriteStations.some((f) => f.stationId === stationId),
    [favoriteStations]
  );

  const toggleFavoriteStation = useCallback((stationId: string, label?: string) => {
    setFavoriteStations((prev) => {
      const exists = prev.some((f) => f.stationId === stationId);
      if (exists) {
        return prev.filter((f) => f.stationId !== stationId);
      }
      const cleanLabel = label?.trim().slice(0, 24);
      return [
        {
          id: `st-${stationId}`,
          stationId,
          label: cleanLabel || undefined,
          createdAt: Date.now(),
        },
        ...prev,
      ];
    });
  }, []);

  const updateStationLabel = useCallback((stationId: string, label: string) => {
    const clean = label.trim().slice(0, 24);
    setFavoriteStations((prev) =>
      prev.map((f) => (f.stationId === stationId ? { ...f, label: clean || undefined } : f))
    );
  }, []);

  const isRouteFavorite = useCallback(
    (lineId: string, fromStationId: string, toStationId: string) =>
      favoriteRoutes.some(
        (r) =>
          r.lineId === lineId &&
          r.fromStationId === fromStationId &&
          r.toStationId === toStationId
      ),
    [favoriteRoutes]
  );

  const toggleFavoriteRoute = useCallback(
    (lineId: string, fromStationId: string, toStationId: string, label?: string) => {
      setFavoriteRoutes((prev) => {
        const exists = prev.some(
          (r) =>
            r.lineId === lineId &&
            r.fromStationId === fromStationId &&
            r.toStationId === toStationId
        );
        if (exists) {
          return prev.filter(
            (r) =>
              !(
                r.lineId === lineId &&
                r.fromStationId === fromStationId &&
                r.toStationId === toStationId
              )
          );
        }
        const cleanLabel = label?.trim().slice(0, 24);
        return [
          {
            id: `rt-${lineId}-${fromStationId}-${toStationId}`,
            lineId,
            fromStationId,
            toStationId,
            label: cleanLabel || undefined,
            createdAt: Date.now(),
          },
          ...prev,
        ];
      });
    },
    []
  );

  const updateRouteLabel = useCallback((routeId: string, label: string) => {
    const clean = label.trim().slice(0, 24);
    setFavoriteRoutes((prev) =>
      prev.map((r) => (r.id === routeId ? { ...r, label: clean || undefined } : r))
    );
  }, []);

  const removeFavoriteRoute = useCallback((routeId: string) => {
    setFavoriteRoutes((prev) => prev.filter((r) => r.id !== routeId));
  }, []);

  return {
    favoriteStations,
    favoriteRoutes,
    isStationFavorite,
    toggleFavoriteStation,
    updateStationLabel,
    isRouteFavorite,
    toggleFavoriteRoute,
    updateRouteLabel,
    removeFavoriteRoute,
  };
}
