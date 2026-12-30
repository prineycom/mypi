import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveListAction, stepList } from '../../.pi/extensions/mypi-lib/ask-list.js';
import type { ListAction } from '../../.pi/extensions/mypi-lib/ask-list.js';

test('one list event has one owner', () => {
  const cases = [
    { name: 'navigation over marking', matches: ['toggle', 'down'], read: false, independent: false, action: 'down' },
    { name: 'up over down', matches: ['down', 'up'], read: false, independent: false, action: 'up' },
    { name: 'back before forward', matches: ['questionForward', 'questionBack'], read: false, independent: false, action: 'questionBack' },
    { name: 'scrolling over cancellation', matches: ['cancel', 'questionForward'], read: false, independent: false, action: 'questionForward' },
    { name: 'cancellation over confirmation and reading', matches: ['confirm', 'read', 'cancel'], read: true, independent: true, action: 'cancel' },
    { name: 'shared input with separate confirmation', matches: ['confirm', 'read'], read: true, independent: true, action: 'read' },
    { name: 'shared input without separate confirmation', matches: ['read', 'confirm'], read: true, independent: false, action: 'confirm' },
    { name: 'reader is unavailable', matches: ['read', 'confirm'], read: false, independent: true, action: 'confirm' },
    { name: 'an unassigned event does not confirm', matches: [], read: true, independent: true, action: undefined },
    { name: 'marking needs a match', matches: ['toggle'], read: false, independent: false, action: 'toggle' },
    { name: 'confirmation over marking', matches: ['toggle', 'confirm'], read: true, independent: false, action: 'confirm' },
  ] as const satisfies readonly { name: string; matches: readonly ListAction[]; read: boolean; independent: boolean; action: ListAction | undefined }[];
  assert.deepEqual(cases.map(c => [c.name, resolveListAction(c.matches, c.read, c.independent)]), cases.map(c => [c.name, c.action]));
});

test('only marked positions form the answer', () => {
  type Outcome = ReturnType<typeof stepList>['outcome'];
  type Transition = [ListAction | undefined, number, number[], Outcome?];
  const cases: { count: number; steps: Transition[] }[] = [
    { count: 2, steps: [
      ['confirm', 0, []], ['up', 3, []], ['toggle', 3, []], ['confirm', 3, [], { kind: 'edit' }],
      ['up', 2, []], ['toggle', 2, []], ['confirm', 2, [], { kind: 'explain' }], ['up', 1, []], ['toggle', 1, [1]],
      ['down', 2, [1]], ['confirm', 2, [1], { kind: 'explain' }], ['down', 3, [1]], ['confirm', 3, [1], { kind: 'edit' }],
      ['down', 0, [1]], ['confirm', 0, [1], { kind: 'submit', indices: [1] }],
    ] },
    { count: 3, steps: [
      ['up', 4, []], ['up', 3, []], ['up', 2, []], ['toggle', 2, [2]], ['up', 1, [2]], ['toggle', 1, [1, 2]],
      ['up', 0, [1, 2]], ['confirm', 0, [1, 2], { kind: 'submit', indices: [1, 2] }],
      ['down', 1, [1, 2]], ['toggle', 1, [2]], ['confirm', 1, [2], { kind: 'submit', indices: [2] }],
      ['read', 1, [2], { kind: 'read' }], ['questionBack', 1, [2], { kind: 'question', direction: -1 }],
      ['questionForward', 1, [2], { kind: 'question', direction: 1 }], [undefined, 1, [2]], ['cancel', 1, [2], { kind: 'cancel' }],
    ] },
    { count: 4, steps: [
      ['up', 5, []], ['up', 4, []], ['up', 3, []], ['toggle', 3, [3]], ['up', 2, [3]], ['toggle', 2, [2, 3]],
      ['up', 1, [2, 3]], ['toggle', 1, [1, 2, 3]], ['up', 0, [1, 2, 3]], ['toggle', 0, [0, 1, 2, 3]],
      ['confirm', 0, [0, 1, 2, 3], { kind: 'submit', indices: [0, 1, 2, 3] }],
    ] },
  ];
  for (const { count, steps } of cases) {
    let state = { cursor: 0, marked: new Set<number>() };
    const snapshots: { outcome: Outcome; expected: Outcome }[] = [];
    for (const [action, cursor, marked, outcome] of steps) {
      const previous = { ...state, marked: new Set(state.marked) };
      const next = stepList(state, count, action);
      assert.deepEqual(state, previous, `${count} choices: ${action} must not change the previous state`);
      assert.deepEqual(next, { state: { cursor, marked: new Set(marked) }, ...(outcome === undefined ? {} : { outcome }) }, `${count} choices: ${action}`);
      snapshots.push({ outcome: next.outcome, expected: outcome });
      state = next.state;
    }
    for (const { outcome, expected } of snapshots) assert.deepEqual(outcome, expected);
  }
});
