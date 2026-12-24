// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FlagDesignerCard } from './FlagDesignerCard';

describe('FlagDesignerCard', () => {
  it('applies the design as data, with no file to upload', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    render(<FlagDesignerCard primaryColor="#2563eb" onApply={onApply} />);
    expect(document.querySelector('input[type="file"]')).toBeNull();

    await user.selectOptions(
      screen.getByDisplayValue('Vertical Tricolor'),
      'nordic-cross',
    );
    await user.selectOptions(screen.getByDisplayValue('Star'), 'none');
    await user.click(
      screen.getByRole('button', { name: /Apply Designed Flag/ }),
    );
    expect(onApply).toHaveBeenCalledWith({
      pattern: 'nordic-cross',
      primaryColor: '#2563eb',
      secondaryColor: '#f8fafc',
      tertiaryColor: '#1e293b',
      emblem: 'none',
      emblemColor: '#fbbf24',
    });
  });

  it("starts from the nation's applied design", () => {
    render(
      <FlagDesignerCard
        applied={{
          pattern: 'saltire',
          primaryColor: '#111111',
          secondaryColor: '#222222',
          tertiaryColor: '#333333',
          emblem: 'crown',
          emblemColor: '#444444',
        }}
        primaryColor="#2563eb"
        onApply={vi.fn()}
      />,
    );
    expect(screen.getByDisplayValue('Saltire')).toBeInTheDocument();
    expect(screen.getByLabelText('1')).toHaveValue('#111111');
  });
});
