import React, { useRef, useState, useEffect } from 'react';
import Card, { CardBack } from './Card';

const TABLE_THEMES = {
  emerald: {
    rgb: '6, 95, 70',
    borderClass: 'border-amber-900',
  },
  ocean: {
    rgb: '30, 58, 138',
    borderClass: 'border-sky-950',
  },
  burgundy: {
    rgb: '127, 29, 29',
    borderClass: 'border-amber-950',
  },
  slate: {
    rgb: '30, 41, 59',
    borderClass: 'border-slate-950',
  },
};

const TABLE_SHAPES = {
  rounded: 'rounded-2xl sm:rounded-3xl',
  oval: 'rounded-[64px] sm:rounded-[96px]',
  square: 'rounded-lg sm:rounded-xl',
};

export default function Table({
  tableCards = [],
  deckCount = 0,
  actionLog = [],
  backStyle = 'B1',
  tableTheme = 'emerald',
  tableOpacity = 100,
  tableShape = 'rounded',
  defaultPlayFaceUp = false,
  onToggleDefaultPlayFace,
  isMultiSelectMode: controlledMultiSelect,
  onToggleMultiSelect,
  hasHand = false,
  tableRef: externalTableRef,
  handRef,
  onHandHoverChange,
  onMoveCard,
  onMoveCardGroup,
  onAlignCards,
  onFlipCard,
  onFlipCards,
  onSetCardFace,
  onPickupCard,
  onPickupCards,
  onDrawCard,
}) {
  const internalTableRef = useRef(null);
  const tableRef = externalTableRef || internalTableRef;
  const dragStateRef = useRef(null);
  const clickTimerRef = useRef(null);
  const rafRef = useRef(null);
  const lastHandledLogIdRef = useRef(actionLog[actionLog.length - 1]?.id || null);

  const [draggingPositions, setDraggingPositions] = useState(null);
  const [selectedCardIds, setSelectedCardIds] = useState([]);
  const [localMultiSelectMode, setLocalMultiSelectMode] = useState(false);
  const [isShuffling, setIsShuffling] = useState(false);

  const isMultiSelectMode =
    typeof controlledMultiSelect === 'boolean'
      ? controlledMultiSelect
      : localMultiSelectMode;

  const toggleMultiSelectMode = () => {
    if (onToggleMultiSelect) {
      onToggleMultiSelect();
      if (isMultiSelectMode) {
        setSelectedCardIds([]);
      }
      return;
    }

    setLocalMultiSelectMode((prev) => {
      const next = !prev;
      if (!next) {
        setSelectedCardIds([]);
      }
      return next;
    });
  };

  useEffect(() => {
    if (!isMultiSelectMode) {
      setSelectedCardIds([]);
    }
  }, [isMultiSelectMode]);

  useEffect(() => {
    const validIds = new Set(tableCards.map((c) => c.id));
    setSelectedCardIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [tableCards]);

  useEffect(() => {
    const latestEntry = actionLog[actionLog.length - 1];
    if (!latestEntry || latestEntry.id === lastHandledLogIdRef.current) return;

    lastHandledLogIdRef.current = latestEntry.id;

    if (latestEntry.message?.includes('shuffled the deck')) {
      setIsShuffling(true);
      const timer = setTimeout(() => setIsShuffling(false), 600);
      return () => clearTimeout(timer);
    }
  }, [actionLog]);

  const selectedCards = tableCards.filter((c) => selectedCardIds.includes(c.id));
  const primarySelectedCard =
    selectedCards.length === 1 ? selectedCards[0] : null;

  const activeTheme = TABLE_THEMES[tableTheme] || TABLE_THEMES.emerald;
  const shapeClass = TABLE_SHAPES[tableShape] || TABLE_SHAPES.rounded;
  const alpha = Math.max(0.5, Math.min(1, Number(tableOpacity) / 100));
  
  const tableHeightClass = hasHand
    ? 'h-[clamp(420px,48dvh,500px)]'
    : 'h-[clamp(460px,54dvh,600px)]';

  const applyFaceState = (card, targetFaceUp) => {
    if (!card) return;
    if (onSetCardFace) {
      onSetCardFace(card.id, targetFaceUp);
    } else if (card.faceUp !== targetFaceUp) {
      onFlipCard?.(card.id);
    }
  };

  const handleGrabNearbyPile = () => {
    if (selectedCardIds.length === 0) return;

    const pileSet = new Set(selectedCardIds);
    let added = true;

    while (added) {
      added = false;
      const pileCards = tableCards.filter((c) => pileSet.has(c.id));
      for (const candidate of tableCards) {
        if (pileSet.has(candidate.id)) continue;
        const overlapsPile = pileCards.some(
          (pc) =>
            Math.abs((pc.x || 0) - (candidate.x || 0)) <= 76 &&
            Math.abs((pc.y || 0) - (candidate.y || 0)) <= 104
        );
        if (overlapsPile) {
          pileSet.add(candidate.id);
          added = true;
        }
      }
    }

    setSelectedCardIds(Array.from(pileSet));
  };

  const clampToTable = (x, y, cardDims = null) => {
    if (!tableRef.current) return { x, y };
    const isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 640;
    const halfW = cardDims?.width ? cardDims.width / 2 : isSmallScreen ? 28 : 40;
    const halfH = cardDims?.height ? cardDims.height / 2 : isSmallScreen ? 39 : 56;
    const maxX = Math.max(0, Math.floor(tableRef.current.clientWidth / 2 - halfW));
    const maxY = Math.max(0, Math.floor(tableRef.current.clientHeight / 2 - halfH));
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const handlePointerDown = (e, card) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    const cardPieceEl = e.currentTarget.querySelector('[data-card-piece="true"]');
    const rect = cardPieceEl?.getBoundingClientRect();
    const cardDims = rect ? { width: rect.width, height: rect.height } : null;

    const isPartOfMultiSelection =
      selectedCardIds.length > 1 && selectedCardIds.includes(card.id);

    const groupCards = isPartOfMultiSelection
      ? tableCards.filter((c) => selectedCardIds.includes(c.id))
      : [card];

    const origins = {};
    groupCards.forEach((c) => {
      origins[c.id] = { x: c.x || 0, y: c.y || 0 };
    });

    dragStateRef.current = {
      anchorCardId: card.id,
      pointerId: e.pointerId,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      cardDims,
      origins,
      hasDragged: false,
    };
  };

  const handlePointerMove = (e) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startPointerX;
    const dy = e.clientY - drag.startPointerY;

    if (!drag.hasDragged && Math.hypot(dx, dy) > 8) {
      drag.hasDragged = true;
    }

    if (drag.hasDragged) {
      const handRect = handRef?.current?.getBoundingClientRect();
      const isOverHand =
        handRect &&
        e.clientX >= handRect.left &&
        e.clientX <= handRect.right &&
        e.clientY >= handRect.top &&
        e.clientY <= handRect.bottom;

      onHandHoverChange?.(Boolean(isOverHand));

      const nextPositions = {};
      Object.entries(drag.origins).forEach(([id, orig]) => {
        let nextX = Math.round(orig.x + dx);
        let nextY = Math.round(orig.y + dy);
        if (!isOverHand) {
          const clamped = clampToTable(nextX, nextY, drag.cardDims);
          nextX = clamped.x;
          nextY = clamped.y;
        }
        nextPositions[id] = { x: nextX, y: nextY };
      });

      setDraggingPositions(nextPositions);

      if (!isOverHand && !rafRef.current) {
        rafRef.current = requestAnimationFrame(() => {
          const entries = Object.entries(nextPositions);
          if (entries.length === 1) {
            const [id, pos] = entries[0];
            onMoveCard?.(id, pos.x, pos.y, false);
          } else if (entries.length > 1) {
            onMoveCardGroup?.(
              entries.map(([cardId, pos]) => ({ cardId, x: pos.x, y: pos.y })),
              false
            );
          }
          rafRef.current = null;
        });
      }
    }
  };

  const handlePointerUp = (e, card) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasDragged = drag.hasDragged;
    const idsInGroup = Object.keys(drag.origins);
    const cardDims = drag.cardDims;
    dragStateRef.current = null;

    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (wasDragged) {
      onHandHoverChange?.(false);

      const handRect = handRef?.current?.getBoundingClientRect();
      const droppedOnHand =
        handRect &&
        e.clientX >= handRect.left &&
        e.clientX <= handRect.right &&
        e.clientY >= handRect.top &&
        e.clientY <= handRect.bottom;

      if (droppedOnHand) {
        if (idsInGroup.length > 1 && onPickupCards) {
          onPickupCards(idsInGroup);
        } else {
          onPickupCard?.(card.id);
        }
        setSelectedCardIds([]);
        setDraggingPositions(null);
        return;
      }

      const dx = e.clientX - drag.startPointerX;
      const dy = e.clientY - drag.startPointerY;
      const finalMoves = Object.entries(drag.origins).map(([cardId, orig]) => {
        const clamped = clampToTable(Math.round(orig.x + dx), Math.round(orig.y + dy), cardDims);
        return { cardId, x: clamped.x, y: clamped.y };
      });

      if (finalMoves.length === 1) {
        onMoveCard?.(finalMoves[0].cardId, finalMoves[0].x, finalMoves[0].y, true);
        if (!isMultiSelectMode) {
          setSelectedCardIds([finalMoves[0].cardId]);
        }
      } else if (finalMoves.length > 1) {
        onMoveCardGroup?.(finalMoves, true);
      }

      setDraggingPositions(null);
      return;
    }

    setDraggingPositions(null);

    if (clickTimerRef.current && clickTimerRef.current.cardId === card.id) {
      clearTimeout(clickTimerRef.current.timer);
      clickTimerRef.current = null;
      setSelectedCardIds((prev) => prev.filter((id) => id !== card.id));
      onPickupCard?.(card.id);
    } else {
      if (clickTimerRef.current) {
        clearTimeout(clickTimerRef.current.timer);
      }
      const timer = setTimeout(() => {
        if (isMultiSelectMode) {
          setSelectedCardIds((prev) =>
            prev.includes(card.id) ? prev.filter((id) => id !== card.id) : [...prev, card.id]
          );
        } else {
          setSelectedCardIds([card.id]);
          onFlipCard?.(card.id);
        }
        clickTimerRef.current = null;
      }, 220);
      clickTimerRef.current = { cardId: card.id, timer };
    }
  };

  return (
    <div
      ref={tableRef}
      onClick={() => {
        if (!isMultiSelectMode) {
          setSelectedCardIds([]);
        }
      }}
      style={{
        backgroundColor: `rgba(${activeTheme.rgb}, ${alpha})`,
      }}
      className={`relative w-full ${tableHeightClass} ${shapeClass} border-4 sm:border-8 ${activeTheme.borderClass} shadow-inner select-none overflow-hidden transition-[border-radius,border-color,background-color,height] duration-200 ${
        draggingPositions ? 'z-40' : ''
      }`}
    >
      {/* Dynamic mode-aware table instructions */}
      <div className="absolute top-2.5 left-3.5 right-3.5 sm:top-3 sm:left-6 sm:right-6 text-xs sm:text-sm text-emerald-100/95 pointer-events-none truncate">
        {isMultiSelectMode ? (
          <>
            <span className="sm:hidden">
              Multi-Select: 1 tap select • 2 taps pick up • Grab Pile for nearby • Drag selected group
            </span>
            <span className="hidden sm:inline">
              Multi-Select On: 1 tap/click to select • 2 taps/clicks to pick up • Grab Pile for nearby cards • Drag selected to move group
            </span>
          </>
        ) : (
          <>
            <span className="sm:hidden">
              Tap deck to draw • Drag to move • 1 tap to flip • 2 taps to pick up
            </span>
            <span className="hidden sm:inline">
              Click deck to draw • Drag to move • 1 click to flip • 2 clicks to pick up • Use Multi-Select for groups
            </span>
          </>
        )}
      </div>

      {/* Center Deck Pile */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          if (deckCount > 0) onDrawCard?.();
        }}
        title={deckCount > 0 ? 'Click to draw 1 card' : 'Deck is empty'}
        className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center ${
          deckCount > 0 ? 'cursor-pointer hover:scale-105 transition-transform' : 'opacity-40 cursor-not-allowed'
        }`}
        style={{ zIndex: 0 }}
      >
        <div className="relative w-14 sm:w-20">
          {deckCount > 0 ? (
            <>
              {deckCount > 1 && (
                <div
                  className={`absolute top-1 left-1 w-14 sm:w-20 rounded-lg shadow transition-transform duration-300 ease-in-out ${
                    isShuffling ? 'translate-x-5 rotate-6' : 'translate-x-0 rotate-0'
                  }`}
                >
                  <CardBack backStyle={backStyle} />
                </div>
              )}
              <div
                className={`relative w-14 sm:w-20 rounded-lg shadow-lg transition-transform duration-300 ease-in-out ${
                  isShuffling ? '-translate-x-5 -rotate-6 scale-105' : 'translate-x-0 rotate-0 scale-100'
                }`}
              >
                <CardBack backStyle={backStyle} />
              </div>
            </>
          ) : (
            <div className="w-14 h-20 sm:w-20 sm:h-28 rounded-lg border-2 border-dashed border-emerald-300/50 flex items-center justify-center text-xs text-emerald-200">
              Empty
            </div>
          )}
        </div>
        <span className="mt-1.5 px-2 py-0.5 rounded-full bg-emerald-950/70 text-emerald-100 text-xs font-medium">
          Deck: {deckCount}
        </span>
      </div>

      {/* Play mode toggle, Multi-Select toggle, and card/pile actions */}
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-9 sm:top-10 right-2.5 left-2.5 sm:right-3 sm:left-3 z-30 flex flex-wrap items-center justify-end gap-1.5"
      >
        <button
          type="button"
          onClick={() => onToggleDefaultPlayFace?.()}
          title="Toggle default face orientation for newly played cards"
          className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold transition-colors ${
            defaultPlayFaceUp
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100 hover:bg-emerald-500/30'
              : 'bg-emerald-950/75 border-emerald-500/30 text-emerald-100/90 hover:bg-emerald-900'
          }`}
        >
          Play mode: {defaultPlayFaceUp ? 'Face Up' : 'Face Down'}
        </button>

        <button
          type="button"
          onClick={toggleMultiSelectMode}
          className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold transition-colors ${
            isMultiSelectMode
              ? 'bg-amber-400 text-slate-950 border-amber-300'
              : 'bg-emerald-950/80 text-emerald-100 border-emerald-500/30 hover:bg-emerald-900'
          }`}
        >
          {isMultiSelectMode ? 'Multi-Select: On' : 'Multi-Select: Off'}
        </button>

        {isMultiSelectMode && selectedCardIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-950/90 border border-emerald-400/50 text-emerald-50 text-[11px] shadow">
            <span className="px-1 font-semibold text-amber-300">
              {selectedCardIds.length} selected
            </span>

            <button
              type="button"
              onClick={handleGrabNearbyPile}
              className="px-1.5 py-0.5 rounded bg-emerald-800/80 text-emerald-100 hover:bg-emerald-700 font-medium"
            >
              Grab Pile
            </button>

            {selectedCardIds.length >= 2 ? (
              <>
                <button
                  type="button"
                  onClick={() => onAlignCards?.(selectedCardIds, 'stack')}
                  className="px-1.5 py-0.5 rounded bg-indigo-500 text-white hover:bg-indigo-600 font-medium"
                >
                  Stack Neat
                </button>
                <button
                  type="button"
                  onClick={() => onAlignCards?.(selectedCardIds, 'fan')}
                  className="px-1.5 py-0.5 rounded bg-sky-500 text-slate-950 hover:bg-sky-400 font-medium"
                >
                  Fan
                </button>
                <button
                  type="button"
                  onClick={() => onFlipCards?.(selectedCardIds)}
                  className="px-1.5 py-0.5 rounded bg-emerald-700 text-white hover:bg-emerald-600 font-medium"
                >
                  Flip All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPickupCards?.(selectedCardIds);
                    setSelectedCardIds([]);
                  }}
                  className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 hover:bg-amber-300 font-medium"
                >
                  Pick Up
                </button>
              </>
            ) : (
              primarySelectedCard && (
                <>
                  <button
                    type="button"
                    onClick={() => applyFaceState(primarySelectedCard, true)}
                    className={`px-1.5 py-0.5 rounded font-medium ${
                      primarySelectedCard.faceUp
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-emerald-800/80 text-emerald-100 hover:bg-emerald-700'
                    }`}
                  >
                    Face Up
                  </button>
                  <button
                    type="button"
                    onClick={() => applyFaceState(primarySelectedCard, false)}
                    className={`px-1.5 py-0.5 rounded font-medium ${
                      !primarySelectedCard.faceUp
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-emerald-800/80 text-emerald-100 hover:bg-emerald-700'
                    }`}
                  >
                    Face Down
                  </button>
                </>
              )
            )}

            <button
              type="button"
              onClick={() => setSelectedCardIds([])}
              className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 font-medium"
              aria-label="Clear selection"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Shared Table Cards */}
      {[...tableCards]
        .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1))
        .map((card) => {
          const dragPos = draggingPositions?.[card.id];
          const isBeingDragged = Boolean(dragPos);
          const isSelected = selectedCardIds.includes(card.id);
          const posX = isBeingDragged ? dragPos.x : card.x || 0;
          const posY = isBeingDragged ? dragPos.y : card.y || 0;

          return (
            <div
              key={card.id}
              onPointerDown={(e) => handlePointerDown(e, card)}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => handlePointerUp(e, card)}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: `translate(calc(-50% + ${posX}px), calc(-50% + ${posY}px))`,
                zIndex: isBeingDragged ? 9999 : card.zIndex || 1,
                touchAction: 'none',
              }}
            >
              <Card
                card={card}
                backStyle={backStyle}
                className={`${
                  isBeingDragged
                    ? 'scale-105 shadow-2xl cursor-grabbing'
                    : 'hover:scale-105 cursor-grab'
                } ${isSelected ? 'ring-2 ring-amber-300 shadow-lg' : ''}`}
              />
            </div>
          );
        })}
    </div>
  );
}