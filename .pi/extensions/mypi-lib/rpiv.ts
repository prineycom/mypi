import type { AskContext } from './ask.js';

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
