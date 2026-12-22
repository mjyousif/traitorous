import { useState } from 'react';
import type { ProvinceInfo, Unit } from '../../../types/diplomacy';
import { canPlaceUnitTypeInProvince } from '../../../utils/adminHelpers';
import type { GameMapProps } from '../../GameMap';

interface UseDirectEditClicksOptions {
  directEditActive: boolean;
  directEdit: GameMapProps['directEdit'];
  provinces: Record<string, ProvinceInfo>;
  unitsByProv: Record<string, Unit>;
  unitsById: Record<string, Unit>;
  /** True while the map is being dragged, when a click is the end of the drag. */
  dragMovedRef: React.RefObject<boolean>;
  onSelectUnit: (unitId: string | null) => void;
}

/** What a click on a piece or a province does while a host is editing the board directly. */
export function useDirectEditClicks({
  directEditActive,
  directEdit,
  provinces,
  unitsByProv,
  unitsById,
  dragMovedRef,
  onSelectUnit,
}: UseDirectEditClicksOptions) {
  const [directEditCoastChoice, setDirectEditCoastChoice] = useState<{
    unitId: string;
    target: string;
    coasts: string[];
  } | null>(null);

  if (!directEditActive && directEditCoastChoice)
    setDirectEditCoastChoice(null);

  const inspectedProvince =
    directEditActive && directEdit ? directEdit.inspectedProvince : null;
  const inspectedUnit = inspectedProvince
    ? (unitsByProv[inspectedProvince] ?? null)
    : null;
  const relocatingUnit =
    directEditActive && directEdit?.relocatingUnitId
      ? (unitsById[directEdit.relocatingUnitId] ?? null)
      : null;

  const handleDirectEditSelectUnit = (unit: Unit, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (dragMovedRef.current || !directEdit) return;
    setDirectEditCoastChoice(null);
    // While moving a piece, every other piece's square is occupied and so not a legal target.
    // Clicking the moving piece itself just cancels the move.
    if (relocatingUnit) {
      if (unit.id === relocatingUnit.id) directEdit.setRelocatingUnitId(null);
      return;
    }
    if (directEdit.inspectedProvince === unit.province) {
      directEdit.setInspectedProvince(null);
      directEdit.setRelocatingUnitId(null);
      onSelectUnit(null);
    } else {
      directEdit.setInspectedProvince(unit.province);
      directEdit.setRelocatingUnitId(null);
      onSelectUnit(unit.id);
    }
  };

  const handleDirectEditClickProvince = (
    provId: string,
    explicitCoast?: string | null,
  ) => {
    if (dragMovedRef.current || !directEdit) return;
    setDirectEditCoastChoice(null);
    const relocId = directEdit.relocatingUnitId;
    const relocUnit = relocId ? unitsById[relocId] : null;
    const occupant = unitsByProv[provId] ?? null;

    if (relocUnit) {
      // Moving a piece: only legal targets react, and incompatible or occupied squares ignore clicks.
      const provInfo = provinces[provId];
      if (
        provId === relocUnit.province ||
        occupant ||
        !provInfo ||
        !canPlaceUnitTypeInProvince(relocUnit.unit_type, provInfo.type)
      ) {
        return;
      }
      if (
        relocUnit.unit_type === 'F' &&
        provInfo &&
        provInfo.coasts?.length > 1 &&
        !explicitCoast
      ) {
        setDirectEditCoastChoice({
          unitId: relocUnit.id,
          target: provId,
          coasts: provInfo.coasts,
        });
        return;
      }
      directEdit.onStageRelocateUnit(relocUnit.id, provId, explicitCoast);
      onSelectUnit(relocUnit.id);
      return;
    }

    if (directEdit.inspectedProvince === provId) {
      directEdit.setInspectedProvince(null);
      directEdit.setRelocatingUnitId(null);
      onSelectUnit(null);
    } else {
      directEdit.setInspectedProvince(provId);
      directEdit.setRelocatingUnitId(null);
      onSelectUnit(occupant ? occupant.id : null);
    }
  };

  return {
    directEditCoastChoice,
    setDirectEditCoastChoice,
    inspectedProvince,
    inspectedUnit,
    relocatingUnit,
    handleDirectEditSelectUnit,
    handleDirectEditClickProvince,
  };
}
