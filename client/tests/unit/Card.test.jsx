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

import Card from '../../src/components/Card';

describe('Card', () => {
  it('renders the matching face-up card SVG when faceUp is true', () => {
    const { getByTestId, queryByTestId } = render(
      <Card card={{ suit: 'spades', value: 'A', faceUp: true }} />
    );

    expect(getByTestId('deck-Sa')).toBeInTheDocument();
    expect(queryByTestId('deck-B1')).not.toBeInTheDocument();
  });

  it('renders the card back instead of the face card when face down', () => {
    const { getByTestId, queryByTestId } = render(
      <Card card={{ suit: 'hearts', value: 'K', faceUp: false }} />
    );

    expect(getByTestId('deck-B1')).toBeInTheDocument();
    expect(queryByTestId('deck-Hk')).not.toBeInTheDocument();
  });

  it('respects the faceUp prop over card.faceUp', () => {
    const { getByTestId } = render(
      <Card card={{ suit: 'diamonds', value: '10', faceUp: false }} faceUp />
    );

    expect(getByTestId('deck-D10')).toBeInTheDocument();
  });

  it('calls onClick when clicked', () => {
    const handleClick = vi.fn();
    const { container } = render(
      <Card card={{ suit: 'clubs', value: '2', faceUp: true }} onClick={handleClick} />
    );

    fireEvent.click(container.firstChild);
    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});