// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PhaseToast } from './PhaseToast';

describe('PhaseToast', () => {
  it('shows the summary, opens the results, and can be dismissed', () => {
    const onClick = vi.fn();
    const onDismiss = vi.fn();
    render(
      <PhaseToast
        toast={{
          id: 1,
          title: 'Spring 1902 Movement resolved',
          body: 'Fall 1902 Movement: orders due.',
          action: { label: 'View results', onClick },
        }}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Spring 1902 Movement resolved',
    );
    expect(screen.getByTestId('phase-toast-body')).toHaveTextContent(
      'orders due',
    );
    fireEvent.click(screen.getByRole('button', { name: 'View results' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });
});
