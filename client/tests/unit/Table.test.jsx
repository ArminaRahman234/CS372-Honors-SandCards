import { render, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@letele/playing-cards', () => {
  const makeCard = (name) => {
    const Component = (props) => <svg data-testid={`deck-${name}`} {...props} />;
    Component.displayName = `Deck.${name}`;
    return Component;
  };

  return {
    Sa: makeCard('Sa'),
    Hk: makeCard('Hk'),
    D10: makeCard('D10'),
    C2: makeCard('C2'),
    B1: makeCard('B1'),
  };
});

import Table from '../../src/components/Table';

function attachPointerMocks(el) {
  el.setPointerCapture = vi.fn();
  el.releasePointerCapture = vi.fn();
  el.hasPointerCapture = vi.fn(() => false);
}

describe('Table', () => {
  const sampleCards = [
    { id: 't1', suit: 'spades', value: 'A', faceUp: true, x: 0, y: 0, zIndex: 1 },
  ];

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders empty deck state when deckCount is 0 and calls onDrawCard when deck has cards', () => {
    const onDrawCard = vi.fn();
    const { getByText, rerender } = render(
      <Table deckCount={0} onDrawCard={onDrawCard} />
    );

    expect(getByText('Empty')).toBeInTheDocument();
    expect(getByText('Deck: 0')).toBeInTheDocument();

    fireEvent.click(getByText('Deck: 0'));
    expect(onDrawCard).not.toHaveBeenCalled();

    rerender(<Table deckCount={52} onDrawCard={onDrawCard} />);
    expect(getByText('Deck: 52')).toBeInTheDocument();

    fireEvent.click(getByText('Deck: 52'));
    expect(onDrawCard).toHaveBeenCalledTimes(1);
  });

  it('calls onFlipCard after 220ms on single click and onPickupCard on double click', () => {
    const onFlipCard = vi.fn();
    const onPickupCard = vi.fn();

    const { getByTestId } = render(
      <Table
        tableCards={sampleCards}
        deckCount={10}
        onFlipCard={onFlipCard}
        onPickupCard={onPickupCard}
      />
    );

    const cardWrapper = getByTestId('deck-Sa').parentElement.parentElement;
    attachPointerMocks(cardWrapper);

    // Single click
    fireEvent.pointerDown(cardWrapper, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerUp(cardWrapper, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 200,
      clientY: 200,
    });

    expect(onFlipCard).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(onFlipCard).toHaveBeenCalledTimes(1);
    expect(onFlipCard).toHaveBeenCalledWith('t1');

    // Double click within 220ms
    fireEvent.pointerDown(cardWrapper, {
      pointerId: 2,
      pointerType: 'mouse',
      button: 0,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerUp(cardWrapper, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 200,
      clientY: 200,
    });

    fireEvent.pointerDown(cardWrapper, {
      pointerId: 3,
      pointerType: 'mouse',
      button: 0,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerUp(cardWrapper, {
      pointerId: 3,
      pointerType: 'mouse',
      clientX: 200,
      clientY: 200,
    });

    expect(onPickupCard).toHaveBeenCalledTimes(1);
    expect(onPickupCard).toHaveBeenCalledWith('t1');

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onFlipCard).toHaveBeenCalledTimes(1);
  });

  it('calls onMoveCard with clamped final coordinates when dragged on the table', () => {
    const onMoveCard = vi.fn();
    const { getByTestId, container } = render(
      <Table
        tableCards={sampleCards}
        deckCount={10}
        onMoveCard={onMoveCard}
      />
    );

    const tableEl = container.firstChild;
    Object.defineProperty(tableEl, 'clientWidth', { value: 600, configurable: true });
    Object.defineProperty(tableEl, 'clientHeight', { value: 500, configurable: true });

    const cardWrapper = getByTestId('deck-Sa').parentElement.parentElement;
    attachPointerMocks(cardWrapper);

    fireEvent.pointerDown(cardWrapper, {
      pointerId: 10,
      pointerType: 'mouse',
      button: 0,
      clientX: 300,
      clientY: 250,
    });
    fireEvent.pointerMove(cardWrapper, {
      pointerId: 10,
      pointerType: 'mouse',
      clientX: 380,
      clientY: 290,
    });
    fireEvent.pointerUp(cardWrapper, {
      pointerId: 10,
      pointerType: 'mouse',
      clientX: 380,
      clientY: 290,
    });

    expect(onMoveCard).toHaveBeenCalledWith('t1', 80, 40, true);
  });

  it('notifies hand hover state and calls onPickupCard when dropped inside handRef bounds', () => {
    const onHandHoverChange = vi.fn();
    const onPickupCard = vi.fn();

    const handEl = document.createElement('div');
    handEl.getBoundingClientRect = () => ({
      left: 0,
      top: 500,
      right: 800,
      bottom: 650,
      width: 800,
      height: 150,
    });
    const handRef = { current: handEl };

    const { getByTestId } = render(
      <Table
        tableCards={sampleCards}
        deckCount={10}
        handRef={handRef}
        onHandHoverChange={onHandHoverChange}
        onPickupCard={onPickupCard}
      />
    );

    const cardWrapper = getByTestId('deck-Sa').parentElement.parentElement;
    attachPointerMocks(cardWrapper);

    fireEvent.pointerDown(cardWrapper, {
      pointerId: 20,
      pointerType: 'mouse',
      button: 0,
      clientX: 300,
      clientY: 300,
    });
    fireEvent.pointerMove(cardWrapper, {
      pointerId: 20,
      pointerType: 'mouse',
      clientX: 320,
      clientY: 560,
    });

    expect(onHandHoverChange).toHaveBeenCalledWith(true);

    fireEvent.pointerUp(cardWrapper, {
      pointerId: 20,
      pointerType: 'mouse',
      clientX: 320,
      clientY: 560,
    });

    expect(onHandHoverChange).toHaveBeenLastCalledWith(false);
    expect(onPickupCard).toHaveBeenCalledTimes(1);
    expect(onPickupCard).toHaveBeenCalledWith('t1');
  });
});