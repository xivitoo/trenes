import { ChevronRight } from 'lucide-react';
import React from 'react';
import type { RailLine } from '../types/rail';
import { SERVICE_LABELS } from '../utils/geo';
import { ServiceBadge } from './ServiceBadge';

interface LinesPanelProps {
  lines: RailLine[];
  onSelectLine: (lineId: string) => void;
}

export const LinesPanel: React.FC<LinesPanelProps> = ({ lines, onSelectLine }) => {
  if (lines.length === 0) {
    return (
      <div className="px-4 py-10 text-center">
        <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
          No hay líneas para el filtro seleccionado.
        </p>
        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
          Prueba cambiando el núcleo o seleccionando Todos los servicios.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
        <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
          Pulsa una línea para ver su trazado aislado
        </span>
        <span className="font-mono-num text-xs font-semibold text-neutral-700 dark:text-neutral-300">
          {lines.length} líneas
        </span>
      </div>

      <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
        {lines.map((line) => (
          <button
            key={line.id}
            type="button"
            onClick={() => onSelectLine(line.id)}
            className="w-full min-h-[60px] flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-neutral-100/80 dark:hover:bg-neutral-800/60 active:scale-[0.99] transition"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <ServiceBadge service={line.service} code={line.code} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-neutral-950 dark:text-white truncate">
                  {line.name}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  <span>{SERVICE_LABELS[line.service]}</span>
                  <span aria-hidden="true">·</span>
                  <span>{line.nucleo}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{line.stationsIda.length} est.</span>
                </div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-neutral-400 shrink-0" strokeWidth={2} />
          </button>
        ))}
      </div>
    </div>
  );
};
