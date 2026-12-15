import { minCellWidthForConnectors } from './cell-util';

describe('minCellWidthForConnectors', () => {
  it('leaves room for the connector dots below the cell', () => {
    expect(minCellWidthForConnectors(0)).toBe(100);
    expect(minCellWidthForConnectors(2)).toBe(600);
    expect(minCellWidthForConnectors(4)).toBeGreaterThan(
      minCellWidthForConnectors(3),
    );
  });
});
