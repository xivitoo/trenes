export type ServiceType = 'cercanias' | 'media_distancia' | 'alta_velocidad';

export type ServiceFilter = 'all' | ServiceType;

export type Direction = 'ida' | 'vuelta';

export type CercaniasNucleo =
  | 'Todos'
  | 'Madrid'
  | 'Barcelona'
  | 'Valencia'
  | 'Sevilla'
  | 'Málaga'
  | 'Cádiz'
  | 'Asturias'
  | 'Bilbao'
  | 'San Sebastián'
  | 'Santander'
  | 'Murcia/Alicante'
  | 'Zaragoza';

export interface RailStation {
  id: string;
  code: string;
  name: string;
  nucleo: Exclude<CercaniasNucleo, 'Todos'> | 'Corredor';
  lat: number;
  lon: number;
  services: ServiceType[];
}

export interface StopOffset {
  stationId: string;
  offsetMin: number;
  platform?: string;
}

export interface RailLine {
  id: string;
  code: string;
  name: string;
  service: ServiceType;
  nucleo: Exclude<CercaniasNucleo, 'Todos'> | 'Corredor';
  operator: string;
  directionIdaLabel: string;
  directionVueltaLabel: string;
  stationsIda: string[];
  stationsVuelta: string[];
  shapeIda: [number, number][];
  shapeVuelta: [number, number][];
  avgSpeedKmh: number;
}

export interface RailScheduleTemplate {
  id: string;
  trainPrefix: string;
  lineId: string;
  service: ServiceType;
  direction: Direction;
  headsign: string;
  platform?: string;
  firstDepartureMin: number;
  lastDepartureMin: number;
  headwayMin: number;
  stopOffsets: StopOffset[];
}

export interface RenfeStaticDataset {
  version: string;
  generatedAt: string;
  stations: RailStation[];
  lines: RailLine[];
  schedules: RailScheduleTemplate[];
}

// GTFS-RT normalized structures
export interface RtVehiclePosition {
  id: string;
  tripId: string;
  routeId?: string;
  trainNumber?: string;
  label?: string;
  lat: number;
  lon: number;
  bearing?: number;
  speedKmh?: number;
  currentStopSequence?: number;
  stopId?: string;
  currentStatus?: 'IN_TRANSIT_TO' | 'STOPPED_AT' | 'INCOMING_AT';
  timestamp: number;
  service: ServiceType;
}

export interface RtStopTimeUpdate {
  stopId: string;
  stopSequence?: number;
  arrivalDelaySec?: number;
  departureDelaySec?: number;
  arrivalTimeEpoch?: number;
  departureTimeEpoch?: number;
  platform?: string;
}

export interface RtTripUpdate {
  tripId: string;
  routeId?: string;
  trainNumber?: string;
  delaySec?: number;
  stopTimeUpdates: RtStopTimeUpdate[];
  timestamp?: number;
}

export interface RtAlert {
  id: string;
  headerText: string;
  descriptionText: string;
  cause?: string;
  effect?: string;
  routeIds: string[];
  stopIds: string[];
  nucleos: string[];
  activeFrom?: number;
  activeUntil?: number;
}

export interface RealtimeSnapshot {
  fetchedAt: number;
  isLive: boolean;
  proxyConfigured: boolean;
  proxyFailed: boolean;
  vehicles: RtVehiclePosition[];
  tripUpdates: Map<string, RtTripUpdate>;
  alerts: RtAlert[];
}

export interface StationDeparture {
  tripId: string;
  trainNumber: string;
  lineId: string;
  lineCode: string;
  lineName: string;
  service: ServiceType;
  direction: Direction;
  headsign: string;
  stationId: string;
  scheduledTime: Date;
  estimatedTime: Date;
  delayMinutes: number;
  platform?: string;
  isRealtime: boolean;
  isImminent: boolean;
  minutesRemaining: number;
}

export type TrainStopStatus = 'passed' | 'next' | 'pending';

export interface TrainStopTimeline {
  stationId: string;
  stationName: string;
  stationCode: string;
  lat: number;
  lon: number;
  scheduledTime: Date;
  estimatedTime: Date;
  delayMinutes: number;
  platform?: string;
  status: TrainStopStatus;
  offsetMin: number;
}

export interface ActiveTrainDetail {
  tripId: string;
  trainNumber: string;
  line: RailLine;
  service: ServiceType;
  direction: Direction;
  headsign: string;
  delayMinutes: number;
  isRealtime: boolean;
  progressPercent: number;
  currentLat?: number;
  currentLon?: number;
  bearing?: number;
  speedKmh?: number;
  stops: TrainStopTimeline[];
}

export type FavoriteLabelPreset = 'Casa' | 'Trabajo' | 'Uni';

export interface FavoriteStation {
  id: string;
  stationId: string;
  label?: string;
  createdAt: number;
}

export interface FavoriteRoute {
  id: string;
  lineId: string;
  fromStationId: string;
  toStationId: string;
  label?: string;
  createdAt: number;
}

export type ActiveTab = 'explorar' | 'lineas' | 'favoritos';

export type DetailView =
  | { type: 'none' }
  | { type: 'station'; stationId: string }
  | { type: 'line'; lineId: string }
  | { type: 'train'; tripId: string };
