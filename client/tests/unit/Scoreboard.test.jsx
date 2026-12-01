import { render, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import Scoreboard from '../../src/components/Scoreboard';

describe('Scoreboard', () => {
  const players = [
    { id: 'p1', username: 'Alice' },
    { id: 'p2', username: 'Bob' },
    { id: 'p3', username: 'Charlie' },
  ];

  it('renders nothing when isOpen is false', () => {
    const { container } = render(
      <Scoreboard isOpen={false} onClose={vi.fn()} players={players} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('sorts players by descending score, displays badges, and hides dealer controls when isDealer is false', () => {
    const { getAllByText, getByText, queryByText, queryByPlaceholderText } = render(
      <Scoreboard
        isOpen={true}
        onClose={vi.fn()}
        players={players}
        scores={{ p1: 4, p2: 12, p3: 0 }}
        dealerId="p2"
        currentSocketId="p1"
        isDealer={false}
        onScoreChange={vi.fn()}
      />
    );

    expect(getByText('Live standings (only the Dealer can modify scores)')).toBeInTheDocument();
    expect(getByText('(You)')).toBeInTheDocument();
    expect(getByText('Dealer')).toBeInTheDocument();

    const ranks = getAllByText(/^#\d+$/);
    expect(ranks.map((el) => el.textContent)).toEqual(['#1', '#2', '#3']);
    expect(getByText('12 pts')).toBeInTheDocument();
    expect(getByText('4 pts')).toBeInTheDocument();
    expect(getByText('0 pts')).toBeInTheDocument();

    expect(queryByText('Reset All Scores to 0')).not.toBeInTheDocument();
    expect(queryByPlaceholderText('±')).not.toBeInTheDocument();
  });

  it('supports quick delta buttons, custom delta submission, reset all scores, and closing modal', () => {
    const onScoreChange = vi.fn();
    const onClose = vi.fn();

    const { getAllByRole, getAllByPlaceholderText, getByText, container } = render(
      <Scoreboard
        isOpen={true}
        onClose={onClose}
        players={players}
        scores={{ p1: 10, p2: -3, p3: 0 }}
        dealerId="p1"
        currentSocketId="p1"
        isDealer={true}
        onScoreChange={onScoreChange}
      />
    );

    // First rendered player is p1 (highest score: 10)
    fireEvent.click(getAllByRole('button', { name: '+5' })[0]);
    expect(onScoreChange).toHaveBeenCalledWith('p1', 5);

    const customInputs = getAllByPlaceholderText('±');
    const addButtons = getAllByRole('button', { name: 'Add' });

    fireEvent.change(customInputs[0], { target: { value: '3.7' } });
    fireEvent.click(addButtons[0]);
    expect(onScoreChange).toHaveBeenCalledWith('p1', 3);
    expect(customInputs[0].value).toBe('');

    fireEvent.click(getByText('Reset All Scores to 0'));
    expect(onScoreChange).toHaveBeenCalledWith('p1', -10);
    expect(onScoreChange).toHaveBeenCalledWith('p2', 3);
    expect(onScoreChange).toHaveBeenCalledTimes(4);

    // Clicking Close button calls onClose
    fireEvent.click(getByText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Clicking backdrop calls onClose, while clicking modal inner container does not
    const backdrop = container.firstChild;
    const modalBox = backdrop.firstChild;
    fireEvent.click(modalBox);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});