import {
  ArrowLeft,
  Compass,
  GitBranch,
  MapPin,
  Route as RouteIcon,
  Search,
  Star,
  TrainFront,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExplorePanel } from './components/ExplorePanel';
import { FavoritesPanel } from './components/FavoritesPanel';
import { FloatingMapControls } from './components/FloatingMapControls';
import { IOSInstallModal } from './components/IOSInstallModal';
import { KofiFloatingToast, KofiFooterButton } from './components/KofiSupport';
import { LineDetailPanel } from './components/LineDetailPanel';
import { LinesPanel } from './components/LinesPanel';
import { MobileBottomSheet, type SheetSnap } from './components/MobileBottomSheet';
import { QuickSearchModal } from './components/QuickSearchModal';
import { RailMap } from './components/RailMap';
import { RoutePlannerPanel } from './components/RoutePlannerPanel';
import { ServiceBadge } from './components/ServiceBadge';
import { StationDetailPanel } from './components/StationDetailPanel';
import { TrainDetailPanel } from './components/TrainDetailPanel';
import { useDynamicSEO } from './hooks/useDynamicSEO';
import { useFavorites } from './hooks/useFavorites';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useTheme } from './hooks/useTheme';
import { fetchRealtimeSnapshot } from './services/gtfsRealtime';
import { loadStaticCatalog } from './services/idb';
import { reverseGeocodeMadridPoint } from './services/madridPlaces';
import { planMadridRoutes } from './services/routePlanner';
import {
  filterAlerts,
  filterStationsAndLines,
  getActiveTrainDetail,
  getActiveVehiclesForLine,
} from './services/scheduleEngine';
import type {
  ActiveTab,
  CercaniasNucleo,
  DetailView,
  Direction,
  FavoriteRoute,
  MapPickMode,
  RailStation,
  RealtimeSnapshot,
  RenfeStaticDataset,
  RoutePoint,
  ServiceFilter,
} from './types/rail';

const REALTIME_POLL_MS = 60_000;

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    canShowInstallButton,
    showIOSModal,
    setShowIOSModal,
    triggerInstall,
  } = usePWAInstall();

  const {
    favoriteStations,
    favoriteRoutes,
    isStationFavorite,
    toggleFavoriteStation,
    updateStationLabel,
    isRouteFavorite,
    toggleFavoriteRoute,
    updateRouteLabel,
    removeFavoriteRoute,
  } = useFavorites();

  const [dataset, setDataset] = useState<RenfeStaticDataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [realtime, setRealtime] = useState<RealtimeSnapshot | null>(null);
  const [refreshingRt, setRefreshingRt] = useState(false);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('explorar');
  const [detailView, setDetailView] = useState<DetailView>({ type: 'none' });
  const [nucleo, setNucleo] = useState<CercaniasNucleo>('Todos');
  const [serviceFilter, setServiceFilter] = useState<ServiceFilter>('all');

  const [sidebarQuery, setSidebarQuery] = useState('');
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [mobileSnap, setMobileSnap] = useState<SheetSnap>('min');
  const [centerTrigger, setCenterTrigger] = useState(0);

  // Line detail direction & A/B trip calculator state
  const [lineDirection, setLineDirection] = useState<Direction>('ida');
  const [tripFromId, setTripFromId] = useState<string | null>(null);
  const [tripToId, setTripToId] = useState<string | null>(null);

  // Geolocation state
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [geolocating, setGeolocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Madrid door-to-door route planner ("Cómo llegar") state
  const [routeOrigin, setRouteOrigin] = useState<RoutePoint | null>(null);
  const [routeDestination, setRouteDestination] = useState<RoutePoint | null>(null);
  const [mapPickMode, setMapPickMode] = useState<MapPickMode>('none');
  const [selectedItineraryId, setSelectedItineraryId] = useState<string | null>(null);

  // Live clock tick for deterministic fallback updates every 20s
  const [clockTick, setClockTick] = useState<number>(() => Date.now());

  useDynamicSEO(detailView, dataset);

  // Network connectivity listener
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Load IndexedDB / static catalog + parse URL params
  useEffect(() => {
    let active = true;
    loadStaticCatalog()
      .then((data) => {
        if (!active) return;
        setDataset(data);

        const params = new URLSearchParams(window.location.search);
        const stParam = params.get('estacion');
        const lnParam = params.get('linea');
        const trParam = params.get('tren');

        if (stParam && data.stations.some((s) => s.id === stParam)) {
          setDetailView({ type: 'station', stationId: stParam });
          setMobileSnap('mid');
        } else if (lnParam && data.lines.some((l) => l.id === lnParam)) {
          setDetailView({ type: 'line', lineId: lnParam });
          setActiveTab('lineas');
          setMobileSnap('mid');
        } else if (trParam) {
          setDetailView({ type: 'train', tripId: trParam });
          setMobileSnap('mid');
        }
      })
      .catch(() => {
        if (active) {
          setLoadError('No se pudo cargar el catálogo ferroviario local.');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const refreshRealtime = useCallback(async () => {
    setRefreshingRt(true);
    try {
      const snap = await fetchRealtimeSnapshot();
      setRealtime(snap);
      setClockTick(Date.now());
    } finally {
      setRefreshingRt(false);
    }
  }, []);

  // Initial GTFS-RT fetch + 20s polling while station/train view is open (or active online)
  useEffect(() => {
    void refreshRealtime();
    const shouldPollFaster =
      detailView.type === 'station' || detailView.type === 'train' || detailView.type === 'line';
    const intervalMs = shouldPollFaster ? REALTIME_POLL_MS : 60_000;

    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshRealtime();
      }
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [detailView.type, refreshRealtime]);

  const handleRequestGeolocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoError('Tu navegador no admite geolocalización.');
      return;
    }
    setGeolocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setGeolocating(false);
      },
      () => {
        setGeoError('No pudimos obtener tu ubicación. Revisa los permisos del navegador.');
        setGeolocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  const { stations: visibleStations, lines: visibleLines } = useMemo(() => {
    if (!dataset) return { stations: [], lines: [] };
    return filterStationsAndLines(dataset, serviceFilter, nucleo);
  }, [dataset, serviceFilter, nucleo]);

  const activeStation = useMemo(() => {
    if (!dataset || detailView.type !== 'station') return null;
    return dataset.stations.find((s) => s.id === detailView.stationId) ?? null;
  }, [dataset, detailView]);

  const activeLine = useMemo(() => {
    if (!dataset || detailView.type !== 'line') return null;
    return dataset.lines.find((l) => l.id === detailView.lineId) ?? null;
  }, [dataset, detailView]);

  const activeTrain = useMemo(() => {
    if (!dataset || detailView.type !== 'train') return null;
    return getActiveTrainDetail(dataset, detailView.tripId, realtime, new Date(clockTick));
  }, [dataset, detailView, realtime, clockTick]);

  const activeVehiclesOnLine = useMemo(() => {
    if (!dataset || !activeLine) return [];
    return getActiveVehiclesForLine(dataset, activeLine.id, realtime, new Date(clockTick));
  }, [dataset, activeLine, realtime, clockTick]);

  const visibleAlerts = useMemo(() => {
    if (!dataset || !realtime?.alerts.length) return [];
    const selectedLineId =
      detailView.type === 'line'
        ? detailView.lineId
        : activeTrain?.line.id ?? null;
    return filterAlerts(realtime.alerts, dataset, selectedLineId, nucleo);
  }, [dataset, realtime, detailView, activeTrain, nucleo]);

  const plannedItineraries = useMemo(() => {
    if (!dataset || !routeOrigin || !routeDestination) return [];
    return planMadridRoutes(dataset, routeOrigin, routeDestination, new Date(clockTick));
  }, [dataset, routeOrigin, routeDestination, clockTick]);

  const selectedItinerary = useMemo(() => {
    if (plannedItineraries.length === 0) return null;
    return (
      plannedItineraries.find((it) => it.id === selectedItineraryId) ??
      plannedItineraries[0]
    );
  }, [plannedItineraries, selectedItineraryId]);

  // Unified sidebar search autocomplete
  const sidebarSearchResults = useMemo(() => {
    if (!dataset) return null;
    const q = sidebarQuery.trim().toLowerCase();
    if (!q) return null;

    const stations = dataset.stations
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.nucleo.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q)
      )
      .slice(0, 6);

    const lines = dataset.lines
      .filter(
        (l) =>
          l.code.toLowerCase().includes(q) ||
          l.name.toLowerCase().includes(q) ||
          l.nucleo.toLowerCase().includes(q)
      )
      .slice(0, 5);

    const trains = dataset.schedules
      .filter(
        (tpl) =>
          tpl.trainPrefix.toLowerCase().includes(q) ||
          tpl.headsign.toLowerCase().includes(q)
      )
      .slice(0, 4)
      .map((tpl) => {
        const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
        const occMin = Math.min(
          tpl.lastDepartureMin,
          Math.ceil(Math.max(tpl.firstDepartureMin, nowMin) / tpl.headwayMin) * tpl.headwayMin
        );
        return {
          tripId: `${tpl.id}__D0__${occMin}`,
          label: `${tpl.trainPrefix} · ${tpl.headsign}`,
        };
      });

    return { stations, lines, trains };
  }, [dataset, sidebarQuery]);

  // Navigation handlers
  const handleSelectStation = useCallback((stationId: string) => {
    setDetailView({ type: 'station', stationId });
    setSidebarQuery('');
    if (window.innerWidth < 1024) setMobileSnap('mid');
  }, []);

  const handleSelectLine = useCallback((lineId: string) => {
    setDetailView({ type: 'line', lineId });
    setLineDirection('ida');
    setTripFromId(null);
    setTripToId(null);
    setSidebarQuery('');
    if (window.innerWidth < 1024) setMobileSnap('mid');
  }, []);

  const handleSelectTrain = useCallback((tripId: string) => {
    setDetailView({ type: 'train', tripId });
    setSidebarQuery('');
    if (window.innerWidth < 1024) setMobileSnap('mid');
  }, []);

  const handleSelectFavoriteRoute = useCallback((route: FavoriteRoute) => {
    setDetailView({ type: 'line', lineId: route.lineId });
    setLineDirection('ida');
    setTripFromId(route.fromStationId);
    setTripToId(route.toStationId);
    if (window.innerWidth < 1024) setMobileSnap('mid');
  }, []);

  const handleSelectLineMapStation = useCallback(
    (stationId: string) => {
      if (!activeLine) return;
      if (!tripFromId) {
        setTripFromId(stationId);
        return;
      }
      if (!tripToId && stationId !== tripFromId) {
        const order = lineDirection === 'ida' ? activeLine.stationsIda : activeLine.stationsVuelta;
        const iA = order.indexOf(tripFromId);
        const iB = order.indexOf(stationId);
        if (iA !== -1 && iB !== -1 && iB < iA) {
          setLineDirection((prev) => (prev === 'ida' ? 'vuelta' : 'ida'));
        }
        setTripToId(stationId);
        return;
      }
      setTripFromId(stationId);
      setTripToId(null);
    },
    [activeLine, tripFromId, tripToId, lineDirection]
  );

  const handleSwapTrip = useCallback(() => {
    setTripFromId(tripToId);
    setTripToId(tripFromId);
    setLineDirection((prev) => (prev === 'ida' ? 'vuelta' : 'ida'));
  }, [tripFromId, tripToId]);

  const handleResetHome = useCallback(() => {
    setDetailView({ type: 'none' });
    setActiveTab('explorar');
    setTripFromId(null);
    setTripToId(null);
    setMapPickMode('none');
    setSidebarQuery('');
    setCenterTrigger((c) => c + 1);
  }, []);

  const handleSwitchTab = useCallback((tab: ActiveTab) => {
    setActiveTab(tab);
    setDetailView({ type: 'none' });
    setMapPickMode('none');
    if (window.innerWidth < 1024) {
      setMobileSnap((prev) => (prev === 'min' ? 'mid' : prev));
    }
  }, []);

  const handleUseGpsForRoute = useCallback((target: 'origin' | 'destination') => {
    if (!navigator.geolocation) {
      setGeoError('Tu navegador no admite geolocalización.');
      return;
    }
    setGeolocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setUserLocation(coords);
        setGeolocating(false);
        const point: RoutePoint = {
          label: 'Mi ubicación actual',
          subtitle: `${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)}`,
          lat: coords.lat,
          lon: coords.lon,
          source: 'gps',
        };
        if (target === 'origin') setRouteOrigin(point);
        else setRouteDestination(point);
        setSelectedItineraryId(null);
      },
      () => {
        setGeoError('No pudimos obtener tu ubicación. Revisa los permisos del navegador.');
        setGeolocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  const handleStartMapPick = useCallback((mode: Exclude<MapPickMode, 'none'>) => {
    setMapPickMode(mode);
    if (window.innerWidth < 1024) {
      setMobileSnap('min');
    }
  }, []);

  const handlePickMapPoint = useCallback(
    (lat: number, lon: number, station?: RailStation) => {
      if (mapPickMode === 'none') return;
      const target = mapPickMode;
      const initialPoint: RoutePoint = station
        ? {
            label: station.name,
            subtitle: `Estación · ${station.code}`,
            lat: station.lat,
            lon: station.lon,
            stationId: station.id,
            source: 'station',
          }
        : {
            label: `Punto del mapa (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
            subtitle: 'Madrid',
            lat,
            lon,
            source: 'map',
          };

      if (target === 'origin') setRouteOrigin(initialPoint);
      else setRouteDestination(initialPoint);

      setSelectedItineraryId(null);
      setMapPickMode('none');
      if (window.innerWidth < 1024) {
        setMobileSnap('mid');
      }

      if (!station) {
        void reverseGeocodeMadridPoint(lat, lon).then((addr) => {
          if (!addr) return;
          const refined: RoutePoint = { ...initialPoint, label: addr };
          if (target === 'origin') {
            setRouteOrigin((prev) =>
              prev && prev.lat === lat && prev.lon === lon ? refined : prev
            );
          } else {
            setRouteDestination((prev) =>
              prev && prev.lat === lat && prev.lon === lon ? refined : prev
            );
          }
        });
      }
    },
    [mapPickMode]
  );

  const mobileSheetBottomPadding = useMemo(() => {
    if (typeof window === 'undefined') return 64;
    if (mobileSnap === 'min') return 128;
    if (mobileSnap === 'mid') return Math.round(window.innerHeight * 0.52);
    return Math.round(window.innerHeight * 0.78);
  }, [mobileSnap]);

  const mobileSheetHeader = useMemo(() => {
    if (activeStation) {
      return { title: activeStation.name, meta: `Cód. ${activeStation.code}` };
    }
    if (activeLine) {
      return {
        title: `${activeLine.code} · ${activeLine.name}`,
        meta: `${activeLine.stationsIda.length} est.`,
      };
    }
    if (activeTrain) {
      return {
        title: `Tren ${activeTrain.trainNumber}`,
        meta: activeTrain.delayMinutes > 0 ? `+${activeTrain.delayMinutes} min` : 'En hora',
      };
    }
    if (activeTab === 'lineas') {
      return { title: 'Líneas y corredores', meta: `${visibleLines.length} líneas` };
    }
    if (activeTab === 'rutas') {
      return {
        title: 'Cómo llegar · Madrid',
        meta:
          plannedItineraries.length > 0
            ? `${plannedItineraries[0].totalMin} min`
            : 'Puerta a puerta',
      };
    }
    if (activeTab === 'favoritos') {
      return {
        title: 'Favoritos',
        meta: `${favoriteStations.length + favoriteRoutes.length} guardados`,
      };
    }
    return { title: 'Explorar estaciones', meta: `${visibleStations.length} est.` };
  }, [
    activeStation,
    activeLine,
    activeTrain,
    activeTab,
    plannedItineraries,
    visibleLines.length,
    visibleStations.length,
    favoriteStations.length,
    favoriteRoutes.length,
  ]);

  const showOfflineBanner = !isOnline || Boolean(realtime?.proxyFailed);

  const panelBody = !dataset ? (
    <div className="p-6 space-y-3">
      {loadError ? (
        <p className="text-sm text-neutral-700 dark:text-neutral-300">{loadError}</p>
      ) : (
        <div className="space-y-3 animate-pulse">
          <div className="h-10 rounded-xl bg-neutral-200 dark:bg-neutral-800" />
          <div className="h-14 rounded-xl bg-neutral-200 dark:bg-neutral-800" />
          <div className="h-14 rounded-xl bg-neutral-200 dark:bg-neutral-800" />
        </div>
      )}
    </div>
  ) : detailView.type === 'station' && activeStation ? (
    <StationDetailPanel
      dataset={dataset}
      station={activeStation}
      realtime={realtime}
      refreshing={refreshingRt}
      isFavorite={isStationFavorite(activeStation.id)}
      onBack={() => setDetailView({ type: 'none' })}
      onToggleFavorite={() => toggleFavoriteStation(activeStation.id)}
      onRefreshRealtime={refreshRealtime}
      onSelectTrain={handleSelectTrain}
      onSelectLine={handleSelectLine}
    />
  ) : detailView.type === 'line' && activeLine ? (
    <LineDetailPanel
      dataset={dataset}
      line={activeLine}
      direction={lineDirection}
      tripFromId={tripFromId}
      tripToId={tripToId}
      activeVehicles={activeVehiclesOnLine}
      isRouteFavorite={
        Boolean(tripFromId && tripToId && isRouteFavorite(activeLine.id, tripFromId, tripToId))
      }
      onBack={() => setDetailView({ type: 'none' })}
      onChangeDirection={setLineDirection}
      onSetTripFrom={setTripFromId}
      onSetTripTo={setTripToId}
      onSwapTrip={handleSwapTrip}
      onClearTrip={() => {
        setTripFromId(null);
        setTripToId(null);
      }}
      onToggleFavoriteRoute={() => {
        if (tripFromId && tripToId) {
          toggleFavoriteRoute(activeLine.id, tripFromId, tripToId);
        }
      }}
      onSelectStation={handleSelectStation}
      onSelectTrain={handleSelectTrain}
    />
  ) : detailView.type === 'train' && activeTrain ? (
    <TrainDetailPanel
      train={activeTrain}
      refreshing={refreshingRt}
      onBack={() => setDetailView({ type: 'none' })}
      onCenterMap={() => setCenterTrigger((c) => c + 1)}
      onRefresh={refreshRealtime}
      onSelectStation={handleSelectStation}
      onSelectLine={handleSelectLine}
    />
  ) : activeTab === 'explorar' ? (
    <ExplorePanel
      dataset={dataset}
      visibleStations={visibleStations}
      realtime={realtime}
      userLocation={userLocation}
      geolocating={geolocating}
      geoError={geoError}
      favoriteStations={favoriteStations}
      favoriteRoutes={favoriteRoutes}
      onRequestGeolocation={handleRequestGeolocation}
      onSelectStation={handleSelectStation}
      onSelectFavoriteRoute={handleSelectFavoriteRoute}
      onOpenFavoritesTab={() => setActiveTab('favoritos')}
    />
  ) : activeTab === 'lineas' ? (
    <LinesPanel lines={visibleLines} onSelectLine={handleSelectLine} />
  ) : activeTab === 'rutas' ? (
    <RoutePlannerPanel
      dataset={dataset}
      origin={routeOrigin}
      destination={routeDestination}
      mapPickMode={mapPickMode}
      itineraries={plannedItineraries}
      selectedItineraryId={selectedItinerary?.id ?? null}
      geolocating={geolocating}
      onChangeOrigin={(pt) => {
        setRouteOrigin(pt);
        setSelectedItineraryId(null);
      }}
      onChangeDestination={(pt) => {
        setRouteDestination(pt);
        setSelectedItineraryId(null);
      }}
      onSwapPoints={() => {
        setRouteOrigin(routeDestination);
        setRouteDestination(routeOrigin);
        setSelectedItineraryId(null);
      }}
      onStartMapPick={handleStartMapPick}
      onCancelMapPick={() => setMapPickMode('none')}
      onUseGpsForOrigin={() => handleUseGpsForRoute('origin')}
      onUseGpsForDestination={() => handleUseGpsForRoute('destination')}
      onSelectItinerary={setSelectedItineraryId}
      onSelectStation={handleSelectStation}
    />
  ) : (
    <FavoritesPanel
      dataset={dataset}
      realtime={realtime}
      favoriteStations={favoriteStations}
      favoriteRoutes={favoriteRoutes}
      onSelectStation={handleSelectStation}
      onSelectFavoriteRoute={handleSelectFavoriteRoute}
      onRemoveStation={(stationId) => toggleFavoriteStation(stationId)}
      onUpdateStationLabel={updateStationLabel}
      onRemoveRoute={removeFavoriteRoute}
      onUpdateRouteLabel={updateRouteLabel}
    />
  );

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col lg:flex-row bg-neutral-100 dark:bg-[#0f0f0f] text-neutral-950 dark:text-neutral-100">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[410px] lg:shrink-0 lg:h-full border-r border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl z-30">
        {/* 1. Clean Top Header: left ONLY rounded square logo, right ONLY Volver a la Suite */}
        <header className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={handleResetHome}
            aria-label="Inicio de Trenes by XivIoT"
            className="h-11 w-11 rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 shrink-0 active:scale-[0.98] transition"
          >
            <img
              src={`${import.meta.env.BASE_URL}logo-nav.png`}
              alt="Trenes by XivIoT"
              className="h-full w-full object-cover grayscale-strict"
            />
          </button>

          <a
            href="https://xiviot.com/"
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] px-3.5 py-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span>Volver a la Suite</span>
          </a>
        </header>

        {/* 2. Unified Search Input */}
        <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 shrink-0 relative">
          <div className="relative">
            <Search
              className="h-4 w-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={2}
            />
            <input
              type="search"
              value={sidebarQuery}
              onChange={(e) => setSidebarQuery(e.target.value)}
              placeholder="Estación, línea (C-1, R2, AVE) o tren…"
              aria-label="Buscar estación, línea o tren"
              className="w-full min-h-[44px] rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0f0f0f] pl-9 pr-9 text-xs font-medium text-neutral-950 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
            />
            {sidebarQuery && (
              <button
                type="button"
                onClick={() => setSidebarQuery('')}
                aria-label="Limpiar búsqueda"
                className="h-9 w-9 flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" strokeWidth={2} />
              </button>
            )}
          </div>

          {/* Instant Autocomplete Overlay */}
          {sidebarSearchResults && (
            <div className="absolute left-4 right-4 top-[62px] z-40 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] shadow-2xl max-h-[360px] overflow-y-auto native-scroll divide-y divide-neutral-200 dark:divide-neutral-800">
              {sidebarSearchResults.lines.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => handleSelectLine(l.id)}
                  className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center gap-2.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <ServiceBadge service={l.service} code={l.code} compact />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-neutral-950 dark:text-white truncate">
                      {l.name}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      {l.nucleo}
                    </div>
                  </div>
                </button>
              ))}
              {sidebarSearchResults.stations.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handleSelectStation(st.id)}
                  className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center gap-2.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <MapPin className="h-4 w-4 text-neutral-500 shrink-0" strokeWidth={2} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-neutral-950 dark:text-white truncate">
                      {st.name}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Estación · {st.nucleo}
                    </div>
                  </div>
                </button>
              ))}
              {sidebarSearchResults.trains.map((tr) => (
                <button
                  key={tr.tripId}
                  type="button"
                  onClick={() => handleSelectTrain(tr.tripId)}
                  className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center gap-2.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <TrainFront className="h-4 w-4 text-neutral-500 shrink-0" strokeWidth={2} />
                  <span className="font-mono-num text-xs font-semibold text-neutral-950 dark:text-white truncate">
                    {tr.label}
                  </span>
                </button>
              ))}
              {sidebarSearchResults.lines.length === 0 &&
                sidebarSearchResults.stations.length === 0 &&
                sidebarSearchResults.trains.length === 0 && (
                  <div className="px-4 py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    Sin resultados para «{sidebarQuery}».
                  </div>
                )}
            </div>
          )}
        </div>

        {/* 3. Scrollable Central Body */}
        <div className="flex-1 overflow-y-auto native-scroll">{panelBody}</div>

        {/* 4. Fixed 4-Tab Bar */}
        <nav
          aria-label="Navegación principal"
          className="grid grid-cols-4 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171717] p-1.5 gap-1 shrink-0"
        >
          {(
            [
              { id: 'explorar', label: 'Explorar', icon: Compass },
              { id: 'lineas', label: 'Líneas', icon: GitBranch },
              { id: 'rutas', label: 'Cómo llegar', icon: RouteIcon },
              { id: 'favoritos', label: 'Favoritos', icon: Star },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id && detailView.type === 'none';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSwitchTab(tab.id)}
                className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-semibold transition active:scale-[0.98] whitespace-nowrap ${
                  active
                    ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950'
                    : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={2} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* 5. Discreet Footer with Ko-fi Donation */}
        <footer className="px-4 py-2.5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#121212] flex items-center justify-between gap-2 shrink-0">
          <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 truncate">
            Trenes by XivIoT
          </span>
          <KofiFooterButton />
        </footer>
      </aside>

      {/* Mobile Compact Top Header */}
      <header className="lg:hidden fixed inset-x-0 top-0 z-40 h-14 pt-safe px-3 flex items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl">
        <button
          type="button"
          onClick={handleResetHome}
          className="min-w-0 flex items-center gap-2 text-left"
        >
          <img
            src={`${import.meta.env.BASE_URL}logo-nav.png`}
            alt="Trenes by XivIoT"
            className="h-9 w-9 rounded-lg object-cover grayscale-strict border border-neutral-200 dark:border-neutral-800 shrink-0"
          />
          <span className="text-sm font-bold text-neutral-950 dark:text-white truncate">
            Trenes by XivIoT
          </span>
        </button>

        <a
          href="https://xiviot.com/"
          className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#1c1c1c] px-2.5 py-1.5 text-xs font-semibold text-neutral-900 dark:text-neutral-100 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          <span>Volver a la Suite</span>
        </a>
      </header>

      {/* Main Map Area (no overlaid logo on desktop) */}
      <main className="flex-1 relative h-full w-full overflow-hidden">
        <FloatingMapControls
          theme={theme}
          nucleo={nucleo}
          serviceFilter={serviceFilter}
          showOfflineBanner={showOfflineBanner}
          alerts={visibleAlerts}
          canShowInstall={canShowInstallButton}
          geolocating={geolocating}
          onOpenSearch={() => setQuickModalOpen(true)}
          onChangeNucleo={(next) => {
            setNucleo(next);
            setCenterTrigger((c) => c + 1);
          }}
          onChangeService={(next) => {
            setServiceFilter(next);
            setCenterTrigger((c) => c + 1);
          }}
          onGeolocate={handleRequestGeolocation}
          onInstallPWA={triggerInstall}
          onToggleTheme={toggleTheme}
        />

        <RailMap
          theme={theme}
          serviceFilter={serviceFilter}
          visibleStations={visibleStations}
          allStations={dataset?.stations ?? []}
          activeLine={activeLine}
          activeDirection={lineDirection}
          activeTrain={activeTrain}
          activeVehicles={activeVehiclesOnLine}
          detailView={detailView}
          tripFromId={tripFromId}
          tripToId={tripToId}
          userLocation={userLocation}
          mobileSheetBottomPadding={mobileSheetBottomPadding}
          centerTrigger={centerTrigger}
          isRouteMode={activeTab === 'rutas'}
          mapPickMode={mapPickMode}
          plannedOrigin={routeOrigin}
          plannedDestination={routeDestination}
          selectedItinerary={selectedItinerary}
          onSelectStation={handleSelectStation}
          onSelectLineStation={handleSelectLineMapStation}
          onSelectTrain={handleSelectTrain}
          onPickMapPoint={handlePickMapPoint}
          onCancelMapPick={() => setMapPickMode('none')}
        />
      </main>

      {/* Mobile Bottom Sheet */}
      <MobileBottomSheet
        snap={mobileSnap}
        title={mobileSheetHeader.title}
        meta={mobileSheetHeader.meta}
        onChangeSnap={setMobileSnap}
      >
        {panelBody}
        <div className="px-4 py-3 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#121212] flex items-center justify-between">
          <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
            Trenes by XivIoT
          </span>
          <KofiFooterButton />
        </div>
      </MobileBottomSheet>

      {/* Mobile Fixed 4-Tab Bottom Bar */}
      <nav
        aria-label="Navegación móvil"
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 h-[calc(64px+env(safe-area-inset-bottom,0px))] pb-safe grid grid-cols-4 border-t border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl px-1.5 py-1 gap-1"
      >
        {(
          [
            { id: 'explorar', label: 'Explorar', icon: Compass },
            { id: 'lineas', label: 'Líneas', icon: GitBranch },
            { id: 'rutas', label: 'Cómo llegar', icon: RouteIcon },
            { id: 'favoritos', label: 'Favoritos', icon: Star },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id && detailView.type === 'none';
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSwitchTab(tab.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl text-[10.5px] font-semibold transition active:scale-[0.98] whitespace-nowrap ${
                active
                  ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-950'
                  : 'text-neutral-600 dark:text-neutral-400'
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={2} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals & Timed Ko-fi Toast */}
      {dataset && (
        <QuickSearchModal
          isOpen={quickModalOpen}
          dataset={dataset}
          vehicles={realtime?.vehicles ?? []}
          onClose={() => setQuickModalOpen(false)}
          onSelectStation={handleSelectStation}
          onSelectLine={handleSelectLine}
          onSelectTrain={handleSelectTrain}
        />
      )}

      <IOSInstallModal isOpen={showIOSModal} onClose={() => setShowIOSModal(false)} />

      <KofiFloatingToast />
    </div>
  );
}
