// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getPowerMeta } from '../../map/mapPackStore';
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

  it('shows the map look the player picked, else the default look', () => {
    const draw = (mapLook: string | null) => {
      const { container, unmount } = render(
        <PiecePreviewCard
          style="kriegsspiel"
          mark="kriegsspiel"
          names="full"
          mapLook={mapLook}
        />,
      );
      const sea = container.querySelector('svg > rect')?.getAttribute('fill');
      const pins = screen.queryAllByTestId('supply-pin').length;
      unmount();
      return { sea, pins };
    };
    const table = draw('table');
    const light = draw('table-light');
    const lamplit = draw('lamplit');
    expect(new Set([table.sea, light.sea, lamplit.sea]).size).toBe(3);
    expect([table.pins, light.pins, lamplit.pins]).toEqual([2, 2, 0]);
    expect(draw(null)).toEqual(table);
    expect(draw('gone')).toEqual(table);
  });

  it("paints Italy and Austria in the map's own colours", () => {
    const { container } = render(
      <PiecePreviewCard
        style="compact"
        mark="icons"
        names="full"
        mapLook="classic"
      />,
    );
    const fills = [...container.querySelectorAll('path[fill-opacity]')].map(
      (path) => path.getAttribute('fill'),
    );
    expect(fills).toContain(getPowerMeta('ITALY').fillColor);
    expect(fills).toContain(getPowerMeta('AUSTRIA').fillColor);
  });
});
