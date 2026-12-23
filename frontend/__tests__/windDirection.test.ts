import { circularMean, lowPassHeading } from '../src/utils/windDirection';

test('circular mean crosses north correctly', () => {
  expect(circularMean([359, 1])).toBe(0);
});

test('low-pass heading follows the short arc across north', () => {
  expect(lowPassHeading(359, 1)).toBeCloseTo(359.4, 1);
});

test('low-pass factor outside (0, 1] is rejected', () => {
  expect(() => lowPassHeading(10, 20, 0)).toThrow('factor');
});
