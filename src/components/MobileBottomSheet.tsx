import React, { useRef } from 'react';

export type SheetSnap = 'min' | 'mid' | 'full';

interface MobileBottomSheetProps {
  snap: SheetSnap;
  title: string;
  meta: string;
  onChangeSnap: (snap: SheetSnap) => void;
  children: React.ReactNode;
}

export const MobileBottomSheet: React.FC<MobileBottomSheetProps> = ({
  snap,
  title,
  meta,
  onChangeSnap,
  children,
}) => {
  const dragStartY = useRef<number | null>(null);

  const cycleSnap = () => {
    if (snap === 'min') onChangeSnap('mid');
    else if (snap === 'mid') onChangeSnap('full');
    else onChangeSnap('min');
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    dragStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (dragStartY.current === null) return;
    const delta = e.changedTouches[0].clientY - dragStartY.current;
    dragStartY.current = null;

    if (Math.abs(delta) < 28) return;
    if (delta < 0) {
      // Swiped up
      onChangeSnap(snap === 'min' ? 'mid' : 'full');
    } else {
      // Swiped down
      onChangeSnap(snap === 'full' ? 'mid' : 'min');
    }
  };

  // GPU-composited translateY snap transforms above the 64px fixed bottom bar
  const translateClass =
    snap === 'full'
      ? 'translate-y-0'
      : snap === 'mid'
      ? 'translate-y-[48%]'
      : 'translate-y-[calc(100%-64px)]';

  return (
    <section
      aria-label="Panel deslizable móvil"
      className={`lg:hidden fixed inset-x-0 top-14 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] z-30 flex flex-col rounded-t-3xl border-t border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#171717]/95 backdrop-blur-xl shadow-2xl transition-transform duration-[240ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${translateClass}`}
    >
      {/* Tactile handle + concise header */}
      <button
        type="button"
        onClick={cycleSnap}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        aria-label="Cambiar altura del panel"
        className="w-full shrink-0 px-4 pt-2.5 pb-3 border-b border-neutral-200 dark:border-neutral-800 flex flex-col items-center cursor-grab active:cursor-grabbing"
      >
        <span className="h-1.5 w-11 rounded-full bg-neutral-300 dark:bg-neutral-700 mb-2" />
        <div className="w-full flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-neutral-950 dark:text-white truncate">
            {title}
          </span>
          <span className="font-mono-num text-xs font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
            {meta}
          </span>
        </div>
      </button>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto native-scroll">
        {children}
      </div>
    </section>
  );
};
