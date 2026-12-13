import { render, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { mockSocket, mockPeerInstance } = vi.hoisted(() => ({
  mockSocket: {
    id: 'sock-p1',
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
  mockPeerInstance: {
    on: vi.fn(),
    call: vi.fn(),
    destroy: vi.fn(),
  },
}));

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => mockSocket),
}));

vi.mock('peerjs', () => ({
  default: vi.fn(function MockPeer() {
    return mockPeerInstance;
  }),
}));

vi.mock('@react-oauth/google', () => ({
  GoogleOAuthProvider: ({ children }) => <>{children}</>,
  GoogleLogin: () => <button type="button">Sign in with Google</button>,
  googleLogout: vi.fn(),
}));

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

function getSocketHandler(eventName) {
  const match = mockSocket.on.mock.calls.filter(([ev]) => ev === eventName).at(-1);
  return match?.[1];
}

function attachPointerMocks(el) {
  el.setPointerCapture = vi.fn();
  el.releasePointerCapture = vi.fn();
  el.hasPointerCapture = vi.fn(() => false);
}

import App from '../../src/App';

describe('Integration: Gameplay & real-time state sync across Hand, Table, Seats, and ActionLog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.history.pushState({}, '', '/');
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('plays a card from Hand onto Table, syncs game_state_updated to Table, PlayerSeats, and ActionLog, and picks it back up', async () => {
    const { container, getByText, getAllByText, getByTestId } = render(<App />);

    const roomUpdatedHandler = getSocketHandler('room_updated');
    const gameStateHandler = getSocketHandler('game_state_updated');
    expect(roomUpdatedHandler).toBeTypeOf('function');
    expect(gameStateHandler).toBeTypeOf('function');

    roomUpdatedHandler({
      roomCode: 'PLAY01',
      hostId: 'sock-p1',
      dealerId: 'sock-p1',
      players: [
        { id: 'sock-p2', username: 'Bob', isMuted: true },
        { id: 'sock-p1', username: 'Alice', isMuted: false },
      ],
      gameState: {
        deck: new Array(48).fill({ id: 'd' }),
        tableCards: [],
        hands: {
          'sock-p1': [{ id: 'c-sa', suit: 'spades', value: 'A', faceUp: true }],
          'sock-p2': [{ id: 'c-hk', suit: 'hearts', value: 'K', faceUp: false }],
        },
        handCounts: { 'sock-p1': 1, 'sock-p2': 2 },
        scores: { 'sock-p1': 0, 'sock-p2': 0 },
        actionLog: [],
      },
    });

    await waitFor(() => {
      expect(getByText(/Room Code: PLAY01/i)).toBeInTheDocument();
    });

    expect(getAllByText('Alice (You)').length).toBeGreaterThanOrEqual(2);
    expect(getAllByText('Bob').length).toBeGreaterThanOrEqual(2);
    expect(getByText('Your Private Hand (1)')).toBeInTheDocument();

    const tableEl = container.querySelector('.border-amber-900');
    expect(tableEl).not.toBeNull();
    tableEl.getBoundingClientRect = () => ({
      left: 100,
      top: 100,
      right: 500,
      bottom: 400,
      width: 400,
      height: 300,
    });

    const handRow = container.querySelector('.flex.justify-center.items-end');
    const handCardWrapper = handRow.children[0];
    attachPointerMocks(handCardWrapper);

    fireEvent.pointerDown(handCardWrapper, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 250,
      clientY: 550,
    });
    fireEvent.pointerMove(handCardWrapper, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 340,
      clientY: 260,
    });
    fireEvent.pointerUp(handCardWrapper, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 340,
      clientY: 260,
    });

    expect(mockSocket.emit).toHaveBeenCalledWith('play_card', {
      roomCode: 'PLAY01',
      cardId: 'c-sa',
      x: 40,
      y: 10,
    });

    gameStateHandler({
      deck: new Array(48).fill({ id: 'd' }),
      tableCards: [{ id: 'c-sa', suit: 'spades', value: 'A', faceUp: true, x: 40, y: 10, zIndex: 1 }],
      hands: {
        'sock-p1': [],
        'sock-p2': [{ id: 'c-hk', suit: 'hearts', value: 'K', faceUp: false }],
      },
      handCounts: { 'sock-p1': 0, 'sock-p2': 2 },
      scores: { 'sock-p1': 0, 'sock-p2': 0 },
      actionLog: [
        {
          id: 'log-10',
          timestamp: '2026-11-30T20:00:00.000Z',
          message: 'Alice played Ace of Spades.',
        },
      ],
    });

    await waitFor(() => {
      expect(getByText('Your Private Hand (0)')).toBeInTheDocument();
    });
    expect(getByText('Alice played Ace of Spades.')).toBeInTheDocument();
    expect(getByText(/1\s*events/i)).toBeInTheDocument();

    const tableCardWrapper = getByTestId('deck-Sa').parentElement.parentElement;
    attachPointerMocks(tableCardWrapper);

    fireEvent.pointerDown(tableCardWrapper, {
      pointerId: 3,
      pointerType: 'mouse',
      button: 0,
      clientX: 340,
      clientY: 260,
    });
    fireEvent.pointerUp(tableCardWrapper, {
      pointerId: 3,
      pointerType: 'mouse',
      clientX: 340,
      clientY: 260,
    });
    fireEvent.click(tableCardWrapper);

    expect(mockSocket.emit).toHaveBeenCalledWith('play_card', {
      roomCode: 'PLAY01',
      cardId: 'c-sa',
      x: 40,
      y: 10,
    });

    const handRect = {
      left: 0,
      top: 500,
      right: 1000,
      bottom: 650,
      width: 1000,
      height: 150,
    };
    const handOverlay = container.querySelector('.fixed.bottom-0');
    expect(handOverlay).not.toBeNull();
    handOverlay.getBoundingClientRect = () => handRect;
    handOverlay.querySelectorAll('*').forEach((node) => {
      node.getBoundingClientRect = () => handRect;
    });

    fireEvent.pointerDown(tableCardWrapper, {
      pointerId: 2,
      pointerType: 'mouse',
      button: 0,
      clientX: 340,
      clientY: 260,
    });
    fireEvent.pointerMove(tableCardWrapper, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 340,
      clientY: 540,
    });
    fireEvent.pointerUp(tableCardWrapper, {
      pointerId: 2,
      pointerType: 'mouse',
      clientX: 340,
      clientY: 540,
    });

    expect(mockSocket.emit).toHaveBeenCalledWith('pickup_card', {
      roomCode: 'PLAY01',
      cardId: 'c-sa',
    });

    gameStateHandler({
      deck: new Array(48).fill({ id: 'd' }),
      tableCards: [],
      hands: {
        'sock-p1': [{ id: 'c-sa', suit: 'spades', value: 'A', faceUp: true }],
        'sock-p2': [{ id: 'c-hk', suit: 'hearts', value: 'K', faceUp: false }],
      },
      handCounts: { 'sock-p1': 1, 'sock-p2': 2 },
      scores: { 'sock-p1': 0, 'sock-p2': 0 },
      actionLog: [
        {
          id: 'log-10',
          timestamp: '2026-11-30T20:00:00.000Z',
          message: 'Alice played Ace of Spades.',
        },
        {
          id: 'log-11',
          timestamp: '2026-11-30T20:00:05.000Z',
          message: 'Alice picked up Ace of Spades.',
        },
      ],
    });

    await waitFor(() => {
      expect(getByText('Your Private Hand (1)')).toBeInTheDocument();
    });
    expect(getByText('Alice picked up Ace of Spades.')).toBeInTheDocument();
    expect(getByText(/2\s*events/i)).toBeInTheDocument();
  });

  it('emits draw_card on deck click and handles dealer shuffle, deal, and reset actions', async () => {
    const { getByText, getByLabelText } = render(<App />);

    const roomUpdatedHandler = getSocketHandler('room_updated');
    const gameStateHandler = getSocketHandler('game_state_updated');

    roomUpdatedHandler({
      roomCode: 'PLAY02',
      hostId: 'sock-p1',
      dealerId: 'sock-p1',
      players: [{ id: 'sock-p1', username: 'Alice', isMuted: true }],
      gameState: {
        deck: new Array(10).fill({ id: 'd' }),
        tableCards: [],
        hands: { 'sock-p1': [] },
        handCounts: { 'sock-p1': 0 },
        scores: { 'sock-p1': 0 },
        actionLog: [],
      },
    });

    await waitFor(() => {
      expect(getByText('Deck: 10')).toBeInTheDocument();
    });

    fireEvent.click(getByText('Deck: 10'));
    expect(mockSocket.emit).toHaveBeenCalledWith('draw_card', { roomCode: 'PLAY02' });

    fireEvent.click(getByText('Shuffle Deck'));
    expect(mockSocket.emit).toHaveBeenCalledWith('shuffle_deck', { roomCode: 'PLAY02' });

    fireEvent.change(getByLabelText('Number of cards to deal'), { target: { value: '3' } });
    fireEvent.click(getByText('Deal'));
    expect(mockSocket.emit).toHaveBeenCalledWith('deal_cards', {
      roomCode: 'PLAY02',
      count: 3,
    });

    fireEvent.click(getByText('Reset Table'));
    expect(mockSocket.emit).toHaveBeenCalledWith('reset_game', { roomCode: 'PLAY02' });

    gameStateHandler({
      deck: new Array(7).fill({ id: 'd' }),
      tableCards: [],
      hands: {
        'sock-p1': [
          { id: 'c-1', suit: 'diamonds', value: '10', faceUp: true },
          { id: 'c-2', suit: 'clubs', value: '2', faceUp: true },
          { id: 'c-3', suit: 'hearts', value: 'K', faceUp: true },
        ],
      },
      handCounts: { 'sock-p1': 3 },
      scores: { 'sock-p1': 0 },
      actionLog: [
        {
          id: 'log-20',
          timestamp: '2026-11-30T20:01:00.000Z',
          message: 'Alice drew a card from the deck.',
        },
      ],
    });

    await waitFor(() => {
      expect(getByText('Deck: 7')).toBeInTheDocument();
    });
    expect(getByText('Your Private Hand (3)')).toBeInTheDocument();
    expect(getByText('Alice drew a card from the deck.')).toBeInTheDocument();
  });
});