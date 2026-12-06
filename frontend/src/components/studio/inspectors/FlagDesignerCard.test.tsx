// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FlagDesignerCard } from './FlagDesignerCard';

const renderCard = (uploadsEnabled?: boolean) =>
  render(
    <FlagDesignerCard
      powerId="ENG"
      primaryColor="#2563eb"
      onUploadFlagFile={vi.fn()}
      onFlagAssigned={vi.fn()}
      uploadsEnabled={uploadsEnabled}
    />,
  );

describe('FlagDesignerCard', () => {
  it('offers upload and the designed flag when the server takes art', () => {
    renderCard(true);
    expect(screen.getByText('Upload Flag')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Apply Designed Flag/ }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('studio-flag-uploads-off')).toBeNull();
  });

  it('explains instead when art uploads are off, the default', () => {
    renderCard();
    expect(screen.getByTestId('studio-flag-uploads-off')).toHaveTextContent(
      'Uploading art is turned off on this server.',
    );
    expect(screen.queryByText('Upload Flag')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Apply Designed Flag/ }),
    ).toBeNull();
  });
});
