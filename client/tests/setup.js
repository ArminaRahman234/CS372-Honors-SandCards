import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

globalThis.expect = expect;
await import('@testing-library/jest-dom');

afterEach(() => {
  cleanup();
});