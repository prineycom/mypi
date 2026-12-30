import { resolveListAction, stepList } from './ask-list.js';
import type { ListAction, ListState } from './ask-list.js';

export interface AskParams { question: string; options: string[]; multiSelect?: boolean }

export type EditDraft = (draft: string, signal: AbortSignal) => Promise<string | undefined>;

export class DraftCleanupError extends Error {
  constructor() { super('mypi_ask could not remove the temporary draft'); }
}

export interface AskTui { terminal: { rows: number; columns: number }; stop(): void; start(): void; requestRender(force?: boolean): void }

export interface AskTheme { fg(color: string, text: string): string; bold(text: string): string }

export interface AskEvents { emit(channel: string, data: unknown): void }

export interface AskKeybindings { matches(data: string, id: string): boolean; getKeys(id: string): readonly string[] }

export interface AskComponent { render(width: number): string[]; handleInput?(data: string): void; invalidate(): void; capturesViewportInput?: boolean; focused?: boolean }

interface AskEditor {
  focused: boolean;
  getLines(): string[];
  getExpandedText?(): string;
  setText?(text: string): void;
  render(width: number): string[];
  invalidate(): void;
  handleInput(data: string): void;
  onSubmit?: (value: string) => void;
}

interface AskEditorHost {
  Editor: new (tui: AskTui, theme: {
    borderColor(text: string): string;
    selectList: Record<'selectedPrefix' | 'selectedText' | 'description' | 'scrollInfo' | 'noMatch', (text: string) => string>;
  }) => AskEditor;
  matchesKey(data: string, key: string): boolean;
  isViewportTUI?(tui: AskTui): boolean;
  visibleWidth(text: string): number;
  CURSOR_MARKER: string;
}

async function loadEditorHost(): Promise<AskEditorHost> {
  const specifier: string = '@earendil-works/pi-tui';
  const { Editor, matchesKey, isViewportTUI, visibleWidth, CURSOR_MARKER } = await import(specifier) as Partial<AskEditorHost>;
  if (typeof Editor !== 'function' || typeof matchesKey !== 'function' || typeof visibleWidth !== 'function'
    || typeof CURSOR_MARKER !== 'string' || !CURSOR_MARKER) {
    throw new Error('Pi does not provide the mypi_ask editor');
  }
  return { Editor, matchesKey, visibleWidth, CURSOR_MARKER, ...(typeof isViewportTUI === 'function' ? { isViewportTUI } : {}) };
}

export interface AskContext {
  hasUI: boolean;
  mode?: string;
  askEditorHost?: AskEditorHost;
  sessionManager?: { getSessionFile(): string | undefined; getBranch?(): readonly unknown[] };
  ui: {
    select(title: string, options: string[], opts?: { signal?: AbortSignal }): Promise<string | undefined>;
    input(title: string, placeholder?: string, opts?: { signal?: AbortSignal }): Promise<string | undefined>;
    custom?<T>(factory: (tui: AskTui, theme: AskTheme, keybindings: AskKeybindings, done: (value: T) => void) => AskComponent,
      options?: { blocked?: { kind: 'question'; message: string } }): Promise<T>;
  };
}

type AskDetails = { answer: string; custom: boolean } | { answer: null; cancelled: true } | { answer: null; error: 'no-ui' | 'multi-select-unsupported' }
  | { answer: null; explain: true } | { answer: string; custom: false; decidedBy: 'question-check'; reason: string }
  | { answers: string[]; custom: false } | { answers: string[]; custom: false; decidedBy: 'question-check'; reason: string };

export interface AskTool {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  executionMode: 'sequential';
  execute(toolCallId: string, params: AskParams, signal: AbortSignal, onUpdate: unknown, ctx: AskContext):
    Promise<{ content: { type: 'text'; text: string }[]; details: AskDetails; isError?: boolean }>;
}

const OWN_ANSWER = 'Свой ответ';
const EXPLAIN = 'Не понимаю вопрос — поясни';

const KEYBINDINGS = [
  'tui.editor.cursorUp', 'tui.editor.cursorDown', 'tui.editor.historyPrevious', 'tui.editor.historyNext',
  'tui.editor.cursorLeft', 'tui.editor.cursorRight', 'tui.editor.cursorWordLeft', 'tui.editor.cursorWordRight',
  'tui.editor.cursorLineStart', 'tui.editor.cursorLineEnd', 'tui.editor.jumpForward', 'tui.editor.jumpBackward',
  'tui.editor.pageUp', 'tui.editor.pageDown', 'tui.editor.deleteCharBackward', 'tui.editor.deleteCharForward',
  'tui.editor.deleteWordBackward', 'tui.editor.deleteWordForward', 'tui.editor.deleteToLineStart', 'tui.editor.deleteToLineEnd',
  'tui.editor.yank', 'tui.editor.yankPop', 'tui.editor.undo', 'tui.input.newLine', 'tui.input.submit', 'tui.input.tab',
  'tui.input.copy', 'tui.select.up', 'tui.select.down', 'tui.select.pageUp', 'tui.select.pageDown', 'tui.select.confirm',
  'tui.select.cancel', 'tui.altScreen.pageUp', 'tui.altScreen.pageDown', 'tui.altScreen.halfPageUp',
  'tui.altScreen.halfPageDown', 'tui.altScreen.lineUp', 'tui.altScreen.lineDown', 'tui.altScreen.previousPrompt',
  'tui.altScreen.nextPrompt', 'tui.altScreen.search', 'tui.altScreen.searchNext', 'tui.altScreen.searchPrevious',
  'tui.altScreen.searchClose', 'tui.altScreen.top', 'tui.altScreen.bottom', 'app.interrupt', 'app.clear', 'app.exit',
  'app.suspend', 'app.editor.external', 'app.clipboard.pasteImage', 'app.session.new', 'app.session.tree', 'app.session.fork',
  'app.session.resume', 'app.session.togglePath', 'app.session.toggleSort', 'app.session.toggleNamedFilter',
  'app.session.rename', 'app.session.delete', 'app.session.deleteNoninvasive', 'app.model.select', 'app.model.cycleForward',
  'app.model.cycleBackward', 'app.models.save', 'app.thinking.cycle', 'app.thinking.save', 'app.thinking.toggle',
  'app.tools.expand', 'app.message.copy', 'app.message.followUp', 'app.message.dequeue', 'app.tree.foldOrUp',
  'app.tree.unfoldOrDown', 'app.tree.editLabel', 'app.tree.toggleLabelTimestamp', 'app.tree.filter.default',
  'app.tree.filter.noTools', 'app.tree.filter.userOnly', 'app.tree.filter.labeledOnly', 'app.tree.filter.all',
  'app.tree.filter.cycleForward', 'app.tree.filter.cycleBackward', 'app.models.enableAll', 'app.models.clearAll',
  'app.models.toggleProvider', 'app.models.reorderUp', 'app.models.reorderDown',
];

const WIDE: [number, number][] = [
  [0x1100, 0x115f], [0x231a, 0x231b], [0x2329, 0x232a], [0x23e9, 0x23ec], [0x23f0, 0x23f0], [0x23f3, 0x23f3], [0x25fd, 0x25fe], [0x2614, 0x2615],
  [0x2630, 0x2637], [0x2648, 0x2653], [0x267f, 0x267f], [0x268a, 0x268f], [0x2693, 0x2693], [0x26a1, 0x26a1], [0x26aa, 0x26ab], [0x26bd, 0x26be],
  [0x26c4, 0x26c5], [0x26ce, 0x26ce], [0x26d4, 0x26d4], [0x26ea, 0x26ea], [0x26f2, 0x26f3], [0x26f5, 0x26f5], [0x26fa, 0x26fa], [0x26fd, 0x26fd],
  [0x2705, 0x2705], [0x270a, 0x270b], [0x2728, 0x2728], [0x274c, 0x274c], [0x274e, 0x274e], [0x2753, 0x2755], [0x2757, 0x2757], [0x2795, 0x2797],
  [0x27b0, 0x27b0], [0x27bf, 0x27bf], [0x2b1b, 0x2b1c], [0x2b50, 0x2b50], [0x2b55, 0x2b55], [0x2e80, 0x2e99], [0x2e9b, 0x2ef3], [0x2f00, 0x2fd5],
  [0x2ff0, 0x2fff], [0x3000, 0x3000], [0x3001, 0x303e], [0x3041, 0x3096], [0x3099, 0x30ff], [0x3105, 0x312f], [0x3131, 0x318e], [0x3190, 0x31e5],
  [0x31ef, 0x321e], [0x3220, 0x3247], [0x3250, 0xa48c], [0xa490, 0xa4c6], [0xa960, 0xa97c], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe10, 0xfe19],
  [0xfe30, 0xfe52], [0xfe54, 0xfe66], [0xfe68, 0xfe6b], [0xff01, 0xff60], [0xffe0, 0xffe6], [0x16fe0, 0x16fe4], [0x16ff0, 0x16ff6], [0x17000, 0x18cd5],
  [0x18cff, 0x18d1e], [0x18d80, 0x18df2], [0x1aff0, 0x1aff3], [0x1aff5, 0x1affb], [0x1affd, 0x1affe], [0x1b000, 0x1b122], [0x1b132, 0x1b132], [0x1b150, 0x1b152],
  [0x1b155, 0x1b155], [0x1b164, 0x1b167], [0x1b170, 0x1b2fb], [0x1d300, 0x1d356], [0x1d360, 0x1d376], [0x1f000, 0x1faff], [0x1f004, 0x1f004], [0x1f0cf, 0x1f0cf],
  [0x1f18e, 0x1f18e], [0x1f191, 0x1f19a], [0x1f200, 0x1f202], [0x1f210, 0x1f23b], [0x1f240, 0x1f248], [0x1f250, 0x1f251], [0x1f260, 0x1f265], [0x1f300, 0x1f320],
  [0x1f32d, 0x1f335], [0x1f337, 0x1f37c], [0x1f37e, 0x1f393], [0x1f3a0, 0x1f3ca], [0x1f3cf, 0x1f3d3], [0x1f3e0, 0x1f3f0], [0x1f3f4, 0x1f3f4], [0x1f3f8, 0x1f43e],
  [0x1f440, 0x1f440], [0x1f442, 0x1f4fc], [0x1f4ff, 0x1f53d], [0x1f54b, 0x1f54e], [0x1f550, 0x1f567], [0x1f57a, 0x1f57a], [0x1f595, 0x1f596], [0x1f5a4, 0x1f5a4],
  [0x1f5fb, 0x1f64f], [0x1f680, 0x1f6c5], [0x1f6cc, 0x1f6cc], [0x1f6d0, 0x1f6d2], [0x1f6d5, 0x1f6d8], [0x1f6dc, 0x1f6df], [0x1f6eb, 0x1f6ec], [0x1f6f4, 0x1f6fc],
  [0x1f7e0, 0x1f7eb], [0x1f7f0, 0x1f7f0], [0x1f90c, 0x1f93a], [0x1f93c, 0x1f945], [0x1f947, 0x1f9ff], [0x1fa70, 0x1fa7c], [0x1fa80, 0x1fa8a], [0x1fa8e, 0x1fac6],
  [0x1fac8, 0x1fac8], [0x1facd, 0x1fadc], [0x1fadf, 0x1faea], [0x1faef, 0x1faf8], [0x20000, 0x2fffd], [0x30000, 0x3fffd],
];

export function cellWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    width += WIDE.some(([from, to]) => code >= from && code <= to) ? 2 : 1;
  }
  return width;
}

function clean(text: string): string {
  return text.replace(/(?:\x1b\[|\x9b)[0-?]*[ -\/]*[@-~]|(?:\x1b\]|\x9d)[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)|\x1b./g, '')
    .replace(/\t/g, '  ').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '');
}

function lastAssistantText(branch: readonly unknown[], toolCallId: string): string | undefined {
  let reachedCurrentCall = false;
  for (let i = branch.length - 1; i >= 0; i--) {
    const entry = branch[i];
    if (!entry || typeof entry !== 'object' || !('type' in entry) || entry.type !== 'message' || !('message' in entry)) continue;
    const message = entry.message;
    if (!message || typeof message !== 'object' || !('role' in message) || message.role !== 'assistant'
      || !('content' in message) || !Array.isArray(message.content)) continue;
    const parts: string[] = [];
    for (const block of message.content as readonly unknown[]) {
      if (!block || typeof block !== 'object' || !('type' in block)) continue;
      if (!reachedCurrentCall && block.type === 'toolCall' && 'id' in block && block.id === toolCallId) {
        reachedCurrentCall = true;
        break;
      }
      if (block.type === 'text' && 'text' in block && typeof block.text === 'string') parts.push(block.text);
    }
    const text = clean(parts.join('\n'));
    if (text.trim()) return text;
  }
  return undefined;
}

function chop(text: string, width: number): string[] {
  const chunks: string[] = [];
  let chunk = '';
  for (const char of text) {
    if (chunk && cellWidth(chunk + char) > width) { chunks.push(chunk); chunk = ''; }
    chunk += char;
  }
  return [...chunks, chunk];
}

export function wrapQuestion(text: string, width: number): string[] {
  const limit = Math.max(1, width);
  const out: string[] = [];
  for (const line of clean(text).split('\n')) {
    if (line === '') { out.push(''); continue; }
    const lead = line.match(/^ */)![0];
    const words = line.slice(lead.length).split(' ').filter(word => word !== '');
    if (words.length === 0) { out.push(...chop(lead, limit)); continue; }
    let current = lead, filled = false;
    for (const word of words) {
      const candidate = filled ? current + ' ' + word : current + word;
      if (cellWidth(candidate) <= limit) { current = candidate; filled = true; continue; }
      const pieces = chop(filled ? word : candidate, limit);
      if (filled) out.push(current);
      out.push(...pieces.slice(0, -1));
      current = pieces[pieces.length - 1]!;
      filled = true;
    }
    out.push(current);
  }
  return out;
}

function fit(text: string, width: number): string {
  if (cellWidth(text) <= width) return text;
  let out = '';
  for (const char of text) {
    if (cellWidth(out + char) > width - 1) break;
    out += char;
  }
  return width < 1 ? '' : out + '…';
}

type AskChoice = number | { typed: string } | { indices: number[] } | undefined;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function directListInput(key: string): string | undefined {
  switch (key) {
    case 'space': return ' ';
    case 'enter': case 'return': return '\r';
    case 'tab': return '\t';
    case 'esc': case 'escape': return '\x1b';
    default: return /^[!-~]$/.test(key) ? key : undefined;
  }
}

function keyChord(name: string) {
  const parts = /^((?:(?:alt|ctrl|shift|super)\+)*)([!-~]|[a-z][a-z0-9]+)$/.exec(name.toLowerCase());
  if (!parts) return;
  const prefix = parts[1]!, base = parts[2]!;
  const modifiers = prefix.match(/[a-z]+/g) ?? [];
  if (new Set(modifiers).size !== modifiers.length) return;
  const key = base === 'return' ? 'enter' : base === 'esc' ? 'escape' : base;
  if (key === 'escape' && prefix || key === 'clear' && prefix && prefix !== 'ctrl+' && prefix !== 'shift+') return;
  const mods = modifiers.sort().join('+');
  const baseLayout = key === 'space' || /^[0-9]$/.test(key);
  return { key, mods, withoutShift: modifiers.filter(mod => mod !== 'shift').join('+'), baseLayout,
    printable: key.length === 1 || baseLayout, symbol: key.length === 1 && !/^[a-z0-9]$/.test(key) };
}

type KeyChord = NonNullable<ReturnType<typeof keyChord>>;

function couldShareChord(a: KeyChord, b: KeyChord): boolean {
  if (a.mods === b.mods) return a.key === b.key || a.printable && b.printable && (a.baseLayout || b.baseLayout);
  return a.printable && b.printable && (a.symbol && a.mods === b.withoutShift || b.symbol && b.mods === a.withoutShift);
}

type PanelBinding<Action> = { action: Action; keys: readonly string[]; matches(data: string): boolean };

function panelKeys(kb: AskKeybindings, host: AskEditorHost, fullscreen: boolean) {
  const debug = 'shift+ctrl+d', search = 'tui.altScreen.search';
  const searchKeys = fullscreen ? kb.getKeys(search) : [];
  const intercepted = [debug, ...searchKeys].map(keyChord).filter(chord => chord !== undefined);
  const delivered = (data: string) => !host.matchesKey(data, debug) && (!fullscreen || !kb.matches(data, search));
  const direct = (key: string) => {
    const data = directListInput(key);
    return data !== undefined && host.matchesKey(data, key) ? data : undefined;
  };
  const controls = [...Array.from({ length: 32 }, (_, code) => String.fromCharCode(code)), '\x7f'];
  const shortInputs = (keys: readonly string[]) => {
    const altLiterals = [...keys, ...searchKeys].flatMap(key => {
      const literal = key.startsWith('alt+') ? directListInput(key.slice(4)) : undefined;
      return literal !== undefined && /^[ -~]$/.test(literal) ? ['\x1b' + literal] : [];
    });
    return [...controls, ...controls.map(data => '\x1b' + data), ...new Set(altLiterals)];
  };
  return { delivered, direct, intercepted, shortInputs };
}

function keyLabel(key: string): string {
  switch (key) {
    case 'space': return 'Пробел';
    case 'enter': case 'return': return 'Enter';
    case 'tab': return 'Tab';
    case 'esc': case 'escape': return 'Escape';
    case 'alt+m': return 'Alt+M';
    case 'pageUp': return 'PgUp';
    case 'pageDown': return 'PgDn';
    default: return key;
  }
}

function normalizeDraft(text: string): string {
  return text.replace(/\r\n?/g, '\n').replaceAll('\t', '    ');
}

function askComponent(question: string, list: string[], multiSelect: boolean, assistantText: string | undefined, tui: AskTui, theme: AskTheme, kb: AskKeybindings,
  host: AskEditorHost, done: (value: AskChoice, error?: Error) => void, signal: AbortSignal, editDraft?: EditDraft): AskComponent {
  let selection: ListState = { cursor: 0, marked: new Set() };
  const confirm = 'tui.select.confirm', cancel = 'tui.select.cancel', tab = 'tui.input.tab';
  const keys = multiSelect ? panelKeys(kb, host, host.isViewportTUI?.(tui) === true) : undefined;
  const delivered = (data: string) => keys?.delivered(data) ?? true;
  const binding = <Action>(action: Action, id: string): PanelBinding<Action> =>
    ({ action, keys: keys ? kb.getKeys(id) : [], matches: data => kb.matches(data, id) });
  const project = <Action>(bindings: readonly PanelBinding<Action>[], owner: (matches: Action[]) => Action | undefined) => {
    const short = keys?.shortInputs(bindings.flatMap(binding => binding.keys));
    const matching = (test: (binding: PanelBinding<Action>) => boolean) => bindings.filter(test).map(binding => binding.action);
    const matchesFor = (data: string) => delivered(data) ? matching(binding => binding.matches(data)) : [];
    const actionFor = (data: string) => owner(matchesFor(data));
    const keysFor = (action: Action) => {
      if (!keys || !short) return [];
      return bindings.filter(binding => binding.action === action).flatMap(binding => binding.keys.filter(key => {
        const direct = directListInput(key);
        if (direct !== undefined) return keys.direct(key) !== undefined && actionFor(direct) === action;
        const chord = keyChord(key);
        if (!chord || keys.intercepted.some(other => couldShareChord(chord, other))) return false;
        if (short.some(data => host.matchesKey(data, key) && actionFor(data) !== action)) return false;
        const canonicalMatches = matching(binding => binding.keys.some(other => {
          const candidate = keyChord(other);
          return candidate?.key === chord.key && candidate.mods === chord.mods;
        }));
        const possibleMatches = matching(binding => binding.keys.some(other => {
          const candidate = keyChord(other);
          return candidate !== undefined && couldShareChord(chord, candidate);
        }));
        return owner(canonicalMatches) === action && owner(possibleMatches) === action;
      }));
    };
    return { actionFor, matchesFor, keysFor };
  };
  const readerBindings = [
    ['back', cancel], [-1, 'tui.select.up'], [1, 'tui.select.down'],
    ['pageUp', 'tui.select.pageUp'], ['pageDown', 'tui.select.pageDown'],
  ] as const;
  const reader = project(readerBindings.map(([action, id]) => binding(action, id)), matches => matches[0]);
  const readerBack = reader.keysFor('back').map(keyLabel).map(label => label === 'Escape' ? 'Esc' : label);
  const readerKeys = readerBindings.slice(1).map(([action]) => reader.keysFor(action)[0]);
  const readerDirections = readerKeys.slice(0, 2).flatMap((key, i) => {
    const [standard, arrow] = i === 0 ? ['up', '↑'] : ['down', '↓'];
    return key === undefined ? [] : [key === standard ? arrow : keyLabel(key) + arrow];
  });
  const readerArrows = readerDirections.join(readerDirections.every(hint => hint.length === 1) ? '' : ' ');
  const readerPages = readerKeys.slice(2).filter(key => key !== undefined).map(keyLabel).join('/');
  const canRead = (data: string) => assistantText !== undefined && delivered(data) && !KEYBINDINGS.some(id => kb.matches(data, id));
  const listCanRead = multiSelect && assistantText !== undefined && readerBack.length > 0 && kb.getKeys(tab).length > 0;
  const listBindings = [
    ['up', 'tui.select.up'], ['down', 'tui.select.down'],
    ['questionBack', 'tui.editor.cursorLeft'], ['questionBack', 'tui.select.pageUp'],
    ['questionForward', 'tui.editor.cursorRight'], ['questionForward', 'tui.select.pageDown'],
    ['cancel', cancel], ['confirm', confirm], ['read', tab],
  ] as const;
  const listActions = multiSelect ? listBindings.filter(([action]) => action !== 'read' || listCanRead)
    .map(([action, id]) => binding<ListAction>(action, id)) : [];
  const { actionFor, matchesFor, keysFor } = project<ListAction>(listActions, matches => resolveListAction(matches, listCanRead, independentConfirm));
  const independentConfirm: boolean = keys !== undefined && kb.getKeys(confirm).some(key => {
    const data = keys.direct(key);
    if (data === undefined) return false;
    const matches = matchesFor(data);
    return !matches.includes('read') && resolveListAction(matches, listCanRead, false) === 'confirm';
  });
  const canReadDraft = (data: string) => (!multiSelect || readerBack.length > 0) && canRead(data);
  const altM = '\x1b[109;3u', legacyAltM = '\x1bm';
  const draftReader = canReadDraft(altM) && (multiSelect
    ? host.matchesKey(altM, 'alt+m') && (!host.matchesKey(legacyAltM, 'alt+m') || canReadDraft(legacyAltM))
    : canReadDraft(legacyAltM));
  const configuredRead = keysFor('read')[0];
  const fallbackRead = listCanRead && configuredRead === undefined && draftReader;
  if (fallbackRead) {
    listActions.push({ action: 'read', keys: ['alt+m'], matches: data => host.matchesKey(data, 'alt+m') && canRead(data) });
  }
  const toggleKey = keys && ['space', 'x', 'v'].find(key => {
    const data = keys.direct(key);
    return data !== undefined && delivered(data) && actionFor(data) === undefined;
  });
  if (toggleKey) listActions.push({ action: 'toggle', keys: [toggleKey], matches: data => host.matchesKey(data, toggleKey) });
  const labels = {
    confirm: keysFor('confirm').map(keyLabel),
    toggle: toggleKey,
    cancel: keysFor('cancel').map(key => keyLabel(key) === 'Escape' ? 'Esc' : keyLabel(key))[0],
    read: configuredRead ?? (fallbackRead && actionFor(altM) === 'read' && keysFor('read').includes('alt+m') ? 'alt+m' : undefined),
  };
  const directions = (actions: [ListAction, string, string][]) => {
    const hints = actions.flatMap(([action, key, arrow]) => {
      const binding = keysFor(action)[0];
      return binding === undefined ? [] : [binding === key ? arrow : keyLabel(binding) + arrow];
    });
    return hints.join(hints.every(hint => hint.length === 1) ? '' : ' ');
  };
  const choiceHint = directions([['up', 'up', '↑'], ['down', 'down', '↓']]);
  const scrollHint = directions([['questionBack', 'left', '←'], ['questionForward', 'right', '→']]);
  let offset = 0;
  let questionWin: number | undefined, questionLastOffset = 0;
  let reading = false, messageOffset = 0;
  let editing = false, focused = false, editor: AskEditor | undefined;
  let busy = false, finished = false, editorFailure: 'edit' | 'cleanup' | undefined;
  let editorLayoutWidth = 80, panelWidth: number | undefined;
  const questionMoves: (-1 | 1)[] = [];
  const messageMoves: (-1 | 1 | 'pageUp' | 'pageDown')[] = [];
  let cachedWidth: number | undefined, cachedRows: number | undefined, cachedLines: string[] | undefined;
  const invalidate = () => { cachedWidth = undefined; cachedRows = undefined; cachedLines = undefined; editor?.invalidate(); };
  const dim = (text: string) => theme.fg('dim', text);
  const updateFocus = () => { if (editor) editor.focused = focused && editing && !reading && !busy && !finished && !signal.aborted; };
  const close = (value: AskChoice, error?: Error) => {
    if (finished) return;
    finished = true;
    signal.removeEventListener('abort', abort);
    done(value, error);
  };
  const abort = () => { if (!busy) close(undefined); };
  const editExternally = async (field: AskEditor, edit: EditDraft) => {
    busy = true;
    updateFocus();
    let stopped = false, replacement: string | undefined;
    const ignoreSigint = () => {};
    try {
      const draft = field.getExpandedText!();
      if (!signal.aborted) {
        process.on('SIGINT', ignoreSigint);
        stopped = true;
        tui.stop();
        if (!signal.aborted) {
          const text = await edit(draft, signal);
          if (text !== undefined && normalizeDraft(text) !== normalizeDraft(draft)) {
            if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text)) editorFailure = 'edit';
            else replacement = text;
          }
        }
      }
    } catch (error) {
      if (error instanceof DraftCleanupError) editorFailure = 'cleanup';
      else if (!signal.aborted) editorFailure = 'edit';
    } finally {
      if (stopped) {
        try {
          tui.start();
        } finally {
          process.off('SIGINT', ignoreSigint);
        }
      }
    }
    busy = false;
    if (!finished && !signal.aborted) {
      updateFocus();
      invalidate();
    }
    tui.requestRender(stopped);
    if (signal.aborted) close(undefined, editorFailure === 'cleanup' ? new DraftCleanupError() : undefined);
    else if (!finished && editing && !reading && editor === field && replacement !== undefined) field.setText!(replacement);
  };
  const minEditorLayoutWidth = (editor: AskEditor) => {
    let width = 1;
    for (const line of editor.getLines()) {
      for (const { segment } of graphemes.segment(line)) width = Math.max(width, host.visibleWidth(segment));
    }
    return width;
  };
  const renderEditor = (editor: AskEditor, width: number) => {
    const lines = editor.render(width);
    editorLayoutWidth = width - 1;
    return lines;
  };
  const read = () => {
    reading = true;
    messageOffset = 0;
    messageMoves.length = 0;
  };
  const applyQuestionMoves = () => {
    if (questionWin === undefined) return;
    if (questionWin > 0) {
      offset = Math.min(offset, questionLastOffset);
      for (const move of questionMoves) offset = Math.max(0, Math.min(questionLastOffset, offset + move * questionWin));
    }
    questionMoves.length = 0;
  };
  const openDraft = () => {
    if (!editor) {
      editor = new host.Editor(tui, {
        borderColor: s => theme.fg('accent', s),
        selectList: {
          selectedPrefix: t => theme.fg('accent', t),
          selectedText: t => theme.fg('accent', t),
          description: t => theme.fg('muted', t),
          scrollInfo: t => theme.fg('dim', t),
          noMatch: t => theme.fg('warning', t),
        },
      });
      editor.onSubmit = value => {
        const typed = value.trim();
        if (!finished && !signal.aborted && !busy && editing && !reading && typed) close({ typed });
      };
    }
    applyQuestionMoves();
    questionWin = undefined;
    editing = true;
  };
  const readFromList = () => {
    applyQuestionMoves();
    questionWin = undefined;
    read();
  };
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
  return {
    capturesViewportInput: true,
    get focused() { return focused; },
    set focused(value: boolean) {
      if (value === focused) return;
      focused = value;
      updateFocus();
      invalidate();
      tui.requestRender();
    },
    render(width: number): string[] {
      panelWidth = width;
      const rows = tui.terminal.rows;
      if (cachedLines && cachedWidth === width && cachedRows === rows) return cachedLines;
      if (cachedLines) editor?.invalidate();
      const limit = rows > 0 ? Math.min(Math.max(1, rows - 2), Math.max(Math.floor(2 * rows / 3), list.length + 2)) : 0;
      const hint = limit >= 2;
      const out: string[] = [];
      if (reading && assistantText !== undefined) {
        const title = limit >= 3;
        const messageWin = limit - Number(title) - Number(hint);
        if (messageWin > 0) {
          const lines = wrapQuestion(assistantText, width);
          const messageLastOffset = Math.max(0, lines.length - messageWin);
          messageOffset = Math.min(messageOffset, messageLastOffset);
          for (const move of messageMoves) {
            const delta = move === 'pageUp' ? -messageWin : move === 'pageDown' ? messageWin : move;
            messageOffset = Math.max(0, Math.min(messageLastOffset, messageOffset + delta));
          }
          messageMoves.length = 0;
          if (title) out.push(theme.fg('accent', theme.bold(fit('Последнее сообщение агента', width))));
          out.push(...lines.slice(messageOffset, messageOffset + messageWin).map(line => fit(line, width)));
          if (hint) {
            if (multiSelect) {
              const scroll = [readerArrows, readerPages].filter(Boolean).join(' ');
              const hints = readerBack.flatMap(key => {
                const back = `${key} ${editing ? 'к полю' : 'к списку'}`;
                return [[scroll, back].filter(Boolean).join(' · '), [readerArrows, back].filter(Boolean).join(' · '), back];
              });
              out.push(dim([...hints, ...readerBack].find(text => cellWidth(text) <= width) ?? ''));
            } else {
              const back = editing ? 'Esc к полю' : 'Esc к списку';
              const full = `↑↓ PgUp/PgDn · ${back}`;
              out.push(dim(fit(cellWidth(full) <= width ? full : `↑↓ · ${back}`, width)));
            }
          }
        }
        cachedWidth = width;
        cachedRows = rows;
        cachedLines = out;
        return cachedLines;
      }
      if (editing && editor) {
        if (limit > 0 && width > minEditorLayoutWidth(editor)) {
          const title = limit >= 3;
          const editorLines = renderEditor(editor, width);
          const space = limit - Number(title) - Number(hint);
          const cursorLine = editorLines.findIndex(line => line.includes(host.CURSOR_MARKER));
          const start = Math.min(Math.max(0, editorLines.length - space), Math.max(0, cursorLine - Math.floor(space / 2)));
          const questionSpace = space - editorLines.length;
          if (questionSpace > 0) out.push(...wrapQuestion(question, width).slice(0, questionSpace).map(line => fit(line, width)));
          if (title) out.push(theme.fg('accent', theme.bold(fit(OWN_ANSWER, width))));
          out.push(...editorLines.slice(start, start + space));
          if (hint) {
            const full = 'Esc к списку · Alt+M агент';
            const editorHint = draftReader
              ? (cellWidth(full) <= width ? full : 'Esc · Alt+M агент') : 'Esc к списку';
            const warning = editorFailure === 'cleanup' ? 'Не удалось удалить временный файл' : 'Сбой редактора · текст не изменён';
            out.push(dim(fit(editorFailure ? warning : editorHint, width)));
          }
        } else if (limit > 0 && width > 0) out.push(dim('…'));
        cachedWidth = width;
        cachedRows = rows;
        cachedLines = out;
        return cachedLines;
      }
      const optionRows = Math.min(list.length, Math.max(1, limit - 2));
      const textRows = limit - optionRows - Number(hint);
      let arrows = '';
      if (textRows > 0) {
        let lines = wrapQuestion(question, width);
        const title = textRows >= 2;
        const space = textRows - Number(title);
        if (space <= 2 && lines.length > space) {
          const readable = lines.filter(line => line.trim() !== '');
          if (readable.length > 0) lines = readable;
        }
        const footer = lines.length > space && space >= 2;
        questionWin = Math.min(space - Number(footer), lines.length);
        questionLastOffset = lines.length - questionWin;
        applyQuestionMoves();
        const below = questionLastOffset - offset;
        if (title) out.push(theme.fg('accent', theme.bold(fit(offset ? `Вопрос · ↑ ещё ${offset} строк` : 'Вопрос', width))));
        out.push(...lines.slice(offset, offset + questionWin).map(line => fit(line, width)));
        if (footer) out.push(dim(fit(below ? `↓ ещё ${below} строк` : '— конец вопроса —', width)));
        else {
          arrows = (offset && !title ? '↑' : '') + (below ? '↓' : '');
          if (lines.length < space) out.push('');
        }
      } else {
        questionWin = 0;
        applyQuestionMoves();
      }
      const { cursor, marked } = selection;
      if (limit > 0) {
        const start = Math.min(list.length - optionRows, Math.max(0, cursor - Math.floor((optionRows - 1) / 2)));
        for (let index = start; index < start + optionRows; index++) {
          const selected = index === cursor;
          const label = clean(list[index]!).replaceAll('\n', ' ');
          const checkbox = multiSelect && index < list.length - 2 ? (marked.has(index) ? '[x] ' : '[ ] ') : '';
          const line = fit((selected ? '› ' : '  ') + checkbox + label, width);
          out.push(selected ? theme.fg('accent', width === 1 ? '›' : line) : line);
        }
      }
      if (hint) {
        if (multiSelect) {
          const service = cursor === list.length - 1 ? 'свой ответ' : cursor === list.length - 2 ? 'пояснить' : undefined;
          const mark = service ? '' : labels.toggle ? `${keyLabel(labels.toggle)} ${marked.size ? '±' : 'отметить'}` : 'Отметка недоступна';
          const shortMark = service ? '' : labels.toggle === 'space' ? '␣' : labels.toggle ? `${labels.toggle}±` : '± недост.';
          const confirmKeys = service || marked.size ? labels.confirm : [];
          const key = confirmKeys[0];
          const shortConfirm = key && `${key}✓`;
          const secondary = [choiceHint, scrollHint, labels.cancel, labels.read && keyLabel(labels.read), arrows];
          const suffix = secondary.filter(Boolean).join(' ');
          const full = [key && `${key} ${service ?? 'отправить'}`, mark, suffix].filter(Boolean).join(' · ');
          const compact = [shortConfirm, mark, suffix].filter(Boolean).join(' ');
          const short = [shortConfirm, shortMark, suffix].filter(Boolean).join(' ');
          const fits = (text: string) => cellWidth(text) <= width;
          let shown = [full, compact, short].find(fits);
          if (shown === undefined) {
            shown = (key ? confirmKeys.map(key => `${key}✓`) : [mark, shortMark]).find(fits) ?? '';
            for (const text of [...(key ? [shortMark] : []), ...secondary]) {
              if (text && fits([shown, text].filter(Boolean).join(' '))) shown = [shown, text].filter(Boolean).join(' ');
            }
          }
          out.push(dim(shown));
        } else if (assistantText === undefined) out.push(dim(fit('↑↓ выбор · ←→ текст · Enter · Esc' + (arrows ? ` · ${arrows}` : ''), width)));
        else {
          const suffix = arrows ? ` ${arrows}` : '';
          const full = '↑↓ выбор ←→ текст Enter Esc Tab агент' + suffix;
          out.push(dim(fit(cellWidth(full) <= width ? full : '↑↓ ←→ Enter Esc Tab' + suffix, width)));
        }
      }
      cachedWidth = width;
      cachedRows = rows;
      cachedLines = out;
      return cachedLines;
    },
    handleInput(data: string): void {
      if (finished || signal.aborted || busy) return;
      if (reading) {
        const action = reader.actionFor(data);
        if (action === undefined) return;
        if (action === 'back') { reading = false; messageMoves.length = 0; }
        else messageMoves.push(action);
      } else if (editing && editor) {
        editorFailure = undefined;
        if (host.matchesKey(data, 'escape')) editing = false;
        else if (host.matchesKey(data, 'alt+m') && canReadDraft(data)) read();
        else if (editDraft && kb.matches(data, 'app.editor.external')) {
          if (typeof editor.getExpandedText === 'function' && typeof editor.setText === 'function'
            && typeof tui.stop === 'function' && typeof tui.start === 'function' && typeof tui.requestRender === 'function') {
            void editExternally(editor, editDraft).catch(() =>
              close(undefined, new Error('mypi_ask could not restore the terminal after external editing' +
                (editorFailure === 'cleanup' ? '; temporary draft cleanup also failed' : ''))));
          } else {
            editorFailure = 'edit';
            invalidate();
            if (typeof tui.requestRender === 'function') tui.requestRender();
          }
          return;
        } else {
          const layoutWidth = Math.max(panelWidth === undefined ? editorLayoutWidth : panelWidth - 1, minEditorLayoutWidth(editor));
          if (editorLayoutWidth !== layoutWidth) renderEditor(editor, layoutWidth + 1);
          editor.handleInput(data);
        }
      } else if (multiSelect) {
        const { state, outcome } = stepList(selection, list.length - 2, actionFor(data));
        if (!outcome && state === selection) return;
        selection = state;
        switch (outcome?.kind) {
          case 'submit': close({ indices: outcome.indices }); return;
          case 'explain': close(list.length - 2); return;
          case 'cancel': close(undefined); return;
          case 'edit': openDraft(); break;
          case 'read': readFromList(); break;
          case 'question': questionMoves.push(outcome.direction); break;
        }
      } else if (kb.matches(data, 'tui.select.up')) selection.cursor = (selection.cursor - 1 + list.length) % list.length;
      else if (kb.matches(data, 'tui.select.down')) selection.cursor = (selection.cursor + 1) % list.length;
      else if (kb.matches(data, 'tui.editor.cursorLeft') || kb.matches(data, 'tui.select.pageUp')) questionMoves.push(-1);
      else if (kb.matches(data, 'tui.editor.cursorRight') || kb.matches(data, 'tui.select.pageDown')) questionMoves.push(1);
      else if (kb.matches(data, confirm)) {
        if (selection.cursor !== list.length - 1) { close(selection.cursor); return; }
        openDraft();
      } else if (kb.matches(data, cancel)) { close(undefined); return; }
      else if (assistantText !== undefined && kb.matches(data, tab)) readFromList();
      else return;
      updateFocus();
      invalidate();
      tui.requestRender();
    },
    invalidate,
  };
}

export function registerAsk(pi: { registerTool(tool: AskTool): void; events?: AskEvents },
  onAnswer?: (d: { question: string; options: string[]; answer: string | string[] }) => Promise<void>,
  check?: (d: { toolCallId: string; question: string; options: string[]; file?: string }) => Promise<{ chosen: string; reason: string } | undefined> | undefined,
  editDraft?: EditDraft): void {
  let explained = false;
  pi.registerTool({
    name: 'mypi_ask',
    label: 'mypi ask',
    description: 'Ask the engineer one question and wait for the answer. options: 2–4 short labels, the recommended one first; the tool marks it «(рекомендую)» and adds «Не понимаю вопрос — поясни» and «Свой ответ» for a typed answer. Use multiSelect: true only for compatible options that can be combined in the Pi TUI, never for approvals. Omit it or pass false for single choice. Write question as short paragraphs separated by a blank line: the facts first, then one line of reasoning per option; the engineer may read it on a phone-sized screen. Returns {"answer","custom"} for a single or typed answer, or {answers,custom:false} for marked options in list order. Returns {"answer":null,"explain":true} when the engineer does not understand the question — not an answer and not a cancel: record nothing and call mypi_ask again for the same decision with the same options and multiSelect, the question rewritten in plain words: the context, each term explained, what each option leads to for the engineer, and the recommendation; {"answer":null,"cancelled":true} when the engineer cancels — then stop; record no answer to it. Only when the project turns the question check on (questionCheckThreshold below 1 in flow.json), a noise question may return without asking: {answer,custom:false,decidedBy:"question-check",reason} or, for multi-select, {answers,custom:false,decidedBy:"question-check",reason} with the recommendation alone — proceed with that answer and list it as «решено без вас» or «принято без вас» (docs/PIPELINE.md); the re-ask after explain skips the check. If a multi-select question needs an answer but there is no Pi TUI panel, it returns {answer:null,error:"multi-select-unsupported"} without asking. A session with no UI returns {answer:null,error:"no-ui"} before the check.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'The question: short paragraphs separated by a blank line — the facts, then one line per option' },
        options: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4, description: 'Option labels, the recommended one first' },
        multiSelect: { type: 'boolean', description: 'True only for compatible options in the Pi TUI, not for approvals. Omit or set false for single choice.' },
      },
      required: ['question', 'options'],
      additionalProperties: false,
    },
    executionMode: 'sequential',
    async execute(toolCallId, params, signal, _onUpdate, ctx) {
      const skip = explained;
      explained = false;
      if (!ctx.hasUI) return { content: [{ type: 'text', text: 'Error: mypi_ask needs the interactive Pi UI; nothing was asked.' }],
        details: { answer: null, error: 'no-ui' }, isError: true };
      const multiSelect = params.multiSelect === true;
      const done = (details: AskDetails) => ({ content: [{ type: 'text' as const, text: JSON.stringify(details) }], details });
      const file = ctx.sessionManager?.getSessionFile();
      const pending = skip ? undefined : check?.({ toolCallId, question: params.question, options: params.options, ...(file === undefined ? {} : { file }) });
      if (pending !== undefined) {
        const taken = await pending.catch(() => undefined);
        if (taken !== undefined) return multiSelect
          ? done({ answers: [taken.chosen], custom: false, decidedBy: 'question-check', reason: taken.reason })
          : done({ answer: taken.chosen, custom: false, decidedBy: 'question-check', reason: taken.reason });
      }
      if (multiSelect && (ctx.mode !== 'tui' || typeof ctx.ui.custom !== 'function')) {
        return { content: [{ type: 'text', text: 'Error: mypi_ask multi-select needs the interactive Pi panel; nothing was asked.' }],
          details: { answer: null, error: 'multi-select-unsupported' }, isError: true };
      }
      const blocked = (data: { active: true; label: string } | { active: false }) => pi.events?.emit('herdr:blocked', data);
      blocked({ active: true, label: 'mypi_ask' });
      try {
        const list = [params.options[0] + ' (рекомендую)', ...params.options.slice(1), EXPLAIN, OWN_ANSWER];
        const cancelled = done({ answer: null, cancelled: true });
        const choose = async (): Promise<AskChoice> => {
          if (ctx.mode !== 'tui' || typeof ctx.ui.custom !== 'function') {
            const unique = new Set(list.slice(0, -2).filter(label => list.indexOf(label) === list.lastIndexOf(label)));
            const reserved = new Set([...unique, EXPLAIN, OWN_ANSWER]);
            const labels = list.map((label, index) => {
              if (index >= params.options.length || unique.has(label)) return label;
              let number = index + 1;
              let display = `${label} (вариант ${number})`;
              while (reserved.has(display)) display = `${label} (вариант ${++number})`;
              reserved.add(display);
              return display;
            });
            const choice = await ctx.ui.select(params.question, labels, { signal });
            const index = choice === undefined ? -1 : labels.indexOf(choice);
            return index < 0 ? undefined : index;
          }
          if (signal.aborted) return undefined;
          let branch: readonly unknown[];
          try { branch = ctx.sessionManager?.getBranch?.() ?? []; } catch { branch = []; }
          const assistantText = lastAssistantText(branch, toolCallId);
          const host = ctx.askEditorHost ?? await loadEditorHost();
          if (signal.aborted) return undefined;
          return new Promise<AskChoice>((resolve, reject) => {
            void ctx.ui.custom!<AskChoice>((tui, theme, kb, finish) =>
              askComponent(params.question, list, multiSelect, assistantText, tui, theme, kb, host, (value, error) => {
                try { finish(value); } catch { error ??= new Error('mypi_ask could not close the question panel'); }
                if (error) reject(error);
              }, signal, editDraft), { blocked: { kind: 'question', message: 'mypi_ask' } }).then(resolve, reject);
          });
        };
        const choice = await choose();
        if (choice === undefined) return cancelled;
        if (typeof choice === 'object' && 'indices' in choice) {
          const answers = choice.indices.map(index => params.options[index]!);
          await onAnswer?.({ question: params.question, options: params.options, answer: answers }).catch(() => undefined);
          return done({ answers, custom: false });
        }
        const index = typeof choice === 'number' ? choice : list.length - 1;
        if (index === list.length - 2) {
          explained = true;
          return done({ answer: null, explain: true });
        }
        if (index === list.length - 1) {
          const typed = typeof choice === 'object' ? choice.typed : (await ctx.ui.input(OWN_ANSWER + ':', undefined, { signal }))?.trim();
          if (!typed) return cancelled;
          await onAnswer?.({ question: params.question, options: params.options, answer: typed }).catch(() => undefined);
          return done({ answer: typed, custom: true });
        }
        await onAnswer?.({ question: params.question, options: params.options, answer: params.options[index]! }).catch(() => undefined);
        return done({ answer: params.options[index]!, custom: false });
      } finally {
        blocked({ active: false });
      }
    },
  });
}
