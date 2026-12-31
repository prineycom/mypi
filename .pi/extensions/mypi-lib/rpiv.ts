import { stripVTControlCharacters } from 'node:util';

export interface AskParams {
  question: string;
  options: string[];
  header?: string;
  descriptions?: string[];
  multiSelect?: boolean;
  requireHuman?: boolean;
}

export interface AskTui { terminal: { rows: number; columns: number }; requestRender(): void }

export interface AskTheme { fg(color: string, text: string): string; bold(text: string): string }

export interface AskEvents { emit(channel: string, data: unknown): void }

export interface AskKeybindings { matches(data: string, id: string): boolean }

export interface AskComponent { render(width: number): string[]; handleInput?(data: string): void; invalidate(): void; capturesViewportInput?: boolean }

export interface AskContext {
  hasUI: boolean;
  mode?: string;
  sessionManager?: { getSessionFile(): string | undefined; getSessionId?(): string };
  ui: {
    select(title: string, options: string[], opts?: { signal?: AbortSignal }): Promise<string | undefined>;
    input(title: string, placeholder?: string, opts?: { signal?: AbortSignal }): Promise<string | undefined>;
    custom?<T>(factory: (tui: AskTui, theme: AskTheme, keybindings: AskKeybindings, done: (value: T) => void) => AskComponent,
      options?: { overlay?: boolean; overlayOptions?: { width?: string; maxHeight?: string; anchor?: string }; blocked?: { kind: 'question'; message: string } }): Promise<T>;
  };
}

export type AskAnswer = { answer: string; custom: boolean; notes?: string }
  | { multiSelect: true; selected: string[]; answer: string | null; custom: boolean; notes?: string };

export const OWN_WORD = 'Своё слово';
export const EXPLAIN = 'Не понимаю вопрос — поясни';

export interface RpivQuestion {
  question: string;
  header: string;
  options: { label: string; description: string }[];
  multiSelect: boolean;
}

export interface RpivTool {
  execute(toolCallId: string, params: { questions: [RpivQuestion] }, signal: AbortSignal | undefined, onUpdate: unknown, ctx: AskContext):
    Promise<{ details?: unknown; isError?: boolean }>;
}

export async function composeRpiv(factory: unknown): Promise<RpivTool> {
  if (typeof factory !== 'function') throw new Error('RPIV: missing public extension factory');
  const definitions: unknown[] = [];
  const ignore = () => () => {};
  await factory({
    registerTool: (definition: unknown) => { definitions.push(definition); },
    on: ignore,
    events: { on: ignore, emit: () => {} },
  });
  const tool = definitions[0] as Partial<RpivTool> & { name?: unknown; exposure?: unknown } | undefined;
  if (definitions.length !== 1 || tool?.name !== 'ask_user_question' || tool.exposure !== 'model-only' || typeof tool.execute !== 'function') {
    throw new Error('RPIV: incompatible ask_user_question definition');
  }
  return { execute: tool.execute };
}

export async function runRpiv(tool: RpivTool, toolCallId: string, question: RpivQuestion, signal: AbortSignal,
  onUpdate: unknown, ctx: AskContext, isCurrent: () => boolean, events: AskEvents): Promise<unknown> {
  const live = () => {
    signal.throwIfAborted();
    if (!isCurrent()) throw new DOMException('Stale RPIV question', 'AbortError');
  };
  live();
  const { ui } = ctx;
  if (ctx.mode !== 'tui' || typeof ui.custom !== 'function') throw new Error('RPIV: Pi custom UI is unavailable');
  const cancelled = { answers: [], cancelled: true };
  const unavailable = async () => { throw new Error('RPIV: Pi custom UI did not complete'); };
  let waiting = false;
  let completed = false;
  const custom: NonNullable<AskContext['ui']['custom']> = async <T>(
    factory: (tui: AskTui, theme: AskTheme, keys: AskKeybindings, finish: (value: T) => void) => AskComponent,
    options?: Parameters<NonNullable<AskContext['ui']['custom']>>[1],
  ): Promise<T> => {
    live();
    if (!waiting) {
      waiting = true;
      events.emit('herdr:blocked', { active: true, label: 'mypi_ask' });
    }
    const cancellation = cancelled as T;
    let dismiss: (() => void) | undefined;
    let resolveAbort!: (value: T) => void;
    const aborted = new Promise<T>(resolve => { resolveAbort = resolve; });
    const abort = () => { dismiss?.(); resolveAbort(cancellation); };
    let closed = false;
    signal.addEventListener('abort', abort, { once: true });
    try {
      live();
      const mounted = ui.custom!<T>((tui, theme, keys, finish) => {
        if (closed || signal.aborted || !isCurrent()) {
          finish(cancellation);
          return { render: () => [], invalidate() {} };
        }
        let finished = false;
        const close = (value: T) => {
          if (finished) return;
          finished = true;
          finish(value);
        };
        dismiss = () => close(cancellation);
        return factory(tui, theme, keys, value => {
          if (finished) return;
          if (signal.aborted || !isCurrent()) { close(cancellation); return; }
          completed = true;
          close(value);
        });
      }, options);
      return await Promise.race([mounted, aborted]);
    } finally {
      closed = true;
      signal.removeEventListener('abort', abort);
      dismiss?.();
    }
  };
  try {
    const result = await tool.execute(toolCallId, { questions: [question] }, signal, onUpdate,
      { ...ctx, ui: { ...ui, custom, select: unavailable, input: unavailable } });
    live();
    const details = result.details as { cancelled?: unknown; error?: unknown } | undefined;
    if (typeof details?.error === 'string') throw new Error('RPIV: ' + details.error);
    if (result.isError || !completed) throw new Error('RPIV: questionnaire did not complete');
    return details?.cancelled === true ? cancelled : details;
  } finally {
    if (waiting) events.emit('herdr:blocked', { active: false });
  }
}

const NOTES = 'Заметки:';
const SUBMIT = 'Отправить ответы';
const RESERVED = new Set(['Other', 'Type something.', 'Next', 'Введите что-нибудь.', 'Далее', 'Отмена', OWN_WORD, NOTES, SUBMIT, EXPLAIN]
  .map(label => label.toLowerCase()));
const HINT = `Чтобы попросить пояснение, введите в своём ответе ровно „${EXPLAIN}“ без отметок и заметки`;
const CANCELLED = { answer: null, cancelled: true } as const;
const EXPLAINED = { answer: null, explain: true } as const;

function displayText(text: string): string {
  return stripVTControlCharacters(text).replace(/\r\n/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').replace(/\t/g, '  ');
}

export function prepareRpiv(params: AskParams): RpivQuestion {
  const { options, descriptions } = params;
  const question = displayText(params.question);
  const originals = options.map(displayText);
  if (!question.trim() || options.length < 2 || options.length > 4 || originals.some(label => !label.trim())) {
    throw new Error('RPIV: a question and 2–4 non-blank options are required');
  }
  if (descriptions !== undefined && descriptions.length !== options.length) throw new Error('RPIV: descriptions must match options');
  const multiSelect = params.multiSelect === true && params.requireHuman !== true;
  const explainInList = !multiSelect && options.length < 4;
  const heading = displayText(params.header ?? '');
  const longHeader = heading.length > 16 || heading.includes('\n');
  const labels = originals.map(text => text.trim());
  const styled = labels.map((label, i) => label + (i === 0 ? ' (рекомендую)' : ''));
  const used = new Set([...labels, ...styled, ...RESERVED]);
  const rows = styled.map((label, i) => {
    const original = originals[i]!;
    const plain = labels[i]!;
    const numbered = label.length > 60 || original.includes('\n') || RESERVED.has(plain.toLowerCase())
      || labels.indexOf(plain) !== labels.lastIndexOf(plain) || styled.indexOf(label) !== styled.lastIndexOf(label);
    if (numbered) {
      const suffix = i === 0 ? ' (рекомендую)' : '';
      let short = `Вариант ${i + 1}`;
      while (used.has(short) || used.has(short + suffix)) short += '.';
      used.add(short + suffix);
      label = short + suffix;
    }
    const description = displayText(descriptions?.[i] ?? '');
    return { label, description: numbered && description.trim() ? original + '\n\n' + description : description.trim() ? description : original };
  });
  if (explainInList) rows.push({ label: EXPLAIN, description: 'Покажи тот же выбор простыми словами.' });
  return { question: (longHeader ? `Вопрос: ${heading}\n\n` : '') + question + (explainInList ? '' : '\n\n' + HINT),
    header: longHeader || !heading.trim() ? 'Вопрос' : heading, options: rows, multiSelect };
}

export function readRpiv(question: RpivQuestion, options: string[], value: unknown): AskAnswer | typeof CANCELLED | typeof EXPLAINED {
  const invalid = () => { throw new Error('RPIV: incompatible questionnaire result'); };
  const details = value as { cancelled?: unknown; error?: unknown; answers?: unknown; unanswered?: unknown; globalNote?: unknown } | null;
  if (details?.error !== undefined) return invalid();
  if (details?.cancelled === true) return CANCELLED;
  if (details?.cancelled !== false || details.unanswered !== undefined || details.globalNote !== undefined
    || !Array.isArray(details.answers) || details.answers.length !== 1) return invalid();
  const entry = details.answers[0] as { questionIndex?: unknown; question?: unknown; kind?: unknown; answer?: unknown; selected?: unknown; notes?: unknown } | null;
  if (entry?.questionIndex !== 0 || entry.question !== question.question || (entry.notes !== undefined && typeof entry.notes !== 'string')) return invalid();
  const notes = typeof entry.notes === 'string' && entry.notes.trim() ? { notes: entry.notes } : {};
  const answer = entry.answer;
  const explainInList = !question.multiSelect && options.length < 4;
  if (question.multiSelect) {
    if (entry.kind !== 'multi' || !Array.isArray(entry.selected) || (answer !== null && typeof answer !== 'string')) return invalid();
    const indices = new Set<number>();
    for (const label of entry.selected) {
      const index = question.options.findIndex(option => option.label === label);
      if (index < 0 || index >= options.length) return invalid();
      indices.add(index);
    }
    if (indices.size === 0) return answer === EXPLAIN && notes.notes === undefined ? EXPLAINED : CANCELLED;
    const text = typeof answer === 'string' && answer.trim() ? answer : null;
    return { multiSelect: true, selected: options.filter((_, i) => indices.has(i)), answer: text, custom: text !== null, ...notes };
  }
  if (entry.selected !== undefined || typeof answer !== 'string') return invalid();
  if (entry.kind === 'custom') {
    if (!explainInList && answer === EXPLAIN && notes.notes === undefined) return EXPLAINED;
    return answer.trim() ? { answer, custom: true, ...notes } : CANCELLED;
  }
  if (entry.kind !== 'option') return invalid();
  const index = question.options.findIndex(option => option.label === answer);
  if (explainInList && index === options.length) return EXPLAINED;
  return index >= 0 && index < options.length ? { answer: options[index]!, custom: false, ...notes } : invalid();
}

async function rpcQuestion(question: RpivQuestion, ctx: AskContext, signal: AbortSignal, isCurrent: () => boolean, events: AskEvents): Promise<unknown> {
  const live = () => {
    signal.throwIfAborted();
    if (!isCurrent()) throw new DOMException('Stale RPIV question', 'AbortError');
  };
  live();
  const title = `[${question.header}] ${question.question}`;
  const labels = question.options.map(({ label, description }, i) => `${i + 1}. ${label}\n${description}`);
  const checked = new Set<number>();
  let text: string | null = null;
  let notes: string | undefined;
  const result = (kind: string, answer: string | null, extra = {}) => ({ cancelled: false,
    answers: [{ questionIndex: 0, question: question.question, kind, answer, ...extra, ...(notes === undefined ? {} : { notes }) }] });
  events.emit('herdr:blocked', { active: true, label: 'mypi_ask' });
  try {
    for (;;) {
      live();
      const rows = question.multiSelect ? labels.map((label, i) => (checked.has(i) ? '[✓] ' : '[ ] ') + label) : labels;
      const selected = await ctx.ui.select(title, [...rows, OWN_WORD, NOTES, ...(question.multiSelect ? [SUBMIT] : [])], { signal });
      live();
      if (selected === undefined) return { cancelled: true };
      if (selected === OWN_WORD || selected === NOTES) {
        const typed = await ctx.ui.input(`${title}\n\n${labels.join('\n\n')}\n\n${selected}`, undefined, { signal });
        live();
        if (typed === undefined) return { cancelled: true };
        if (selected === NOTES) notes = typed.trim() ? typed : undefined;
        else if (!question.multiSelect) return result('custom', typed);
        else text = typed.trim() ? typed : null;
        continue;
      }
      if (question.multiSelect && selected === SUBMIT) return result('multi', text, { selected: [...checked].map(i => question.options[i]!.label) });
      const index = rows.indexOf(selected);
      if (index < 0) throw new Error('RPIV RPC: the client did not return an offered row');
      if (!question.multiSelect) return result('option', question.options[index]!.label);
      if (!checked.delete(index)) checked.add(index);
    }
  } finally {
    events.emit('herdr:blocked', { active: false });
  }
}

export async function askRpiv(tool: RpivTool, toolCallId: string, question: RpivQuestion, options: string[], signal: AbortSignal,
  update: unknown, ctx: AskContext, isCurrent: () => boolean, events: AskEvents) {
  const details = ctx.mode === 'rpc' ? await rpcQuestion(question, ctx, signal, isCurrent, events)
    : await runRpiv(tool, toolCallId, question, signal, update, ctx, isCurrent, events);
  return readRpiv(question, options, details);
}
