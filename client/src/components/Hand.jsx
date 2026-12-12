import React, { useEffect, useRef, useState } from 'react';
import Card from './Card';

export default function Hand({
  hand = [],
  backStyle = 'B1',
  tableRef,
  handRef,
  isDropTarget = false,
  onPlayCardAt,
  onPlayCardRandom,
}) {
  const dragRef = useRef(null);
  const fanContainerRef = useRef(null);
  const [draggingCard, setDraggingCard] = useState(null);
  const [fanWidth, setFanWidth] = useState(640);

  useEffect(() => {
    const el = fanContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      setFanWidth(el.clientWidth || 640);
    };

    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const handlePointerDown = (e, card) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    dragRef.current = {
      card,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      hasDragged: false,
    };
  };

  const handlePointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (!drag.hasDragged && Math.hypot(dx, dy) > 6) {
      drag.hasDragged = true;
    }

    if (drag.hasDragged) {
      setDraggingCard({
        card: drag.card,
        clientX: e.clientX,
        clientY: e.clientY,
      });
    }
  };

  const handlePointerUp = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasDragged = drag.hasDragged;
    const card = drag.card;
    dragRef.current = null;
    setDraggingCard(null);

    if (!wasDragged) {
      onPlayCardRandom(card.id);
      return;
    }

    // Check if dropped inside the shared Table bounds
    if (tableRef?.current) {
      const rect = tableRef.current.getBoundingClientRect();
      const insideTable =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;

      if (insideTable) {
        const isSmallScreen = window.innerWidth < 640;
        const halfCardW = isSmallScreen ? 28 : 40;
        const halfCardH = isSmallScreen ? 39 : 56;
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const maxX = Math.max(0, Math.floor(rect.width / 2 - halfCardW));
        const maxY = Math.max(0, Math.floor(rect.height / 2 - halfCardH));

        const dropX = Math.max(-maxX, Math.min(maxX, Math.round(e.clientX - centerX)));
        const dropY = Math.max(-maxY, Math.min(maxY, Math.round(e.clientY - centerY)));

        onPlayCardAt(card.id, dropX, dropY);
      }
    }
  };

  const isCompactViewport = typeof window !== 'undefined' && window.innerWidth < 640;
  const totalCards = hand.length;
  const cardWidthPx = isCompactViewport ? 56 : 80;
  const usableWidth = Math.max(200, fanWidth - (isCompactViewport ? 24 : 48));

  // Compute overlap so cards fill the tray cleanly instead of collapsing into a dense block
  const requiredStepForFit =
    totalCards > 1 ? (usableWidth - cardWidthPx) / (totalCards - 1) : cardWidthPx;
  const neededOverlapForFit = Math.max(0, Math.ceil(cardWidthPx - requiredStepForFit));
  const preferredOverlap =
    totalCards <= 5
      ? isCompactViewport
        ? 22
        : 14
      : Math.min(isCompactViewport ? 44 : 42, Math.round(14 + (totalCards - 5) * 1.1));
  const overlapPx =
    totalCards <= 1
      ? 0
      : Math.min(isCompactViewport ? 54 : 58, Math.max(preferredOverlap, neededOverlapForFit));

  return (
    <>
      {/* Bottom Private Hand Tray */}
      <div
        ref={handRef}
        className={`w-full rounded-xl transition-colors border shadow-lg px-2.5 py-2 sm:px-4 sm:py-2.5 overflow-x-clip ${
          isDropTarget
            ? 'bg-emerald-900/95 border-emerald-400'
            : 'bg-slate-900/95 border-slate-700'
        } backdrop-blur-sm`}
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <h3 className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
            Your Private Hand ({totalCards})
            <span className="hidden xl:inline ml-2 text-xs font-normal text-slate-400">
              Drag a card onto the table (or click) to play • Drag table cards here to pick up
            </span>
          </h3>
          {isDropTarget && (
            <span className="text-xs font-semibold text-emerald-300 animate-pulse shrink-0">
              Release to pick up into hand
            </span>
          )}
        </div>

        {totalCards === 0 ? (
          <p className="text-xs text-slate-400 py-3 text-center">
            Your hand is empty. Click the center deck or wait for the dealer to deal.
          </p>
        ) : (
          <div
            ref={fanContainerRef}
            className="flex justify-center items-end pb-2 sm:pb-3 pt-4 sm:pt-5 px-2 sm:px-4"
          >
            {hand.map((card, index) => {
              const isDraggingThis = draggingCard?.card.id === card.id;
              const half = (totalCards - 1) / 2;
              // Normalized position from -1 (leftmost) to +1 (rightmost)
              const t = half > 0 ? (index - half) / half : 0;

              // Match the clean deal fan arc and spread
              const angleCap = isCompactViewport ? 22 : 28;
              const maxAngle = Math.min(angleCap, half * 3.5);
              const rotateDeg = t * maxAngle;

              const arcCap = isCompactViewport ? 14 : 20;
              const maxArcY = Math.min(arcCap, half * 2.2);
              const arcY = t * t * maxArcY;

              return (
                <div
                  key={card.id}
                  onPointerDown={(e) => handlePointerDown(e, card)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    touchAction: 'none',
                    marginLeft: index > 0 ? `-${overlapPx}px` : 0,
                    transform: `translateY(${arcY}px) rotate(${rotateDeg}deg)`,
                    transformOrigin: 'bottom center',
                    zIndex: index + 1,
                  }}
                  className={`transition-transform hover:z-50 ${
                    isDraggingThis ? 'opacity-30' : ''
                  }`}
                >
                  <Card
                    card={card}
                    faceUp={true}
                    backStyle={backStyle}
                    className="hover:-translate-y-3 hover:scale-105 cursor-grab"
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Card Preview Following Cursor While Dragging From Hand */}
      {draggingCard && (
        <div
          style={{
            position: 'fixed',
            left: draggingCard.clientX,
            top: draggingCard.clientY,
            transform: 'translate(-50%, -50%)',
            zIndex: 9999,
            pointerEvents: 'none',
          }}
        >
          <Card
            card={draggingCard.card}
            faceUp={true}
            backStyle={backStyle}
            className="scale-110 shadow-2xl"
          />
        </div>
      )}
    </>
  );
}