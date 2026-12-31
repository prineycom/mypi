import type { AskComponent, AskContext, AskEvents, AskKeybindings, AskTheme, AskTui } from './ask.js';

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
