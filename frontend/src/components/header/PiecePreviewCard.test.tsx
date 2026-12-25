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

  it('shows the map look the player picked, whatever the theme', () => {
    const seaOf = (theme: 'slate' | '1901', mapLook: string | null) => {
      const { container, unmount } = render(
        <PiecePreviewCard
          style="kriegsspiel"
          mark="kriegsspiel"
          names="full"
          theme={theme}
          mapLook={mapLook}
        />,
      );
      const sea = container.querySelector('svg > rect')?.getAttribute('fill');
      const pins = screen.queryAllByTestId('supply-pin').length;
      unmount();
      return { sea, pins };
    };
    const own = seaOf('1901', null);
    const light = seaOf('1901', 'table-light');
    const lamplit = seaOf('1901', 'lamplit');
    expect(new Set([own.sea, light.sea, lamplit.sea]).size).toBe(3);
    expect([own.pins, light.pins, lamplit.pins]).toEqual([2, 2, 0]);
    expect(seaOf('1901', 'gone')).toEqual(own);
    expect(seaOf('slate', 'table-light')).toEqual(light);
    expect(seaOf('slate', 'classic')).toEqual(seaOf('slate', null));
  });

  it("paints Italy and Austria in the map's own colours", () => {
    const { container } = render(
      <PiecePreviewCard style="compact" mark="icons" names="full" />,
    );
    const fills = [...container.querySelectorAll('path[fill-opacity]')].map(
      (path) => path.getAttribute('fill'),
    );
    expect(fills).toContain(getPowerMeta('ITALY').fillColor);
    expect(fills).toContain(getPowerMeta('AUSTRIA').fillColor);
  });
});
