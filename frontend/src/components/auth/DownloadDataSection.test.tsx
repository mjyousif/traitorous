// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadOwnData } from '../../lib/accountExport';
import { DownloadDataSection } from './DownloadDataSection';

vi.mock('../../lib/accountExport', () => ({
  downloadOwnData: vi.fn(),
}));

describe('DownloadDataSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('downloads the data and says so', async () => {
    vi.mocked(downloadOwnData).mockResolvedValue({ error: null });
    render(<DownloadDataSection />);

    await userEvent.click(screen.getByTestId('download-data-btn'));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your data was downloaded.',
    );
    expect(downloadOwnData).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows why the export failed and lets the player try again', async () => {
    vi.mocked(downloadOwnData).mockResolvedValue({
      error: 'Your data could not be read just now, so nothing was exported.',
    });
    render(<DownloadDataSection />);

    await userEvent.click(screen.getByTestId('download-data-btn'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'nothing was exported',
    );
    expect(screen.getByTestId('download-data-btn')).toBeEnabled();
  });
});
