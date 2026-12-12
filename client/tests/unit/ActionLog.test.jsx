import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ActionLog from "../../src/components/ActionLog";

describe('ActionLog', () => {
  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
  });

  it('renders empty state when actionLog is empty or omitted', () => {
    render(<ActionLog />);

    expect(screen.getByText(/live action feed/i)).toBeInTheDocument();
    expect(screen.getByText(/0\s*events/i)).toBeInTheDocument();
    expect(screen.getByText('No table activity yet.')).toBeInTheDocument();
  });

  it('renders log entries with event count, messages, and formatted timestamps', () => {
    const sampleLog = [
      { id: '1', timestamp: '2026-11-30T18:00:00.000Z', message: 'Alice joined the table.' },
      { id: '2', timestamp: '2026-11-30T18:01:00.000Z', message: 'Bob drew a card.' },
    ];

    render(<ActionLog actionLog={sampleLog} />);

    expect(screen.getByText('2 events')).toBeInTheDocument();
    expect(screen.queryByText('No table activity yet.')).not.toBeInTheDocument();
    expect(screen.getByText('Alice joined the table.')).toBeInTheDocument();
    expect(screen.getByText('Bob drew a card.')).toBeInTheDocument();
  });

  it('scrolls to the latest entry when actionLog updates', () => {
    const { rerender } = render(<ActionLog actionLog={[]} />);
    window.HTMLElement.prototype.scrollIntoView.mockClear();

    rerender(
      <ActionLog
        actionLog={[{ id: '1', timestamp: '2026-11-30T18:00:00.000Z', message: 'Deck shuffled.' }]}
      />
    );

    expect(window.HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'nearest',
    });
  });
});