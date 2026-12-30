export interface AskParams { question: string; options: string[] }

export type EditDraft = (draft: string, signal: AbortSignal) => Promise<string | undefined>;

export class DraftCleanupError extends Error {
  constructor() { super('mypi_ask could not remove the temporary draft'); }
}

export interface AskTui { terminal: { rows: number; columns: number }; stop(): void; start(): void; requestRender(force?: boolean): void }

export interface AskTheme { fg(color: string, text: string): string; bold(text: string): string }

export interface AskEvents { emit(channel: string, data: unknown): void }

export interface AskKeybindings { matches(data: string, id: string): boolean }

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
  matchesKey(data: string, key: 'escape' | 'alt+m'): boolean;
  visibleWidth(text: string): number;
  getCapabilities?(): { hyperlinks: boolean };
  CURSOR_MARKER: string;
}

async function loadEditorHost(): Promise<AskEditorHost> {
  const specifier: string = '@earendil-works/pi-tui';
  const { Editor, matchesKey, visibleWidth, getCapabilities, CURSOR_MARKER } = await import(specifier) as Partial<AskEditorHost>;
  if (typeof Editor !== 'function' || typeof matchesKey !== 'function' || typeof visibleWidth !== 'function'
    || typeof CURSOR_MARKER !== 'string' || !CURSOR_MARKER) {
    throw new Error('Pi does not provide the mypi_ask editor');
  }
  return { Editor, matchesKey, visibleWidth, CURSOR_MARKER, ...(getCapabilities ? { getCapabilities } : {}) };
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

type AskDetails = { answer: string; custom: boolean } | { answer: null; cancelled: true } | { answer: null; error: 'no-ui' } | { answer: null; explain: true }
  | { answer: string; custom: false; decidedBy: 'question-check'; reason: string };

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

type QuestionPart = { text: string; link?: { raw: string; wire: string } };

function urlTarget(raw: string): string | undefined {
  if (raw.length > 8192 || /[\s\x00-\x1f\x7f-\x9f\\<>"`{}|\p{Cs}]|%(?![\da-f]{2})/iu.test(raw)) return;
  const authority = /^https?:\/\/([^/?#]+)/i.exec(raw)?.[1];
  const host = authority && /^(?:[a-z\d._~!$&'()*+,;=:%-]+@)?(\[[\da-f:.]+\]|[\p{L}\p{M}\p{N}._-]+)(?::\d+)?$/iu.exec(authority)?.[1];
  if (!host || /^\.|\.\./.test(host)) return;
  try {
    const { protocol, hostname } = new URL(raw);
    if (!hostname || (protocol !== 'http:' && protocol !== 'https:')) return;
    if (/^\d+(?:\.\d+){3}$/.test(hostname) && hostname !== host) return;
    return raw;
  } catch { return; }
}

function terminalTarget(raw: string): string | undefined {
  const wire = raw.replaceAll('\u0e33', '%E0%B8%B3').replaceAll('\u0eb3', '%E0%BA%B3');
  if (raw.length > 8192 || wire.length > 8192 || /[\x00-\x1f\x7f-\x9f]/.test(wire)) return;
  if (wire === raw) return raw;
  try {
    if (new URL(wire).href === new URL(raw).href) return wire;
  } catch { return; }
}

const urlClosers: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>', '"': '"', "'": "'", '“': '”', '‘': '’', '«': '»' };

const urlQuote = /["'“‘«<]/u;
const wordBreak = /[^\S\x00-\x09\x0b-\x1f\x7f-\x9f]/u;
const linkSeparator = /[.,!?;:/…]/u;

function wrappedUrlEnd(source: string, start: number, starts: Map<number, number>): number | undefined {
  let round = 0, square = 0;
  for (let end = start; end < source.length && !wordBreak.test(source[end]!); end++) {
    const char = source[end];
    if (round === 0 && square === 0 && (starts.get(end) ?? start) < start) return end;
    if (char === '(') round++;
    else if (char === '[') square++;
    else if (char === ')' && round > 0) round--;
    else if (char === ']' && square > 0) square--;
  }
}

function bareUrl(raw: string): string {
  let suffix = raw.length;
  while (suffix && ')]},.!?;:'.includes(raw[suffix - 1]!)) suffix--;
  let round = 0, square = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '(') round++;
    else if (raw[i] === '[') square++;
    else if (raw[i] === ')') {
      if (round) round--;
      else if (i >= suffix) return raw.slice(0, i);
    } else if (raw[i] === ']') {
      if (square) square--;
      else if (i >= suffix) return raw.slice(0, i);
    }
  }
  if (/[?#]/.test(raw)) return raw;
  let end = raw.length;
  while (end && '.,!'.includes(raw[end - 1]!)) end--;
  return raw.slice(0, end);
}

function closingDelimiters(source: string) {
  const starts = new Map<number, number>(), ends = new Map<number, number>();
  const pending = new Map<string, number[]>();
  const intrawordApostrophe = /(?<=[\p{L}\p{M}\p{N}\p{Pc}])['’](?=[\p{L}\p{M}\p{N}\p{Pc}])/uy;
  const control = /[\x00-\x09\x0b-\x1f\x7f-\x9f]/u;
  let boundary = true;
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (/[\n\u2028\u2029]/u.test(char)) pending.clear();
    else if (control.test(char)) { pending.delete("'"); pending.delete('’'); }
    if (char === "'" || char === '’') {
      intrawordApostrophe.lastIndex = i;
      if (intrawordApostrophe.test(source) || control.test(source[i + 1] ?? '')) { boundary = false; continue; }
    }
    const start = pending.get(char)?.pop();
    const closer = urlClosers[char];
    const opening: boolean = closer !== undefined && (closer !== char || boundary);
    if (start !== undefined) {
      starts.set(i, start);
      ends.set(start, i);
    } else if (opening && closer !== undefined) {
      const stack = pending.get(closer);
      if (stack) stack.push(i);
      else pending.set(closer, [i]);
    }
    boundary = start !== undefined || opening || wordBreak.test(char) || (boundary && (char === '\t' || linkSeparator.test(char)));
  }
  return { starts, ends };
}

function questionParts(question: string): QuestionPart[] {
  const source = question.replace(/\r\n/g, '\n').replace(
    /(?:\x1b\]|\x9d)[\s\S]*?(?:\x07|\x1b\\|\x9c|$)|(?:\x1b[P^_X]|[\x90\x98\x9e\x9f])[\s\S]*?(?:\x1b\\|\x9c|$)|(?:\x1b\[|\x9b)[0-?]*[ -\/]*(?:[@-~]|[^\n\x1b\x90\x98\x9b\x9d-\x9f]*)|\x1b[ -\/]*[0-~]?/g, '\x00');
  const parts: QuestionPart[] = [];
  const addText = (raw: string) => {
    const text = clean(raw);
    if (text) parts.push({ text });
  };
  const wordEnd = new RegExp(wordBreak.source, 'gu');
  const markdownOpen = /[\x00-\x09\x0b-\x1f\x7f-\x9f]*\(/y;
  const endOfWord = (start: number) => {
    wordEnd.lastIndex = start;
    return wordEnd.exec(source)?.index ?? source.length;
  };
  const { starts, ends } = closingDelimiters(source);
  const afterLink = (after: number, start: number) => {
    while ((starts.get(after) ?? start) < start || linkSeparator.test(source[after] ?? '')) after++;
    return urlClosers[source[after] ?? ''] ? after : endOfWord(after);
  };
  let from = 0, next = 0;
  while (next < source.length) {
    const token = next;
    let start = token, labelEnd: number | undefined;
    while (source[start] === '\t' || urlClosers[source[start] ?? '']) {
      if (source[start] === '[') {
        const close = ends.get(start);
        if (close !== undefined) {
          markdownOpen.lastIndex = close + 1;
          if (markdownOpen.test(source)) { labelEnd = close; break; }
        }
      }
      start++;
    }
    if (labelEnd !== undefined) {
      const targetStart = markdownOpen.lastIndex;
      const targetEnd = ends.get(targetStart - 1);
      if (targetEnd === undefined) {
        let first = targetStart;
        while (/[^\S\n\u2028\u2029]|[\x00-\x09\x0b-\x1f\x7f-\x9f]/u.test(source[first] ?? '')) first++;
        next = endOfWord(first);
        continue;
      }
      const label = source.slice(start + 1, labelEnd);
      const text = clean(label);
      const target = targetStart === labelEnd + 2 && text.trim() && !/[\[\]]/.test(label)
        ? urlTarget(source.slice(targetStart, targetEnd)) : undefined;
      const wire = target && terminalTarget(target);
      if (target && wire) {
        addText(source.slice(from, start));
        parts.push({ text, link: { raw: target, wire } });
        from = targetEnd + 1;
        next = afterLink(from, start);
      } else next = endOfWord(targetEnd + 1);
      continue;
    }
    if (!/^https?:\/\//i.test(source.slice(start, start + 8))) {
      const end = endOfWord(start);
      next = end === start ? end + 1 : end;
      continue;
    }
    const wrapped = wrappedUrlEnd(source, start, starts);
    const end = wrapped ?? endOfWord(start);
    const raw = source.slice(start, end);
    const target = wrapped !== undefined ? urlTarget(raw) : urlQuote.test(source.slice(token, start)) ? undefined : urlTarget(bareUrl(raw));
    const wire = target && terminalTarget(target);
    next = wrapped === undefined ? end : wire ? afterLink(end, start) : endOfWord(end);
    if (!target || !wire) continue;
    addText(source.slice(from, start));
    parts.push({ text: target, link: { raw: target, wire } });
    from = start + target.length;
  }
  addText(source.slice(from));
  return parts;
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

type QuestionCell = { text: string; width: number; link?: QuestionPart };

function chop(cells: QuestionCell[], width: number): QuestionCell[][] {
  const chunks: QuestionCell[][] = [];
  let chunk: QuestionCell[] = [], used = 0;
  for (const cell of cells) {
    if (chunk.length && used + cell.width > width) { chunks.push(chunk); chunk = []; used = 0; }
    chunk.push(cell);
    used += cell.width;
  }
  chunks.push(chunk);
  return chunks;
}

function wrapLines(lines: QuestionCell[][], width: number): QuestionCell[][] {
  const limit = Math.max(1, width);
  const out: QuestionCell[][] = [];
  for (const line of lines) {
    let start = 0;
    while (line[start]?.text === ' ') start++;
    let current = line.slice(0, start), used = start, filled = false;
    if (start === line.length) {
      for (const piece of chop(current, limit)) out.push(piece);
      continue;
    }
    while (start < line.length) {
      const space = line[start]!;
      while (line[start]?.text === ' ') start++;
      if (start === line.length) break;
      let end = start, wordWidth = 0;
      while (end < line.length && line[end]!.text !== ' ') wordWidth += line[end++]!.width;
      const word = line.slice(start, end);
      if (used + Number(filled) + wordWidth <= limit) {
        if (filled) current.push(space);
        for (const cell of word) current.push(cell);
        used += Number(filled) + wordWidth;
      } else {
        const pieces = chop(filled ? word : current.concat(word), limit);
        if (filled) out.push(current);
        current = pieces.pop()!;
        for (const piece of pieces) out.push(piece);
        used = current.reduce((sum, cell) => sum + cell.width, 0);
      }
      filled = true;
      start = end;
    }
    out.push(current);
  }
  return out;
}

export function wrapQuestion(text: string, width: number): string[] {
  const lines = clean(text).split('\n').map(line => Array.from(line, text => ({ text, width: cellWidth(text) })));
  return wrapLines(lines, width).map(line => line.map(cell => cell.text).join(''));
}

function questionCells(parts: QuestionPart[], visibleWidth: AskEditorHost['visibleWidth']): QuestionCell[][] {
  const lines: QuestionCell[][] = [[]];
  let part = 0, end = parts[0]?.text.length ?? 0;
  for (const { segment: text, index } of graphemes.segment(parts.map(part => part.text).join(''))) {
    if (text === '\n') { lines.push([]); continue; }
    while (index >= end) end += parts[++part]!.text.length;
    const link = parts[part]!.link && index + text.length <= end ? parts[part] : undefined;
    lines.at(-1)!.push({ text, width: visibleWidth(text), ...(link ? { link } : {}) });
  }
  return lines;
}

function renderQuestionLine(line: QuestionCell[], width: number, hyperlinks: boolean): string {
  if (width < 1) return '';
  if (line.some(cell => cell.width > width)) return '…';
  let out = '', text = '', visible = false, active: QuestionPart | undefined;
  const flush = () => {
    out += active?.link && visible ? `\x1b]8;;${active.link.wire}\x07${text}\x1b]8;;\x07` : text;
  };
  for (const cell of line) {
    const link = hyperlinks ? cell.link : undefined;
    if (active !== link) { flush(); text = ''; visible = false; active = link; }
    text += cell.text;
    visible ||= cell.width > 0 && cell.text.trim() !== '';
  }
  flush();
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

type AskChoice = number | { typed: string } | undefined;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function normalizeDraft(text: string): string {
  return text.replace(/\r\n?/g, '\n').replaceAll('\t', '    ');
}

function askComponent(question: string, list: string[], assistantText: string | undefined, tui: AskTui, theme: AskTheme, kb: AskKeybindings,
  host: AskEditorHost, done: (value: AskChoice, error?: Error) => void, signal: AbortSignal, editDraft?: EditDraft): AskComponent {
  const parts = questionParts(question);
  let cells: QuestionCell[][] | undefined;
  const questionLines = (width: number) => wrapLines(cells ??= questionCells(parts, host.visibleWidth), width);
  const renderQuestion = (lines: QuestionCell[][], width: number) => {
    const hyperlinks = host.getCapabilities?.().hyperlinks === true;
    return lines.map(line => renderQuestionLine(line, width, hyperlinks));
  };
  let cursor = 0, offset = 0;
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
  const canRead = (data: string) => assistantText !== undefined && !KEYBINDINGS.some(id => kb.matches(data, id));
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
            const back = editing ? 'Esc к полю' : 'Esc к списку';
            const full = `↑↓ PgUp/PgDn · ${back}`;
            out.push(dim(fit(cellWidth(full) <= width ? full : `↑↓ · ${back}`, width)));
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
          if (questionSpace > 0) out.push(...renderQuestion(questionLines(width).slice(0, questionSpace), width));
          if (title) out.push(theme.fg('accent', theme.bold(fit(OWN_ANSWER, width))));
          out.push(...editorLines.slice(start, start + space));
          if (hint) {
            const full = 'Esc к списку · Alt+M агент';
            const editorHint = canRead('\x1bm') && canRead('\x1b[109;3u')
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
        let lines = questionLines(width);
        const title = textRows >= 2;
        const space = textRows - Number(title);
        if (space <= 2 && lines.length > space) {
          const readable = lines.filter(line => line.some(cell => cell.text.trim() !== ''));
          if (readable.length > 0) lines = readable;
        }
        const footer = lines.length > space && space >= 2;
        questionWin = Math.min(space - Number(footer), lines.length);
        questionLastOffset = lines.length - questionWin;
        applyQuestionMoves();
        const below = questionLastOffset - offset;
        if (title) out.push(theme.fg('accent', theme.bold(fit(offset ? `Вопрос · ↑ ещё ${offset} строк` : 'Вопрос', width))));
        out.push(...renderQuestion(lines.slice(offset, offset + questionWin), width));
        if (footer) out.push(dim(fit(below ? `↓ ещё ${below} строк` : '— конец вопроса —', width)));
        else {
          arrows = (offset && !title ? '↑' : '') + (below ? '↓' : '');
          if (lines.length < space) out.push('');
        }
      } else {
        questionWin = 0;
        applyQuestionMoves();
      }
      if (limit > 0) {
        const start = Math.min(list.length - optionRows, Math.max(0, cursor - Math.floor((optionRows - 1) / 2)));
        for (let index = start; index < start + optionRows; index++) {
          const selected = index === cursor;
          const label = clean(list[index]!).replaceAll('\n', ' ');
          const line = fit((selected ? '› ' : '  ') + label, width);
          out.push(selected ? theme.fg('accent', width === 1 ? '›' : line) : line);
        }
      }
      if (hint) {
        if (assistantText === undefined) out.push(dim(fit('↑↓ выбор · ←→ текст · Enter · Esc' + (arrows ? ` · ${arrows}` : ''), width)));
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
        if (kb.matches(data, 'tui.select.cancel')) { reading = false; messageMoves.length = 0; }
        else if (kb.matches(data, 'tui.select.up')) messageMoves.push(-1);
        else if (kb.matches(data, 'tui.select.down')) messageMoves.push(1);
        else if (kb.matches(data, 'tui.select.pageUp')) messageMoves.push('pageUp');
        else if (kb.matches(data, 'tui.select.pageDown')) messageMoves.push('pageDown');
        else return;
      } else if (editing && editor) {
        editorFailure = undefined;
        if (host.matchesKey(data, 'escape')) editing = false;
        else if (host.matchesKey(data, 'alt+m') && canRead(data)) read();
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
      } else if (kb.matches(data, 'tui.select.up')) cursor = (cursor - 1 + list.length) % list.length;
      else if (kb.matches(data, 'tui.select.down')) cursor = (cursor + 1) % list.length;
      else if (kb.matches(data, 'tui.editor.cursorLeft') || kb.matches(data, 'tui.select.pageUp')) questionMoves.push(-1);
      else if (kb.matches(data, 'tui.editor.cursorRight') || kb.matches(data, 'tui.select.pageDown')) questionMoves.push(1);
      else if (kb.matches(data, 'tui.select.confirm')) {
        if (cursor !== list.length - 1) { close(cursor); return; }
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
      }
      else if (kb.matches(data, 'tui.select.cancel')) { close(undefined); return; }
      else if (assistantText !== undefined && kb.matches(data, 'tui.input.tab')) {
        applyQuestionMoves();
        questionWin = undefined;
        read();
      } else return;
      updateFocus();
      invalidate();
      tui.requestRender();
    },
    invalidate,
  };
}

export function registerAsk(pi: { registerTool(tool: AskTool): void; events?: AskEvents },
  onAnswer?: (d: { question: string; options: string[]; answer: string }) => Promise<void>,
  check?: (d: { toolCallId: string; question: string; options: string[]; file?: string }) => Promise<{ chosen: string; reason: string } | undefined> | undefined,
  editDraft?: EditDraft): void {
  let explained = false;
  pi.registerTool({
    name: 'mypi_ask',
    label: 'mypi ask',
    description: 'Ask the engineer one question and wait for the answer. options: 2–4 short labels, the recommended one first; the tool marks it «(рекомендую)» and adds «Не понимаю вопрос — поясни» and «Свой ответ» for a typed answer. Write question as short paragraphs separated by a blank line: the facts first, then one line of reasoning per option; the engineer may read it on a phone-sized screen. Returns {"answer","custom"}; {"answer":null,"explain":true} when the engineer does not understand the question — not an answer and not a cancel: record nothing and call mypi_ask again for the same decision with the same options, the question rewritten in plain words: the context, each term explained, what each option leads to for the engineer, and the recommendation; {"answer":null,"cancelled":true} when the engineer cancels — then stop; record no answer to it. Only when the project turns the question check on (questionCheckThreshold below 1 in flow.json), a noise question may return without asking: {answer, custom:false, decidedBy:"question-check", reason} — proceed with that answer and list it as «решено без вас» or «принято без вас» (docs/PIPELINE.md); the re-ask after explain is always shown.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'The question: short paragraphs separated by a blank line — the facts, then one line per option' },
        options: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4, description: 'Option labels, the recommended one first' },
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
      const done = (details: AskDetails) => ({ content: [{ type: 'text' as const, text: JSON.stringify(details) }], details });
      const file = ctx.sessionManager?.getSessionFile();
      const pending = skip ? undefined : check?.({ toolCallId, question: params.question, options: params.options, ...(file === undefined ? {} : { file }) });
      if (pending !== undefined) {
        const taken = await pending.catch(() => undefined);
        if (taken !== undefined) return done({ answer: taken.chosen, custom: false, decidedBy: 'question-check', reason: taken.reason });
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
              askComponent(params.question, list, assistantText, tui, theme, kb, host, (value, error) => {
                try { finish(value); } catch { error ??= new Error('mypi_ask could not close the question panel'); }
                if (error) reject(error);
              }, signal, editDraft), { blocked: { kind: 'question', message: 'mypi_ask' } }).then(resolve, reject);
          });
        };
        const choice = await choose();
        if (choice === undefined) return cancelled;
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
