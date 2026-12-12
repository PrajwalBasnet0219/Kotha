import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { NEW_ROOF, readDesignDefaults } from '../../blueprint/designDefaults';
import type { BlueprintDoc, Floor, Human, RoofType } from '../../blueprint/types';
import { readBlueprintDocument, writeBlueprintDocument } from '../../blueprint/useBlueprint';
import { uid } from '../../lib/store';

type Props = {
  projectId: string;
  projectName: string;
};

/** Edits the saved blueprint document, so changes show on the sheet and in 3D. */
export function StudioDesignPanel({ projectId, projectName }: Props) {
  const [doc, setDoc] = useState<BlueprintDoc>(() => readBlueprintDocument(projectId, projectName));
  const [floorId, setFloorId] = useState('');

  useEffect(() => {
    const next = readBlueprintDocument(projectId, projectName);
    setDoc(next);
    setFloorId(next.floors[0]?.id ?? '');
  }, [projectId, projectName]);

  // Keep the panel in step with the editor when it saves in another tab.
  useEffect(() => {
    const key = `kotha:blueprint:${projectId}`;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key || !event.newValue) return;
      try {
        const next = JSON.parse(event.newValue) as BlueprintDoc;
        if (!Array.isArray(next?.floors) || next.floors.length === 0) return;
        setDoc(next);
        setFloorId((current) => (next.floors.some((entry) => entry.id === current) ? current : next.floors[0].id));
      } catch {
        /* ignore a partial write */
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [projectId]);

  const floor = doc.floors.find((entry) => entry.id === floorId) ?? doc.floors[0];
  if (!floor) return null;

  const commit = (updater: (current: Floor) => Floor) => {
    const next: BlueprintDoc = {
      ...doc,
      floors: doc.floors.map((entry) => (entry.id === floor.id ? updater(entry) : entry)),
    };
    setDoc(next);
    writeBlueprintDocument(projectId, next);
  };

  const setRoofType = (value: string) => {
    commit((current) => ({
      ...current,
      roof:
        value === 'none'
          ? undefined
          : {
              ...NEW_ROOF,
              ...current.roof,
              type: value as RoofType,
            },
    }));
  };

  const patchRoof = (patch: Partial<NonNullable<Floor['roof']>>) => {
    commit((current) => ({
      ...current,
      roof: current.roof ? { ...current.roof, ...patch } : current.roof,
    }));
  };

  const centre = () => {
    const points = floor.rooms.flatMap((room) => room.points);
    if (!points.length) return { x: 2000, y: 2000 };
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    return {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
    };
  };

  const addHuman = () => {
    const origin = centre();
    const human: Human = {
      id: uid('human'),
      x: origin.x,
      y: origin.y,
      height: readDesignDefaults().humanHeight,
      rotation: 0,
    };
    commit((current) => ({ ...current, humans: [...(current.humans ?? []), human] }));
  };

  const patchHuman = (id: string, patch: Partial<Human>) => {
    commit((current) => ({
      ...current,
      humans: (current.humans ?? []).map((human) =>
        human.id === id ? { ...human, ...patch } : human,
      ),
    }));
  };

  const removeHuman = (id: string) => {
    commit((current) => ({
      ...current,
      humans: (current.humans ?? []).filter((human) => human.id !== id),
    }));
  };

  const humans = floor.humans ?? [];

  return (
    <details className="detail__design">
      <summary className="mono">
        Design · {floor.name}
        {doc.floors.length > 1 ? ' · switch floor' : ''}
      </summary>
      <div className="detail__design-body">
        {doc.floors.length > 1 ? (
          <label className="field">
            <span className="mono">Floor</span>
            <select value={floor.id} onChange={(event) => setFloorId(event.target.value)}>
              {doc.floors.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="field">
          <span className="mono">Roof</span>
          <select value={floor.roof?.type ?? 'none'} onChange={(event) => setRoofType(event.target.value)}>
            <option value="none">No roof</option>
            <option value="flat">Flat</option>
            <option value="shed">Shed</option>
            <option value="gable">Gable</option>
            <option value="hip">Hip</option>
            <option value="custom">Custom</option>
          </select>
        </label>

        {floor.roof ? (
          <button
            type="button"
            className="btn btn--sm roof-balcony-toggle"
            aria-pressed={floor.roof.includeBalcony ?? false}
            onClick={() => patchRoof({ includeBalcony: !(floor.roof?.includeBalcony ?? false) })}
          >
            Roof counts balcony · {(floor.roof.includeBalcony ?? false) ? 'on' : 'off'}
          </button>
        ) : null}

        {floor.roof && floor.roof.type !== 'flat' ? (
          <label className="field">
            <span className="mono">Pitch · {floor.roof.pitch}°</span>
            <input
              type="range"
              min={5}
              max={55}
              step={1}
              value={floor.roof.pitch}
              onChange={(event) => patchRoof({ pitch: Number(event.target.value) })}
            />
          </label>
        ) : null}

        {floor.roof ? (
          <label className="field">
            <span className="mono">Overhang · {floor.roof.overhang} mm</span>
            <input
              type="range"
              min={0}
              max={1200}
              step={50}
              value={floor.roof.overhang}
              onChange={(event) => patchRoof({ overhang: Number(event.target.value) })}
            />
          </label>
        ) : null}

        {floor.roof?.type === 'custom' ? (
          <>
            <label className="field">
              <span className="mono">Ridge · {Math.round((floor.roof.ridge ?? 0.5) * 100)}%</span>
              <input
                type="range"
                min={10}
                max={90}
                step={1}
                value={Math.round((floor.roof.ridge ?? 0.5) * 100)}
                onChange={(event) => patchRoof({ ridge: Number(event.target.value) / 100 })}
              />
            </label>
            <label className="field">
              <span className="mono">Eave lift · {floor.roof.lift ?? 0} mm</span>
              <input
                type="range"
                min={0}
                max={1200}
                step={50}
                value={floor.roof.lift ?? 0}
                onChange={(event) => patchRoof({ lift: Number(event.target.value) })}
              />
            </label>
          </>
        ) : null}

        <div className="detail__design-people">
          <div className="detail__design-head">
            <p className="mono">Scale figures · {humans.length}</p>
            <button type="button" className="btn btn--sm" onClick={addHuman}>
              Add
            </button>
          </div>
          {humans.map((human) => (
            <div key={human.id} className="detail__design-person">
              <label className="field">
                <span className="mono">Height · {Math.round(human.height)} mm</span>
                <input
                  type="range"
                  min={800}
                  max={2400}
                  step={10}
                  value={human.height}
                  onChange={(event) => patchHuman(human.id, { height: Number(event.target.value) })}
                />
              </label>
              <div className="detail__design-row">
                <label className="field">
                  <span className="mono">X · mm</span>
                  <input
                    type="number"
                    step={100}
                    value={Math.round(human.x)}
                    onChange={(event) => patchHuman(human.id, { x: Number(event.target.value) || 0 })}
                  />
                </label>
                <label className="field">
                  <span className="mono">Y · mm</span>
                  <input
                    type="number"
                    step={100}
                    value={Math.round(human.y)}
                    onChange={(event) => patchHuman(human.id, { y: Number(event.target.value) || 0 })}
                  />
                </label>
                <label className="field">
                  <span className="mono">Turn · deg</span>
                  <input
                    type="number"
                    step={15}
                    value={human.rotation}
                    onChange={(event) => patchHuman(human.id, { rotation: Number(event.target.value) || 0 })}
                  />
                </label>
              </div>
              <button type="button" className="btn btn--sm" onClick={() => removeHuman(human.id)}>
                Remove figure
              </button>
            </div>
          ))}
        </div>

        <Link className="mono detail__design-open" to={`/blueprint/${projectId}`}>
          Open the full canvas
        </Link>
      </div>
    </details>
  );
}
