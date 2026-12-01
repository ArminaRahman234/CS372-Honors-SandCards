import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import PlayerSeats from '../../src/components/PlayerSeats';

describe('PlayerSeats', () => {
  it('renders nothing when seats is empty', () => {
    const { container } = render(<PlayerSeats seats={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders player names, "(You)" badge, Host and Dealer badges, and singular/plural card counts with scores', () => {
    const seats = [
      { id: 's1', username: 'Alice', isMuted: true },
      { id: 's2', username: 'Bob', isMuted: false },
    ];

    const { getByText, getByTitle, queryByText } = render(
      <PlayerSeats
        seats={seats}
        currentSocketId="s1"
        hostId="s1"
        dealerId="s2"
        handCounts={{ s1: 1, s2: 3 }}
        scores={{ s1: 15, s2: 0 }}
      />
    );

    expect(getByText('Alice (You)')).toBeInTheDocument();
    expect(getByText('Bob')).toBeInTheDocument();
    expect(queryByText('Bob (You)')).not.toBeInTheDocument();

    expect(getByText('Host')).toBeInTheDocument();
    expect(getByText('Dealer')).toBeInTheDocument();

    expect(getByText('1 card • 15 pts')).toBeInTheDocument();
    expect(getByText('3 cards • 0 pts')).toBeInTheDocument();

    expect(getByTitle('Muted')).toBeInTheDocument();
    expect(getByTitle('Mic Live')).toBeInTheDocument();
  });

  it('defaults missing handCounts and scores to 0 cards and 0 pts', () => {
    const seats = [{ id: 's3', username: 'Charlie', isMuted: true }];

    const { getByText } = render(<PlayerSeats seats={seats} />);

    expect(getByText('Charlie')).toBeInTheDocument();
    expect(getByText('0 cards • 0 pts')).toBeInTheDocument();
  });
});