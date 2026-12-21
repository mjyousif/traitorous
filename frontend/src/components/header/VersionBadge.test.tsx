// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const copyText = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../../utils/clipboard', () => ({ copyText }));

import { VersionBadge } from './VersionBadge';

// CI stamps the full 40-character `github.sha`. The app never shows, announces or copies more
// than the short hash (#712).
const SHA = '2f025d4cb9fb521112ea4e835c1858c74b9bc12b';
const LONG_HASH = /[0-9a-f]{8,}/i;

describe('VersionBadge', () => {
  it('shows, labels and copies only the short hash; the full one stays in the link', async () => {
    const { container } = render(<VersionBadge stamp={SHA} />);
    const short = '2f025d4';

    expect(container.textContent).toBe(`rev ${short}`);
    for (const el of container.querySelectorAll('[title], [aria-label]')) {
      expect(el.getAttribute('title') ?? '').not.toMatch(LONG_HASH);
      expect(el.getAttribute('aria-label') ?? '').not.toMatch(LONG_HASH);
    }
    expect(
      screen.getByRole('link', { name: 'View commit on GitHub' }),
    ).toHaveAttribute(
      'href',
      `https://github.com/mjyousif/traitorous/commit/${SHA}`,
    );

    fireEvent.click(screen.getByRole('button'));
    expect(copyText).toHaveBeenCalledWith(short);
  });

  it('keeps "-dirty" on a local build with changes, still short', () => {
    const { container } = render(<VersionBadge stamp={`${SHA}-dirty`} />);
    expect(container.textContent).toBe('rev 2f025d4-dirty');
    expect(container.innerHTML.replace(/href="[^"]*"/, '')).not.toMatch(
      LONG_HASH,
    );
  });
});
