import { useEffect } from 'react';
import type { DetailView, RenfeStaticDataset } from '../types/rail';

function setMetaContent(selector: string, content: string) {
  const el = document.querySelector(selector);
  if (el) {
    el.setAttribute('content', content);
  }
}

export function useDynamicSEO(
  detailView: DetailView,
  dataset: RenfeStaticDataset | null
) {
  useEffect(() => {
    let title = 'Trenes by XivIoT — Horarios Renfe en Tiempo Real y Offline';
    let description =
      'Consulta horarios de Cercanías, Rodalies, Media Distancia, Avant y AVE en toda España. Mapa aislado por línea, posición GPS y modo offline en Trenes by XivIoT.';

    const url = new URL(window.location.href);
    url.searchParams.delete('estacion');
    url.searchParams.delete('linea');
    url.searchParams.delete('tren');

    if (dataset && detailView.type === 'station') {
      const station = dataset.stations.find((s) => s.id === detailView.stationId);
      if (station) {
        title = `${station.name} · Salidas y vías | Trenes by XivIoT`;
        description = `Horarios en tiempo real, retrasos y vías de salida en la estación ${station.name} (${station.nucleo}) en Trenes by XivIoT.`;
        url.searchParams.set('estacion', station.id);
      }
    } else if (dataset && detailView.type === 'line') {
      const line = dataset.lines.find((l) => l.id === detailView.lineId);
      if (line) {
        title = `Línea ${line.code} (${line.name}) | Trenes by XivIoT`;
        description = `Recorrido aislado, paradas y calculadora de trayecto para la línea ${line.code} ${line.name} en Trenes by XivIoT.`;
        url.searchParams.set('linea', line.id);
      }
    } else if (detailView.type === 'train') {
      title = `Tren ${detailView.tripId.split('__')[0]} en curso | Trenes by XivIoT`;
      description = `Seguimiento en tiempo real, próximas paradas y retraso estimado del tren en curso en Trenes by XivIoT.`;
      url.searchParams.set('tren', detailView.tripId);
    }

    document.title = title;
    setMetaContent('meta[name="description"]', description);
    setMetaContent('meta[property="og:title"]', title);
    setMetaContent('meta[property="og:description"]', description);
    setMetaContent('meta[name="twitter:title"]', title);
    setMetaContent('meta[name="twitter:description"]', description);

    const nextRelative = `${url.pathname}${url.search}`;
    const currentRelative = `${window.location.pathname}${window.location.search}`;
    if (nextRelative !== currentRelative) {
      window.history.replaceState({}, '', nextRelative);
    }
  }, [detailView, dataset]);
}
