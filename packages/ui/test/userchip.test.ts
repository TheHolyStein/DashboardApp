import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { UserChip, USER_PALETTE, initials, userColor } from '../src/index.js';

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

describe('user colour', () => {
  it('every palette colour has 4.5:1 against white', () => {
    expect(USER_PALETTE.length).toBeGreaterThanOrEqual(8);
    for (const c of USER_PALETTE) expect(1.05 / (lum(c) + 0.05), c).toBeGreaterThanOrEqual(4.5);
  });
  it('is deterministic and from the palette', () => {
    expect(userColor('u-1')).toBe(userColor('u-1'));
    expect(USER_PALETTE).toContain(userColor('anything'));
  });
  it('initials', () => {
    expect(initials('Anna Maria')).toBe('AM');
    expect(initials('  dani ')).toBe('D');
    expect(initials('Anna Maria Lena')).toBe('AM');
    expect(initials('')).toBe('?');
  });
});

describe('UserChip', () => {
  it('has title and a visually hidden name', () => {
    const { container } = render(UserChip, { props: { id: 'u-1', name: 'Anna Maria' } });
    expect(container.querySelector('[title="Anna Maria"]')).toBeTruthy();
    expect(screen.getByText('Anna Maria')).toBeTruthy();
    expect(screen.getByText('AM')).toBeTruthy();
  });
  it('null id (shared) renders neutral without crashing', () => {
    const { container } = render(UserChip, { props: { id: null, name: 'Shared' } });
    expect(container.querySelector('.chip')?.getAttribute('data-shared')).toBe('true');
  });
});
