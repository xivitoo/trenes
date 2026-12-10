import React from 'react';
import type { ServiceType } from '../types/rail';
import { SERVICE_BG_CLASS } from '../utils/geo';

interface ServiceBadgeProps {
  service: ServiceType;
  code: string;
  compact?: boolean;
}

export const ServiceBadge: React.FC<ServiceBadgeProps> = ({
  service,
  code,
  compact = false,
}) => {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-md text-white font-mono-num font-bold tracking-tight shrink-0 ${
        SERVICE_BG_CLASS[service]
      } ${compact ? 'px-1.5 py-0.5 text-[11px] min-w-[34px]' : 'px-2 py-0.5 text-xs min-w-[42px]'}`}
    >
      {code}
    </span>
  );
};
