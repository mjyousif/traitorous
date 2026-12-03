// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CollapsedRail, type CollapsedRailProps } from './CollapsedRail';

const props = (
  extra: Partial<CollapsedRailProps> = {},
): CollapsedRailProps => ({
  onToggleCollapse: vi.fn(),
  ...extra,
});

describe('CollapsedRail', () => {
  it('omits zoom and hypothetical mode toggles when collapsed', () => {
    const p = props();
    render(<CollapsedRail {...p} />);
    expect(screen.queryByTitle(/Zoom/)).toBeNull();
    expect(screen.queryByTitle(/Hypothetical Mode/)).toBeNull();
  });
});
