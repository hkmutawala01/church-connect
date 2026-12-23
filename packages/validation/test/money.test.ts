import { describe, it, expect } from 'vitest';
import { toMinorUnits, fromMinorUnits, formatMoney, sumMinor } from '../src/money';

describe('money helpers', () => {
  it('parses plain decimals', () => {
    expect(toMinorUnits('1234.50')).toBe(123450);
    expect(toMinorUnits('0.05')).toBe(5);
    expect(toMinorUnits('100')).toBe(10000);
  });

  it('parses comma-separated input', () => {
    expect(toMinorUnits('1,234.50')).toBe(123450);
  });

  it('rejects more than two decimal places', () => {
    expect(() => toMinorUnits('1.234')).toThrow();
  });

  it('rejects negative and malformed input', () => {
    expect(() => toMinorUnits('-5.00')).toThrow();
    expect(() => toMinorUnits('abc')).toThrow();
    expect(() => toMinorUnits('')).toThrow();
  });

  it('round-trips minor units', () => {
    expect(fromMinorUnits(toMinorUnits('9876.54'))).toBe('9876.54');
  });

  it('sums safely', () => {
    expect(sumMinor([toMinorUnits('0.1'), toMinorUnits('0.2')])).toBe(30);
  });

  it('formats for display', () => {
    expect(formatMoney(123450, 'KES', 'en-KE')).toContain('1,234.50');
  });
});
