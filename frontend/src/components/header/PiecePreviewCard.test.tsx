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

  it('puts the province name on the piece in Name as piece', () => {
    const { rerender } = render(
      <PiecePreviewCard style="classic" mark="icons" names="full" />,
    );
    const board = screen.getByRole('img');
    // Classic keeps every name on the map.
    expect(within(board).getAllByText('Venice')).toHaveLength(1);
    expect(within(board).getByText('Trieste')).toBeInTheDocument();

    rerender(<PiecePreviewCard style="nameplate" mark="icons" names="full" />);
    const [army] = screen.getAllByTestId('piece-preview-unit');
    expect(within(army).getByText('Venice')).toBeInTheDocument();
    expect(within(board).getAllByText('Venice')).toHaveLength(1);
    // An empty province and the sea keep their map names; the fleet's plate is the short name.
    expect(within(board).getByText('Adriatic Sea')).toBeInTheDocument();
    const fleet = screen.getAllByTestId('piece-preview-unit')[1];
    expect(within(fleet).getByText('Adriatic')).toBeInTheDocument();
    expect(within(board).getByText('Trieste')).toBeInTheDocument();
  });

  it('follows the territory names preference', () => {
    render(
      <PiecePreviewCard style="classic" mark="icons" names="abbreviated" />,
    );
    const board = screen.getByRole('img');
    expect(within(board).getByText('VEN')).toBeInTheDocument();
    expect(within(board).queryByText('Venice')).not.toBeInTheDocument();
  });

  it('shows the caption it is given', () => {
    render(
      <PiecePreviewCard
        style="flags"
        mark="icons"
        names="full"
        caption={{ name: 'Command flags', description: 'A flag on a pole.' }}
      />,
    );
    expect(
      screen.getByRole('img', { name: 'Command flags preview' }),
    ).toBeInTheDocument();
    expect(screen.getByText('A flag on a pole.')).toBeInTheDocument();
  });
});
