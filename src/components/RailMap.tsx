import L from 'leaflet';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import React, { useEffect, useMemo, useRef } from 'react';
import type { ThemeMode } from '../hooks/useTheme';
import type {
  ActiveTrainDetail,
  DetailView,
  Direction,
  RailLine,
  RailStation,
  RtVehiclePosition,
} from '../types/rail';
import { SERVICE_BG_CLASS, SERVICE_COLORS, SERVICE_LABELS } from '../utils/geo';

interface RailMapProps {
  theme: ThemeMode;
  visibleStations: RailStation[];
  allStations: RailStation[];
  activeLine: RailLine | null;
  activeDirection: Direction;
  activeTrain: ActiveTrainDetail | null;
  activeVehicles: RtVehiclePosition[];
  detailView: DetailView;
  tripFromId: string | null;
  tripToId: string | null;
  userLocation: { lat: number; lon: number } | null;
  mobileSheetBottomPadding: number;
  centerTrigger: number;
  onSelectStation: (stationId: string) => void;
  onSelectLineStation?: (stationId: string) => void;
  onSelectTrain: (tripId: string) => void;
}

function offsetLatLon(
  points: [number, number][],
  offsetDeg: number
): [number, number][] {
  if (points.length < 2 || offsetDeg === 0) return points;
  return points.map((pt, idx) => {
    const prev = points[Math.max(0, idx - 1)];
    const next = points[Math.min(points.length - 1, idx + 1)];
    const dx = next[1] - prev[1];
    const dy = next[0] - prev[0];
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular vector
    return [pt[0] + (dx / len) * offsetDeg, pt[1] - (dy / len) * offsetDeg];
  });
}

function buildTrainDivIcon(color: string, bearing = 0, isDark: boolean): L.DivIcon {
  const stroke = isDark ? '#0a0a0a' : '#ffffff';
  const html = `
    <div style="width:30px;height:30px;display:flex;align-items:center;justify-content:center;transform:rotate(${Math.round(bearing)}deg);">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10" fill="${color}" stroke="${stroke}" stroke-width="2.5" />
        <path d="M12 6.5L15.5 15.5L12 13.5L8.5 15.5L12 6.5Z" fill="${stroke}" />
      </svg>
    </div>
  `;
  return L.divIcon({
    html,
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

function buildBadgePinIcon(label: 'A' | 'B', isDark: boolean): L.DivIcon {
  const bg = isDark ? '#ffffff' : '#0a0a0a';
  const fg = isDark ? '#0a0a0a' : '#ffffff';
  const border = isDark ? '#0a0a0a' : '#ffffff';
  return L.divIcon({
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:${fg};border:2px solid ${border};display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;box-shadow:0 4px 10px rgba(0,0,0,0.28);font-family:var(--font-mono);">${label}</div>`,
    className: '',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export const RailMap: React.FC<RailMapProps> = ({
  theme,
  visibleStations,
  allStations,
  activeLine,
  activeDirection,
  activeTrain,
  activeVehicles,
  detailView,
  tripFromId,
  tripToId,
  userLocation,
  mobileSheetBottomPadding,
  centerTrigger,
  onSelectStation,
  onSelectLineStation,
  onSelectTrain,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const routesLayerRef = useRef<L.LayerGroup | null>(null);
  const stationsLayerRef = useRef<L.LayerGroup | null>(null);
  const vehiclesLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);

  const isDark = theme === 'dark';

  const stationLookup = useMemo(
    () => new Map(allStations.map((s) => [s.id, s])),
    [allStations]
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [40.4168, -3.7038],
      zoom: 6,
      minZoom: 5,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: true,
    });

    map.attributionControl.setPrefix('');
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map);

    routesLayerRef.current = L.layerGroup().addTo(map);
    stationsLayerRef.current = L.layerGroup().addTo(map);
    vehiclesLayerRef.current = L.layerGroup().addTo(map);
    userLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Swap CartoDB Positron / Dark Matter basemap when theme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }

    const cartoKey = ((import.meta.env.VITE_CARTO_API_KEY as string | undefined) ?? '').trim();
    const baseStyle = isDark ? 'dark_all' : 'light_all';

    const layer = cartoKey
      ? L.tileLayer(
          `https://{s}.basemaps.cartocdn.com/rastertiles/${baseStyle}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`,
          {
            subdomains: 'abcd',
            maxZoom: 20,
            attribution: '&copy; OpenStreetMap &copy; CARTO',
          }
        ).addTo(map)
      : L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          className: isDark ? 'osm-dark-tiles' : '',
          attribution: '&copy; OpenStreetMap',
        }).addTo(map);

    tileLayerRef.current = layer;
  }, [isDark]);

  // Render isolated line/train route AND stations
  useEffect(() => {
    const map = mapRef.current;
    const routesLayer = routesLayerRef.current;
    const stationsLayer = stationsLayerRef.current;
    if (!map || !routesLayer || !stationsLayer) return;

    routesLayer.clearLayers();
    stationsLayer.clearLayers();

    const haloColor = isDark ? '#0a0a0a' : '#ffffff';
    const isIsolatedLine = detailView.type === 'line' && activeLine !== null;
    const isIsolatedTrain = detailView.type === 'train' && activeTrain !== null;

    if (isIsolatedLine && activeLine) {
      const color = SERVICE_COLORS[activeLine.service];
      const idaPts = activeLine.shapeIda;
      const vueltaPts = offsetLatLon(activeLine.shapeVuelta, 0.00045);

      // Contrast halos for high legibility
      L.polyline(vueltaPts, {
        color: haloColor,
        weight: 9,
        opacity: 0.9,
        lineCap: 'round',
      }).addTo(routesLayer);

      L.polyline(idaPts, {
        color: haloColor,
        weight: 8,
        opacity: 0.85,
        lineCap: 'round',
      }).addTo(routesLayer);

      // Vuelta: thick dashed line
      L.polyline(vueltaPts, {
        color,
        weight: activeDirection === 'vuelta' ? 5.5 : 4,
        opacity: activeDirection === 'vuelta' ? 1 : 0.72,
        dashArray: '11, 8',
        lineCap: 'round',
      }).addTo(routesLayer);

      // Ida: thick solid line
      L.polyline(idaPts, {
        color,
        weight: activeDirection === 'ida' ? 5.5 : 4,
        opacity: activeDirection === 'ida' ? 1 : 0.72,
        lineCap: 'round',
      }).addTo(routesLayer);

      // Highlight selected A -> B segment if chosen
      const lineStationsOrder =
        activeDirection === 'ida' ? activeLine.stationsIda : activeLine.stationsVuelta;
      if (tripFromId && tripToId) {
        const i1 = lineStationsOrder.indexOf(tripFromId);
        const i2 = lineStationsOrder.indexOf(tripToId);
        if (i1 !== -1 && i2 !== -1 && i1 !== i2) {
          const start = Math.min(i1, i2);
          const end = Math.max(i1, i2);
          const segCoords: [number, number][] = [];
          for (let i = start; i <= end; i++) {
            const st = stationLookup.get(lineStationsOrder[i]);
            if (st) segCoords.push([st.lat, st.lon]);
          }
          if (segCoords.length >= 2) {
            L.polyline(segCoords, {
              color: isDark ? '#ffffff' : '#0a0a0a',
              weight: 7,
              opacity: 0.95,
              lineCap: 'round',
            }).addTo(routesLayer);
          }
        }
      }

      // Render ONLY stations on this isolated line
      const lineStationIds = Array.from(new Set(activeLine.stationsIda));
      for (const stId of lineStationIds) {
        const st = stationLookup.get(stId);
        if (!st) continue;
        const isA = st.id === tripFromId;
        const isB = st.id === tripToId;

        if (isA || isB) {
          const pin = L.marker([st.lat, st.lon], {
            icon: buildBadgePinIcon(isA ? 'A' : 'B', isDark),
            zIndexOffset: 500,
          }).addTo(stationsLayer);
          pin.bindTooltip(st.name, { direction: 'top', offset: [0, -10] });
          pin.on('click', () => {
            if (onSelectLineStation) onSelectLineStation(st.id);
          });
        } else {
          const marker = L.circleMarker([st.lat, st.lon], {
            radius: 6.5,
            color: haloColor,
            weight: 2.5,
            fillColor: color,
            fillOpacity: 1,
          }).addTo(stationsLayer);

          marker.bindTooltip(`${st.name}`, {
            direction: 'top',
            offset: [0, -6],
          });
          marker.on('click', () => {
            if (onSelectLineStation) {
              onSelectLineStation(st.id);
            } else {
              onSelectStation(st.id);
            }
          });
        }
      }
      return;
    }

    if (isIsolatedTrain && activeTrain) {
      const color = SERVICE_COLORS[activeTrain.service];
      const shape =
        activeTrain.direction === 'ida'
          ? activeTrain.line.shapeIda
          : activeTrain.line.shapeVuelta;

      L.polyline(shape, {
        color: haloColor,
        weight: 8,
        opacity: 0.9,
        lineCap: 'round',
      }).addTo(routesLayer);

      L.polyline(shape, {
        color,
        weight: 5,
        opacity: 0.95,
        dashArray: activeTrain.direction === 'vuelta' ? '11, 8' : undefined,
        lineCap: 'round',
      }).addTo(routesLayer);

      for (const stop of activeTrain.stops) {
        const isNext = stop.status === 'next';
        const isPassed = stop.status === 'passed';
        const marker = L.circleMarker([stop.lat, stop.lon], {
          radius: isNext ? 8 : 5.5,
          color: isNext ? (isDark ? '#ffffff' : '#0a0a0a') : haloColor,
          weight: isNext ? 3 : 2,
          fillColor: isPassed ? (isDark ? '#525252' : '#a3a3a3') : color,
          fillOpacity: isPassed ? 0.65 : 1,
        }).addTo(stationsLayer);

        marker.bindTooltip(
          `${stop.stationName} · ${isNext ? 'Próxima parada' : isPassed ? 'Pasada' : 'Pendiente'}`,
          { direction: 'top', offset: [0, -6] }
        );
        marker.on('click', () => onSelectStation(stop.stationId));
      }
      return;
    }

    // Normal view (or station detail): show ONLY filtered stations, NO global routes
    const selectedStationId =
      detailView.type === 'station' ? detailView.stationId : null;

    for (const st of visibleStations) {
      const primaryService = st.services[0] ?? 'cercanias';
      const color = SERVICE_COLORS[primaryService];
      const isSelected = st.id === selectedStationId;

      if (isSelected) {
        // Outer monochrome emphasis ring
        L.circleMarker([st.lat, st.lon], {
          radius: 14,
          color: isDark ? '#ffffff' : '#0a0a0a',
          weight: 2,
          fillColor: isDark ? '#ffffff' : '#0a0a0a',
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(stationsLayer);
      }

      const marker = L.circleMarker([st.lat, st.lon], {
        radius: isSelected ? 8 : 5.5,
        color: haloColor,
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      }).addTo(stationsLayer);

      marker.bindTooltip(`${st.name} · ${st.nucleo}`, {
        direction: 'top',
        offset: [0, -6],
      });
      marker.on('click', () => onSelectStation(st.id));
    }
  }, [
    visibleStations,
    activeLine,
    activeDirection,
    activeTrain,
    detailView,
    tripFromId,
    tripToId,
    isDark,
    stationLookup,
    onSelectStation,
    onSelectLineStation,
  ]);

  // Render live/active vehicle markers in isolated line or train views
  useEffect(() => {
    const vehiclesLayer = vehiclesLayerRef.current;
    if (!vehiclesLayer) return;

    vehiclesLayer.clearLayers();

    if (detailView.type === 'train' && activeTrain?.currentLat && activeTrain?.currentLon) {
      const color = SERVICE_COLORS[activeTrain.service];
      const marker = L.marker([activeTrain.currentLat, activeTrain.currentLon], {
        icon: buildTrainDivIcon(color, activeTrain.bearing ?? 0, isDark),
        zIndexOffset: 900,
      }).addTo(vehiclesLayer);

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.4;">
          <div style="font-weight:700;">Tren ${activeTrain.trainNumber} · ${activeTrain.line.code}</div>
          <div>Destino: ${activeTrain.headsign}</div>
          <div class="font-mono-num" style="margin-top:2px;">${activeTrain.speedKmh ?? 0} km/h · ${activeTrain.delayMinutes > 0 ? `+${activeTrain.delayMinutes} min` : 'En hora'}</div>
        </div>`
      );
      return;
    }

    if (detailView.type === 'line' && activeLine) {
      const color = SERVICE_COLORS[activeLine.service];
      for (const v of activeVehicles) {
        const marker = L.marker([v.lat, v.lon], {
          icon: buildTrainDivIcon(color, v.bearing ?? 0, isDark),
          zIndexOffset: 700,
        }).addTo(vehiclesLayer);

        marker.bindTooltip(
          `${v.trainNumber ?? v.tripId} · ${v.speedKmh ? `${v.speedKmh} km/h` : SERVICE_LABELS[v.service]}`,
          { direction: 'top', offset: [0, -12] }
        );
        marker.on('click', () => onSelectTrain(v.tripId));
      }
    }
  }, [detailView, activeLine, activeTrain, activeVehicles, isDark, onSelectTrain]);

  // Render user GPS location marker
  useEffect(() => {
    const userLayer = userLayerRef.current;
    if (!userLayer) return;

    userLayer.clearLayers();
    if (!userLocation) return;

    const ringColor = isDark ? '#ffffff' : '#0a0a0a';
    L.circleMarker([userLocation.lat, userLocation.lon], {
      radius: 16,
      color: ringColor,
      weight: 1.5,
      fillColor: ringColor,
      fillOpacity: 0.12,
      interactive: false,
    }).addTo(userLayer);

    L.circleMarker([userLocation.lat, userLocation.lon], {
      radius: 6,
      color: isDark ? '#0a0a0a' : '#ffffff',
      weight: 2.5,
      fillColor: ringColor,
      fillOpacity: 1,
    })
      .bindTooltip('Tu ubicación', { direction: 'top', offset: [0, -6] })
      .addTo(userLayer);
  }, [userLocation, isDark]);

  // Auto-center / fitBounds with mobile Bottom Sheet vertical compensation
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const isMobile = window.innerWidth < 1024;
    const padBottom = isMobile ? Math.max(80, mobileSheetBottomPadding + 24) : 48;
    const padTop = isMobile ? 124 : 96;

    if (detailView.type === 'station') {
      const st = stationLookup.get(detailView.stationId);
      if (st) {
        const targetZoom = Math.max(map.getZoom(), 13);
        const point = map.project([st.lat, st.lon], targetZoom);
        const offsetY = isMobile ? padBottom * 0.35 : 0;
        const shifted = map.unproject(L.point(point.x, point.y + offsetY), targetZoom);
        map.flyTo(shifted, targetZoom, { duration: 0.45 });
      }
      return;
    }

    if (detailView.type === 'line' && activeLine) {
      const coords = activeLine.shapeIda;
      if (coords.length > 0) {
        const bounds = L.latLngBounds(coords);
        map.fitBounds(bounds, {
          paddingTopLeft: [32, padTop],
          paddingBottomRight: [32, padBottom],
          maxZoom: 13,
          animate: true,
        });
      }
      return;
    }

    if (detailView.type === 'train' && activeTrain) {
      if (activeTrain.currentLat && activeTrain.currentLon) {
        const targetZoom = Math.max(map.getZoom(), 11);
        const point = map.project([activeTrain.currentLat, activeTrain.currentLon], targetZoom);
        const offsetY = isMobile ? padBottom * 0.35 : 0;
        const shifted = map.unproject(L.point(point.x, point.y + offsetY), targetZoom);
        map.flyTo(shifted, targetZoom, { duration: 0.45 });
      }
      return;
    }

    if (centerTrigger > 0 && visibleStations.length > 0) {
      const bounds = L.latLngBounds(visibleStations.map((s) => [s.lat, s.lon]));
      map.fitBounds(bounds, {
        paddingTopLeft: [32, padTop],
        paddingBottomRight: [32, padBottom],
        maxZoom: 12,
        animate: true,
      });
    }
  }, [
    detailView,
    activeLine,
    activeTrain?.tripId,
    centerTrigger,
    mobileSheetBottomPadding,
    stationLookup,
    visibleStations,
  ]);

  const handleZoomIn = () => mapRef.current?.zoomIn();
  const handleZoomOut = () => mapRef.current?.zoomOut();
  const handleCenterView = () => {
    const map = mapRef.current;
    if (!map) return;
    const isMobile = window.innerWidth < 1024;
    const padBottom = isMobile ? Math.max(80, mobileSheetBottomPadding + 24) : 48;
    const padTop = isMobile ? 124 : 96;

    if (detailView.type === 'train' && activeTrain?.currentLat && activeTrain?.currentLon) {
      map.flyTo([activeTrain.currentLat, activeTrain.currentLon], 12, { duration: 0.4 });
      return;
    }
    if (detailView.type === 'line' && activeLine && activeLine.shapeIda.length > 0) {
      map.fitBounds(L.latLngBounds(activeLine.shapeIda), {
        paddingTopLeft: [32, padTop],
        paddingBottomRight: [32, padBottom],
        maxZoom: 13,
      });
      return;
    }
    if (detailView.type === 'station') {
      const st = stationLookup.get(detailView.stationId);
      if (st) {
        map.flyTo([st.lat, st.lon], 14, { duration: 0.4 });
        return;
      }
    }
    if (visibleStations.length > 0) {
      map.fitBounds(L.latLngBounds(visibleStations.map((s) => [s.lat, s.lon])), {
        paddingTopLeft: [32, padTop],
        paddingBottomRight: [32, padBottom],
        maxZoom: 12,
      });
    } else {
      map.setView([40.4168, -3.7038], 6);
    }
  };

  return (
    <div className="relative h-full w-full select-none">
      <div ref={containerRef} className="h-full w-full z-0" aria-label="Mapa ferroviario de España" />

      {/* Compact legend on desktop bottom-left */}
      <div className="hidden lg:flex flex-col gap-1.5 absolute bottom-4 left-4 z-20 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-md px-3.5 py-2.5 shadow-sm text-xs text-neutral-700 dark:text-neutral-300">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${SERVICE_BG_CLASS.cercanias}`} />
            Cercanías
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${SERVICE_BG_CLASS.media_distancia}`} />
            Media Distancia
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${SERVICE_BG_CLASS.alta_velocidad}`} />
            AVE / LD
          </span>
        </div>
        <div className="flex items-center gap-4 border-t border-neutral-200 dark:border-neutral-800 pt-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block w-5 border-t-2 border-neutral-900 dark:border-white" />
            Ida
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block w-5 border-t-2 border-dashed border-neutral-900 dark:border-white" />
            Vuelta
          </span>
        </div>
      </div>

      {/* Desktop zoom & center controls above Leaflet scale/attribution */}
      <div className="hidden lg:flex flex-col gap-1.5 absolute bottom-16 right-4 z-20">
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Acercar mapa"
          className="h-11 w-11 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 text-neutral-900 dark:text-neutral-100 shadow-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Alejar mapa"
          className="h-11 w-11 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 text-neutral-900 dark:text-neutral-100 shadow-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
        >
          <Minus className="h-4 w-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={handleCenterView}
          aria-label="Centrar vista en el mapa"
          className="h-11 w-11 flex items-center justify-center rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 text-neutral-900 dark:text-neutral-100 shadow-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 active:scale-[0.98] transition"
        >
          <LocateFixed className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>
    </div>
  );
};
