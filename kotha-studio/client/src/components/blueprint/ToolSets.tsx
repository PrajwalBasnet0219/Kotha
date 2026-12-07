import { useState } from 'react';
import type { Tool } from '../../blueprint/types';

type LayerKey =
  | 'grid'
  | 'walls'
  | 'openings'
  | 'rooms'
  | 'furniture'
  | 'dimensions'
  | 'clearances';

type Action = {
  id: string;
  label: string;
  icon: string;
  large?: boolean;
  tool?: Tool;
  command?: string;
  layer?: LayerKey;
  view?: '2d' | '3d';
  orbit?: number;
  action?: 'auto' | 'reset';
};

type Group = { id: string; label: string; actions: Action[] };

const DRAFTING: Group[] = [
  {
    id: 'draw',
    label: 'Draw',
    actions: [
      { id: 'wall', label: 'Wall', icon: 'M3 20h18M4 20L20 4', tool: 'wall', large: true },
      { id: 'room', label: 'Room', icon: 'M4 5h16v14H4z', tool: 'room', large: true },
      { id: 'stair', label: 'Stair', icon: 'M4 19h4v-4h4v-4h4V7h4', tool: 'stair' },
      { id: 'balcony', label: 'Balcony', icon: 'M3 15h18v5H3zM3 15V9M21 15V9M7 15V9M11 15V9M15 15V9M19 15V9', tool: 'balcony' },
      { id: 'door', label: 'Door', icon: 'M5 20V5h9v15M14 12h6', tool: 'door' },
      { id: 'window', label: 'Window', icon: 'M4 6h16v12H4zM12 6v12', tool: 'window' },
      { id: 'furniture', label: 'Furniture', icon: 'M6 10V5h12v5M5 10h14v6H5zM7 16v3M17 16v3', tool: 'furniture' },
      { id: 'note', label: 'Note', icon: 'M5 5h14M7 5v9a4 4 0 0 0 4 4h8M15 14l4 4M19 14l-4 4', tool: 'note' },
      { id: 'dimensions', label: 'Dimensions', icon: 'M4 12h16M4 8v8M20 8v8', layer: 'dimensions' },
    ],
  },
  {
    id: 'modify',
    label: 'Modify',
    actions: [
      { id: 'move', label: 'Move', icon: 'M5 12h14m-5-5 5 5-5 5', command: 'move 500 0', large: true },
      { id: 'copy', label: 'Copy', icon: 'M8 8h11v11H8zM5 5h11v11', command: 'copy 600 600', large: true },
      { id: 'rotate', label: 'Rotate', icon: 'M4 12a8 8 0 1 1 3 6M4 12v-5m0 5h5', command: 'rotate 90' },
      { id: 'mirror', label: 'Mirror', icon: 'M12 3v18M8 7 3 12l5 5M16 7l5 5-5 5', command: 'mirror v' },
      { id: 'offset', label: 'Offset', icon: 'M4 8h16M4 16h16M8 4v4M8 16v4', command: 'offset 300' },
      { id: 'trim', label: 'Trim', icon: 'M4 4 20 20M4 20 20 4', command: 'trim' },
      { id: 'extend', label: 'Extend', icon: 'M4 12h12m-4-4 4 4-4 4', command: 'extend' },
      { id: 'scale', label: 'Scale', icon: 'M5 19 19 5M9 5h10v10', command: 'scale 1.25' },
      { id: 'array', label: 'Array', icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', command: 'array 2 2 600 600' },
      { id: 'unjoin', label: 'Unjoin', icon: 'M4 12h6M14 12h6M10 8l-2 8M14 8l2 8', command: 'unjoin' },
      { id: 'rejoin', label: 'Rejoin', icon: 'M4 12h16M10 9v6M14 9v6', command: 'rejoin' },
      { id: 'split', label: 'Split wall', icon: 'M4 12h16M12 8v8', command: 'split 0.5' },
      { id: 'join', label: 'Join walls', icon: 'M3 12h18M7 8l-4 4 4 4', command: 'join' },
      { id: 'delete', label: 'Delete', icon: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5', command: 'delete' },
    ],
  },
  {
    id: 'visibility',
    label: 'Visibility',
    actions: [
      { id: 'v-grid', label: 'Grid', icon: 'M4 4h16v16H4zM4 10h16M4 16h16M10 4v16M16 4v16', layer: 'grid' },
      { id: 'v-walls', label: 'Walls', icon: 'M3 20h18M4 20L20 4', layer: 'walls' },
      { id: 'v-openings', label: 'Openings', icon: 'M5 20V5h9v15M14 12h6', layer: 'openings' },
      { id: 'v-rooms', label: 'Rooms', icon: 'M4 5h16v14H4z', layer: 'rooms' },
      { id: 'v-furniture', label: 'Furniture', icon: 'M6 10V5h12v5M5 10h14v6H5zM7 16v3M17 16v3', layer: 'furniture' },
      { id: 'v-dimensions', label: 'Dimensions', icon: 'M4 12h16M4 8v8M20 8v8', layer: 'dimensions' },
      { id: 'v-clearances', label: 'Clearances', icon: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 8v8M8 12h8', layer: 'clearances' },
    ],
  },
  {
    id: 'hatch',
    label: 'Hatch & block',
    actions: [
      { id: 'hatch', label: 'Hatch', icon: 'M4 4h16v16H4zM4 12h16M12 4v16', command: 'hatch', large: true },
      { id: 'block-save', label: 'Save block', icon: 'M4 6h16v12H4zM8 10h8', command: 'block save', large: true },
      { id: 'block-insert', label: 'Insert block', icon: 'M4 6h16v12H4zM12 9v6M9 12h6', command: 'block insert' },
    ],
  },
  {
    id: 'annotate',
    label: 'Annotate & inquiry',
    actions: [
      { id: 'measure', label: 'Measure', icon: 'M4 12h16M4 8v8M20 8v8M8 12h8', tool: 'measure', large: true },
      { id: 'area', label: 'Room area', icon: 'M4 4h16v16H4zM8 16h8v-8', command: 'area', large: true },
      { id: 'note', label: 'Note', icon: 'M5 5h14M7 5v9a4 4 0 0 0 4 4h8M15 14l4 4M19 14l-4 4', tool: 'note' },
      { id: 'sketch', label: 'Sketch', icon: 'M4 18c4-8 6 2 9-5s4 3 7-2', tool: 'sketch' },
      { id: 'eraser', label: 'Eraser', icon: 'M4 20h16M14 4l6 6-9 9H5l-1-1zM9 9l6 6', tool: 'eraser' },
      { id: 'human', label: 'Human', icon: 'M12 4a2.6 2.6 0 1 1 0 5.2A2.6 2.6 0 0 1 12 4ZM6 21v-5a6 6 0 0 1 12 0v5M9 21l1-5M15 21l-1-5', tool: 'human' },
      { id: 'dims', label: 'Dimensions', icon: 'M4 12h16M4 8v8M20 8v8', layer: 'dimensions' },
      { id: 'count', label: 'Count', icon: 'M5 5h4v4H5zM15 5h4v4h-4zM5 15h4v4H5zM15 15h4v4h-4z', command: 'count' },
      { id: 'overkill', label: 'Clean up', icon: 'M4 4 20 20M20 4 4 20M12 3v18', command: 'overkill' },
    ],
  },
  {
    id: 'sheet',
    label: 'Sheet',
    actions: [
      { id: 'select', label: 'Select', icon: 'M5 3l14 9-6 1-3 6z', tool: 'select', large: true },
      { id: 'pan', label: 'Hand / pan', icon: 'M8 13V5a2 2 0 0 1 4 0v6M12 11V4a2 2 0 0 1 4 0v7M16 11V6a2 2 0 0 1 4 0v8a7 7 0 0 1-7 7h-1a7 7 0 0 1-7-7v-4a2 2 0 0 1 4 0', tool: 'pan', large: true },
      { id: 'fit', label: 'Fit sheet', icon: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', command: 'fit', large: true },
      { id: 'layers', label: 'Layers', icon: 'M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5', command: 'layers' },
      { id: 'materials', label: 'Materials', icon: 'M4 6h16v12H4zM8 6v12M16 6v12', command: 'materials' },
    ],
  },
];

const MODELING: Group[] = [
  {
    id: 'view',
    label: 'View',
    actions: [
      { id: 'view-2d', label: '2D plan', icon: 'M4 5h16v14H4zM4 12h16M12 5v14', view: '2d', large: true },
      { id: 'view-3d', label: '3D room', icon: 'M12 3 21 8v8l-9 5-9-5V8l9-5ZM3 8l9 5 9-5M12 13v8', view: '3d', large: true },
      { id: 'fit', label: 'Fit sheet', icon: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', command: 'fit' },
      { id: 'orbit-left', label: 'Orbit left', icon: 'M4 12a8 8 0 1 1 2.4 5.7M4 12V7m0 5h5', orbit: -30 },
      { id: 'auto-spin', label: 'Auto spin', icon: 'M12 4a8 8 0 1 0 8 8M12 4v4m0-4h4', action: 'auto' },
      { id: 'orbit-right', label: 'Orbit right', icon: 'M20 12a8 8 0 1 0-2.4 5.7M20 12V7m0 5h-5', orbit: 30 },
      { id: 'reset', label: 'Reset view', icon: 'M4 4v6h6M20 20v-6h-6M5 10a8 8 0 0 1 13.5-3M19 14a8 8 0 0 1-13.5 3', action: 'reset' },
    ],
  },
  {
    id: 'layers',
    label: 'Layers',
    actions: [
      { id: 'grid', label: 'Grid', icon: 'M4 4h16v16H4zM4 10h16M4 16h16M10 4v16M16 4v16', layer: 'grid' },
      { id: 'walls', label: 'Walls', icon: 'M3 20h18M4 20L20 4', layer: 'walls' },
      { id: 'openings', label: 'Openings', icon: 'M5 20V5h9v15M14 12h6', layer: 'openings' },
      { id: 'rooms', label: 'Rooms', icon: 'M4 5h16v14H4z', layer: 'rooms' },
      { id: 'furniture', label: 'Furniture', icon: 'M6 10V5h12v5M5 10h14v6H5zM7 16v3M17 16v3', layer: 'furniture' },
      { id: 'dimensions', label: 'Dimensions', icon: 'M4 12h16M4 8v8M20 8v8', layer: 'dimensions' },
      { id: 'clearances', label: 'Clearances', icon: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 8v8M8 12h8', layer: 'clearances' },
    ],
  },
  {
    id: 'project',
    label: 'Project',
    actions: [
      { id: 'materials', label: 'Materials', icon: 'M4 6h16v12H4zM8 6v12M16 6v12', command: 'materials', large: true },
      { id: 'layers-menu', label: 'Layer menu', icon: 'M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5', command: 'layers', large: true },
      { id: 'undo', label: 'Undo', icon: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12', command: 'undo' },
      { id: 'redo', label: 'Redo', icon: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0 0 12', command: 'redo' },
    ],
  },
];

type ToolSetsProps = {
  tool: Tool;
  viewMode: '2d' | '3d';
  layers: Record<LayerKey, boolean>;
  autoRotate: boolean;
  onTool: (tool: Tool) => void;
  onCommand: (usage: string) => void;
  onToggleLayer: (key: LayerKey) => void;
  onView: (mode: '2d' | '3d') => void;
  onOrbit: (delta: number) => void;
  onAuto: () => void;
  onReset: () => void;
  onClose: () => void;
  /** Clients get a small, non-structural toolset. */
  clientMode?: boolean;
};

export function ToolSets({
  tool,
  viewMode,
  layers,
  autoRotate,
  onTool,
  onCommand,
  onToggleLayer,
  onView,
  onOrbit,
  onAuto,
  onReset,
  onClose,
  clientMode = false,
}: ToolSetsProps) {
  const [tab, setTab] = useState<'drafting' | 'modeling'>('drafting');
  // One group stays open at a time; the last open group is remembered for the session.
  const OPEN_KEY = 'kotha:toolset-open';
  const [openGroup, setOpenGroup] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(OPEN_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const setOpen = (id: string) => {
    const next = openGroup === id ? '' : id;
    setOpenGroup(next);
    try {
      window.sessionStorage.setItem(OPEN_KEY, next);
    } catch {
      /* session only */
    }
  };
  const CLIENT_TOOLS: Tool[] = ['select', 'sketch', 'eraser', 'human', 'furniture', 'note', 'measure'];
  const groups = (tab === 'drafting' ? DRAFTING : MODELING)
    .map((group) =>
      clientMode
        ? {
            ...group,
            actions: group.actions.filter(
              (action) => action.tool && CLIENT_TOOLS.includes(action.tool),
            ),
          }
        : group,
    )
    .filter((group) => group.actions.length > 0);

  const isActive = (action: Action) => {
    if (action.tool) return tool === action.tool;
    if (action.view) return viewMode === action.view;
    if (action.layer) return layers[action.layer];
    if (action.action === 'auto') return autoRotate;
    return false;
  };

  const run = (action: Action) => {
    if (action.tool) onTool(action.tool);
    else if (action.command) onCommand(action.command);
    else if (action.layer) onToggleLayer(action.layer);
    else if (action.view) onView(action.view);
    else if (typeof action.orbit === 'number') onOrbit(action.orbit);
    else if (action.action === 'auto') onAuto();
    else if (action.action === 'reset') onReset();
  };

  return (
    <aside className="bp-toolsets" role="dialog" aria-label="Tool sets">
      <header className="bp-toolsets__head">
        <div className="bp-toolsets__tabs" role="tablist" aria-label="Tool set">
          {(['drafting', 'modeling'] as const).map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              className={`bp-toolsets__tab ${tab === entry ? 'is-active' : ''}`}
              onClick={() => setTab(entry)}
            >
              {entry === 'drafting' ? 'Drafting' : 'Modeling'}
            </button>
          ))}
        </div>
        <button type="button" className="bp-toolsets__close mono" onClick={onClose} aria-label="Close tool sets">
          ×
        </button>
      </header>

      <div className="bp-toolsets__body" data-lenis-prevent>
        {groups.map((group, index) => {
          const open = openGroup ? openGroup === group.id : index === 0;
          return (
            <section key={group.id} className="bp-tsgroup">
              <button
                type="button"
                className="bp-tsgroup__head"
                onClick={() => setOpen(group.id)}
                aria-expanded={open}
              >
                <span className="bp-tsgroup__chev" aria-hidden="true">
                  {open ? '−' : '+'}
                </span>
                <span>{group.label}</span>
                <span className="mono">{String(group.actions.length).padStart(2, '0')}</span>
              </button>
              {open ? (
                <div className="bp-tsgroup__tools">
                  {group.actions.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      className={`bp-tstool ${action.large ? 'bp-tstool--large' : ''} ${isActive(action) ? 'is-active' : ''}`}
                      onClick={() => run(action)}
                      title={action.label}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          d={action.icon}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>{action.label}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>

      <footer className="bp-toolsets__foot">
        <span className="mono">Active · {tool}</span>
        <span className="mono">Click a tool, then the sheet</span>
      </footer>
    </aside>
  );
}
