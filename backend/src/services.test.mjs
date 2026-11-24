import { describe, expect, it } from 'vitest';
import services from './services.js';

const { countRange } = services;

describe('PDF page range selection', () => {
  it('selects every page when the range is ALL or omitted', () => {
    expect(countRange('ALL', 7)).toBe(7);
    expect(countRange(undefined, 7)).toBe(7);
  });

  it('counts unique pages in comma-separated ranges', () => {
    expect(countRange('1-3, 3, 5', 8)).toBe(4);
  });

  it('rejects malformed, empty, and out-of-bounds ranges', () => {
    expect(() => countRange('1-x', 8)).toThrow('Invalid page range');
    expect(() => countRange(' , ', 8)).toThrow('No pages selected');
    expect(() => countRange('2-9', 8)).toThrow('outside the PDF page count');
  });
});
