import * as React from "react";
import type { CascadingStateOption } from "@/hooks";

export interface LocationStateOptionsProps {
  states: CascadingStateOption[];
}

/**
 * Renders State / UT `<option>` items grouped by Indian States and Union Territories
 * whenever `divisionType` metadata is provided.
 */
export function LocationStateOptions({ states }: LocationStateOptionsProps) {
  const regularStates = states.filter((s) => s.divisionType === "STATE");
  const unionTerritories = states.filter(
    (s) => s.divisionType === "UNION_TERRITORY"
  );
  const hasGroupedMetadata =
    regularStates.length > 0 || unionTerritories.length > 0;

  if (!hasGroupedMetadata) {
    return (
      <>
        {states.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </>
    );
  }

  return (
    <>
      {regularStates.length > 0 ? (
        <optgroup label={`States (${regularStates.length})`}>
          {regularStates.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </optgroup>
      ) : null}
      {unionTerritories.length > 0 ? (
        <optgroup label={`Union Territories (${unionTerritories.length})`}>
          {unionTerritories.map((s) => (
            <option key={s.id} value={s.id}>
              {`${s.name} (UT)`}
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  );
}
