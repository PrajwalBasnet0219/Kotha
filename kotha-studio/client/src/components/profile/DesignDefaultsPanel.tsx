import { useState } from 'react';
import { NEW_ROOF, readDesignDefaults, writeDesignDefaults } from '../../blueprint/designDefaults';
import type { RoofType } from '../../blueprint/types';

/** Device-local design defaults shared by new floors and scale figures. */
export function DesignDefaultsPanel() {
  const [defaults, setDefaults] = useState(readDesignDefaults);

  const saveDefaults = (next: ReturnType<typeof readDesignDefaults>) => {
    setDefaults(next);
    writeDesignDefaults(next);
  };

  const setDefaultRoofType = (value: string) => {
    saveDefaults({
      ...defaults,
      roof:
        value === 'none'
          ? null
          : { ...NEW_ROOF, ...defaults.roof, type: value as RoofType },
    });
  };

  return (
    <div className="board-defaults">
      <label className="field">
        <span className="mono">Scale figure · {defaults.humanHeight} mm</span>
        <input
          type="range"
          min={800}
          max={2400}
          step={10}
          value={defaults.humanHeight}
          onChange={(event) => saveDefaults({ ...defaults, humanHeight: Number(event.target.value) })}
        />
      </label>
      <label className="field">
        <span className="mono">New-floor roof</span>
        <select value={defaults.roof?.type ?? 'none'} onChange={(event) => setDefaultRoofType(event.target.value)}>
          <option value="none">No roof</option>
          <option value="flat">Flat</option>
          <option value="shed">Shed</option>
          <option value="gable">Gable</option>
          <option value="hip">Hip</option>
          <option value="custom">Custom</option>
        </select>
      </label>
      {defaults.roof && defaults.roof.type !== 'flat' ? (
        <label className="field">
          <span className="mono">Pitch · {defaults.roof.pitch}°</span>
          <input
            type="range"
            min={5}
            max={55}
            step={1}
            value={defaults.roof.pitch}
            onChange={(event) =>
              saveDefaults({
                ...defaults,
                roof: defaults.roof ? { ...defaults.roof, pitch: Number(event.target.value) } : defaults.roof,
              })
            }
          />
        </label>
      ) : null}
      {defaults.roof ? (
        <label className="field">
          <span className="mono">Overhang · {defaults.roof.overhang} mm</span>
          <input
            type="range"
            min={0}
            max={1200}
            step={50}
            value={defaults.roof.overhang}
            onChange={(event) =>
              saveDefaults({
                ...defaults,
                roof: defaults.roof ? { ...defaults.roof, overhang: Number(event.target.value) } : defaults.roof,
              })
            }
          />
        </label>
      ) : null}
    </div>
  );
}
