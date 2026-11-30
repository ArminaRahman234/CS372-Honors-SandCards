import {
  createDeck,
  shuffleDeck,
  createInitialGameState,
  dealCards,
  playCardToTable,
  moveTableCard,
  flipTableCard,
  drawCardFromDeck,
  pickupCardFromTable,
} from '../gameLogic.js';

describe('gameLogic unit tests', () => {
  describe('createDeck & shuffleDeck', () => {
    test('createDeck generates 52 unique standard playing cards initialized face-down', () => {
      const deck = createDeck();
      expect(deck).toHaveLength(52);

      const ids = new Set(deck.map((c) => c.id));
      expect(ids.size).toBe(52);
      expect(ids.has('AS')).toBe(true);
      expect(ids.has('10H')).toBe(true);
      expect(ids.has('KD')).toBe(true);
      expect(ids.has('2C')).toBe(true);

      for (const card of deck) {
        expect(card.faceUp).toBe(false);
        expect(card.x).toBe(0);
        expect(card.y).toBe(0);
        expect(card.zIndex).toBe(1);
      }
    });

    test('shuffleDeck preserves all 52 cards while randomizing order', () => {
      const original = createDeck();
      const originalOrder = original.map((c) => c.id);

      const shuffled = shuffleDeck([...original]);
      expect(shuffled).toHaveLength(52);
      expect(new Set(shuffled.map((c) => c.id)).size).toBe(52);
      expect(shuffled.map((c) => c.id)).not.toEqual(originalOrder);
    });
  });

  describe('createInitialGameState', () => {
    test('initializes a shuffled 52-card deck and empty table, hands, scores, and actionLog', () => {
      const state = createInitialGameState();
      expect(state.deck).toHaveLength(52);
      expect(state.tableCards).toEqual([]);
      expect(state.hands).toEqual({});
      expect(state.scores).toEqual({});
      expect(state.actionLog).toEqual([]);
    });
  });

  describe('dealCards', () => {
    test('deals specified card count round-robin to each player and removes them from the deck', () => {
      const state = createInitialGameState();
      const players = ['p1', 'p2', 'p3'];

      dealCards(state, players, 5);

      expect(state.hands.p1).toHaveLength(5);
      expect(state.hands.p2).toHaveLength(5);
      expect(state.hands.p3).toHaveLength(5);
      expect(state.deck).toHaveLength(37);
    });

    test('stops safely without pushing undefined when deck runs out mid-deal', () => {
      const state = createInitialGameState();
      state.deck = state.deck.slice(0, 4); // Only 4 cards left

      dealCards(state, ['p1', 'p2', 'p3'], 2);

      expect(state.deck).toHaveLength(0);
      expect(state.hands.p1).toHaveLength(2);
      expect(state.hands.p2).toHaveLength(1);
      expect(state.hands.p3).toHaveLength(1);
      expect(state.hands.p2.includes(undefined)).toBe(false);
    });
  });

  describe('drawCardFromDeck', () => {
    test('moves top card of deck into target player hand', () => {
      const state = createInitialGameState();
      const topCard = state.deck[state.deck.length - 1];

      drawCardFromDeck(state, 'p1');

      expect(state.deck).toHaveLength(51);
      expect(state.hands.p1).toEqual([topCard]);
    });

    test('does nothing when the deck is empty', () => {
      const state = createInitialGameState();
      state.deck = [];

      drawCardFromDeck(state, 'p1');

      expect(state.deck).toHaveLength(0);
      expect(state.hands.p1).toBeUndefined();
    });
  });

  describe('playCardToTable', () => {
    test('moves card from player hand onto table face-down at given coordinates', () => {
      const state = createInitialGameState();
      dealCards(state, ['p1'], 2);
      const playedCard = state.hands.p1[0];
      playedCard.faceUp = true; // Ensure playing resets card to face-down

      playCardToTable(state, 'p1', playedCard.id, 145, 210);

      expect(state.hands.p1).toHaveLength(1);
      expect(state.tableCards).toHaveLength(1);
      expect(state.tableCards[0]).toMatchObject({
        id: playedCard.id,
        x: 145,
        y: 210,
        faceUp: false,
        zIndex: 1,
      });
    });

    test('ignores unknown player or card not in player hand', () => {
      const state = createInitialGameState();
      dealCards(state, ['p1'], 1);

      playCardToTable(state, 'unknown-player', 'AS', 50, 50);
      playCardToTable(state, 'p1', 'NON_EXISTENT', 50, 50);

      expect(state.hands.p1).toHaveLength(1);
      expect(state.tableCards).toHaveLength(0);
    });
  });

  describe('moveTableCard & flipTableCard', () => {
    test('updates card coordinates and increments zIndex above existing table cards', () => {
      const state = createInitialGameState();
      dealCards(state, ['p1'], 2);
      const [first, second] = state.hands.p1;

      playCardToTable(state, 'p1', first.id, 10, 10);
      playCardToTable(state, 'p1', second.id, 20, 20);
      expect(second.zIndex).toBe(2);

      moveTableCard(state, first.id, 300, 400);

      expect(first.x).toBe(300);
      expect(first.y).toBe(400);
      expect(first.zIndex).toBe(3);
    });

    test('toggles faceUp visibility state on a table card', () => {
      const state = createInitialGameState();
      dealCards(state, ['p1'], 1);
      const card = state.hands.p1[0];
      playCardToTable(state, 'p1', card.id, 50, 50);

      expect(state.tableCards[0].faceUp).toBe(false);
      flipTableCard(state, card.id);
      expect(state.tableCards[0].faceUp).toBe(true);
      flipTableCard(state, card.id);
      expect(state.tableCards[0].faceUp).toBe(false);
    });

    test('safely ignores move or flip calls for nonexistent table cards', () => {
      const state = createInitialGameState();
      expect(() => moveTableCard(state, 'MISSING', 100, 100)).not.toThrow();
      expect(() => flipTableCard(state, 'MISSING')).not.toThrow();
    });
  });

  describe('pickupCardFromTable', () => {
    test('returns table card to player hand and resets faceUp and coordinates', () => {
      const state = createInitialGameState();
      dealCards(state, ['p1'], 1);
      const card = state.hands.p1[0];
      playCardToTable(state, 'p1', card.id, 180, 220);
      flipTableCard(state, card.id);

      pickupCardFromTable(state, 'p2', card.id);

      expect(state.tableCards).toHaveLength(0);
      expect(state.hands.p2).toHaveLength(1);
      expect(state.hands.p2[0]).toMatchObject({
        id: card.id,
        faceUp: false,
        x: 0,
        y: 0,
      });
    });

    test('ignores pickup if card is not on the table', () => {
      const state = createInitialGameState();
      pickupCardFromTable(state, 'p1', 'MISSING');
      expect(state.hands.p1).toBeUndefined();
    });
  });
});