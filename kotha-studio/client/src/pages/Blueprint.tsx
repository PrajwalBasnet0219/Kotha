import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { mutate, uid, useDb } from '../lib/store';
import { roomFor, rememberRoom, useCollab } from '../lib/collab';
import { inviteToPlan, listPlanInvitees, removePlanInvitee, type PlanInvitee } from '../lib/studioSync';
import { sound } from '../lib/sound';
import { useBlueprint } from '../blueprint/useBlueprint';
import { PlanCanvas, type Selection } from '../components/blueprint/PlanCanvas';
import { Scene3D } from '../components/blueprint/Scene3D';
import {
  DEFAULT_FLOOR_COLOR,
  DEFAULT_WALL_COLOR,
  FLOOR_SWATCHES,
  MIN_WALL,
  WALL_SWATCHES,
  curvedSlice,
  isCurvedWall,
  estimate,
  m2,
  mm,
  polygonArea,
  polygonPerimeter,
  validateFurniture,
  validateOpening,
  wallLength,
  GRID,
} from '../blueprint/geometry';
import { download, materialCsv, planSvg, printPlan, summaryRows } from '../blueprint/exporters';
import {
  arraySelection,
  copySelection,
  deleteBlock,
  insertBlock,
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
import { ToolSets } from '../components/blueprint/ToolSets';
import { FurniturePicker } from '../components/blueprint/FurniturePicker';
import { DOOR_STYLES, WINDOW_STYLES, readOpeningTypes, removeOpeningType, saveOpeningType, type CustomOpeningType } from '../lib/openingTypes';
import { pushNotice } from '../lib/store';
import type { Floor, FurnitureItem, Human, Note, Opening, OpeningStyle, Pt, Room, RoomKind, RoofType, Tool, Wall } from '../blueprint/types';
import '../styles/blueprint.css';

const TOOLS: Array<{ id: Tool; label: string; key: string; group: string; icon: string }> = [
  { id: 'select', label: 'Select', key: 'V', group: 'Navigate', icon: 'M5 3l14 9-6 1-3 6z' },
  { id: 'pan', label: 'Hand', key: 'H', group: 'Navigate', icon: 'M8 13V5a2 2 0 0 1 4 0v6M12 11V4a2 2 0 0 1 4 0v7M16 11V6a2 2 0 0 1 4 0v8a7 7 0 0 1-7 7h-1a7 7 0 0 1-7-7v-4a2 2 0 0 1 4 0' },
  { id: 'wall', label: 'Wall', key: 'W', group: 'Draw', icon: 'M3 20h18M4 20L20 4' },
  { id: 'room', label: 'Room', key: 'R', group: 'Draw', icon: 'M4 5h16v14H4z' },
  { id: 'stair', label: 'Stair', key: 'T', group: 'Draw', icon: 'M4 19h4v-4h4v-4h4V7h4' },
  { id: 'balcony', label: 'Balcony', key: 'B', group: 'Draw', icon: 'M3 15h18v5H3zM3 15V9M21 15V9M7 15V9M11 15V9M15 15V9M19 15V9' },
  { id: 'door', label: 'Door', key: 'D', group: 'Openings', icon: 'M5 20V5h9v15M14 12h6' },
  { id: 'window', label: 'Window', key: 'N', group: 'Openings', icon: 'M4 6h16v12H4zM12 6v12' },
  { id: 'furniture', label: 'Furniture', key: 'F', group: 'Place', icon: 'M6 10V5h12v5M5 10h14v6H5zM7 16v3M17 16v3' },
  { id: 'dimension', label: 'Dimension', key: 'M', group: 'Annotate', icon: 'M4 12h16M4 8v8M20 8v8' },
  { id: 'note', label: 'Note', key: 'A', group: 'Annotate', icon: 'M5 5h14M7 5v9a4 4 0 0 0 4 4h8M15 14l4 4M19 14l-4 4' },
  { id: 'sketch', label: 'Sketch', key: 'K', group: 'Annotate', icon: 'M4 18c4-8 6 2 9-5s4 3 7-2' },
  { id: 'eraser', label: 'Eraser', key: 'E', group: 'Annotate', icon: 'M4 20h16M14 4l6 6-9 9H5l-1-1zM9 9l6 6' },
  { id: 'human', label: 'Human', key: 'U', group: 'Annotate', icon: 'M12 4a2.6 2.6 0 1 1 0 5.2A2.6 2.6 0 0 1 12 4ZM6 21v-5a6 6 0 0 1 12 0v5M9 21l1-5M15 21l-1-5' },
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

export function Blueprint() {
  const { projectId } = useParams<{ projectId: string }>();
  const db = useDb();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const origin = (location.state as { from?: string; label?: string } | null) ?? null;
  const backTo = origin?.from || '/studio';
  const backLabel = origin?.label || 'Studio';
  const project = db.projects.find((entry) => entry.id === projectId) ?? null;
  const projectKey = projectId ?? 'unknown';
  const sharedRoom = searchParams.get('room') ?? '';
  const room = useMemo(() => sharedRoom || roomFor(projectKey), [sharedRoom, projectKey]);
  const [collabEnabled, setCollabEnabled] = useState(Boolean(sharedRoom));
  const isClient = user?.role === 'client';
  // A shared 7-day link opens the plan for viewing only.
  const viewOnly = searchParams.get('view') === '1';
  const canCoop =
    !viewOnly && (user?.role === 'client' || user?.role === 'designer' || user?.role === 'admin');
  const isPlanOwner = Boolean(project && user && project.ownerId === user.id);
  const clientTools: Tool[] = ['select', 'pan', 'sketch', 'eraser', 'human', 'furniture', 'note', 'measure'];
  const viewTools: Tool[] = ['select', 'pan', 'measure'];
  const visibleTools = TOOLS.filter((entry) =>
    viewOnly ? viewTools.includes(entry.id) : !isClient || clientTools.includes(entry.id),
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [laserPointer, setLaserPointer] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteNote, setInviteNote] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [invitees, setInvitees] = useState<PlanInvitee[]>([]);

  // Non-owners (admins, invitees) auto-join the live room so the owner sees moves live.
  useEffect(() => {
    if (canCoop && project && user && !isPlanOwner) setCollabEnabled(true);
  }, [canCoop, project, user, isPlanOwner]);

  // The owner re-opens the room by default once anyone has been invited.
  useEffect(() => {
    if (!canCoop || !isPlanOwner || !projectId) return;
    let alive = true;
    void listPlanInvitees(projectId).then((people) => {
      if (!alive) return;
      setInvitees(people);
      if (people.length) setCollabEnabled(true);
    });
    return () => {
      alive = false;
    };
  }, [canCoop, isPlanOwner, projectId]);

  useEffect(() => {
    if (!sharedRoom || !canCoop) return;
    rememberRoom(projectKey, sharedRoom);
    setCollabEnabled(true);
  }, [sharedRoom, projectKey, canCoop]);

  const {
    doc,
    floor,
    activeFloorId,
    setActiveFloorId,
    updateFloor: updateFloorRaw,
    undo,
    redo,
    canUndo,
    canRedo,
    setWallHeight: setWallHeightRaw,
    setGhostOpacity: setGhostOpacityRaw,
    renameProject: renameProjectRaw,
    addFloor: addFloorRaw,
    deleteFloor: deleteFloorRaw,
    renameFloor: renameFloorRaw,
    moveFloor: moveFloorRaw,
    clearFloor: clearFloorRaw,
    resetAll: resetAllRaw,
    applyRemote,
  } = useBlueprint(projectKey, project?.name ?? 'Untitled plan');

  const updateFloor: typeof updateFloorRaw = (...args) => {
    if (!viewOnly) updateFloorRaw(...args);
  };
  const guard =
    <A extends unknown[], R>(fn: (...args: A) => R) =>
    (...args: A): R => (viewOnly ? (undefined as R) : fn(...args));
  const setWallHeight = guard(setWallHeightRaw);
  const setGhostOpacity = guard(setGhostOpacityRaw);
  const renameProject = guard((value: string) => {
    renameProjectRaw(value);
    // Keep the list + server project name in sync with the sheet name.
    const name = value.trim() || 'Untitled plan';
    mutate((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === projectKey ? { ...project, name, updatedAt: new Date().toISOString() } : project,
      ),
    }));
  });
  const addFloor = guard(addFloorRaw);
  const deleteFloor = guard(deleteFloorRaw);
  const renameFloor = guard(renameFloorRaw);
  const moveFloor = guard(moveFloorRaw);
  const clearFloor = guard(clearFloorRaw);
  const resetAll = guard(resetAllRaw);

  const collab = useCollab({
    room: collabEnabled && canCoop ? room : null,
    projectId: projectKey,
    user: user ? { id: user.id, name: user.name } : null,
    doc,
    enabled: collabEnabled && canCoop,
    onRemote: applyRemote,
  });

  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<Selection>(null);
  const [highlight, setHighlight] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [scaleRatio, setScaleRatio] = useState(50);
  const [exportPaper, setExportPaper] = useState('A4');
  const [exportName, setExportName] = useState('');
  const [renderMode, setRenderMode] = useState<'wireframe' | 'shaded' | 'technical'>('shaded');
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try { return window.localStorage.getItem('kotha:rail-collapsed') === '1'; } catch { return false; }
  });
  const [sideCollapsed, setSideCollapsed] = useState(() => {
    try { return window.localStorage.getItem('kotha:side-collapsed') === '1'; } catch { return false; }
  });
  const [autoRotate, setAutoRotate] = useState(false);
  const [orbitCommand, setOrbitCommand] = useState<{ id: number; delta: number } | null>(null);
  const [resetKey, setResetKey] = useState(0);

  const orbit = (delta: number) =>
    setOrbitCommand((current) => ({ id: (current?.id ?? 0) + 1, delta }));

  /** One entry point for every tool trigger: strip, wheel, keyboard and dock. */
  const chooseTool = (next: Tool) => {
    if (isClient && !clientTools.includes(next)) {
      pushNotice('Client view: sketch, eraser, notes, scale figures, furniture and measure only. Structural tools belong to the designer.', 'info');
      return;
    }
    if (next === 'dimension') {
      setLayers((current) => ({ ...current, dimensions: !current.dimensions }));
      sound.select();
      return;
    }
    setTool(next);
    sound.select();
    if (next === 'furniture') setPickerOpen(true);
    if (next !== 'furniture') setToolWheelOpen(false);
  };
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
  const [commandOpen, setCommandOpen] = useState(false);
  const railRef = useRef<HTMLElement | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [pendingBlock, setPendingBlock] = useState<Block | null>(null);
  const [blocks, setBlocks] = useState<Block[]>(() => readBlocks());
  const [openingTypes, setOpeningTypes] = useState<CustomOpeningType[]>(() => readOpeningTypes());
  useEffect(() => {
    const onTypes = () => setOpeningTypes(readOpeningTypes());
    window.addEventListener('kotha:opening-types-changed', onTypes);
    return () => window.removeEventListener('kotha:opening-types-changed', onTypes);
  }, []);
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
      // In the 3D room W/S/A/D/Q/E drive the free-roam camera instead of tools.
      if (viewMode === '3d' && ['w', 'a', 's', 'd', 'q', 'e'].includes(key)) return;
      if (viewMode === '3d' && key === 'f') {
        event.preventDefault();
        setResetKey((value) => value + 1);
        return;
      }
      const match = TOOLS.find((entry) => entry.key.toLowerCase() === key);
      if (match && (!isClient || clientTools.includes(match.id))) chooseTool(match.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const products = useMemo(
    () => db.products.filter((product) => product.state === 'published'),
    [db.products],
  );
  const activeProduct = products.find((product) => product.id === activeProductId) ?? null;

  const selectedWall = selected?.kind === 'wall' ? floor.walls.find((w) => w.id === selected.id) ?? null : null;
  const selectedOpening = selected?.kind === 'opening' ? floor.openings.find((o) => o.id === selected.id) ?? null : null;
  const selectedRoom = selected?.kind === 'room' ? floor.rooms.find((r) => r.id === selected.id) ?? null : null;
  const selectedItem = selected?.kind === 'furniture' ? floor.furniture.find((f) => f.id === selected.id) ?? null : null;
  const selectedNote = selected?.kind === 'note' ? (floor.notes ?? []).find((n) => n.id === selected.id) ?? null : null;
  const selectedHuman = selected?.kind === 'human' ? (floor.humans ?? []).find((h) => h.id === selected.id) ?? null : null;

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
        humans: (current.humans ?? []).filter((human) => !ids.has(human.id)),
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
    } else if (selected.kind === 'human') {
      updateFloor((current) => ({
        ...current,
        humans: (current.humans ?? []).filter((human) => human.id !== selected.id),
      }));
      notify('Scale figure removed.', 'ok');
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
    if (isCurvedWall(wall)) {
      const slice = curvedSlice(wall, insetStart, length - insetEnd);
      const dropped = new Set(
        floor.openings
          .filter(
            (opening) =>
              opening.wallId === wall.id &&
              (opening.offset - opening.width / 2 < insetStart + 100 ||
                opening.offset + opening.width / 2 > length - insetEnd - 100),
          )
          .map((opening) => opening.id),
      );
      updateFloor((current) => ({
        ...current,
        walls: current.walls.map((entry) =>
          entry.id === wall.id ? { ...entry, ...slice, a: slice.a, b: slice.b, curve: slice.curve } : entry,
        ),
        openings: current.openings.flatMap((opening) => {
          if (opening.wallId !== wall.id) return [opening];
          if (dropped.has(opening.id)) return [];
          return [{ ...opening, offset: opening.offset - insetStart }];
        }),
      }));
      notify(
        dropped.size
          ? `Wall trimmed; ${dropped.size} opening${dropped.size === 1 ? '' : 's'} no longer fit and were removed.`
          : 'Wall trimmed.',
        'ok',
      );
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
      walls: current.walls.map((entry) => {
        if (entry.id !== wall.id) return entry;
        const { curve: _curve, ...rest } = entry;
        return { ...rest, a, b };
      }),
      openings: current.openings.filter((opening) => !dropped.some((entry) => entry.id === opening.id)),
    }));
    notify(
      dropped.length
        ? `Wall trimmed; ${dropped.length} opening${dropped.length === 1 ? '' : 's'} no longer fit and were removed.`
        : 'Wall trimmed.',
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
    notify(`Block “${block.name}” saved.`, 'ok');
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

  const placeProductAt = (point: Pt, productId: string) => {
    const product = products.find((entry) => entry.id === productId);
    if (!product) {
      notify('That catalogue piece could not be found.', 'error');
      return;
    }
    const item: FurnitureItem = {
      id: uid('piece'),
      productId: product.id,
      name: product.name,
      category: product.category,
      x: point.x,
      y: point.y,
      w: product.w,
      d: product.d,
      h: product.h,
      rotation: 0,
    };
    const check = validateFurniture(floor, item);
    if (!check.ok) {
      notify(check.reason, 'error');
      return;
    }
    updateFloor((current) => ({ ...current, furniture: [...current.furniture, item] }));
    setActiveProductId(product.id);
    setSelected({ kind: 'furniture', id: item.id });
    notify(`${product.name} placed.`, 'ok');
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
  const exportDoc = { ...doc, name: exportName.trim() || doc.name };
  const exportBaseName = (exportName.trim() || `${doc.name}-${floor.name}`).replace(/[\\/:*?"<>|]+/g, '-');
  if (!project && !sharedRoom) {
    return (
      <div className="bp-shell bp-shell--missing">
        <div className="empty">
          <p className="empty__title">That plan is not on the board.</p>
          <p className="empty__lede">Open the studio and choose a plan, or create a new one.</p>
          <Link className="btn btn--solid" to={backTo}>
            Back to {backLabel === 'Studio' ? 'the studio' : backLabel}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="bp-shell">
      <header className="bp-top">
        <div className="bp-top__left">
          <span className="bp-brand" aria-hidden="true">KOTHA</span>
          <Link to={backTo} className="bp-back mono" aria-label={`Back to ${backLabel}`}>
            {backLabel}
          </Link>
          <div>
            <input
              className="bp-title"
              value={doc.name}
              onChange={(event) => renameProject(event.target.value)}
              readOnly={viewOnly}
              aria-label="Plan name"
            />
            <p className="mono bp-sub">
              {projectFloorName} · {doc.floors.length} floor{doc.floors.length === 1 ? '' : 's'} ·{' '}
              {est.floorArea.toFixed(2)} m²{viewOnly ? ' · view only · shared link' : ''}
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
            <button
              type="button"
              className="bp-btn mono"
              onClick={() => {
                const next = !railCollapsed;
                setRailCollapsed(next);
                try { window.localStorage.setItem('kotha:rail-collapsed', next ? '1' : '0'); } catch { /* session only */ }
                window.dispatchEvent(new CustomEvent('kotha:ui-preference'));
              }}
              aria-pressed={railCollapsed}
              title="Show or hide the tools sidebar"
            >
              Tools panel
            </button>
            <button
              type="button"
              className="bp-btn mono"
              onClick={() => {
                const next = !sideCollapsed;
                setSideCollapsed(next);
                try { window.localStorage.setItem('kotha:side-collapsed', next ? '1' : '0'); } catch { /* session only */ }
                window.dispatchEvent(new CustomEvent('kotha:ui-preference'));
              }}
              aria-pressed={sideCollapsed}
              title="Show or hide the inspector sidebar"
            >
              Inspector
            </button>
            <button type="button" className="bp-btn mono" onClick={undo} disabled={viewOnly || !canUndo} title="Undo (Ctrl+Z)">

              Undo
            </button>
            <button type="button" className="bp-btn mono" onClick={redo} disabled={viewOnly || !canRedo} title="Redo (Ctrl+Y)">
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
                <button type="button" onClick={undo} disabled={viewOnly || !canUndo}>Undo</button>
                <button type="button" onClick={redo} disabled={viewOnly || !canRedo}>Redo</button>
                <button type="button" onClick={() => { setSummaryOpen(true); setMoreOpen(false); }}>Materials</button>
                <button type="button" onClick={() => { setFitSignal((v) => v + 1); setMoreOpen(false); }}>Fit the sheet</button>
                <button type="button" onClick={() => { printPlan(exportDoc, floor, scaleRatio, exportPaper); setMoreOpen(false); }}>Print / PDF</button>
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

          {collabEnabled ? (
            <div className="bp-presence" aria-label="People in this room">
              <span
                className="bp-presence__dot"
                style={{ background: collab.selfColor }}
                title={`${user?.name ?? 'You'} (you)`}
              />
              {collab.peers.map((peer) => (
                <span
                  key={peer.id}
                  className="bp-presence__dot"
                  style={{ background: peer.color }}
                  title={peer.name}
                >
                  {peer.name.slice(0, 1).toUpperCase()}
                </span>
              ))}
              <span className="mono bp-presence__label">
                {collab.status === 'live'
                  ? `${collab.peers.length + 1} in room`
                  : collab.status === 'connecting'
                    ? 'Connecting'
                    : 'Offline'}
              </span>
            </div>
          ) : null}

          {canCoop ? (
            <button type="button" className="bp-btn mono" onClick={() => setShareOpen(true)}>
              Share{collabEnabled && collab.status === 'live' ? ' · live' : ''}
            </button>
          ) : null}

          <div className="bp-menu">
            <button type="button" className="bp-btn bp-btn--export mono" onClick={() => setExportOpen((v) => !v)}>
              Export ↓
            </button>
            {exportOpen ? (
              <div className="bp-menu__panel bp-menu__panel--right bp-export-panel">
                <div className="bp-export-settings">
                  <label className="bp-field">
                    <span className="mono">File name</span>
                    <input value={exportName} placeholder={doc.name} onChange={(event) => setExportName(event.target.value)} />
                  </label>
                  <label className="bp-field">
                    <span className="mono">Scale 1:</span>
                    <input type="number" min={1} max={1000} step={5} value={scaleRatio} onChange={(event) => setScaleRatio(Math.max(1, Number(event.target.value) || 50))} />
                  </label>
                  <label className="bp-field">
                    <span className="mono">Paper</span>
                    <select value={exportPaper} onChange={(event) => setExportPaper(event.target.value)}>
                      <option value="A4">A4</option>
                      <option value="A3">A3</option>
                      <option value="A2">A2</option>
                      <option value="Letter">Letter</option>
                    </select>
                  </label>
                </div>
                <div className="bp-export-preview" aria-label="Export preview" dangerouslySetInnerHTML={{ __html: planSvg(exportDoc, floor, scaleRatio) }} />
                <div className="bp-export-summary mono">
                  <span>Format: print / PDF · SVG · CSV · JSON</span>
                  <span>Viewport: {floor.name} · {exportPaper} landscape</span>
                  <span>Output: {exportBaseName}</span>
                  {rows.slice(0, 4).map(([label, value]) => <span key={label}>{label}: {value}</span>)}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    printPlan(exportDoc, floor, scaleRatio, exportPaper);
                    setExportOpen(false);
                  }}
                >
                  Print / PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    download(`${exportBaseName}.svg`, planSvg(exportDoc, floor, scaleRatio), 'image/svg+xml');
                    setExportOpen(false);
                  }}
                >
                  SVG plan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    download(`${exportBaseName}-materials.csv`, materialCsv(exportDoc, floor), 'text/csv');
                    setExportOpen(false);
                  }}
                >
                  Material schedule CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    download(`${exportBaseName}.json`, JSON.stringify(exportDoc, null, 2), 'application/json');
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

      <div className={`bp-body ${railCollapsed ? 'is-rail-collapsed' : ''} ${sideCollapsed ? 'is-side-collapsed' : ''}`}>
        <aside className="bp-rail" data-lenis-prevent ref={railRef}>
          <button
            type="button"
            className={`bp-rail__tool-btn ${toolWheelOpen ? 'is-active' : ''}`}
            onClick={() => setToolWheelOpen((v) => !v)}
          >
            <svg className="bp-rail__tool-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg>
            <span>
              <strong>Tool sets</strong>
              <small className="mono">Drafting · modeling</small>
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

          <div className="bp-rail__block">
            <div className="bp-rail__head">
              <p className="mono bp-rail__title">Catalogue · {products.length} pieces</p>
            </div>
            <button
              type="button"
              className={`bp-furn-launch ${tool === 'furniture' ? 'is-active' : ''}`}
              onClick={() => {
                setTool('furniture');
                setPickerOpen(true);
              }}
            >
              <span className="bp-furn-launch__icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3">
                  <path d="M4 19V7h16v12M4 12h16M9 7v5M15 7v5" />
                </svg>
              </span>
              <span className="bp-furn-launch__text">
                <strong>{activeProduct ? activeProduct.name : 'Browse furniture'}</strong>
                <small className="mono">
                  {activeProduct
                    ? `${activeProduct.w} × ${activeProduct.d} mm · click the sheet`
                    : 'Search & filter pieces'}
                </small>
              </span>
              <span className="bp-furn-launch__arrow" aria-hidden="true">→</span>
            </button>
          </div>

        </aside>

        <main className="bp-stage">
          <div className="bp-toolstrip" role="toolbar" aria-label="Drawing tools">
            <div className="bp-toolstrip__scroll">
              {visibleTools.map((entry) => {
                const active = entry.id === 'dimension' ? layers.dimensions : tool === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`bp-toolstrip__btn ${active ? 'is-active' : ''}`}
                    onClick={() => chooseTool(entry.id)}
                    aria-pressed={active}
                    title={`${entry.label} · ${entry.key}`}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        d={entry.icon}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="bp-toolstrip__key mono">{entry.key}</span>
                    <span>{entry.label}</span>
                  </button>
                );
              })}
              <span className="bp-toolstrip__sep" aria-hidden="true" />
              <button
                type="button"
                className={`bp-toolstrip__btn bp-toolstrip__btn--more ${toolWheelOpen ? 'is-active' : ''}`}
                onClick={() => setToolWheelOpen(true)}
                title="Every tool set · modify, blocks, layers"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>All tools</span>
              </button>
            </div>
            <p className="mono bp-toolstrip__note">
              Dimensions {layers.dimensions ? 'on' : 'off'} · Grid {GRID} mm · Snap on
            </p>
          </div>

          <div className="bp-stage__bar">
            <span className="bp-mode mono">
              {isClient ? 'Client · ' : ''}
              {tool === 'block' ? 'Block' : TOOLS.find((entry) => entry.id === tool)?.label ?? 'Select'}
            </span>
            <span className="bp-stage__hint mono">
              {tool === 'select'
                ? 'Click an object, drag to move it, or drag empty space to select an area'
                : tool === 'wall'
                  ? 'Click points · click the first point to close the room'
                  : tool === 'room' || tool === 'stair'
                    ? 'Drag a rectangle on the sheet'
                    : tool === 'door' || tool === 'window'
                      ? `Click a wall to place the ${tool}`
                      : tool === 'furniture'
                        ? activeProduct
                          ? `${activeProduct.name} · click inside a room`
                          : 'Choose a piece in the catalogue'
                        : tool === 'note'
                          ? 'Click the sheet, then type the annotation'
                          : tool === 'sketch'
                            ? 'Drag to sketch a visual note · walls and the plan are unchanged'
                            : tool === 'eraser'
                              ? 'Drag across a sketch to erase it'
                            : tool === 'human'
                              ? 'Click to place a scale figure · set its height in the panel'
                            : tool === 'measure'
                            ? 'Drag across the sheet to read a distance'
                            : tool === 'block'
                              ? `Click the sheet to place “${pendingBlock?.name ?? 'saved block'}”`
                              : 'Toggle wall dimensions'}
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
                  <li><kbd>K</kbd> Sketch · drag a visual note</li>
                  <li><kbd>E</kbd> Eraser · drag over a sketch</li>
                  <li><kbd>U</kbd> Human · place a scale figure</li>
                  <li><kbd>G</kbd> Measure · drag a distance on the sheet</li>
                  <li><kbd>M</kbd> Dimensions on / off</li>
                  <li><kbd>Space</kbd> + drag to pan · wheel to zoom</li>
                  <li><kbd>Ctrl</kbd> <kbd>Z</kbd> Undo · <kbd>Del</kbd> Delete</li>
                  <li><kbd>Ctrl</kbd> <kbd>C</kbd> / <kbd>V</kbd> Copy · paste offset</li>
                  <li>Commands: <kbd>scale</kbd>, <kbd>array</kbd>, <kbd>split</kbd>, <kbd>overkill</kbd>, <kbd>area</kbd>, <kbd>count</kbd> and more — type <kbd>help</kbd></li>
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
              onDropProduct={placeProductAt}
              fitSignal={fitSignal}
              cursors={collab.peers
                .filter((peer) => peer.cursor)
                .map((peer) => ({
                  id: peer.id,
                  name: peer.name,
                  color: peer.color,
                  x: peer.cursor!.x,
                  y: peer.cursor!.y,
                  floorId: peer.cursor!.floorId,
                  tool: peer.cursor!.tool,
                }))}
              onCursorMove={(point) =>
                collab.sendCursor(point.x, point.y, floor.id, laserPointer ? 'laser' : tool)
              }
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
                  <div className="bp-scene__toolbar">
                    <label className="bp-scene__rendermode mono">
                      <span>View style</span>
                      <select
                        value={renderMode}
                        onChange={(event) => setRenderMode(event.target.value as 'wireframe' | 'shaded' | 'technical')}
                      >
                        <option value="wireframe">Wireframe</option>
                        <option value="shaded">Shaded</option>
                        <option value="technical">Technical</option>
                      </select>
                    </label>
                    <div className="bp-scene__orbit" role="group" aria-label="3D camera">
                      <button
                        type="button"
                        className="bp-scene__orbit-btn mono"
                        onClick={() => orbit(-30)}
                        title="Turn 30° left"
                      >
                        Left
                      </button>
                      <button
                        type="button"
                        className="bp-scene__orbit-btn mono"
                        onClick={() => orbit(30)}
                        title="Turn 30° right"
                      >
                        Right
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
                  </div>
                  <Scene3D
                    floor={floor}
                    floors={doc.floors}
                    stacked={stackFloors}
                    wallHeight={doc.wallHeight}
                    ghostOpacity={doc.ghostOpacity ?? 0.16}
                    selectedId={selected?.id ?? null}
                    onSelect={(kind, id) => setSelected({ kind, id })}
                    onMoveFurniture={moveFurniture3D}
                    onMoveOpening={moveOpening3D}
                    autoRotate={autoRotate}
                    orbitCommand={orbitCommand}
                    resetKey={resetKey}
                    renderMode={renderMode}
                  />
                  <p className="bp-scene__hint mono">
                    Look: left-drag · Pan: right-drag · Zoom: wheel · Frame: F · Walk: W/S · Turn: A/D · Lift: Q/E · Shift: faster
                  </p>
                </div>
              )}
            </div>
          )}

          {pickerOpen && tool === 'furniture' && viewMode === '2d' ? (
            <FurniturePicker
              products={products}
              activeId={activeProductId}
              onPick={(product) => {
                setActiveProductId(product.id);
                notify(`${product.name} selected — click inside a room to place it.`, 'info');
              }}
              onClose={() => {
                setPickerOpen(false);
                setTool('select');
              }}
            />
          ) : null}

          <div className="bp-dock">
            <p className="mono bp-dock__hint">
              {tool === 'select'
                ? 'Select an object, or open Tool sets for every drawing tool.'
                : `${TOOLS.find((entry) => entry.id === tool)?.label ?? 'Tool'} is active · click the sheet`}
            </p>
            <button
              type="button"
              className="bp-dock__btn bp-dock__btn--primary mono"
              onClick={() => setToolWheelOpen(true)}
            >
              Tool sets
            </button>
            <button
              type="button"
              className={`bp-dock__btn mono ${tool === 'furniture' ? 'is-active' : ''}`}
              onClick={() => {
                setTool('furniture');
                setToolWheelOpen(false);
              }}
            >
              Furniture
            </button>
            <button
              type="button"
              className={`bp-dock__btn mono ${commandOpen ? 'is-active' : ''}`}
              onClick={() => setCommandOpen((value) => !value)}
              title="Optional typed commands for people who prefer the keyboard"
            >
              {commandOpen ? 'Hide command' : '⌘ Command'}
            </button>
          </div>
          {commandOpen ? <CommandLine onRun={runCommand} /> : null}
        </main>

        <aside className="bp-side" data-lenis-prevent>
          <section className="bp-inspector">
            <div className="bp-inspector__head">
              <p className="mono">{selected ? 'Inspector' : 'Project'}</p>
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
                onCommand={(usage) => {
                  const parsed = parseCommand(usage);
                  if (parsed) runCommand(parsed);
                }}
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
              }} onAll={applyWallThickness} onTrim={(start, end) => trimWall(selectedWall, start, end)} onLength={(value) => {
                const wall = selectedWall;
                const currentLength = wallLength(wall);
                if (currentLength < 1) return;
                const length = Math.max(100, Math.min(30000, value));
                const scaleFactor = length / currentLength;
                updateFloor((current) => ({
                  ...current,
                  walls: current.walls.map((entry) =>
                    entry.id === wall.id
                      ? {
                          ...entry,
                          b: {
                            x: entry.a.x + (entry.b.x - entry.a.x) * scaleFactor,
                            y: entry.a.y + (entry.b.y - entry.a.y) * scaleFactor,
                          },
                          ...(entry.curve
                            ? {
                                curve: {
                                  x: entry.a.x + (entry.curve.x - entry.a.x) * scaleFactor,
                                  y: entry.a.y + (entry.curve.y - entry.a.y) * scaleFactor,
                                },
                              }
                            : {}),
                        }
                      : entry,
                  ),
                }));
              }} onCurve={(curved) => {
                const wall = selectedWall;
                if (curved && isCurvedWall(wall)) return;
                const length = wallLength(wall) || 1;
                const mid = { x: (wall.a.x + wall.b.x) / 2, y: (wall.a.y + wall.b.y) / 2 };
                const curve = curved
                  ? {
                      x: mid.x - ((wall.b.y - wall.a.y) / length) * length * 0.15,
                      y: mid.y + ((wall.b.x - wall.a.x) / length) * length * 0.15,
                    }
                  : undefined;
                updateFloor((current) => ({
                  ...current,
                  walls: current.walls.map((entry) => (entry.id === wall.id ? { ...entry, curve } : entry)),
                }));
              }} onDelete={deleteSelected} />
            ) : selectedOpening ? (
              <OpeningInspector
                opening={selectedOpening}
                openingTypes={openingTypes}
                onPatch={(patch) => patchOpening(selectedOpening, patch)}
                onSaveType={(name) => {
                  const next = saveOpeningType({
                    name,
                    kind: selectedOpening.kind,
                    width: selectedOpening.width,
                    height: selectedOpening.height,
                    sill: selectedOpening.sill,
                    style: selectedOpening.style ?? (selectedOpening.kind === 'door' ? 'single' : 'casement'),
                    panels: selectedOpening.panels ?? (selectedOpening.kind === 'window' ? 2 : 1),
                  });
                  setOpeningTypes(next);
                  notify(`Saved “${name}” for reuse.`, 'ok');
                }}
                onRemoveType={(id) => {
                  setOpeningTypes(removeOpeningType(id));
                  notify('Saved opening removed.', 'ok');
                }}
                onDelete={deleteSelected}
              />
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
            ) : selectedHuman ? (
              <HumanInspector
                human={selectedHuman}
                onPatch={(patch) =>
                  updateFloor((current) => ({
                    ...current,
                    humans: (current.humans ?? []).map((human) =>
                      human.id === selectedHuman.id ? { ...human, ...patch } : human,
                    ),
                  }))
                }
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
                </div>

                <div className="bp-form__block">
                  <p className="mono bp-form__label">Roof</p>
                  <label className="bp-field">
                    <span className="mono">Shape</span>
                    <select
                      value={floor.roof?.type ?? 'none'}
                      onChange={(event) => {
                        const value = event.target.value;
                        updateFloor((current) => ({
                          ...current,
                          roof:
                            value === 'none'
                              ? undefined
                              : {
                                  ...current.roof,
                                  type: value as RoofType,
                                  pitch: current.roof?.pitch ?? 28,
                                  overhang: current.roof?.overhang ?? 450,
                                  ridge: current.roof?.ridge ?? 0.5,
                                  lift: current.roof?.lift ?? 0,
                                },
                        }));
                      }}
                    >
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
                      onClick={() =>
                        updateFloor((current) => ({
                          ...current,
                          roof: current.roof
                            ? {
                                ...current.roof,
                                includeBalcony: !(current.roof.includeBalcony ?? false),
                              }
                            : current.roof,
                        }))
                      }
                    >
                      Roof counts balcony · {(floor.roof.includeBalcony ?? false) ? 'on' : 'off'}
                    </button>
                  ) : null}
                  {floor.roof && floor.roof.type !== 'flat' ? (
                    <label className="bp-field">
                      <span className="mono">Pitch · {floor.roof.pitch}°</span>
                      <input
                        type="range"
                        min={5}
                        max={55}
                        step={1}
                        value={floor.roof.pitch}
                        onChange={(event) =>
                          updateFloor((current) => ({
                            ...current,
                            roof: current.roof ? { ...current.roof, pitch: Number(event.target.value) } : current.roof,
                          }))
                        }
                      />
                    </label>
                  ) : null}
                  {floor.roof ? (
                    <label className="bp-field">
                      <span className="mono">Overhang · {floor.roof.overhang} mm</span>
                      <input
                        type="range"
                        min={0}
                        max={1200}
                        step={50}
                        value={floor.roof.overhang}
                        onChange={(event) =>
                          updateFloor((current) => ({
                            ...current,
                            roof: current.roof ? { ...current.roof, overhang: Number(event.target.value) } : current.roof,
                          }))
                        }
                      />
                    </label>
                  ) : null}
                  {floor.roof?.type === 'custom' ? (
                    <>
                      <label className="bp-field">
                        <span className="mono">Ridge · {Math.round((floor.roof.ridge ?? 0.5) * 100)}%</span>
                        <input
                          type="range"
                          min={10}
                          max={90}
                          step={1}
                          value={Math.round((floor.roof.ridge ?? 0.5) * 100)}
                          onChange={(event) =>
                            updateFloor((current) => ({
                              ...current,
                              roof: current.roof
                                ? { ...current.roof, ridge: Number(event.target.value) / 100 }
                                : current.roof,
                            }))
                          }
                        />
                      </label>
                      <label className="bp-field">
                        <span className="mono">Eave lift · {floor.roof.lift ?? 0} mm</span>
                        <input
                          type="range"
                          min={0}
                          max={1200}
                          step={50}
                          value={floor.roof.lift ?? 0}
                          onChange={(event) =>
                            updateFloor((current) => ({
                              ...current,
                              roof: current.roof
                                ? { ...current.roof, lift: Number(event.target.value) }
                                : current.roof,
                            }))
                          }
                        />
                      </label>
                    </>
                  ) : null}
                </div>

                <div className="bp-form__block">
                  <p className="mono bp-form__label">Floors below · 3D</p>
                  <label className="bp-field">
                    <span className="mono">Opacity · {Math.round((doc.ghostOpacity ?? 0.16) * 100)}%</span>
                    <input
                      type="range"
                      min={3}
                      max={60}
                      step={1}
                      value={Math.round((doc.ghostOpacity ?? 0.16) * 100)}
                      onChange={(event) => setGhostOpacity(Number(event.target.value) / 100)}
                    />
                  </label>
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
              </div>
            )}
          </section>
        </aside>
      </div>

      {toolWheelOpen ? (
        <ToolSets
          tool={tool}
          viewMode={viewMode}
          layers={layers}
          autoRotate={autoRotate}
          clientMode={isClient}
          onTool={(next) => {
            chooseTool(next);
            setToolWheelOpen(false);
          }}
          onCommand={(usage) => {
            const parsed = parseCommand(usage);
            if (parsed) runCommand(parsed);
          }}
          onToggleLayer={(key) => setLayers((current) => ({ ...current, [key]: !current[key] }))}
          onView={setViewMode}
          onOrbit={orbit}
          onAuto={() => setAutoRotate((value) => !value)}
          onReset={() => {
            setAutoRotate(false);
            setResetKey((value) => value + 1);
          }}
          onClose={() => setToolWheelOpen(false)}
        />
      ) : null}

      {shareOpen && canCoop ? (
        <div className="bp-modal" role="dialog" aria-modal="true" aria-labelledby="bp-share-title">
          <button
            type="button"
            className="bp-modal__scrim"
            aria-label="Close sharing"
            onClick={() => setShareOpen(false)}
          />
          <div className="bp-modal__panel bp-share">
            <header className="bp-modal__head">
              <div>
                <p className="mono bp-modal__eyebrow">Live co-op · one shared sheet</p>
                <h2 id="bp-share-title">Draw together</h2>
                <p className="mono bp-modal__floor">
                  {collabEnabled ? `Room ${room.slice(0, 10)}…` : 'Private by default'}
                </p>
              </div>
              <button type="button" className="bp-modal__close mono" onClick={() => setShareOpen(false)}>
                Close
              </button>
            </header>
            <div className="bp-modal__body" data-lenis-prevent>
              <label className="bp-share__switch">
                <input
                  type="checkbox"
                  checked={collabEnabled}
                  onChange={(event) => setCollabEnabled(event.target.checked)}
                />
                <span>
                  <strong>Open a live room</strong>
                  <small className="mono">
                    Only people you invite by email can join. Presence and cursors are live; edits
                    save to everyone.
                  </small>
                </span>
              </label>

              {collabEnabled ? (
                <>
                  <p className={`bp-share__status mono is-${collab.status}`}>
                    {collab.status === 'live'
                      ? `Live · ${collab.peers.length + 1} in the room`
                      : collab.status === 'connecting'
                        ? 'Connecting to the co-op relay…'
                        : collab.status === 'error'
                          ? collab.error ?? 'The relay is offline.'
                          : 'Room closed'}
                  </p>

                  {isPlanOwner || user?.role === 'admin' ? (
                    <div className="bp-share__invite">
                      <label className="bp-field">
                        <span className="mono">Invite by email</span>
                        <input
                          type="email"
                          value={inviteEmail}
                          placeholder="name@gmail.com"
                          onChange={(event) => {
                            setInviteEmail(event.target.value);
                            setInviteNote(null);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="bp-btn bp-btn--solid"
                        disabled={inviteBusy}
                        onClick={async () => {
                          const email = inviteEmail.trim().toLowerCase();
                          if (!/^\S+@\S+\.\S+$/.test(email) || !projectId) {
                            setInviteNote('Type the email address of a Kotha Studio account.');
                            return;
                          }
                          setInviteBusy(true);
                          const result = await inviteToPlan(projectId, email);
                          setInviteBusy(false);
                          if (!result.ok) {
                            setInviteNote(result.error);
                            return;
                          }
                          setInvitees((list) =>
                            list.some((entry) => entry.id === result.person.id) ? list : [...list, result.person],
                          );
                          setInviteEmail('');
                          setCollabEnabled(true);
                          setInviteNote(
                            result.emailed
                              ? `Invitation emailed to ${result.person.name}.`
                              : `${result.person.name} now has access, but the email could not be sent.`,
                          );
                        }}
                      >
                        {inviteBusy ? 'Sending' : 'Send invite'}
                      </button>
                    </div>
                  ) : null}
                  {inviteNote ? <p className="bp-note mono">{inviteNote}</p> : null}

                  <label className="bp-share__switch">
                    <input
                      type="checkbox"
                      checked={laserPointer}
                      onChange={(event) => setLaserPointer(event.target.checked)}
                    />
                    <span className="mono">
                      Laser pointer
                      <small>Point at details for everyone in the room. You can switch it off any time.</small>
                    </span>
                  </label>

                  {invitees.length ? (
                    <ul className="bp-share__people">
                      {invitees.map((person) => (
                        <li key={person.id}>
                          <span>{person.name}</span>
                          <span className="mono">{person.email}</span>
                          {person.expiresAt ? (
                            <span className="mono">Expires {new Date(person.expiresAt).toLocaleDateString()}</span>
                          ) : null}
                          <button
                            type="button"
                            className="bp-btn"
                            onClick={() => {
                              if (!projectId) return;
                              void removePlanInvitee(projectId, person.id).then((done) => {
                                if (done) setInvitees((list) => list.filter((entry) => entry.id !== person.id));
                              });
                            }}
                          >
                            Remove from this plan
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <ul className="bp-share__people">
                    <li>
                      <span className="bp-presence__dot" style={{ background: collab.selfColor }} />
                      <span>{user?.name ?? 'You'} (you)</span>
                      <span className="mono">{isClient ? 'client' : user?.role ?? 'guest'}</span>
                    </li>
                    {collab.peers.map((peer) => (
                      <li key={peer.id}>
                        <span className="bp-presence__dot" style={{ background: peer.color }}>
                          {peer.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span>{peer.name}</span>
                        <span className="mono">in the room</span>
                      </li>
                    ))}
                  </ul>
                  {isClient ? (
                    <p className="bp-note mono">
                      Client toolset: select, sketch, eraser, notes, scale figures, furniture and
                      measure. Sketches are visual notes and never become walls.
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="bp-note mono">
                  Turn the room on when you want to review it with a client or another designer.
                </p>
              )}
            </div>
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
  onCurve,
  onDelete,
  onLength,
}: {
  wall: Wall;
  onThickness: (value: number) => void;
  onAll: (value: number) => void;
  onTrim: (insetStart: number, insetEnd: number) => void;
  onCurve: (curved: boolean) => void;
  onDelete: () => void;
  onLength: (value: number) => void;
}) {
  const [thickness, setThickness] = useState(wall.thickness);
  const [length, setLength] = useState(Math.round(wallLength(wall)));
  const [insetStart, setInsetStart] = useState(0);
  const [insetEnd, setInsetEnd] = useState(0);
  useEffect(() => {
    setThickness(wall.thickness);
    setLength(Math.round(wallLength(wall)));
    setInsetStart(0);
    setInsetEnd(0);
  }, [wall.id, wall.thickness, wall.a.x, wall.a.y, wall.b.x, wall.b.y, wall.curve?.x, wall.curve?.y]);
  return (
    <div className="bp-form">
      <p className="bp-form__value">{mm(wallLength(wall))}</p>
      <p className="mono bp-form__sub">Wall length · centre to centre</p>
      <label className="bp-field">
        <span className="mono">Length · mm</span>
        <input
          type="number"
          step={50}
          min={100}
          max={30000}
          value={length}
          onChange={(event) => setLength(Number(event.target.value))}
          onBlur={() => onLength(length)}
          onKeyDown={(event) => { if (event.key === 'Enter') onLength(length); }}
        />
      </label>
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
        <p className="mono bp-form__label">Bend type</p>
        <div className="bp-form__row">
          <button type="button" className="bp-btn" aria-pressed={!isCurvedWall(wall)} onClick={() => onCurve(false)}>
            Straight
          </button>
          <button type="button" className="bp-btn" aria-pressed={isCurvedWall(wall)} onClick={() => onCurve(true)}>
            Curved
          </button>
        </div>
        <p className="mono bp-form__sub">Drag the Bend handle on a curved wall.</p>
      </div>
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
  openingTypes,
  onPatch,
  onSaveType,
  onRemoveType,
  onDelete,
}: {
  opening: Opening;
  openingTypes: CustomOpeningType[];
  onPatch: (patch: Partial<Opening>) => void;
  onSaveType: (name: string) => void;
  onRemoveType: (id: string) => void;
  onDelete: () => void;
}) {
  const styles = opening.kind === 'door' ? DOOR_STYLES : WINDOW_STYLES;
  const style = opening.style ?? styles[0].value;
  const panels = opening.panels ?? (opening.kind === 'window' ? 2 : 1);
  const stackable = opening.kind === 'window' || ['sliding', 'folding', 'double'].includes(style);
  const saved = openingTypes.filter((entry) => entry.kind === opening.kind);
  const [name, setName] = useState('');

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

      <label className="bp-field">
        <span className="mono">Pattern</span>
        <select
          value={style}
          onChange={(event) => onPatch({ style: event.target.value as OpeningStyle })}
        >
          {styles.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>

      {stackable ? (
        <label className="bp-field">
          <span className="mono">Panels · {panels}</span>
          <input
            type="number"
            min={1}
            max={6}
            step={1}
            value={panels}
            onChange={(event) => onPatch({ panels: Math.max(1, Math.min(6, Number(event.target.value))) })}
          />
        </label>
      ) : null}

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

      {saved.length ? (
        <div className="bp-form__block">
          <p className="mono bp-form__label">Saved openings</p>
          {saved.map((entry) => (
            <div key={entry.id} className="bp-saved-row">
              <button
                type="button"
                className="bp-btn bp-saved-row__apply"
                onClick={() =>
                  onPatch({
                    width: entry.width,
                    height: entry.height,
                    sill: entry.sill,
                    style: entry.style,
                    panels: entry.panels,
                  })
                }
                title={`${entry.width} × ${entry.height} mm · ${entry.style}`}
              >
                {entry.name}
              </button>
              <button
                type="button"
                className="bp-mini"
                onClick={() => onRemoveType(entry.id)}
                aria-label={`Remove ${entry.name}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="bp-form__row">
        <input
          className="bp-field__input"
          value={name}
          placeholder="Name this opening"
          onChange={(event) => setName(event.target.value)}
          aria-label="Saved opening name"
        />
        <button
          type="button"
          className="bp-btn"
          disabled={!name.trim()}
          onClick={() => {
            onSaveType(name.trim());
            setName('');
          }}
        >
          Save
        </button>
      </div>

      <button type="button" className="bp-btn bp-btn--wide bp-btn--danger" onClick={onDelete}>
        Remove {opening.kind}
      </button>
    </div>
  );
}

function LengthInput({
  label,
  valueMm,
  onChangeMm,
  unit,
  minMm = 0,
}: {
  label: string;
  valueMm: number;
  onChangeMm: (valueMm: number) => void;
  unit: 'mm' | 'cm' | 'm';
  minMm?: number;
}) {
  const factor = unit === 'm' ? 1000 : unit === 'cm' ? 10 : 1;
  const displayed = Math.round((valueMm / factor) * 1000) / 1000;
  const step = unit === 'm' ? 0.05 : unit === 'cm' ? 0.5 : 50;
  return (
    <label className="bp-field">
      <span className="mono">{label} · {unit}</span>
      <input
        type="number"
        step={step}
        min={minMm / factor}
        value={displayed}
        onChange={(event) => onChangeMm((Number(event.target.value) || 0) * factor)}
      />
    </label>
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
  const [unit, setUnit] = useState<'mm' | 'cm' | 'm'>('mm');
  return (
    <div className="bp-form">
      <label className="bp-field">
        <span className="mono">Unit</span>
        <select value={unit} onChange={(event) => setUnit(event.target.value as 'mm' | 'cm' | 'm')}>
          <option value="mm">Millimetres</option>
          <option value="cm">Centimetres</option>
          <option value="m">Metres</option>
        </select>
      </label>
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
        <LengthInput label="X" valueMm={item.x} unit={unit} onChangeMm={(x) => onPatch({ x })} />
        <LengthInput label="Y" valueMm={item.y} unit={unit} onChangeMm={(y) => onPatch({ y })} />
        <LengthInput label="Z" valueMm={item.z ?? 0} unit={unit} minMm={0} onChangeMm={(z) => onPatch({ z: Math.max(0, z) })} />
      </div>
      <div className="bp-form__row">
        <LengthInput label="W" valueMm={item.w} unit={unit} minMm={100} onChangeMm={(w) => onPatch({ w: Math.max(100, w) })} />
        <LengthInput label="D" valueMm={item.d} unit={unit} minMm={100} onChangeMm={(d) => onPatch({ d: Math.max(100, d) })} />
        <LengthInput label="H" valueMm={item.h} unit={unit} minMm={100} onChangeMm={(h) => onPatch({ h: Math.max(100, h) })} />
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
      <label className="bp-field">
        <span className="mono">Space type</span>
        <select value={room.kind} onChange={(event) => onPatch({ kind: event.target.value as RoomKind })}>
          <option value="room">Indoor room</option>
          <option value="balcony">Balcony · outdoor</option>
          <option value="stair">Stair void</option>
        </select>
      </label>
      <p className="bp-form__value">{m2(Math.abs(polygonArea(room.points)) / 1_000_000)}</p>
      <p className="mono bp-form__sub">
        {room.kind === 'stair'
          ? 'Stair void · not counted as floor area'
          : room.kind === 'balcony'
            ? 'Balcony · counted outdoors, never as indoor floor area'
            : 'Floor area'} · perimeter {(polygonPerimeter(room.points) / 1000).toFixed(2)} m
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
  onCommand,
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
  onCommand: (usage: string) => void;
  onSaveBlock: () => void;
  onInsertBlock: () => void;
  onDeleteBlock: (id: string) => void;
}) {
  return (
    <div className="bp-form bp-modify">
      <p className="mono bp-form__label">Modify selection</p>
      <div className="bp-modify__grid">
        <button type="button" className="bp-btn" onClick={() => onMove(-500, 0)} title="Move 500 mm left">Left</button>
        <button type="button" className="bp-btn" onClick={() => onMove(0, -500)} title="Move 500 mm up">Up</button>
        <button type="button" className="bp-btn" onClick={() => onMove(0, 500)} title="Move 500 mm down">Down</button>
        <button type="button" className="bp-btn" onClick={() => onMove(500, 0)} title="Move 500 mm right">Right</button>
        <button type="button" className="bp-btn" onClick={() => onRotate(-90)}>Rotate -90°</button>
        <button type="button" className="bp-btn" onClick={() => onRotate(90)}>Rotate 90°</button>
        <button type="button" className="bp-btn" onClick={() => onMirror('v')} title="Mirror across a vertical axis">Mirror V</button>
        <button type="button" className="bp-btn" onClick={() => onMirror('h')} title="Mirror across a horizontal axis">Mirror H</button>
        <button type="button" className="bp-btn" onClick={onCopy}>Copy</button>
        <button type="button" className="bp-btn" onClick={() => onCommand('scale 1.25')} title="Scale the selection up by 25%">Scale</button>
        <button type="button" className="bp-btn" onClick={() => onCommand('array 2 2 600 600')} title="Place a 2 × 2 array of copies">Array</button>
        {hasRoom ? <button type="button" className="bp-btn" onClick={onHatch}>Hatch</button> : null}
      </div>
      {hasWall ? (
        <div className="bp-modify__grid">
          <button type="button" className="bp-btn" onClick={onOffset} title="Duplicate the selected walls 300 mm to the side">Offset</button>
          <button type="button" className="bp-btn" onClick={() => onTrim('trim', 'b')}>Trim end</button>
          <button type="button" className="bp-btn" onClick={() => onTrim('extend', 'b')}>Extend end</button>
          <button type="button" className="bp-btn" onClick={() => onTrim('trim', 'a')}>Trim start</button>
          <button type="button" className="bp-btn" onClick={() => onCommand('split 0.5')} title="Split the wall at its midpoint">Split</button>
        </div>
      ) : null}
      <div className="bp-modify__grid">
        {hasRoom ? <button type="button" className="bp-btn" onClick={() => onCommand('area')}>Area</button> : null}
        <button type="button" className="bp-btn" onClick={() => onCommand('count')}>Count</button>
        <button type="button" className="bp-btn" onClick={() => onCommand('measure')}>Measure</button>
        <button type="button" className="bp-btn" onClick={() => onCommand('overkill')}>Clean up</button>
      </div>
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

function HumanInspector({
  human,
  onPatch,
  onDelete,
}: {
  human: Human;
  onPatch: (patch: Partial<Human>) => void;
  onDelete: () => void;
}) {
  return (
    <div className="bp-form">
      <p className="mono bp-form__label">Scale figure</p>
      <label className="bp-field">
        <span className="mono">Height · {Math.round(human.height)} mm</span>
        <input
          type="range"
          min={800}
          max={2400}
          step={10}
          value={human.height}
          onChange={(event) => onPatch({ height: Number(event.target.value) })}
        />
      </label>
      <label className="bp-field">
        <span className="mono">Height · mm</span>
        <input
          type="number"
          min={800}
          max={2400}
          step={10}
          value={human.height}
          onChange={(event) =>
            onPatch({ height: Math.max(800, Math.min(2400, Number(event.target.value) || 1750)) })
          }
        />
      </label>
      <label className="bp-field">
        <span className="mono">Rotation · deg</span>
        <input
          type="number"
          step={15}
          value={human.rotation}
          onChange={(event) => onPatch({ rotation: Number(event.target.value) || 0 })}
        />
      </label>
      <p className="mono bp-form__sub">
        X {Math.round(human.x)} · Y {Math.round(human.y)} mm — drag it on the sheet to reposition.
      </p>
      <button type="button" className="bp-btn bp-btn--wide bp-btn--danger" onClick={onDelete}>
        Remove figure
      </button>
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
