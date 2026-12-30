export type ListAction = 'up' | 'down' | 'questionBack' | 'questionForward' | 'cancel' | 'confirm' | 'read' | 'toggle';
export interface ListState { cursor: number; marked: Set<number> }

type ListOutcome = { kind: 'question'; direction: -1 | 1 } | { kind: 'read' | 'cancel' | 'explain' | 'edit' }
  | { kind: 'submit'; indices: number[] };

export function resolveListAction(matches: readonly ListAction[], canRead: boolean, independentConfirm: boolean): ListAction | undefined {
  const earlier = (['up', 'down', 'questionBack', 'questionForward', 'cancel'] as const).find(action => matches.includes(action));
  if (earlier) return earlier;
  const confirms = matches.includes('confirm');
  if (canRead && matches.includes('read') && (!confirms || independentConfirm)) return 'read';
  if (confirms) return 'confirm';
  if (matches.includes('toggle')) return 'toggle';
}

export function stepList(state: ListState, count: number, action: ListAction | undefined): { state: ListState; outcome?: ListOutcome } {
  switch (action) {
    case 'up': case 'down': {
      const size = count + 2;
      return { state: { ...state, cursor: (state.cursor + (action === 'up' ? -1 : 1) + size) % size } };
    }
    case 'toggle': {
      if (state.cursor >= count) return { state };
      const marked = new Set(state.marked);
      if (!marked.delete(state.cursor)) marked.add(state.cursor);
      return { state: { ...state, marked } };
    }
    case 'confirm':
      if (state.cursor === count) return { state, outcome: { kind: 'explain' } };
      if (state.cursor === count + 1) return { state, outcome: { kind: 'edit' } };
      return state.marked.size ? { state, outcome: { kind: 'submit', indices: [...state.marked].sort((a, b) => a - b) } } : { state };
    case 'questionBack': case 'questionForward': return { state, outcome: { kind: 'question', direction: action === 'questionBack' ? -1 : 1 } };
    case 'read': case 'cancel': return { state, outcome: { kind: action } };
    default: return { state };
  }
}
