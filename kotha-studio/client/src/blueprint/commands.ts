export type CommandDef = {
  name: string;
  aliases: string[];
  usage: string;
  description: string;
};

/**
 * A CAD-style command catalogue. Aliases mirror the familiar AutoCAD keys so
 * the editor feels like a drafting tool, not a web form.
 */
export const COMMANDS: CommandDef[] = [
  { name: 'select', aliases: ['s', 'sel'], usage: 'select', description: 'Select and drag objects' },
  { name: 'wall', aliases: ['w', 'l', 'line'], usage: 'wall', description: 'Draw a wall run' },
  { name: 'room', aliases: ['r', 'rect', 'rec'], usage: 'room', description: 'Drag a room rectangle' },
  { name: 'stair', aliases: ['st'], usage: 'stair', description: 'Drag a stair void' },
  { name: 'door', aliases: ['d'], usage: 'door', description: 'Place a door on a wall' },
  { name: 'window', aliases: ['n', 'win'], usage: 'window', description: 'Place a window on a wall' },
  { name: 'furniture', aliases: ['f'], usage: 'furniture', description: 'Place catalogue furniture' },
  { name: 'note', aliases: ['t', 'txt', 'text'], usage: 'note', description: 'Place an annotation' },
  { name: 'move', aliases: ['mv'], usage: 'move <dx> <dy>', description: 'Move the selection in mm' },
  { name: 'copy', aliases: ['cp', 'co', 'duplicate'], usage: 'copy [dx] [dy]', description: 'Duplicate the selection' },
  { name: 'rotate', aliases: ['ro'], usage: 'rotate <degrees>', description: 'Rotate the selection' },
  { name: 'mirror', aliases: ['mi'], usage: 'mirror <h|v>', description: 'Mirror across the selection centre' },
  { name: 'offset', aliases: ['o', 'of'], usage: 'offset <mm>', description: 'Copy walls as a parallel run' },
  { name: 'trim', aliases: ['tr'], usage: 'trim [a|b]', description: 'Trim a wall to the nearest crossing' },
  { name: 'extend', aliases: ['ex'], usage: 'extend [a|b]', description: 'Extend a wall to the nearest crossing' },
  { name: 'unjoin', aliases: ['uj', 'detach'], usage: 'unjoin', description: 'Detach the selected walls from their corners' },
  { name: 'rejoin', aliases: ['rj', 'attach'], usage: 'rejoin', description: 'Join detached wall ends back to their corners' },
  { name: 'hatch', aliases: ['h'], usage: 'hatch', description: 'Toggle drafting hatch on rooms' },
  { name: 'block', aliases: ['b'], usage: 'block save|insert|list|delete [name]', description: 'Save or place a block' },
  { name: 'delete', aliases: ['del', 'e', 'erase'], usage: 'delete', description: 'Delete the selection' },
  { name: 'fit', aliases: ['z', 'zoom'], usage: 'fit', description: 'Fit the plan to the window' },
  { name: 'undo', aliases: ['u'], usage: 'undo', description: 'Undo the last change' },
  { name: 'redo', aliases: ['y'], usage: 'redo', description: 'Redo the last change' },
  { name: 'layers', aliases: ['la'], usage: 'layers', description: 'Open the layer menu' },
  { name: 'materials', aliases: ['mat', 'summary'], usage: 'materials', description: 'Open the material estimate' },
  { name: 'view', aliases: ['3d', 'plan'], usage: 'view 2d|3d', description: 'Switch plan / 3D room' },
  { name: 'scale', aliases: ['sc'], usage: 'scale <factor>', description: 'Scale the selection about its centre' },
  { name: 'array', aliases: ['ar'], usage: 'array <rows> <cols> <dx> <dy>', description: 'Rectangular copy array' },
  { name: 'split', aliases: ['br', 'break'], usage: 'split [0.5]', description: 'Split a wall at a fraction' },
  { name: 'join', aliases: ['j'], usage: 'join', description: 'Join collinear walls' },
  { name: 'overkill', aliases: ['ovk'], usage: 'overkill', description: 'Remove duplicates and orphan data' },
  { name: 'area', aliases: ['aa'], usage: 'area', description: 'Report the selected room area' },
  { name: 'count', aliases: ['cnt'], usage: 'count', description: 'Count objects on this floor' },
  { name: 'measure', aliases: ['di', 'dist'], usage: 'measure', description: 'Measure between two clicks' },
  { name: 'help', aliases: ['?'], usage: 'help', description: 'List the commands' },
];

export type ParsedCommand = { name: string; args: string[]; raw: string };

export function parseCommand(input: string): ParsedCommand | null {
  const raw = input.trim();
  if (!raw) return null;
  const [head, ...args] = raw.split(/\s+/);
  const key = head.toLowerCase();
  const def = COMMANDS.find((entry) => entry.name === key || entry.aliases.includes(key));
  return { name: def?.name ?? key, args, raw };
}

export function commandHint(input: string): CommandDef[] {
  const raw = input.trim().toLowerCase();
  if (!raw) return COMMANDS.slice(0, 6);
  return COMMANDS.filter(
    (entry) =>
      entry.name.startsWith(raw) ||
      entry.aliases.some((alias) => alias.startsWith(raw)) ||
      entry.description.toLowerCase().includes(raw),
  ).slice(0, 6);
}
