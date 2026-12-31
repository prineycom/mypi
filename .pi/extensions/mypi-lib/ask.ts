import { askRpiv, prepareRpiv } from './rpiv.js';
import type { AskAnswer, AskContext, AskEvents, AskParams, RpivTool } from './rpiv.js';

type AskError = 'no-ui' | 'rpiv-unavailable' | 'rpiv-conflict' | 'invalid-call-id' | 'session-unavailable' | 'question-active' | 'dialog-failed' | 'journal-failed';
export type AskDetails = AskAnswer | { answer: null; cancelled: true } | { answer: null; error: AskError; message?: string } | { answer: null; explain: true }
  | { answer: string; custom: false; decidedBy: 'question-check'; reason: string };

export interface AskTool {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  executionMode: 'sequential';
  prepareLoadout(loadout: { declared: readonly { name: string }[] }): { hiddenDeclarations: string[] } | undefined;
  execute(toolCallId: string, params: AskParams, signal: AbortSignal | undefined, onUpdate: unknown, ctx: AskContext):
    Promise<{ content: { type: 'text'; text: string }[]; details: AskDetails; isError?: boolean }>;
}

export const RPIV_CONFLICT = 'RPIV: ask_user_question is registered separately. Disable that registration and reload Pi.';
const RPIV_TOOL = 'ask_user_question';
const ASK_TOOL = 'mypi_ask';

type AskVerdict = { chosen: string; reason: string };
interface AskBinding {
  tool: RpivTool | Error;
  conflict(): boolean;
  bind(ctx: AskContext): { signal: AbortSignal; isCurrent(): boolean;
    check(call: string, params: AskParams, file: string | undefined, signal: AbortSignal): Promise<AskVerdict | undefined>;
    onAnswer(call: string, params: AskParams, answer: AskAnswer, signal: AbortSignal): Promise<void> } | undefined;
}

function result(details: AskDetails) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(details) }], details };
}

function askError(error: AskError, message?: string) {
  return { ...result({ answer: null, error, ...(message === undefined ? {} : { message }) }), isError: true };
}

function journalFailed() {
  return askError('journal-failed', 'The decision was not confirmed in the journal. Check the journal before proceeding; do not retry the write blindly.');
}

export function registerAsk(pi: { registerTool(tool: AskTool): void; events: AskEvents }, binding: AskBinding): void {
  let activeCall: symbol | undefined;
  let repeat: { session: AbortSignal; options: string[] } | undefined;
  pi.registerTool({
    name: ASK_TOOL,
    label: 'mypi ask',
    description: 'Ask the engineer one question with 2–4 options, the recommendation first. Write short paragraphs: facts, then the consequences of each option. TUI uses the stock RPIV panel; RPC uses Pi dialogs. Use multiSelect only for compatible choices and requireHuman:true for approvals. Only the expected explicit single-option answer from the engineer in this session (custom:false, no notes, multiSelect or decidedBy) can approve. For two or three single choices, «Не понимаю вопрос — поясни» is a list item; with four choices or a set, enter that exact phrase alone as custom text, without selections or a note. On {answer:null,explain:true}, record nothing and ask again with the same options in plain words. On cancellation or error, stop the workflow: record no new answer, do not advance or try another channel, and follow the current skill’s stop cleanup and reporting rules. An automatic question-check answer has decidedBy:"question-check" and a reason; report it as decided without asking, not as the engineer’s decision.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'The question: short paragraphs separated by a blank line — the facts, then one line per option' },
        options: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4, description: 'Option labels, the recommended one first' },
        header: { type: 'string', description: 'Short question heading' },
        descriptions: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4, description: 'One description per option in the same order' },
        multiSelect: { type: 'boolean', description: 'Allow a set only for compatible options, never for approvals' },
        requireHuman: { type: 'boolean', description: 'Require an explicit human choice for approvals; always single-select' },
      },
      required: ['question', 'options'],
      additionalProperties: false,
    },
    executionMode: 'sequential',
    prepareLoadout: ({ declared }) => declared.some(tool => tool.name === RPIV_TOOL) ? { hiddenDeclarations: [RPIV_TOOL] } : undefined,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      if (!ctx.hasUI) return askError('no-ui');
      if (binding.conflict()) return askError('rpiv-conflict', RPIV_CONFLICT);
      if (binding.tool instanceof Error) return askError('rpiv-unavailable', binding.tool.message);
      const cancelled = result({ answer: null, cancelled: true });
      if (signal?.aborted) return cancelled;
      if (typeof toolCallId !== 'string' || !toolCallId.trim()) return askError('invalid-call-id', 'mypi_ask needs a non-blank tool call ID.');
      const bound = binding.bind(ctx);
      if (bound === undefined) return askError('session-unavailable', 'mypi_ask needs a registered, current Pi session.');
      if (activeCall !== undefined) return askError('question-active', 'A mypi question is already in progress.');
      const active = signal === undefined ? bound.signal : AbortSignal.any([signal, bound.signal]);
      const token = activeCall = Symbol();
      const current = () => activeCall === token && !active.aborted && bound.isCurrent();
      const call = `${ASK_TOOL}:${toolCallId}`;
      try {
        if (!current()) return cancelled;
        const skip = repeat?.session === bound.signal && repeat.options.length === params.options.length
          && repeat.options.every((option, i) => option === params.options[i]);
        repeat = undefined;
        const question = prepareRpiv(params);
        if (!skip && !question.multiSelect && params.requireHuman !== true) {
          let taken: AskVerdict | undefined;
          try { taken = await bound.check(call, params, ctx.sessionManager?.getSessionFile(), active); } catch {
            return current() ? journalFailed() : cancelled;
          }
          if (!current()) return cancelled;
          if (taken !== undefined) {
            return result({ answer: taken.chosen, custom: false, decidedBy: 'question-check', reason: taken.reason });
          }
        }
        const details = await askRpiv(binding.tool, toolCallId, question, params.options, active, onUpdate, ctx, current, pi.events);
        if (!current() || 'cancelled' in details) return cancelled;
        if ('explain' in details) {
          repeat = { session: bound.signal, options: [...params.options] };
          return result(details);
        }
        try { await bound.onAnswer(call, params, details, active); } catch {
          return current() ? journalFailed() : cancelled;
        }
        return current() ? result(details) : cancelled;
      } catch (error) {
        return current() ? askError('dialog-failed', error instanceof Error ? error.message : String(error)) : cancelled;
      } finally {
        if (activeCall === token) activeCall = undefined;
      }
    },
  });
}
