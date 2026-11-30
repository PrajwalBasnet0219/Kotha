import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useDb } from '../lib/store';
import { useBlueprint } from '../blueprint/useBlueprint';
import { PlanCanvas, type Selection } from '../components/blueprint/PlanCanvas';
import { Scene3D } from '../components/blueprint/Scene3D';
import {
  DEFAULT_FLOOR_COLOR,
  DEFAULT_WALL_COLOR,
  FLOOR_SWATCHES,
  MIN_WALL,
  WALL_SWATCHES,
  estimate,
  m2,
  mm,
  polygonArea,
  polygonPerimeter,
  validateFurniture,
  validateOpening,
  wallLength,
} from '../blueprint/geometry';
import { download, materialCsv, planSvg, printPlan, summaryRows } from '../blueprint/exporters';
import {
  arraySelection,
  copySelection,
  deleteBlock,
  insertBlock,
  joinWalls,
  mirrorSelection,
  moveSelection,
  offsetSelection,
  overkill,
  readBlocks,
  rotateSelection,
  saveBlock,
  scaleSelection,
  selectedIds,
  setNoteText,
  splitSelection,
  splitWall,
  toggleHatch,
  trimOrExtendWall,
  type Block,
} from '../blueprint/operations';
import { COMMANDS, parseCommand, type ParsedCommand } from '../blueprint/commands';
import { CommandLine } from '../components/blueprint/CommandLine';
import { pushNotice } from '../lib/store';
import type { Floor, FurnitureItem, Note, Opening, Pt, Room, Tool, Wall } from '../blueprint/types';
import '../styles/blueprint.css';

const TOOLS: Array<{ id: Tool; label: string; key: string; group: string; icon: string }> = [
  { id: 'select', label: 'Select', key: 'V', group: 'Navigate', icon: 'M5 3l14 9-6 1-3 6z' },
  { id: 'wall', label: 'Wall', key: 'W', group: 'Draw', icon: 'M3 20h18M4 20L20 4' },
  { id: 'room', label: 'Room', key: 'R', group: 'Draw', icon: 'M4 5h16v14H4z' },
  { id: 'stair', label: 'Stair', key: 'T', group: 'Draw', icon: 'M4 19h4v-4h4v-4h4V7h4' },
  { id: 'door', label: 'Door', key: 'D', group: 'Openings', icon: 'M5 20V5h9v15M14 12h6' },
  { id: 'window', label: 'Window', key: 'N', group: 'Openings', icon: 'M4 6h16v12H4zM12 6v12' },
  { id: 'furniture', label: 'Furniture', key: 'F', group: 'Place', icon: 'M6 10V5h12v5M5 10h14v6H5zM7 16v3M17 16v3' },
  { id: 'dimension', label: 'Dimension', key: 'M', group: 'Annotate', icon: 'M4 12h16M4 8v8M20 8v8' },
  { id: 'note', label: 'Note', key: 'A', group: 'Annotate', icon: 'M5 5h14M7 5v9a4 4 0 0 0 4 4h8M15 14l4 4M19 14l-4 4' },
  { id: 'measure', label: 'Measure', key: 'G', group: 'Annotate', icon: 'M4 12h16M4 8v8M20 8v8M8 12h8' },
];

type StatusTone = 'ok' | 'error' | 'info';

const LAYERS = [
  ['grid', 'Grid'],
  ['walls', 'Walls'],
  ['openings', 'Openings'],
  ['rooms', 'Rooms'],
  ['furniture', 'Furniture'],
  ['dimensions', 'Dimensions'],
  ['clearances', 'Door clearances'],
] as const;

/** CAD-style operations exposed in the tool menu for people who don't use
 *  the command line. Each entry runs the same command alias. */
const MENU_ACTIONS: Array<{ label: string; usage: string; icon: string; hint: string }> = [
  { label: 'Move', usage: 'move 500 0', icon: 'M5 12h14m-5-5 5 5-5 5', hint: '500 mm →' },
  { label: 'Copy', usage: 'copy 600 600', icon: 'M8 8h11v11H8zM5 5h11v11', hint: 'duplicate' },
  { label: 'Rotate', usage: 'rotate 90', icon: 'M4 12a8 8 0 1 1 3 6M4 12v-5m0 5h5', hint: '90°' },
  { label: 'Mirror', usage: 'mirror v', icon: 'M12 3v18M8 7 3 12l5 5M16 7l5 5-5 5', hint: 'left / right' },
  { label: 'Offset', usage: 'offset 300', icon: 'M4 8h16M4 16h16M8 4v4M8 16v4', hint: '300 mm' },
  { label: 'Trim', usage: 'trim', icon: 'M4 4 20 20M4 20 20 4', hint: 'to crossing' },
  { label: 'Extend', usage: 'extend', icon: 'M4 12h12m-4-4 4 4-4 4', hint: 'to crossing' },
  { label: 'Scale', usage: 'scale 1.25', icon: 'M5 19 19 5M9 5h10v10', hint: '×1.25' },
  { label: 'Array', usage: 'array 2 2 600 600', icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', hint: '2 × 2' },
  { label: 'Split wall', usage: 'split 0.5', icon: 'M4 12h16M12 8v8', hint: 'at midpoint' },
  { label: 'Join walls', usage: 'join', icon: 'M3 12h18M7 8l-4 4 4 4', hint: 'collinear runs' },
  { label: 'Hatch room', usage: 'hatch', icon: 'M4 4h16v16H4zM4 12h16M12 4v16', hint: 'toggle' },
  { label: 'Room area', usage: 'area', icon: 'M4 4h16v16H4zM8 16h8v-8', hint: 'report m²' },
  { label: 'Count objects', usage: 'count', icon: 'M5 5h4v4H5zM15 5h4v4h-4zM5 15h4v4H5zM15 15h4v4h-4z', hint: 'this floor' },
  { label: 'Clean duplicates', usage: 'overkill', icon: 'M4 4 20 20M20 4 4 20M12 3v18', hint: 'overkill' },
  { label: 'Save block', usage: 'block save', icon: 'M4 6h16v12H4zM8 10h8', hint: 'from selection' },
  { label: 'Insert block', usage: 'block insert', icon: 'M4 6h16v12H4zM12 9v6M9 12h6', hint: 'click to place' },
];

export function Blueprint() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user } = useAuth();
  const db = useDb();
  const project = db.projects.find((entry) => entry.id === projectId) ?? null;

  const {
    doc,
    floor,
    activeFloorId,
    setActiveFloorId,
    updateFloor,
    undo,
    redo,
    canUndo,
    canRedo,
    setWallHeight,
    renameProject,
    addFloor,
    deleteFloor,
    renameFloor,
    moveFloor,
    clearFloor,
    resetAll,
  } = useBlueprint(projectId ?? 'unknown', project?.name ?? 'Untitled plan');

  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<Selection>(null);
  const [highlight, setHighlight] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [autoRotate, setAutoRotate] = useState(false);
  const [orbitCommand, setOrbitCommand] = useState<{ id: number; delta: number } | null>(null);
  const [resetKey, setResetKey] = useState(0);

  const orbit = (delta: number) =>
    setOrbitCommand((current) => ({ id: (current?.id ?? 0) + 1, delta }));
  const [stackFloors, setStackFloors] = useState(true);
  const [layers, setLayers] = useState({
    grid: true,
    walls: true,
    openings: true,
    rooms: true,
    furniture: true,
    dimensions: false,
    clearances: true,
  });
  const [layersOpen, setLayersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toolWheelOpen, setToolWheelOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [productQuery, setProductQuery] = useState('');
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [pendingBlock, setPendingBlock] = useState<Block | null>(null);
  const [blocks, setBlocks] = useState<Block[]>(() => readBlocks());
  const clipboard = useRef<string[]>([]);

  const notify = (message: string, tone: StatusTone = 'info') => {
    pushNotice(message, tone);
  };

  useEffect(() => {
    setSelected(null);
    setHighlight([]);
  }, [activeFloorId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === 'z') {
        event.preventDefault();
        event.shiftKey ? redo() : undo();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && key === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && key === 'c') {
        event.preventDefault();
        clipboard.current = actionIds();
        if (clipboard.current.length) notify(`${clipboard.current.length} object(s) copied. Paste with Ctrl+V.`, 'info');
        return;
      }
      if ((event.metaKey || event.ctrlKey) && key === 'v') {
        event.preventDefault();
        const ids = splitSelection(clipboard.current);
        if (selectedIds(ids).length) {
          const result = copySelection(floor, ids, 400, 400);
          updateFloor(() => result.floor);
          setHighlight(result.ids);
          notify(`${result.ids.length} object(s) pasted.`, 'ok');
        }
        return;
      }
      if (key === 'delete' || key === 'backspace') {
        event.preventDefault();
        deleteSelected();
        return;
      }
      if (key === 'escape') {
        if (summaryOpen) {
          setSummaryOpen(false);
          return;
        }
        setPendingBlock(null);
        setSelected(null);
        setTool('select');
        return;
      }
      const match = TOOLS.find((entry) => entry.key.toLowerCase() === key);
      if (match) {
        if (match.id === 'dimension') {
          setLayers((current) => ({ ...current, dimensions: !current.dimensions }));
        } else {
          setTool(match.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const products = useMemo(
    () =>
      db.products.filter(
        (product) =>
          product.state === 'published' &&
          (!productQuery.trim() ||
            product.name.toLowerCase().includes(productQuery.toLowerCase()) ||
            product.category.toLowerCase().includes(productQuery.toLowerCase())),
      ),
    [db.products, productQuery],
  );
  const activeProduct = products.find((product) => product.id === activeProductId) ?? null;

  const selectedWall = selected?.kind === 'wall' ? floor.walls.find((w) => w.id === selected.id) ?? null : null;
  const selectedOpening = selected?.kind === 'opening' ? floor.openings.find((o) => o.id === selected.id) ?? null : null;
  const selectedRoom = selected?.kind === 'room' ? floor.rooms.find((r) => r.id === selected.id) ?? null : null;
  const selectedItem = selected?.kind === 'furniture' ? floor.furniture.find((f) => f.id === selected.id) ?? null : null;
  const selectedNote = selected?.kind === 'note' ? (floor.notes ?? []).find((n) => n.id === selected.id) ?? null : null;

  const est = estimate(floor, doc.wallHeight);
  const rows = summaryRows(doc, floor);

  const deleteSelected = () => {
    // A marquee can hold several objects; delete all of them in one step.
    if (highlight.length > 1) {
      const ids = new Set(highlight);
      updateFloor((current) => ({
        ...current,
        walls: current.walls.filter((wall) => !ids.has(wall.id)),
        openings: current.openings.filter(
          (opening) => !ids.has(opening.id) && !ids.has(opening.wallId),
        ),
        furniture: current.furniture.filter((item) => !ids.has(item.id)),
        rooms: current.rooms.filter((room) => !ids.has(room.id)),
        notes: (current.notes ?? []).filter((note) => !ids.has(note.id)),
      }));
      notify(`${ids.size} objects removed.`, 'ok');
      setHighlight([]);
      setSelected(null);
      return;
    }
    if (!selected) return;
    if (selected.kind === 'wall') {
      updateFloor((current) => ({
        ...current,
        walls: current.walls.filter((w) => w.id !== selected.id),
        openings: current.openings.filter((o) => o.wallId !== selected.id),
      }));
      notify('Wall removed.', 'ok');
    } else if (selected.kind === 'opening') {
      updateFloor((current) => ({ ...current, openings: current.openings.filter((o) => o.id !== selected.id) }));
      notify('Opening removed.', 'ok');
    } else if (selected.kind === 'furniture') {
      updateFloor((current) => ({ ...current, furniture: current.furniture.filter((f) => f.id !== selected.id) }));
      notify('Furniture removed.', 'ok');
    } else if (selected.kind === 'room') {
      updateFloor((current) => ({ ...current, rooms: current.rooms.filter((r) => r.id !== selected.id) }));
      notify('Room label removed. Its walls remain.', 'ok');
    } else if (selected.kind === 'note') {
      updateFloor((current) => ({
        ...current,
        notes: (current.notes ?? []).filter((note) => note.id !== selected.id),
      }));
      notify('Annotation removed.', 'ok');
    }
    setSelected(null);
  };

  const patchOpening = (opening: Opening, patch: Partial<Opening>) => {
    const next = { ...opening, ...patch };
    const check = validateOpening(floor, opening.wallId, next.offset, next.width, opening.id);
    if (!check.ok) {
      notify(check.reason, 'error');
      return;
    }
    if (next.sill < 0 || next.sill + next.height > doc.wallHeight) {
      notify('The opening must fit inside the wall height.', 'error');
      return;
    }
    updateFloor((current) => ({
      ...current,
      openings: current.openings.map((entry) => (entry.id === opening.id ? next : entry)),
    }));
  };

  const patchItem = (item: FurnitureItem, patch: Partial<FurnitureItem>) => {
    const next = { ...item, ...patch };
    const check = validateFurniture(floor, next, item.id);
    if (!check.ok) {
      notify(check.reason, 'error');
      return;
    }
    updateFloor((current) => ({
      ...current,
      furniture: current.furniture.map((entry) => (entry.id === item.id ? next : entry)),
    }));
  };

  const rotateItem = (item: FurnitureItem, delta: number) => {
    const rotation = (item.rotation + delta + 360) % 360;
    patchItem(item, { rotation });
  };

  const applyWallThickness = (value: number) => {
    if (value < 60 || value > 400) {
      notify('Wall thickness must stay between 60 and 400 mm.', 'error');
      return;
    }
    updateFloor((current) => ({ ...current, walls: current.walls.map((wall) => ({ ...wall, thickness: value })) }));
    notify(`All walls set to ${value} mm.`, 'ok');
  };

  const trimWall = (wall: Wall, insetStart: number, insetEnd: number) => {
    const length = wallLength(wall);
    if (insetStart < 0 || insetEnd < 0) {
      notify('Insets cannot be negative.', 'error');
      return;
    }
    if (length - insetStart - insetEnd < MIN_WALL) {
      notify(`A wall must keep at least ${MIN_WALL} mm between its ends.`, 'error');
      return;
    }
    const dir = { x: (wall.b.x - wall.a.x) / length, y: (wall.b.y - wall.a.y) / length };
    const a = { x: wall.a.x + dir.x * insetStart, y: wall.a.y + dir.y * insetStart };
    const b = { x: wall.b.x - dir.x * insetEnd, y: wall.b.y - dir.y * insetEnd };
    const nextLength = length - insetStart - insetEnd;
    const dropped = floor.openings.filter(
      (opening) =>
        opening.wallId === wall.id &&
        (opening.offset - opening.width / 2 < 100 || opening.offset + opening.width / 2 > nextLength - 100),
    );
    updateFloor((current) => ({
      ...current,
      walls: current.walls.map((entry) => (entry.id === wall.id ? { ...entry, a, b } : entry)),
      openings: current.openings.filter((opening) => !dropped.some((entry) => entry.id === opening.id)),
    }));
    notify(
      dropped.length
        ? `Wall trimmed; ${dropped.length} opening${dropped.length === 1 ? '' : 's'} no longer fit and were removed.`
        : 'Wall trimmed. Corners that meet stay joined.',
      'ok',
    );
  };

  const moveFurniture3D = (id: string, x: number, y: number) => {
    const item = floor.furniture.find((entry) => entry.id === id);
    if (!item) return;
    const next = { ...item, x, y };
    const check = validateFurniture(floor, next, item.id);
    if (!check.ok) {
      notify(check.reason, 'error');
      return;
    }
    updateFloor((current) => ({
      ...current,
      furniture: current.furniture.map((entry) => (entry.id === id ? next : entry)),
    }));
    notify(`${item.name} moved in 3D.`, 'ok');
  };

  const moveOpening3D = (id: string, offset: number) => {
    const opening = floor.openings.find((entry) => entry.id === id);
    if (!opening) return;
    const check = validateOpening(floor, opening.wallId, offset, opening.width, opening.id);
    if (!check.ok) {
      notify(check.reason, 'error');
      return;
    }
    updateFloor((current) => ({
      ...current,
      openings: current.openings.map((entry) => (entry.id === id ? { ...entry, offset } : entry)),
    }));
    notify(`${opening.kind === 'door' ? 'Door' : 'Window'} slid to ${Math.round(offset)} mm.`, 'ok');
  };


  const actionIds = () => (highlight.length ? highlight : selected ? [selected.id] : []);

  const runCopy = (dx = 600, dy = 600) => {
    const ids = splitSelection(actionIds());
    if (!selectedIds(ids).length) {
      notify('Select something first.', 'info');
      return;
    }
    const result = copySelection(floor, ids, dx, dy);
    updateFloor(() => result.floor);
    setHighlight(result.ids);
    setSelected(null);
    notify(`${result.ids.length} object${result.ids.length === 1 ? '' : 's'} copied.`, 'ok');
  };

  const runMove = (dx: number, dy: number) => {
    const ids = splitSelection(actionIds());
    if (!selectedIds(ids).length) {
      notify('Select something first.', 'info');
      return;
    }
    updateFloor((current) => moveSelection(current, ids, dx, dy));
    notify(`Moved ${dx} mm across, ${dy} mm down.`, 'ok');
  };

  const runRotate = (degrees: number) => {
    const ids = splitSelection(actionIds());
    if (!selectedIds(ids).length) {
      notify('Select something first.', 'info');
      return;
    }
    updateFloor((current) => rotateSelection(current, ids, degrees));
    notify(`Rotated ${degrees}° about the selection centre.`, 'ok');
  };

  const runMirror = (axis: 'h' | 'v') => {
    const ids = splitSelection(actionIds());
    if (!selectedIds(ids).length) {
      notify('Select something first.', 'info');
      return;
    }
    updateFloor((current) => mirrorSelection(current, ids, axis));
    notify(axis === 'v' ? 'Mirrored left to right.' : 'Mirrored top to bottom.', 'ok');
  };

  const runOffset = (distance: number) => {
    const ids = splitSelection(actionIds());
    if (!ids.walls.size) {
      notify('Offset works on walls — select a wall run first.', 'info');
      return;
    }
    updateFloor((current) => offsetSelection(current, ids, distance));
    notify(`Offset wall run created ${distance} mm to the side.`, 'ok');
  };

  const runTrim = (mode: 'trim' | 'extend', end: 'a' | 'b') => {
    if (!selectedWall) {
      notify('Select a wall to trim or extend.', 'info');
      return;
    }
    const result = trimOrExtendWall(floor, selectedWall.id, end, mode);
    if (!result) {
      notify(`No crossing wall found to ${mode} against.`, 'error');
      return;
    }
    updateFloor(() => result.floor);
    notify(
      `${mode === 'trim' ? 'Trimmed' : 'Extended'} wall to ${Math.round(result.length)} mm.`,
      'ok',
    );
  };

  const runHatch = () => {
    const ids = splitSelection(actionIds());
    if (!ids.rooms.size) {
      notify('Select a room to hatch.', 'info');
      return;
    }
    updateFloor((current) => toggleHatch(current, ids));
    notify('Room hatch toggled.', 'ok');
  };

  const saveSelectionBlock = (name?: string) => {
    const ids = splitSelection(actionIds());
    if (!selectedIds(ids).length) {
      notify('Select objects before saving a block.', 'info');
      return;
    }
    const label = name?.trim() || window.prompt('Block name', `Block ${blocks.length + 1}`) || '';
    const block = saveBlock(floor, ids, label);
    if (!block) {
      notify('Nothing to save as a block.', 'error');
      return;
    }
    setBlocks(readBlocks());
    notify(`Block “${block.name}” saved to this device.`, 'ok');
  };

  const startInsertBlock = (query?: string) => {
    const list = readBlocks();
    setBlocks(list);
    const match = query
      ? list.find(
          (block) =>
            block.name.toLowerCase().includes(query.toLowerCase()) || block.id === query,
        )
      : list[0];
    if (!match) {
      notify('No saved blocks yet — select objects, then run “block save”.', 'info');
      return;
    }
    setPendingBlock(match);
    setTool('block');
    notify(`Click the sheet to place “${match.name}”.`, 'info');
  };

  const placeBlockAt = (point: Pt) => {
    if (!pendingBlock) return;
    const result = insertBlock(floor, pendingBlock, point);
    updateFloor(() => result.floor);
    setHighlight(result.ids);
    notify(`Block “${pendingBlock.name}” placed.`, 'ok');
    setPendingBlock(null);
    setTool('select');
  };

  const runCommand = (command: ParsedCommand) => {
    const [first, second] = command.args;
    const number = (value: string | undefined, fallback: number) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && value !== undefined ? parsed : fallback;
    };
    switch (command.name) {
      case 'select':
      case 'wall':
      case 'room':
      case 'stair':
      case 'door':
      case 'window':
      case 'furniture':
      case 'note':
        setTool(command.name as Tool);
        notify(`Tool: ${command.name}.`, 'info');
        break;
      case 'move':
        runMove(number(first, 500), number(second, 0));
        break;
      case 'copy':
        runCopy(number(first, 600), number(second, 600));
        break;
      case 'rotate':
        runRotate(number(first, 90));
        break;
      case 'mirror':
        runMirror(first === 'h' ? 'h' : 'v');
        break;
      case 'offset':
        runOffset(number(first, 300));
        break;
      case 'trim':
        runTrim('trim', first === 'a' ? 'a' : 'b');
        break;
      case 'extend':
        runTrim('extend', first === 'a' ? 'a' : 'b');
        break;
      case 'hatch':
        runHatch();
        break;
      case 'block': {
        const sub = (first ?? 'save').toLowerCase();
        const name = command.args.slice(1).join(' ');
        if (sub === 'insert' || sub === 'place') startInsertBlock(name);
        else if (sub === 'list') {
          const list = readBlocks();
          notify(
            list.length ? `Blocks: ${list.map((block) => block.name).join(', ')}.` : 'No saved blocks yet.',
            'info',
          );
        } else if (sub === 'delete' || sub === 'remove') {
          const list = readBlocks();
          const match = list.find((block) => block.name.toLowerCase() === name.toLowerCase() || block.id === name);
          if (!match) notify('No block by that name.', 'error');
          else {
            deleteBlock(match.id);
            setBlocks(readBlocks());
            notify(`Block “${match.name}” removed.`, 'ok');
          }
        } else saveSelectionBlock(name);
        break;
      }
      case 'delete':
        deleteSelected();
        break;
      case 'fit':
        setFitSignal((value) => value + 1);
        break;
      case 'undo':
        undo();
        break;
      case 'redo':
        redo();
        break;
      case 'layers':
        setLayersOpen(true);
        break;
      case 'materials':
        setSummaryOpen(true);
        break;
      case 'view':
        setViewMode(first === '3d' ? '3d' : '2d');
        break;
      case 'scale': {
        const factor = number(first, 1.25);
        const ids = splitSelection(actionIds());
        if (!selectedIds(ids).length) {
          notify('Select something first.', 'info');
          return;
        }
        updateFloor((current) => scaleSelection(current, ids, factor));
        notify(`Scaled selection ×${factor}.`, 'ok');
        break;
      }
      case 'array': {
        const ids = splitSelection(actionIds());
        if (!selectedIds(ids).length) {
          notify('Select something first.', 'info');
          return;
        }
        const result = arraySelection(floor, ids, number(first, 2), number(second, 2), number(command.args[2], 600), number(command.args[3], 600));
        updateFloor(() => result.floor);
        setHighlight(result.ids);
        notify(`${result.ids.length} copies placed in an array.`, 'ok');
        break;
      }
      case 'split': {
        if (!selectedWall) {
          notify('Select a wall to split.', 'info');
          break;
        }
        const result = splitWall(floor, selectedWall.id, number(first, 0.5));
        if (!result) {
          notify('That wall is too short to split.', 'error');
          break;
        }
        updateFloor(() => result.floor);
        setHighlight(result.ids);
        notify('Wall split into two runs.', 'ok');
        break;
      }
      case 'join': {
        const result = joinWalls(floor, splitSelection(actionIds()));
        if (!result.joins) {
          notify('No collinear walls to join.', 'info');
          break;
        }
        updateFloor(() => result.floor);
        notify(`${result.joins} wall run${result.joins === 1 ? '' : 's'} joined.`, 'ok');
        break;
      }
      case 'overkill': {
        const result = overkill(floor);
        if (!result.removed) {
          notify('Nothing to clean up.', 'info');
          break;
        }
        updateFloor(() => result.floor);
        notify(`${result.removed} duplicate or orphan object(s) removed.`, 'ok');
        break;
      }
      case 'area': {
        if (!selectedRoom) {
          notify('Select a room to report its area.', 'info');
          break;
        }
        const area = Math.abs(polygonArea(selectedRoom.points)) / 1_000_000;
        notify(`${selectedRoom.name}: ${area.toFixed(2)} m² · perimeter ${(polygonPerimeter(selectedRoom.points) / 1000).toFixed(2)} m.`, 'info');
        break;
      }
      case 'count': {
        notify(
          `${floor.walls.length} walls · ${floor.openings.length} openings · ${floor.rooms.length} rooms · ${floor.furniture.length} pieces · ${(floor.notes ?? []).length} notes.`,
          'info',
        );
        break;
      }
      case 'measure':
        setTool('measure');
        notify('Measure · drag across the sheet.', 'info');
        break;
      case 'help':
        notify(COMMANDS.map((entry) => entry.usage).join(' · '), 'info');
        break;
      default:
        notify(`Unknown command “${command.name}”. Type help for the list.`, 'error');
    }
  };

  const projectFloorName = floor.name;
  if (!project) {
    return (
      <div className="bp-shell bp-shell--missing">
        <div className="empty">
          <p className="empty__title">That plan is not on the board.</p>
          <p className="empty__lede">Open the studio and choose a plan, or create a new one.</p>
          <Link className="btn btn--solid" to="/studio">
            Back to the studio
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="bp-shell">
      <header className="bp-top">
        <div className="bp-top__left">
          <Link to="/studio" className="bp-back mono" aria-label="Back to the studio">
            ← Studio
          </Link>
          <div>
            <input
              className="bp-title"
              value={doc.name}
              onChange={(event) => renameProject(event.target.value)}
              aria-label="Plan name"
            />
            <p className="mono bp-sub">
              {projectFloorName} · {doc.floors.length} floor{doc.floors.length === 1 ? '' : 's'} ·{' '}
              {est.floorArea.toFixed(2)} m² · saved locally
            </p>
          </div>
        </div>

        <div className="bp-top__actions">
          <div className="bp-seg" role="group" aria-label="View">
            <button type="button" className={viewMode === '2d' ? 'is-active' : ''} onClick={() => setViewMode('2d')}>
              Plan
            </button>
            <button type="button" className={viewMode === '3d' ? 'is-active' : ''} onClick={() => setViewMode('3d')}>
              3D room
            </button>
          </div>

          <div className="bp-top__extras">
            <button type="button" className="bp-btn mono" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
              Undo
            </button>
            <button type="button" className="bp-btn mono" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)">
              Redo
            </button>

            <div className="bp-menu">
              <button type="button" className="bp-btn mono" onClick={() => setLayersOpen((v) => !v)}>
                Layers
              </button>
              {layersOpen ? (
                <div className="bp-menu__panel">
                  {LAYERS.map(([key, label]) => (
                    <label key={key} className="check">
                      <input
                        type="checkbox"
                        checked={layers[key]}
                        onChange={(event) => setLayers((current) => ({ ...current, [key]: event.target.checked }))}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>

            <button type="button" className="bp-btn mono" onClick={() => setSummaryOpen(true)}>
              Materials
            </button>
          </div>

          <div className="bp-menu bp-top__more">
            <button type="button" className="bp-btn mono" onClick={() => setMoreOpen((v) => !v)}>
              More
            </button>
            {moreOpen ? (
              <div className="bp-menu__panel bp-menu__panel--right bp-top__more-panel">
                <button type="button" onClick={undo} disabled={!canUndo}>Undo</button>
                <button type="button" onClick={redo} disabled={!canRedo}>Redo</button>
                <button type="button" onClick={() => { setSummaryOpen(true); setMoreOpen(false); }}>Materials</button>
                <button type="button" onClick={() => { setFitSignal((v) => v + 1); setMoreOpen(false); }}>Fit the sheet</button>
                <button type="button" onClick={() => { printPlan(doc, floor); setMoreOpen(false); }}>Print / PDF</button>
                <p className="mono bp-top__more-label">Layers</p>
                {LAYERS.map(([key, label]) => (
                  <label key={key} className="check">
                    <input
                      type="checkbox"
                      checked={layers[key]}
                      onChange={(event) => setLayers((current) => ({ ...current, [key]: event.target.checked }))}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            ) : null}
          </div>

          <div className="bp-menu">
            <button type="button" className="bp-btn mono" onClick={() => setExportOpen((v) => !v)}>
              Export
            </button>
            {exportOpen ? (
              <div className="bp-menu__panel bp-menu__panel--right">
                <button
                  type="button"
                  onClick={() => {
                    printPlan(doc, floor);
                    setExportOpen(false);
                  }}
                >
                  Print / PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    download(`${doc.name}-${floor.name}.svg`, planSvg(doc, floor), 'image/svg+xml');
                    setExportOpen(false);
                  }}
                >
                  SVG plan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    download(`${doc.name}-materials.csv`, materialCsv(doc, floor), 'text/csv');
                    setExportOpen(false);
                  }}
                >
                  Material schedule CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    download(`${doc.name}.json`, JSON.stringify(doc, null, 2), 'application/json');
                    setExportOpen(false);
                  }}
                >
                  JSON snapshot
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="bp-body">
        <aside className="bp-rail" data-lenis-prevent>
          <button
            type="button"
            className={`bp-rail__tool-btn ${toolWheelOpen ? 'is-active' : ''}`}
            onClick={() => setToolWheelOpen((v) => !v)}
          >
            <span className="bp-rail__tool-icon" aria-hidden="true">✣</span>
            <span>
              <strong>Tools</strong>
              <small className="mono">{TOOLS.find((entry) => entry.id === tool)?.label ?? 'Select'} · grouped</small>
            </span>
          </button>

          <div className="bp-rail__block">
            <div className="bp-rail__head">
              <p className="mono bp-rail__title">Floors</p>
              <div className="bp-rail__head-actions">
                <button type="button" className="bp-mini" onClick={() => addFloor(false)} title="Add an empty floor">
                  + Empty
                </button>
                <button type="button" className="bp-mini" onClick={() => addFloor(true)} title="Duplicate this floor">
                  Duplicate
                </button>
              </div>
            </div>
            <ul className="bp-floors">
              {doc.floors.map((entry) => (
                <li key={entry.id} className={entry.id === activeFloorId ? 'is-active' : ''}>
                  <button type="button" className="bp-floor__name" onClick={() => setActiveFloorId(entry.id)}>
                    <span>{entry.name}</span>
                    <span className="mono">
                      {entry.rooms.length} rm · {(entry.furniture.length + entry.openings.length)} items
                    </span>
                  </button>
                  <div className="bp-floor__controls">
                    <button type="button" className="bp-mini" onClick={() => moveFloor(entry.id, -1)} aria-label="Move floor up">
                      ↑
                    </button>
                    <button type="button" className="bp-mini" onClick={() => moveFloor(entry.id, 1)} aria-label="Move floor down">
                      ↓
                    </button>
                    <button
                      type="button"
                      className="bp-mini"
                      onClick={() => deleteFloor(entry.id)}
                      disabled={doc.floors.length === 1}
                      aria-label="Delete floor"
                    >
                      ×
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="bp-rail__block bp-rail__block--grow">
            <p className="mono bp-rail__title">Reference catalogue</p>
            <input
              className="bp-search"
              type="search"
              placeholder="Sofa, table, plant…"
              value={productQuery}
              onChange={(event) => setProductQuery(event.target.value)}
            />
            <ul className="bp-catalogue">
              {products.map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    className={`bp-product ${activeProductId === product.id ? 'is-active' : ''}`}
                    onClick={() => {
                      setActiveProductId(product.id);
                      setTool('furniture');
                      notify(`${product.name} selected — click inside a room to place it.`, 'info');
                    }}
                  >
                    <span className="bp-product__name">{product.name}</span>
                    <span className="mono bp-product__meta">
                      {product.w} × {product.d} × {product.h} mm
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="bp-note mono">Reference only. The studio sells the plan, not the furniture.</p>
          </div>
        </aside>

        <main className="bp-stage">
          <div className="bp-stage__bar">
            <span className="bp-mode mono">
              {tool === 'block' ? 'Block' : TOOLS.find((entry) => entry.id === tool)?.label ?? 'Select'}
            </span>
            <span className="bp-stage__hint mono">
              {tool === 'select'
                ? 'Select · click an object, drag to move it, or drag empty space to highlight an area'
                : tool === 'wall'
                  ? 'Wall · click points · click the first point to close a room'
                  : tool === 'room' || tool === 'stair'
                    ? 'Room · drag a rectangle on the sheet'
                    : tool === 'door' || tool === 'window'
                      ? `${tool === 'door' ? 'Door' : 'Window'} · click a wall to place it`
                      : tool === 'furniture'
                        ? activeProduct
                          ? `${activeProduct.name} · click inside a room`
                          : 'Choose a piece in the catalogue'
                        : tool === 'note'
                          ? 'Note · click the sheet, then type the annotation'
                          : tool === 'measure'
                            ? 'Measure · drag across the sheet to read a distance'
                            : tool === 'block'
                            ? `Block · click the sheet to place “${pendingBlock?.name ?? 'saved block'}”`
                            : 'Dimension · toggle wall dimensions'}
            </span>
            <details className="bp-help">
              <summary className="mono" aria-label="Keyboard shortcuts">?</summary>
              <div className="bp-help__panel">
                <p className="mono">Shortcuts</p>
                <ul>
                  <li><kbd>V</kbd> Select · drag objects, marquee an area</li>
                  <li><kbd>W</kbd> Wall · click points, close on the first</li>
                  <li><kbd>R</kbd> Room · drag a rectangle</li>
                  <li><kbd>T</kbd> Stair · drag a stair void</li>
                  <li><kbd>D</kbd> / <kbd>N</kbd> Door / window</li>
                  <li><kbd>F</kbd> Furniture · place from catalogue</li>
                  <li><kbd>A</kbd> Note · pin an annotation</li>
                  <li><kbd>G</kbd> Measure · drag a distance on the sheet</li>
                  <li><kbd>M</kbd> Dimensions on / off</li>
                  <li><kbd>Space</kbd> + drag to pan · wheel to zoom</li>
                  <li><kbd>Ctrl</kbd> <kbd>Z</kbd> Undo · <kbd>Del</kbd> Delete</li>
                  <li><kbd>Ctrl</kbd> <kbd>C</kbd> / <kbd>V</kbd> Copy · paste offset</li>
                  <li>Commands: <kbd>scale</kbd>, <kbd>array</kbd>, <kbd>split</kbd>, <kbd>join</kbd>, <kbd>overkill</kbd>, <kbd>area</kbd>, <kbd>count</kbd> and more — type <kbd>help</kbd></li>
                </ul>
              </div>
            </details>
          </div>

          {viewMode === '2d' ? (
            <PlanCanvas
              floor={floor}
              underlays={doc.floors.slice(0, Math.max(0, doc.floors.findIndex((entry) => entry.id === floor.id)))}
              tool={tool}
              selected={selected}
              layers={layers}
              activeProduct={activeProduct}
              highlight={highlight}
              onSelect={setSelected}
              onHighlight={setHighlight}
              onChange={updateFloor}
              onStatus={notify}
              onRequestTool={setTool}
              onPlaceBlock={placeBlockAt}
              fitSignal={fitSignal}
            />
          ) : (
            <div className="bp-scene">
              {floor.rooms.length === 0 ? (
                <div className="bp-scene__empty">
                  <p className="mono">3D preview locked</p>
                  <h2>This floor has no closed room yet.</h2>
                  <p>
                    The 3D room is built from closed room boundaries. Draw walls with the Wall tool
                    and click the first point to close the loop, or drag a Room rectangle. Once a
                    room closes, its walls, floor and openings appear here.
                  </p>
                </div>
              ) : (
                <div className="bp-scene">
                  <div className="bp-scene__orbit" role="group" aria-label="3D camera">
                    <button
                      type="button"
                      className="bp-scene__orbit-btn mono"
                      onClick={() => orbit(-30)}
                      title="Turn 30° left"
                    >
                      ↺
                    </button>
                    <button
                      type="button"
                      className={`bp-scene__orbit-btn mono ${autoRotate ? 'is-active' : ''}`}
                      onClick={() => setAutoRotate((value) => !value)}
                      title="Slowly spin the whole room"
                      aria-pressed={autoRotate}
                    >
                      {autoRotate ? 'Stop spin' : 'Auto spin'}
                    </button>
                    <button
                      type="button"
                      className="bp-scene__orbit-btn mono"
                      onClick={() => orbit(30)}
                      title="Turn 30° right"
                    >
                      ↻
                    </button>
                    <button
                      type="button"
                      className="bp-scene__orbit-btn mono"
                      onClick={() => {
                        setAutoRotate(false);
                        setResetKey((value) => value + 1);
                      }}
                      title="Return to the opening view"
                    >
                      Reset view
                    </button>
                  </div>
                  {doc.floors.length > 1 ? (
                    <label className="bp-scene__toggle mono">
                      <input
                        type="checkbox"
                        checked={stackFloors}
                        onChange={(event) => setStackFloors(event.target.checked)}
                      />
                      <span>Stack all {doc.floors.length} floors</span>
                    </label>
                  ) : null}
                  <Scene3D
                    floor={floor}
                    floors={doc.floors}
                    stacked={stackFloors}
                    wallHeight={doc.wallHeight}
                    selectedId={selected?.id ?? null}
                    onSelect={(kind, id) => setSelected({ kind, id })}
                    onMoveFurniture={moveFurniture3D}
                    onMoveOpening={moveOpening3D}
                    autoRotate={autoRotate}
                    orbitCommand={orbitCommand}
                    resetKey={resetKey}
                  />
                  <p className="bp-scene__hint mono">
                    Orbit: drag · Zoom: wheel · Move furniture: drag · Select a door handle to edit it in the panel
                  </p>
                </div>
              )}
            </div>
          )}

          <CommandLine onRun={runCommand} />
        </main>

        <aside className="bp-side" data-lenis-prevent>
          <section className="bp-inspector">
            <div className="bp-inspector__head">
              <p className="mono">{selected ? 'Selection' : 'Project'}</p>
              {selected ? (
                <button type="button" className="bp-mini" onClick={() => setSelected(null)}>
                  Close
                </button>
              ) : null}
            </div>

            {selected || highlight.length ? (
              <ModifyPanel
                hasWall={!!selectedWall}
                hasRoom={!!selectedRoom}
                blocks={blocks}
                onMove={runMove}
                onRotate={runRotate}
                onMirror={runMirror}
                onCopy={() => runCopy()}
                onOffset={() => runOffset(300)}
                onTrim={(mode, end) => runTrim(mode, end)}
                onHatch={runHatch}
                onSaveBlock={() => saveSelectionBlock()}
                onInsertBlock={() => startInsertBlock()}
                onDeleteBlock={(id) => {
                  deleteBlock(id);
                  setBlocks(readBlocks());
                  notify('Block removed.', 'ok');
                }}
              />
            ) : null}

            {selectedWall ? (
              <WallInspector wall={selectedWall} onThickness={(value) => {
                if (value < 60 || value > 400) return notify('Wall thickness must stay between 60 and 400 mm.', 'error');
                updateFloor((current) => ({
                  ...current,
                  walls: current.walls.map((wall) => (wall.id === selectedWall.id ? { ...wall, thickness: value } : wall)),
                }));
              }} onAll={applyWallThickness} onTrim={(start, end) => trimWall(selectedWall, start, end)} onDelete={deleteSelected} />
            ) : selectedOpening ? (
              <OpeningInspector opening={selectedOpening} onPatch={(patch) => patchOpening(selectedOpening, patch)} onDelete={deleteSelected} />
            ) : selectedItem ? (
              <FurnitureInspector item={selectedItem} onPatch={(patch) => patchItem(selectedItem, patch)} onRotate={(delta) => rotateItem(selectedItem, delta)} onDelete={deleteSelected} />
            ) : selectedRoom ? (
              <RoomInspector
                room={selectedRoom}
                floor={floor}
                onPatch={(patch) =>
                  updateFloor((current) => ({
                    ...current,
                    rooms: current.rooms.map((room) =>
                      room.id === selectedRoom.id ? { ...room, ...patch } : room,
                    ),
                  }))
                }
                onRename={(name) => updateFloor((current) => ({ ...current, rooms: current.rooms.map((room) => (room.id === selectedRoom.id ? { ...room, name } : room)) }))}
                onDelete={deleteSelected}
              />
            ) : selectedNote ? (
              <NoteInspector
                note={selectedNote}
                onChange={(text) => updateFloor((current) => setNoteText(current, selectedNote.id, text))}
                onDelete={deleteSelected}
              />
            ) : (
              <div className="bp-form">
                <label className="bp-field">
                  <span className="mono">Floor name</span>
                  <input value={floor.name} onChange={(event) => renameFloor(floor.id, event.target.value)} />
                </label>
                <label className="bp-field">
                  <span className="mono">Wall height · mm</span>
                  <input
                    type="number"
                    step={100}
                    value={doc.wallHeight}
                    onChange={(event) => setWallHeight(Math.max(1800, Math.min(4500, Number(event.target.value))))}
                  />
                </label>
                <label className="bp-field">
                  <span className="mono">Apply wall thickness · mm</span>
                  <input type="number" step={10} defaultValue={floor.walls[0]?.thickness ?? 120} onBlur={(event) => applyWallThickness(Number(event.target.value))} />
                </label>

                <div className="bp-form__block">
                  <p className="mono bp-form__label">Finishes</p>
                  <ColorChoice
                    label="Wall colour"
                    value={floor.wallColor ?? '#e8e4da'}
                    swatches={WALL_SWATCHES}
                    onChange={(wallColor) => updateFloor((current) => ({ ...current, wallColor }))}
                  />
                  <ColorChoice
                    label="Floor colour"
                    value={floor.floorColor ?? '#d9d4c9'}
                    swatches={FLOOR_SWATCHES}
                    onChange={(floorColor) => updateFloor((current) => ({ ...current, floorColor }))}
                  />
                  <p className="bp-note mono">
                    Applies to this floor in the plan and 3D preview.
                  </p>
                </div>

                <div className="bp-form__block">
                  <p className="mono bp-form__label">Floor data</p>
                  <button type="button" className="bp-btn bp-btn--wide" onClick={() => {
                    if (window.confirm('Clear walls, rooms, openings and furniture on this floor?')) clearFloor();
                  }}>
                    Clear this floor
                  </button>
                  <button type="button" className="bp-btn bp-btn--wide" onClick={() => {
                    if (window.confirm('Reset every floor and start from a starter room?')) resetAll();
                  }}>
                    Reset the plan
                  </button>
                </div>

                <p className="bp-note mono">
                  Signed in as {user?.name}. Saved on this device.
                </p>
              </div>
            )}
          </section>
        </aside>
      </div>

      {toolWheelOpen ? (
        <div className="bp-toolwheel" role="dialog" aria-label="Tool wheel">
          <button
            type="button"
            className="bp-toolwheel__close mono"
            onClick={() => setToolWheelOpen(false)}
          >
            Done
          </button>
          <p className="mono bp-toolwheel__title">Tools &amp; commands</p>
          <div className="bp-toolmenu" data-lenis-prevent>
            <p className="bp-toolmenu__group mono">Draw &amp; place</p>
            {TOOLS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`bp-toolmenu__item ${tool === entry.id ? 'is-active' : ''}`}
                onClick={() => {
                  if (entry.id === 'dimension') {
                    setLayers((current) => ({ ...current, dimensions: !current.dimensions }));
                  } else {
                    setTool(entry.id);
                  }
                  setToolWheelOpen(false);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={entry.icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{entry.label}</span>
                <small className="mono">{entry.group} · {entry.key}</small>
              </button>
            ))}

            <p className="bp-toolmenu__group mono">Modify · CADCraft</p>
            {MENU_ACTIONS.map((entry) => (
              <button
                key={entry.label}
                type="button"
                className="bp-toolmenu__item"
                onClick={() => {
                  const parsed = parseCommand(entry.usage);
                  if (parsed) runCommand(parsed);
                  setToolWheelOpen(false);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={entry.icon} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{entry.label}</span>
                <small className="mono">{entry.hint}</small>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {summaryOpen ? (
        <div className="bp-modal" role="dialog" aria-modal="true" aria-labelledby="bp-summary-title">
          <button
            type="button"
            className="bp-modal__scrim"
            aria-label="Close material estimate"
            onClick={() => setSummaryOpen(false)}
          />
          <div className="bp-modal__panel">
            <header className="bp-modal__head">
              <div>
                <p className="mono bp-modal__eyebrow">Estimate · not a quote</p>
                <h2 id="bp-summary-title">Construction materials</h2>
                <p className="mono bp-modal__floor">
                  {floor.name} · {doc.floors.length} floor{doc.floors.length === 1 ? '' : 's'}
                </p>
              </div>
              <button type="button" className="bp-modal__close mono" onClick={() => setSummaryOpen(false)}>
                Close
              </button>
            </header>
            <div className="bp-modal__body" data-lenis-prevent>
              <ul className="bp-summary__list">
                {rows.map(([label, value]) => (
                  <li key={label}>
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </li>
                ))}
              </ul>
              <p className="bp-summary__total mono">
                {doc.floors.length} floor{doc.floors.length === 1 ? '' : 's'} ·{' '}
                {doc.floors
                  .reduce((sum, entry) => sum + estimate(entry, doc.wallHeight).floorArea, 0)
                  .toFixed(2)}{' '}
                m² total
              </p>
              <p className="bp-note mono">
                Estimates from this floor's walls, floors and openings. Switch floors to check another.
              </p>
            </div>
          </div>
        </div>
      ) : null}

    </div>
  );
}

function ColorChoice({
  label,
  value,
  swatches,
  onChange,
}: {
  label: string;
  value: string;
  swatches: string[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState(value);
  return (
    <div className="bp-colour">
      <span className="mono">{label}</span>
      <div className="bp-colour__row">
        {swatches.map((swatch) => (
          <button
            key={swatch}
            type="button"
            className={`bp-colour__chip ${value.toLowerCase() === swatch.toLowerCase() ? 'is-active' : ''}`}
            style={{ background: swatch }}
            title={swatch}
            aria-label={`${label} ${swatch}`}
            onClick={() => onChange(swatch)}
          />
        ))}
        <button
          type="button"
          className="bp-colour__custom"
          title="Choose a custom colour"
          aria-label={`Custom ${label}`}
          onClick={() => {
            setHex(value);
            setOpen((current) => !current);
          }}
        >
          <span aria-hidden="true">＋</span>
        </button>
      </div>
      {open ? (
        <div className="bp-colour__picker">
          <label className="mono">
            Hex
            <input
              value={hex}
              onChange={(event) => {
                const next = event.target.value;
                setHex(next);
                if (/^#[0-9a-f]{6}$/i.test(next)) onChange(next);
              }}
            />
          </label>
          <div className="bp-colour__picker-grid">
            {[
              '#f1ece1', '#d9d4c9', '#c9c2b4', '#a8a093', '#7c756a', '#4a463f', '#1a1917',
              '#b9c6b4', '#9fb3a7', '#8ea2c4', '#c7a9a3', '#d7c49b', '#e2b6a0', '#a58fc0',
            ].map((colour) => (
              <button
                key={colour}
                type="button"
                className={`bp-colour__chip ${value.toLowerCase() === colour.toLowerCase() ? 'is-active' : ''}`}
                style={{ background: colour }}
                title={colour}
                aria-label={colour}
                onClick={() => {
                  setHex(colour);
                  onChange(colour);
                }}
              />
            ))}
          </div>
          <button type="button" className="bp-mini" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      ) : null}
    </div>
  );
}

function WallInspector({
  wall,
  onThickness,
  onAll,
  onTrim,
  onDelete,
}: {
  wall: Wall;
  onThickness: (value: number) => void;
  onAll: (value: number) => void;
  onTrim: (insetStart: number, insetEnd: number) => void;
  onDelete: () => void;
}) {
  const [thickness, setThickness] = useState(wall.thickness);
  const [insetStart, setInsetStart] = useState(0);
  const [insetEnd, setInsetEnd] = useState(0);
  useEffect(() => {
    setThickness(wall.thickness);
    setInsetStart(0);
    setInsetEnd(0);
  }, [wall.id, wall.thickness]);
  return (
    <div className="bp-form">
      <p className="bp-form__value">{mm(wallLength(wall))}</p>
      <p className="mono bp-form__sub">Wall length · centre to centre</p>
      <label className="bp-field">
        <span className="mono">Thickness · mm</span>
        <input
          type="number"
          step={10}
          value={thickness}
          onChange={(event) => setThickness(Number(event.target.value))}
          onBlur={() => onThickness(thickness)}
        />
      </label>
      <button type="button" className="bp-btn bp-btn--wide" onClick={() => onAll(thickness)}>
        Apply to every wall
      </button>
      <div className="bp-form__block">
        <p className="mono bp-form__label">Trim ends</p>
        <div className="bp-form__row">
          <label className="bp-field">
            <span className="mono">Start · mm</span>
            <input
              type="number"
              step={50}
              min={0}
              value={insetStart}
              onChange={(event) => setInsetStart(Math.max(0, Number(event.target.value)))}
            />
          </label>
          <label className="bp-field">
            <span className="mono">End · mm</span>
            <input
              type="number"
              step={50}
              min={0}
              value={insetEnd}
              onChange={(event) => setInsetEnd(Math.max(0, Number(event.target.value)))}
            />
          </label>
        </div>
        <button type="button" className="bp-btn bp-btn--wide" onClick={() => onTrim(insetStart, insetEnd)}>
          Trim wall
        </button>
      </div>
      <button type="button" className="bp-btn bp-btn--wide bp-btn--danger" onClick={onDelete}>
        Remove wall
      </button>
    </div>
  );
}

function OpeningInspector({
  opening,
  onPatch,
  onDelete,
}: {
  opening: Opening;
  onPatch: (patch: Partial<Opening>) => void;
  onDelete: () => void;
}) {
  return (
    <div className="bp-form">
      <p className="bp-form__value">{opening.kind === 'door' ? 'Door' : 'Window'}</p>
      <p className="mono bp-form__sub">
        {opening.width} × {opening.height} mm
      </p>
      <label className="bp-field">
        <span className="mono">Slide along wall · {Math.round(opening.offset)} mm</span>
        <input
          type="range"
          min={0}
          max={Math.max(100, opening.offset + 3000)}
          step={50}
          value={opening.offset}
          onChange={(event) => onPatch({ offset: Number(event.target.value) })}
        />
      </label>
      <div className="bp-form__row">
        <label className="bp-field">
          <span className="mono">Width</span>
          <input type="number" step={50} value={opening.width} onChange={(event) => onPatch({ width: Number(event.target.value) })} />
        </label>
        <label className="bp-field">
          <span className="mono">Height</span>
          <input type="number" step={50} value={opening.height} onChange={(event) => onPatch({ height: Number(event.target.value) })} />
        </label>
      </div>
      {opening.kind === 'window' ? (
        <label className="bp-field">
          <span className="mono">Sill height · mm</span>
          <input type="number" step={50} value={opening.sill} onChange={(event) => onPatch({ sill: Number(event.target.value) })} />
        </label>
      ) : (
        <button
          type="button"
          className="bp-btn bp-btn--wide"
          onClick={() => onPatch({ swing: opening.swing === 1 ? -1 : 1 })}
        >
          Flip swing · {opening.swing === 1 ? 'left' : 'right'}
        </button>
      )}
      <button type="button" className="bp-btn bp-btn--wide bp-btn--danger" onClick={onDelete}>
        Remove {opening.kind}
      </button>
    </div>
  );
}

function FurnitureInspector({
  item,
  onPatch,
  onRotate,
  onDelete,
}: {
  item: FurnitureItem;
  onPatch: (patch: Partial<FurnitureItem>) => void;
  onRotate: (delta: number) => void;
  onDelete: () => void;
}) {
  return (
    <div className="bp-form">
      <p className="bp-form__value">{item.name}</p>
      <p className="mono bp-form__sub">
        {item.w} × {item.d} × {item.h} mm · {item.category}
      </p>
      <div className="bp-form__row">
        <button type="button" className="bp-btn" onClick={() => onRotate(-15)}>
          ⟲ 15°
        </button>
        <button type="button" className="bp-btn" onClick={() => onRotate(15)}>
          15° ⟳
        </button>
      </div>
      <div className="bp-form__row">
        <label className="bp-field">
          <span className="mono">X · mm</span>
          <input type="number" step={50} value={Math.round(item.x)} onChange={(event) => onPatch({ x: Number(event.target.value) })} />
        </label>
        <label className="bp-field">
          <span className="mono">Y · mm</span>
          <input type="number" step={50} value={Math.round(item.y)} onChange={(event) => onPatch({ y: Number(event.target.value) })} />
        </label>
      </div>
      <label className="bp-field">
        <span className="mono">Rotation · {item.rotation}°</span>
        <input type="range" min={0} max={345} step={15} value={item.rotation} onChange={(event) => onPatch({ rotation: Number(event.target.value) })} />
      </label>
      <button type="button" className="bp-btn bp-btn--wide bp-btn--danger" onClick={onDelete}>
        Remove piece
      </button>
    </div>
  );
}

function RoomInspector({
  room,
  floor,
  onPatch,
  onRename,
  onDelete,
}: {
  room: Room;
  floor: Floor;
  onPatch: (patch: Partial<Room>) => void;
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  return (
    <div className="bp-form">
      <label className="bp-field">
        <span className="mono">Room name</span>
        <input value={room.name} onChange={(event) => onRename(event.target.value)} />
      </label>
      <p className="bp-form__value">{m2(Math.abs(polygonArea(room.points)) / 1_000_000)}</p>
      <p className="mono bp-form__sub">
        {room.kind === 'stair' ? 'Stair void' : 'Floor area'} · perimeter {(polygonPerimeter(room.points) / 1000).toFixed(2)} m
      </p>

      <div className="bp-form__block">
        <p className="mono bp-form__label">This room's finishes</p>
        <ColorChoice
          label="Floor colour"
          value={room.floorColor ?? floor.floorColor ?? DEFAULT_FLOOR_COLOR}
          swatches={FLOOR_SWATCHES}
          onChange={(floorColor) => onPatch({ floorColor })}
        />
        <ColorChoice
          label="Wall colour"
          value={room.wallColor ?? floor.wallColor ?? DEFAULT_WALL_COLOR}
          swatches={WALL_SWATCHES}
          onChange={(wallColor) => onPatch({ wallColor })}
        />
        <button
          type="button"
          className="bp-btn bp-btn--wide"
          onClick={() => onPatch({ floorColor: undefined, wallColor: undefined })}
        >
          Use floor colours
        </button>
      </div>

      <button type="button" className="bp-btn bp-btn--wide bp-btn--danger" onClick={onDelete}>
        Remove room label
      </button>
    </div>
  );
}

/** CAD-style transform actions for whatever the selection (or marquee) holds. */
function ModifyPanel({
  hasWall,
  hasRoom,
  blocks,
  onMove,
  onRotate,
  onMirror,
  onCopy,
  onOffset,
  onTrim,
  onHatch,
  onSaveBlock,
  onInsertBlock,
  onDeleteBlock,
}: {
  hasWall: boolean;
  hasRoom: boolean;
  blocks: Block[];
  onMove: (dx: number, dy: number) => void;
  onRotate: (degrees: number) => void;
  onMirror: (axis: 'h' | 'v') => void;
  onCopy: () => void;
  onOffset: () => void;
  onTrim: (mode: 'trim' | 'extend', end: 'a' | 'b') => void;
  onHatch: () => void;
  onSaveBlock: () => void;
  onInsertBlock: () => void;
  onDeleteBlock: (id: string) => void;
}) {
  return (
    <div className="bp-form bp-modify">
      <p className="mono bp-form__label">Modify selection</p>
      <div className="bp-modify__grid">
        <button type="button" className="bp-btn" onClick={() => onMove(-500, 0)} title="Move 500 mm left">←</button>
        <button type="button" className="bp-btn" onClick={() => onMove(0, -500)} title="Move 500 mm up">↑</button>
        <button type="button" className="bp-btn" onClick={() => onMove(0, 500)} title="Move 500 mm down">↓</button>
        <button type="button" className="bp-btn" onClick={() => onMove(500, 0)} title="Move 500 mm right">→</button>
        <button type="button" className="bp-btn" onClick={() => onRotate(-90)}>↺ 90°</button>
        <button type="button" className="bp-btn" onClick={() => onRotate(90)}>↻ 90°</button>
        <button type="button" className="bp-btn" onClick={() => onMirror('v')} title="Mirror across a vertical axis">⇋ Mirror</button>
        <button type="button" className="bp-btn" onClick={() => onMirror('h')} title="Mirror across a horizontal axis">⇅ Mirror</button>
        <button type="button" className="bp-btn" onClick={onCopy}>⧉ Copy</button>
        {hasRoom ? <button type="button" className="bp-btn" onClick={onHatch}>▨ Hatch</button> : null}
      </div>
      {hasWall ? (
        <div className="bp-modify__grid">
          <button type="button" className="bp-btn" onClick={onOffset} title="Duplicate the selected walls 300 mm to the side">⇥ Offset</button>
          <button type="button" className="bp-btn" onClick={() => onTrim('trim', 'b')}>Trim end</button>
          <button type="button" className="bp-btn" onClick={() => onTrim('extend', 'b')}>Extend end</button>
          <button type="button" className="bp-btn" onClick={() => onTrim('trim', 'a')}>Trim start</button>
        </div>
      ) : null}
      <div className="bp-modify__blocks">
        <div className="bp-modify__blocks-head">
          <span className="mono">Blocks</span>
          <button type="button" className="bp-mini" onClick={onSaveBlock}>Save</button>
          <button type="button" className="bp-mini" onClick={onInsertBlock}>Insert</button>
        </div>
        {blocks.length ? (
          <ul className="bp-modify__block-list">
            {blocks.slice(0, 6).map((block) => (
              <li key={block.id}>
                <span>{block.name}</span>
                <button type="button" className="bp-mini" onClick={() => onDeleteBlock(block.id)} aria-label={`Delete block ${block.name}`}>×</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bp-note mono">No saved blocks yet — select objects and press Save.</p>
        )}
      </div>
    </div>
  );
}

function NoteInspector({
  note,
  onChange,
  onDelete,
}: {
  note: Note;
  onChange: (text: string) => void;
  onDelete: () => void;
}) {
  return (
    <div className="bp-form">
      <label className="bp-field">
        <span className="mono">Annotation</span>
        <textarea
          rows={3}
          value={note.text}
          onChange={(event) => onChange(event.target.value)}
          style={{ resize: 'vertical' }}
        />
      </label>
      <p className="mono bp-form__sub">X {Math.round(note.x)} · Y {Math.round(note.y)} mm — drag it on the sheet to reposition.</p>
      <button type="button" className="bp-btn bp-btn--wide bp-btn--danger" onClick={onDelete}>
        Remove annotation
      </button>
    </div>
  );
}
