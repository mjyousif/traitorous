// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PIECE_STYLES, UNIT_MARKS } from '../../utils/displayPrefs';
import { PiecePreviewCard } from './PiecePreviewCard';

describe('PiecePreviewCard', () => {
  for (const style of PIECE_STYLES) {
    for (const mark of UNIT_MARKS) {
      it(`draws one army and one fleet in ${style} with ${mark}`, () => {
        render(<PiecePreviewCard style={style} mark={mark} names="full" />);
        const units = screen.getAllByTestId('piece-preview-unit');
        expect(units.map((u) => u.getAttribute('data-unit-type'))).toEqual([
          'A',
          'F',
        ]);
        const board = screen.getByRole('img');
        expect(board).toHaveAttribute('data-piece-style', style);
        expect(board).toHaveAttribute('data-unit-mark', mark);
      });
    }
  }

  it('follows the territory names preference', () => {
    render(
      <PiecePreviewCard style="compact" mark="icons" names="abbreviated" />,
    );
    const board = screen.getByRole('img');
    expect(within(board).getByText('VEN')).toBeInTheDocument();
    expect(within(board).queryByText('Venice')).not.toBeInTheDocument();
  });

  it('shows the caption it is given', () => {
    render(
      <PiecePreviewCard
        style="compact"
        mark="icons"
        names="full"
        caption={{ name: 'Piece', description: 'Tokens with separate stars.' }}
      />,
    );
    expect(
      screen.getByRole('img', { name: 'Piece preview' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Tokens with separate stars.')).toBeInTheDocument();
  });
});
