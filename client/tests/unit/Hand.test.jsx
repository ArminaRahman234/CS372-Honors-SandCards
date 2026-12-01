import { render, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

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

import Hand from '../../src/components/Hand';

function createCardWrapper(container, index = 0) {
  // The card wrappers sit inside the hand fan container's flex row
  const row = container.querySelector('.flex.justify-center.items-end');
  return row?.children[index];
}

function attachPointerMocks(el) {
  el.setPointerCapture = vi.fn();
  el.releasePointerCapture = vi.fn();
  el.hasPointerCapture = vi.fn(() => false);
}

describe('Hand', () => {
  const sampleHand = [
    { id: 'c1', suit: 'spades', value: 'A', faceUp: false },
    { id: 'c2', suit: 'hearts', value: 'K', faceUp: false },
  ];

  it('renders the empty hand message when no cards are present', () => {
    const { getByText } = render(<Hand hand={[]} />);

    expect(getByText(/Your Private Hand \(0\)/)).toBeInTheDocument();
    expect(
      getByText(/Your hand is empty\. Click the center deck or wait for the dealer to deal\./)
    ).toBeInTheDocument();
  });

  it('renders cards face-up and displays the drop target banner when isDropTarget is true', () => {
    const { getByText, getByTestId } = render(
      <Hand hand={sampleHand} isDropTarget />
    );

    expect(getByText(/Your Private Hand \(2\)/)).toBeInTheDocument();
    expect(getByText('Release to pick up into hand')).toBeInTheDocument();
    expect(getByTestId('deck-Sa')).toBeInTheDocument();
    expect(getByTestId('deck-Hk')).toBeInTheDocument();
  });

  it('calls onPlayCardRandom when pointer moves less than 6px and is released', () => {
    const onPlayCardRandom = vi.fn();
    const { container } = render(
      <Hand hand={sampleHand} onPlayCardRandom={onPlayCardRandom} />
    );

    const cardEl = createCardWrapper(container, 0);
    attachPointerMocks(cardEl);

    fireEvent.pointerDown(cardEl, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 100,
      clientY: 500,
    });
    fireEvent.pointerMove(cardEl, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 103,
      clientY: 502,
    });
    fireEvent.pointerUp(cardEl, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 103,
      clientY: 502,
    });

    expect(onPlayCardRandom).toHaveBeenCalledTimes(1);
    expect(onPlayCardRandom).toHaveBeenCalledWith('c1');
  });

  it('shows a floating drag preview and calls onPlayCardAt with clamped table coordinates on drop inside tableRef', () => {
    const onPlayCardAt = vi.fn();
    const onPlayCardRandom = vi.fn();

    const tableEl = document.createElement('div');
    tableEl.getBoundingClientRect = () => ({
      left: 100,
      top: 100,
      right: 500, // width = 400 -> centerX = 300, maxX = 156
      bottom: 400, // height = 300 -> centerY = 250, maxY = 90
      width: 400,
      height: 300,
    });
    const tableRef = { current: tableEl };

    const { container, getAllByTestId, queryAllByTestId } = render(
      <Hand
        hand={sampleHand}
        tableRef={tableRef}
        onPlayCardAt={onPlayCardAt}
        onPlayCardRandom={onPlayCardRandom}
      />
    );

    const cardEl = createCardWrapper(container, 1);
    attachPointerMocks(cardEl);

    fireEvent.pointerDown(cardEl, {
      pointerId: 2,
      pointerType: 'mouse',
      button: 0,
      clientX: 250,
      clientY: 550,
    });
    fireEvent.pointerMove(cardEl, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 350,
      clientY: 270,
    });

    // While dragging, both the hand card and floating preview render deck-Hk
    expect(getAllByTestId('deck-Hk').length).toBe(2);

    fireEvent.pointerUp(cardEl, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 350,
      clientY: 270,
    });

    expect(queryAllByTestId('deck-Hk').length).toBe(1);
    expect(onPlayCardRandom).not.toHaveBeenCalled();
    expect(onPlayCardAt).toHaveBeenCalledTimes(1);
    expect(onPlayCardAt).toHaveBeenCalledWith('c2', 50, 20);
  });
});