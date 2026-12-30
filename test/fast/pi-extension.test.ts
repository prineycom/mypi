import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODEMODE_GUIDELINE, editDraftFile, install, isEscape } from '../../.pi/extensions/mypi-lib/install.js';
import type { RunCli } from '../../.pi/extensions/mypi-lib/install.js';
import { cellWidth, DraftCleanupError, wrapQuestion } from '../../.pi/extensions/mypi-lib/ask.js';
import { runtimeDir } from '../../.pi/extensions/mypi-lib/runtime-dir.js';
import { childFrame, frame, parentFrame, peerFrame, startFrame } from '../../src/modules/events/public.js';
import { pointerLine } from '../../src/shared/switch-pointer.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const description = 'Local mypi tools for projects, tasks, history and knowledge. No automatic initialization or writes.';
const cli = join(root, 'dist/src/cli/main.js');
const reg = (id: string, ...extra: string[]) => ['node', [cli, 'session', 'register', '--agent', 'pi', '--pid', String(process.pid), '--native-id', id, ...extra], { cwd: root, timeout: 5000 }];
const serve = async () => ({ close: async () => {} });
const pair = [['herdr:blocked', { active: true, label: 'mypi_ask' }], ['herdr:blocked', { active: false }]];
const warm = (key: string) => ['node', [cli, 'warmup', '-s', key], { cwd: root, timeout: 5000 }];

function stub() {
  const handlers = new Map<string, (event: any, ctx: any) => Promise<unknown> | unknown>();
  const servers: { name: string; config: any }[] = [], removed: string[] = [], calls: unknown[][] = [], sent: unknown[][] = [];
  const notes: [string, string][] = [];
  const emits: unknown[][] = [];
  const statuses: [string, string | undefined][] = [];
  const inputs: ((data: string) => { consume?: boolean; data?: string } | undefined)[] = [];
  const terminal = { unsubscribed: 0 };
  const commands = new Map<string, { description: string; handler: (args: string, ctx: any) => Promise<void>; getArgumentCompletions?: (prefix: string) => Promise<unknown> }>();
  const tools = new Map<string, any>();
  const registration = () => ({ code: 0, killed: false, stdout: JSON.stringify({ key: state.key, registered: true }) + '\n', stderr: '' });
  const state = { id: 's1', key: 'global', idle: true, name: undefined as string | undefined, file: undefined as string | undefined, header: null as { parentSession?: string } | null, leaf: null as string | null,
    result: (_command: string, args: string[]): unknown => args[1] === 'session' ? registration() : { code: 0, killed: false, stdout: '', stderr: '' } };
  const api = {
    getSettings() { return { externalEditor: 'configured -f' }; },
    on(name: string, handler: (event: any, ctx: any) => Promise<unknown> | unknown) { handlers.set(name, handler); },
    registerMcpServer(name: string, config: unknown) { servers.push({ name, config }); },
    unregisterMcpServer(name: string) { removed.push(name); },
    registerCommand(name: string, command: { description: string; handler: (args: string, ctx: any) => Promise<void>; getArgumentCompletions?: (prefix: string) => Promise<unknown> }) { commands.set(name, command); },
    async exec(command: string, args: string[], options: unknown) { calls.push([command, args, options]); return state.result(command, args); },
    sendUserMessage(content: string, options?: unknown) { sent.push([content, options]); },
    registerTool(tool: any) { tools.set(tool.name, tool); },
    events: { emit(channel: string, data: unknown) { emits.push([channel, data]); }, on() {} },
  };
  const ctx = { hasUI: true, ui: { notify(message: string, level: string) { notes.push([message, level]); },
    setStatus(key: string, text: string | undefined) { statuses.push([key, text]); },
    onTerminalInput(handler: (data: string) => { consume?: boolean; data?: string } | undefined) {
      inputs.push(handler);
      return () => { terminal.unsubscribed++; };
    } },
    isIdle: () => state.idle,
    sessionManager: { getSessionId: () => state.id, getSessionName: () => state.name, getSessionFile: () => state.file, getHeader: () => state.header, getLeafId: () => state.leaf } };
  const start = async (reason: string) => { await handlers.get('session_start')?.({ reason }, ctx); };
  const stop = async (reason: string) => { await handlers.get('session_shutdown')?.({ reason }, ctx); };
  const turn = async () => {
    const event = { systemPromptOptions: { sections: {} as Record<string, string> } };
    await handlers.get('before_agent_start')?.(event, ctx);
    return event.systemPromptOptions.sections;
  };
  const options = async (toolGuidelines?: Record<string, string[]>) => {
    const event = { systemPromptOptions: { sections: {} as Record<string, string>, ...(toolGuidelines ? { toolGuidelines } : {}) } };
    await handlers.get('before_agent_start')?.(event, ctx);
    return event.systemPromptOptions as { sections: Record<string, string>; toolGuidelines?: Record<string, string[]> };
  };
  return { api: api as never, handlers, commands, tools, ctx, servers, removed, calls, sent, notes, statuses, inputs, terminal, state, start, stop, turn,
    options, registration, emits };
}

test('pi extension registers mypi MCP with the session id and loads warmup into every turn', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  assert.equal(pi.servers.length, 0);
  assert.deepEqual(pi.calls, []);
  assert.deepEqual([...pi.handlers.keys()].sort(), ['agent_before_settle', 'agent_end', 'agent_settled', 'agent_start', 'before_agent_start', 'input', 'session_shutdown', 'session_start', 'ui_prompt_start']);
  assert.deepEqual([...pi.commands.keys()], ['open', 'inbox', 'flow', 'epic', 'grill']);
  assert.deepEqual([...pi.tools.keys()], ['mypi_ask']);
  assert.deepEqual(await pi.turn(), {});
  pi.state.result = (_command, args) => args[1] === 'session' ? pi.registration() : { code: 0, killed: false, stdout: '# mypi warmup: global\n', stderr: '' };
  await pi.start('startup');
  assert.deepEqual(pi.servers, [{ name: 'mypi', config: { command: 'node', args: [join(root, 'dist/src/mcp/main.js')], cwd: root,
    env: { PI_SESSION_ID: 's1' }, description, exposure: 'codemode', toolExposure: { projects: 'direct', warmup: 'direct', archive_search: 'direct' } } }]);
  assert.deepEqual(pi.calls, [reg('s1'), warm('global')]);
  const options = await pi.options();
  assert.deepEqual(options.toolGuidelines, { codemode: [CODEMODE_GUIDELINE] });
  assert.equal(options.sections.mypi_context, '# mypi warmup: global\n');
  assert.equal((await pi.turn()).mypi_context, '# mypi warmup: global\n');
  assert.equal((await pi.turn()).mypi_context, '# mypi warmup: global\n');
  assert.equal(pi.calls.length, 2);
  await pi.start('reload');
  assert.equal(pi.servers.length, 1);
  assert.deepEqual(pi.removed, []);
  assert.equal(pi.calls.length, 3);
  assert.deepEqual(pi.calls[2], reg('s1'));
  pi.state.id = 's2';
  pi.state.key = 'MP-12';
  pi.state.result = (_command, args) => args[1] === 'session' ? pi.registration() : { code: 0, killed: false, stdout: '# mypi warmup: MP-1 (one/project)\n', stderr: '' };
  await pi.start('new');
  assert.deepEqual(pi.removed, ['mypi']);
  assert.deepEqual(pi.servers.map(server => server.config.env), [{ PI_SESSION_ID: 's1' }, { PI_SESSION_ID: 's2' }]);
  assert.deepEqual(pi.calls.slice(3), [reg('s2'), warm('MP-12')]);
  assert.equal((await pi.turn()).mypi_context, '# mypi warmup: MP-1 (one/project)\n');
});

test('pi extension adds the codemode await guideline to every turn', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  const fresh = await pi.options();
  assert.deepEqual(fresh.toolGuidelines, { codemode: [CODEMODE_GUIDELINE] });
  assert.deepEqual(fresh.sections, {});
  assert.deepEqual((await pi.options({ codemode: ['pi rule'], read: ['r'] })).toolGuidelines, { codemode: ['pi rule', CODEMODE_GUIDELINE], read: ['r'] });
  assert.deepEqual((await pi.options({ read: ['r'] })).toolGuidelines, { read: ['r'], codemode: [CODEMODE_GUIDELINE] });
  const shared = { codemode: ['pi rule'] };
  await pi.options(shared);
  await pi.options(shared);
  assert.deepEqual(shared.codemode, ['pi rule', CODEMODE_GUIDELINE]);
  assert.ok(CODEMODE_GUIDELINE.includes('await searchTools('));
  assert.ok(CODEMODE_GUIDELINE.includes('describeTool()'));
  assert.ok(CODEMODE_GUIDELINE.includes('describeNamespace()'));
});

test('pi extension reports a failed warmup in the section and keeps MCP', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  pi.state.result = (_command, args) => args[1] === 'session' ? pi.registration()
    : { code: 1, killed: false, stdout: '', stderr: '{"status":"error","message":"Unknown project: XX"}\n' };
  await pi.start('startup');
  assert.deepEqual(pi.calls, [reg('s1'), warm('global')]);
  const failure = 'mypi warmup failed: {"status":"error","message":"Unknown project: XX"}. No mypi context was loaded; call the mypi warmup tool to read it.';
  assert.equal(pi.servers.length, 1);
  assert.deepEqual(pi.servers[0]!.config.env, { PI_SESSION_ID: 's1' });
  assert.equal((await pi.turn()).mypi_context, failure);
  assert.deepEqual(pi.notes, [[failure, 'warning']]);
  pi.state.id = 's2';
  pi.state.result = () => { throw new Error('spawn node ENOENT'); };
  await pi.start('new');
  assert.match((await pi.turn()).mypi_context!, /^mypi warmup failed: spawn node ENOENT\./);
});

test('pi extension registers a hand fork with --fork and the session name, and unregisters only on quit', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  pi.state.header = { parentSession: '/p.jsonl' };
  pi.state.name = 'mp-12';
  await pi.start('startup');
  assert.deepEqual(pi.calls[0], reg('s1', '--name', 'mp-12', '--fork'));
  pi.state.id = 's2';
  await pi.start('fork');
  assert.deepEqual(pi.calls[2], reg('s2', '--name', 'mp-12'));
  const before = pi.calls.length;
  await pi.stop('new');
  await pi.stop('reload');
  assert.equal(pi.calls.length, before);
  await pi.stop('quit');
  assert.deepEqual(pi.calls.at(-1), ['node', [cli, 'session', 'unregister', '--pid', String(process.pid)], { cwd: root, timeout: 5000 }]);
  pi.state.result = () => { throw new Error('spawn node ENOENT'); };
  await pi.stop('quit');
});

test('pi extension warns on a failed registration and still loads warmup without a key', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  const message = '{"status":"error","message":"XDG_RUNTIME_DIR must be an absolute path; the live session registry is kept there"}';
  pi.state.result = (_command, args) => args[1] === 'session' ? { code: 1, killed: false, stdout: '', stderr: message + '\n' }
    : { code: 0, killed: false, stdout: '# mypi warmup: global\n', stderr: '' };
  await pi.start('startup');
  assert.deepEqual(pi.notes[0], ['mypi session registration failed: ' + message + '. This session is not in the mypi registry.', 'warning']);
  assert.deepEqual(pi.calls[1], ['node', [cli, 'warmup'], { cwd: root, timeout: 5000 }]);
  assert.equal((await pi.turn()).mypi_context, '# mypi warmup: global\n');
});

test('pi extension emits the last reply and a waiting event only in a turn a parent message started', async t => {
  const pi = stub();
  const { run, batches, serve } = sockets(t);
  install(pi.api, root, serve, run);
  pi.state.key = 'MP-12';
  await pi.start('startup');
  const emitTo = (to: string, ...args: string[]) => ['node', [cli, 'event', 'emit', '--from', 'MP-12', '--to', to, ...args], { cwd: root, timeout: 5000 }];
  const emit = (...args: string[]) => emitTo('MP', ...args);
  const end = (...messages: { role: string; content?: unknown }[]) => pi.handlers.get('agent_end')!({ messages }, pi.ctx);
  const settle = () => pi.handlers.get('agent_settled')!(undefined, pi.ctx);
  const prompt = (event: { kind: string; title?: string }) => pi.handlers.get('ui_prompt_start')!(event, pi.ctx);
  let id = 0;
  const batch = async (text: string) => {
    void batches[0]!([{ id: ++id, text }]);
    await settled();
    await pi.handlers.get('agent_start')!(undefined, pi.ctx);
    await settled();
  };
  const parent = () => batch(parentFrame('MP', 'MP-12', 'go'));
  const before = pi.calls.length;
  end({ role: 'assistant', content: [{ type: 'text', text: 'human turn' }] });
  await prompt({ kind: 'confirm', title: 'Allow?' });
  await settle();
  await batch(frame({ id: 9, fromKey: 'MP-7', toKey: 'MP-12', kind: 'turn_end', message: 'x', createdAt: '2026-10-28T14:02:00.000Z', deliveredAt: null }, '14:02'));
  end({ role: 'assistant', content: [{ type: 'text', text: 'report turn' }] });
  await prompt({ kind: 'confirm', title: 'Allow?' });
  await settle();
  await batch(startFrame('MP-12', 'state'));
  end({ role: 'assistant', content: [{ type: 'text', text: 'start turn' }] });
  await prompt({ kind: 'confirm', title: 'Allow?' });
  await settle();
  const quoting = { id: 10, fromKey: 'MP-7', toKey: 'MP-12', kind: 'message' as const, message: 'see:\n' + parentFrame('MP', 'MP-12', 'go'),
    createdAt: '2026-10-28T14:02:00.000Z', deliveredAt: null, relation: 'other' as const };
  for (const text of [childFrame('MP-13', 'MP-12', 'go'), peerFrame('MP-7', 'MP-12', 'go'), frame(quoting, '14:02'),
    frame({ ...quoting, relation: 'child' }, '14:02')]) {
    await batch(text);
    end({ role: 'assistant', content: [{ type: 'text', text: 'session turn' }] });
    await prompt({ kind: 'confirm', title: 'Allow?' });
    await settle();
  }
  assert.deepEqual(pi.calls.slice(before), []);
  await parent();
  end({ role: 'user', content: [{ type: 'text', text: 'go' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'first' }, { type: 'toolCall', name: 'x' }, { type: 'text', text: 'part' }] }, { role: 'toolResult' });
  await settle();
  assert.deepEqual(pi.calls.slice(before), [emit('--message=first\npart')]);
  end({ role: 'assistant', content: [{ type: 'text', text: 'next' }] });
  await settle();
  await prompt({ kind: 'confirm', title: 'Allow?' });
  assert.equal(pi.calls.length, before + 1);
  await parent();
  end({ role: 'assistant', content: [{ type: 'text', text: 'one' }] });
  end({ role: 'assistant', content: [{ type: 'text', text: 'two' }] }, { role: 'user', content: 'later' });
  end({ role: 'user', content: [{ type: 'text', text: 'no reply' }] });
  await settle();
  assert.deepEqual(pi.calls.at(-1), emit('--message=two'));
  await parent();
  await settle();
  assert.deepEqual(pi.calls.at(-1), emit('--message='));
  await parent();
  end({ role: 'assistant', content: [{ type: 'text', text: 'a'.repeat(31999) + '\u{1F600}' + 'b'.repeat(10) }] });
  await settle();
  assert.deepEqual(pi.calls.at(-1), emit('--message=' + 'a'.repeat(31999)));
  await parent();
  end({ role: 'assistant', content: [{ type: 'text', text: 'c'.repeat(40000) }] });
  await settle();
  assert.deepEqual(pi.calls.at(-1), emit('--message=' + 'c'.repeat(32000)));
  await parent();
  end({ role: 'assistant', content: [{ type: 'text', text: '- Done\n- --help' }] });
  await settle();
  assert.deepEqual(pi.calls.at(-1), emit('--message=- Done\n- --help'));
  await parent();
  await prompt({ kind: 'confirm', title: '-1 file?' });
  assert.deepEqual(pi.calls.at(-1), emit('--waiting', '--message=-1 file?'));
  await prompt({ kind: 'confirm', title: 'Allow rm?' });
  assert.deepEqual(pi.calls.at(-1), emit('--waiting', '--message=Allow rm?'));
  await prompt({ kind: 'input' });
  assert.deepEqual(pi.calls.at(-1), emit('--waiting'));
  await parent();
  end({ role: 'assistant', content: [{ type: 'text', text: 'slow' }] });
  const result = pi.state.result;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  pi.state.result = (command, args) => held.then(() => result(command, args));
  const pending = settle();
  await settled();
  assert.deepEqual(pi.calls.at(-1), emit('--message=slow'));
  await parent();
  end({ role: 'assistant', content: [{ type: 'text', text: 'during' }] });
  release();
  await pending;
  pi.state.result = result;
  await settle();
  assert.deepEqual(pi.calls.at(-1), emit('--message=during'));
  pi.state.result = () => { throw new Error('spawn node ENOENT'); };
  await settle();
  await parent();
  await prompt({ kind: 'confirm' });
  await settle();
  pi.state.result = result;
  await batch(parentFrame('one', 'MP-12', 'go'));
  await prompt({ kind: 'input' });
  assert.deepEqual(pi.calls.at(-1), emitTo('one', '--waiting'));
  end({ role: 'assistant', content: [{ type: 'text', text: 'org' }] });
  await settle();
  assert.deepEqual(pi.calls.at(-1), emitTo('one', '--message=org'));
  await batch(parentFrame('MP', 'MP-12', 'a') + '\n' + parentFrame('one', 'MP-12', 'b'));
  await settle();
  assert.deepEqual(pi.calls.at(-1), emitTo('one', '--message='));
  await parent();
  await settle();
  assert.deepEqual(pi.calls.at(-1), emitTo('MP', '--message='));
});

test('pi extension continues the turn once with the save check and reports the final reply to the parent', async t => {
  const pi = stub();
  const { run, batches, serve: listen } = sockets(t);
  install(pi.api, root, listen, run);
  pi.state.key = 'MP-12';
  const file = pi.state.file = '/s/2026-11-07T10-00-00-000Z_s1.jsonl';
  pi.state.leaf = 'e1';
  await pi.start('startup');
  const check = (...since: string[]) => ['node', [cli, 'turn', 'check', '--agent', 'pi', '--file', file, '--key', 'MP-12', ...since], { cwd: root, timeout: 5000 }];
  const emit = (...args: string[]) => ['node', [cli, 'event', 'emit', '--from', 'MP-12', '--to', 'MP', ...args], { cwd: root, timeout: 5000 }];
  const capture = (file: string) => ['node', [cli, 'archive', 'capture', '--agent', 'pi', '--file', file], { cwd: root, timeout: 5000 }];
  const end = (text: string) => pi.handlers.get('agent_end')!({ messages: [{ role: 'assistant', content: [{ type: 'text', text }] }] }, pi.ctx);
  const settle = () => pi.handlers.get('agent_settled')!(undefined, pi.ctx);
  const before = (entries: unknown[] = [{ type: 'custom', id: 'x' }]) => pi.handlers.get('agent_before_settle')!({ entries }, pi.ctx);
  let id = 0;
  const parent = async () => {
    void batches[0]!([{ id: ++id, text: parentFrame('MP', 'MP-12', 'go') }]);
    await settled();
    await pi.handlers.get('agent_start')!(undefined, pi.ctx);
    await settled();
  };
  const found = () => ({ code: 0, killed: false, stdout: '{"reason":"save it"}\n', stderr: '' });
  let answer: () => unknown = found;
  const result = pi.state.result;
  pi.state.result = (command, args) => args[1] === 'turn' ? answer() : result(command, args);
  const turns = () => pi.calls.filter(call => (call[1] as string[])[1] === 'turn');
  const continued = { entries: [{ type: 'custom', id: 'x' }, { type: 'custom_message', customType: 'mypi-save-check', content: 'save it', display: true }], continue: true };
  assert.deepEqual(await before(), continued);
  assert.deepEqual(pi.calls.at(-1), check('--since', 'e1'));
  const count = pi.calls.length;
  assert.equal(await before(), undefined);
  assert.equal(pi.calls.length, count);
  pi.state.leaf = 'e7';
  await settle();
  assert.deepEqual(await before(), continued);
  assert.deepEqual(turns().at(-1), check('--since', 'e7'));
  for (const failure of [() => ({ code: 1, killed: false, stdout: '', stderr: 'failed\n' }), () => ({ code: 0, killed: true, stdout: '', stderr: '' }),
    () => ({ code: 0, killed: false, stdout: 'not json', stderr: '' }), () => ({ code: 0, killed: false, stdout: '{}\n', stderr: '' }),
    () => { throw new Error('spawn node ENOENT'); }]) {
    await settle();
    answer = failure;
    const checks = turns().length;
    assert.equal(await before(), undefined);
    assert.equal(turns().length, checks + 1);
  }
  answer = found;
  await settle();
  pi.state.file = undefined;
  const checks = turns().length;
  assert.equal(await before(), undefined);
  assert.equal(turns().length, checks);
  pi.state.file = file;
  pi.state.leaf = 'e9';
  await settle();
  await parent();
  const from = pi.calls.length;
  end('draft');
  assert.deepEqual(await before(), continued);
  end('final');
  assert.equal(await before(), undefined);
  await settle();
  assert.deepEqual(pi.calls.slice(from), [check('--since', 'e9'), emit('--message=final'),
    ['node', [cli, 'turn', 'record', '--agent', 'pi', '--native-id', 's1', '--file', file, '--since', 'e9'], { cwd: root, timeout: 5000 }], capture(file)]);

  const keyless = stub();
  install(keyless.api, root, serve, undefined);
  keyless.state.result = (_command, args) => args[1] === 'session' ? { code: 1, killed: false, stdout: '', stderr: 'failed\n' }
    : args[1] === 'turn' ? found() : { code: 0, killed: false, stdout: '# mypi warmup: global\n', stderr: '' };
  keyless.state.file = file;
  await keyless.start('startup');
  assert.equal(await keyless.handlers.get('agent_before_settle')!({ entries: [] }, keyless.ctx), undefined);
  assert(keyless.calls.every(call => (call[1] as string[])[1] !== 'turn'));

  const fresh = stub();
  install(fresh.api, root, serve, undefined);
  fresh.state.key = 'MP-12';
  fresh.state.file = file;
  const plain = fresh.state.result;
  fresh.state.result = (command, args) => args[1] === 'turn' ? found() : plain(command, args);
  await fresh.start('startup');
  assert.deepEqual(await fresh.handlers.get('agent_before_settle')!({ entries: [] }, fresh.ctx),
    { entries: [{ type: 'custom_message', customType: 'mypi-save-check', content: 'save it', display: true }], continue: true });
  assert.deepEqual(fresh.calls.at(-1), check());
});

test('pi extension emits no events without a registered key', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  pi.state.result = (_command, args) => args[1] === 'session' ? { code: 1, killed: false, stdout: '', stderr: 'failed\n' }
    : { code: 0, killed: false, stdout: '# mypi warmup: global\n', stderr: '' };
  await pi.start('startup');
  pi.handlers.get('agent_end')!({ messages: [{ role: 'assistant', content: [{ type: 'text', text: 'done' }] }] }, pi.ctx);
  await pi.handlers.get('agent_settled')!(undefined, pi.ctx);
  await pi.handlers.get('ui_prompt_start')!({ kind: 'confirm', title: 'Allow?' }, pi.ctx);
  assert(pi.calls.every(call => (call[1] as string[])[1] !== 'event'));
});

test('pi extension captures the session file into the archive after every settled turn and runs nothing without one', async t => {
  const capture = (file: string) => ['node', [cli, 'archive', 'capture', '--agent', 'pi', '--file', file], { cwd: root, timeout: 5000 }];
  const record = (file: string) => ['node', [cli, 'turn', 'record', '--agent', 'pi', '--native-id', 's1', '--file', file], { cwd: root, timeout: 5000 }];
  const pi = stub();
  const settle = () => pi.handlers.get('agent_settled')!(undefined, pi.ctx);
  install(pi.api, root, serve, undefined);
  pi.state.key = 'MP-12';
  await pi.start('startup');
  const before = pi.calls.length;
  await settle();
  pi.state.file = '';
  await settle();
  assert.deepEqual(pi.calls.slice(before), []);
  const file = pi.state.file = '/s/2026-11-07T10-00-00-000Z_s1.jsonl';
  await settle();
  assert.deepEqual(pi.calls.slice(before), [record(file), capture(file)]);
  await settle();
  assert.deepEqual(pi.calls.slice(before), [record(file), capture(file), record(file), capture(file)]);
  pi.state.result = () => { throw new Error('spawn node ENOENT'); };
  await settle();
  assert.deepEqual(pi.calls.at(-1), capture(file));

  const parent = stub();
  const { run, batches, serve: listen } = sockets(t);
  install(parent.api, root, listen, run);
  parent.state.key = 'MP-12';
  parent.state.file = file;
  await parent.start('startup');
  void batches[0]!([{ id: 1, text: parentFrame('MP', 'MP-12', 'go') }]);
  await settled();
  await parent.handlers.get('agent_start')!(undefined, parent.ctx);
  await settled();
  parent.handlers.get('agent_end')!({ messages: [{ role: 'assistant', content: [{ type: 'text', text: 'done' }] }] }, parent.ctx);
  await parent.handlers.get('agent_settled')!(undefined, parent.ctx);
  assert.deepEqual(parent.calls.slice(-3), [['node', [cli, 'event', 'emit', '--from', 'MP-12', '--to', 'MP', '--message=done'], { cwd: root, timeout: 5000 }],
    record(file), capture(file)]);

  const keyless = stub();
  install(keyless.api, root, serve, undefined);
  keyless.state.result = (_command, args) => args[1] === 'session' ? { code: 1, killed: false, stdout: '', stderr: 'failed\n' }
    : { code: 0, killed: false, stdout: '# mypi warmup: global\n', stderr: '' };
  keyless.state.file = file;
  await keyless.start('startup');
  await keyless.handlers.get('agent_settled')!(undefined, keyless.ctx);
  assert.deepEqual(keyless.calls.at(-1), capture(file));
  assert(keyless.calls.every(call => (call[1] as string[])[1] !== 'event'));
});

test('pi extension records the turn on every settle with the previous since', async () => {
  const file = '/s/2026-11-07T10-00-00-000Z_s1.jsonl';
  const record = (...since: string[]) => ['node', [cli, 'turn', 'record', '--agent', 'pi', '--native-id', 's1', '--file', file, ...since], { cwd: root, timeout: 5000 }];
  const records = (calls: unknown[][]) => calls.filter(call => (call[1] as string[])[1] === 'turn' && (call[1] as string[])[2] === 'record');
  const pi = stub();
  install(pi.api, root, serve, undefined);
  pi.state.key = 'MP-12';
  pi.state.file = file;
  await pi.start('startup');
  const settle = () => pi.handlers.get('agent_settled')!(undefined, pi.ctx);
  pi.state.leaf = 'e3';
  await settle();
  pi.state.leaf = 'e8';
  await settle();
  await settle();
  assert.deepEqual(records(pi.calls), [record(), record('--since', 'e3'), record('--since', 'e8')]);
  const keyless = stub();
  install(keyless.api, root, serve, undefined);
  keyless.state.result = (_command, args) => args[1] === 'session' ? { code: 1, killed: false, stdout: '', stderr: 'failed\n' }
    : { code: 0, killed: false, stdout: '# mypi warmup: global\n', stderr: '' };
  keyless.state.file = file;
  await keyless.start('startup');
  await keyless.handlers.get('agent_settled')!(undefined, keyless.ctx);
  assert.deepEqual(records(keyless.calls), []);
});

test('pi extension mypi_ask records the engineer\'s answer as a decision', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  pi.state.key = 'MP-12';
  await pi.start('startup');
  const registration = pi.state.result;
  pi.state.result = (command, args) => args[1] === 'ask' ? { code: 0, killed: false, stdout: '{"ask":true}\n', stderr: '' } : registration(command, args);
  const tool = pi.tools.get('mypi_ask');
  const ask = async (answers: (string | undefined)[]) => {
    const ctx = { hasUI: true, ui: { async select() { return answers.shift(); }, async input() { return answers.shift(); } } };
    const before = pi.calls.length;
    const result = await tool.execute('call-1', { question: 'Q?\n\nWhy.', options: ['A', 'B'] }, new AbortController().signal, undefined, ctx);
    return { result, calls: pi.calls.slice(before) };
  };
  const askCheck = ['node', [cli, 'ask', 'check', '--agent', 'pi', '--native-id', 's1', '--call', 'call-1', '--question', 'Q?\n\nWhy.', '--options', '["A","B"]'],
    { cwd: root, timeout: 20000 }];
  const decision = (chosen: string) => ['node', [cli, 'journal', 'add', '--kind', 'decision', '--data',
    JSON.stringify({ by: 'engineer', question: 'Q?\n\nWhy.', options: ['A', 'B'], chosen, session: 's1' }), '-s', 'task:MP-12'], { cwd: root, timeout: 5000 }];
  const own = 'Своё решение целиком: ' + 'слово '.repeat(200).trim() + '\n\n| 2 | А | Б.';
  const typed = await ask(['Свой ответ', own]);
  const details = { answer: own, custom: true };
  assert.deepEqual(typed.result, { details, content: [{ type: 'text', text: JSON.stringify(details) }] });
  assert.deepEqual(typed.calls, [askCheck, decision(own)]);
  assert.deepEqual((await ask(['B'])).calls, [askCheck, decision('B')]);
  const explained = await ask(['Не понимаю вопрос — поясни']);
  assert.deepEqual(explained.result.details, { answer: null, explain: true });
  assert.deepEqual(explained.calls, [askCheck]);
  assert.deepEqual((await ask([undefined])).calls, []);
  const unknown = await ask(['unknown']);
  assert.deepEqual(unknown.result.details, { answer: null, cancelled: true });
  assert.deepEqual(unknown.calls, [askCheck]);
  pi.state.result = () => { throw new Error('spawn node ENOENT'); };
  assert.deepEqual((await ask(['A (рекомендую)'])).result.details, { answer: 'A', custom: false });
});

test('pi extension mypi_ask returns a noise question without asking and asks when the check fails', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  pi.state.key = 'MP-12';
  await pi.start('startup');
  const registration = pi.state.result;
  let check = { code: 0, killed: false, stdout: '{"ask":false,"chosen":"A","reason":"r"}\n', stderr: '' };
  pi.state.result = (command, args) => args[1] === 'ask' ? check : registration(command, args);
  const tool = pi.tools.get('mypi_ask');
  const shown: string[] = [];
  let branchReads = 0;
  const ctx = { hasUI: true, mode: 'tui', sessionManager: { getSessionFile: () => undefined, getBranch() { branchReads++; return []; } },
    ui: { async select() { shown.push('select'); return 'B'; }, async input() { shown.push('input'); return undefined; },
    async custom() { shown.push('custom'); return 'B'; } } };
  const emitted = pi.emits.length;
  const before = pi.calls.length;
  const result = await tool.execute('call-2', { question: 'Go on?', options: ['A', 'B'] }, new AbortController().signal, undefined, ctx);
  assert.deepEqual(result.details, { answer: 'A', custom: false, decidedBy: 'question-check', reason: 'r' });
  assert.deepEqual(shown, []);
  assert.equal(branchReads, 0);
  assert.equal(pi.emits.length, emitted);
  assert.deepEqual(pi.calls.slice(before).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
  ctx.mode = 'rpc';
  check = { code: 1, killed: false, stdout: '', stderr: 'failed' };
  assert.deepEqual((await tool.execute('call-3', { question: 'Go on?', options: ['A', 'B'] }, new AbortController().signal, undefined, ctx)).details,
    { answer: 'B', custom: false });
  assert.deepEqual(shown, ['select']);
});

test('pi extension mypi_ask shows the re-ask after «Не понимаю вопрос — поясни» without the check', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  pi.state.key = 'MP-12';
  await pi.start('startup');
  const registration = pi.state.result;
  let check = { code: 0, killed: false, stdout: '{"ask":true}\n', stderr: '' };
  pi.state.result = (command, args) => args[1] === 'ask' ? check : registration(command, args);
  const tool = pi.tools.get('mypi_ask');
  const answers = ['Не понимаю вопрос — поясни', 'B'];
  const ctx = { hasUI: true, ui: { async select() { return answers.shift(); }, async input() { return undefined; } } };
  const checks = async (run: () => Promise<{ details: unknown }>) => {
    const before = pi.calls.length;
    const result = await run();
    return { details: result.details, checks: pi.calls.slice(before).filter(call => (call[1] as string[])[1] === 'ask').length };
  };
  const call = (id: string) => () => tool.execute(id, { question: 'Go on?', options: ['A', 'B'] }, new AbortController().signal, undefined, ctx);
  assert.deepEqual(await checks(call('c1')), { details: { answer: null, explain: true }, checks: 1 });
  check = { code: 0, killed: false, stdout: '{"ask":false,"chosen":"A","reason":"r"}\n', stderr: '' };
  assert.deepEqual(await checks(call('c2')), { details: { answer: 'B', custom: false }, checks: 0 });
  assert.deepEqual(await checks(call('c3')), { details: { answer: 'A', custom: false, decidedBy: 'question-check', reason: 'r' }, checks: 1 });
});

test('pi extension /open runs mypi open and notifies its result', async () => {
  const pi = stub();
  const runs: unknown[][] = [];
  const stdout = '{"opened":[{"key":"MP-12","agent":"pi","action":"started"}]}';
  let result = { code: 0 as number | null, signal: null, stdout: stdout + '\n', stderr: '' };
  const fake: RunCli = async (args, options) => { runs.push([args, options.cwd]); return result; };
  install(pi.api, root, serve, undefined, process.pid, fake);
  await pi.commands.get('open')!.handler('MP-12  --agent pi', pi.ctx);
  assert.deepEqual(runs.at(-1), [[cli, 'open', 'MP-12', '--agent', 'pi'], root]);
  await pi.commands.get('open')!.handler('MP-12 --session c1 --new', pi.ctx);
  assert.deepEqual(runs.at(-1), [[cli, 'open', 'MP-12', '--session', 'c1', '--new'], root]);
  assert.deepEqual(pi.notes.at(-1), ['mypi open: ' + stdout, 'info']);
  await pi.commands.get('open')!.handler('MP-12 --agent pi --message сделай два  шага ', pi.ctx);
  assert.deepEqual(runs.at(-1), [[cli, 'open', 'MP-12', '--agent', 'pi', '--message', 'сделай два  шага'], root]);
  const error = '{"status":"error","message":"Herdr is not available"}';
  result = { code: 1, signal: null, stdout: '', stderr: error };
  await pi.commands.get('open')!.handler('MP', pi.ctx);
  assert.deepEqual(pi.notes.at(-1), ['mypi open failed: ' + error, 'warning']);
  assert(pi.calls.every(call => !(call[1] as string[]).includes('open')));
});

test('pi extension /open shows clone progress in the status and Esc cancels it', async () => {
  const pi = stub();
  const line = 'mypi: cloning file:///r into /p/fx/big: Receiving objects: 45% (45/100), 12.30 MiB | 1.00 MiB/s';
  const error = '{"status":"error","message":"open cancelled while cloning file:///r into /p/fx/big; nothing was registered"}';
  const fake: RunCli = async (_args, { signal, onLine }) => {
    onLine('mypi: cloning file:///r into /p/fx/big');
    onLine(line);
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    return { code: 143, signal: null, stdout: '', stderr: line + '\n' + error + '\n' };
  };
  install(pi.api, root, serve, undefined, process.pid, fake);
  const running = pi.commands.get('open')!.handler('FB --agent pi', pi.ctx);
  await settled();
  assert.deepEqual(pi.statuses, [['mypi-open', 'mypi open FB: running — Esc cancels'], ['mypi-open', 'mypi open FB: cloning — Esc cancels'],
    ['mypi-open', 'mypi open FB: Receiving objects: 45% (45/100), 12.30 MiB | 1.00 MiB/s — Esc cancels']]);
  assert.equal(pi.inputs[0]!('a'), undefined);
  assert.deepEqual(pi.inputs[0]!('\x1b'), { consume: true });
  await running;
  assert.deepEqual(pi.statuses.at(-1), ['mypi-open', undefined]);
  assert.equal(pi.terminal.unsubscribed, 1);
  assert.deepEqual(pi.notes.at(-1), ['mypi open cancelled: ' + error, 'warning']);
  const quick: RunCli = async () => ({ code: 0, signal: null, stdout: '{}', stderr: '' });
  const other = stub();
  install(other.api, root, serve, undefined, process.pid, quick);
  await other.commands.get('open')!.handler('--agent pi FB', other.ctx);
  await other.commands.get('open')!.handler('--agent pi', other.ctx);
  assert.deepEqual(other.statuses.filter(([, text]) => text !== undefined).map(([, text]) => text),
    ['mypi open FB: running — Esc cancels', 'mypi open: running — Esc cancels']);
  for (const data of ['\x1b', '\x1b[27u', '\x1b[27;1u', '\x1b[27;1:1u', '\x1b[27;1;27~']) assert.equal(isEscape(data), true, JSON.stringify(data));
  for (const data of ['\x1b[27;1:3u', '\x1b[A', 'q']) assert.equal(isEscape(data), false, JSON.stringify(data));
});

test('pi extension /inbox runs the inbox skill', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  await pi.commands.get('inbox')!.handler('MP', pi.ctx);
  await pi.commands.get('inbox')!.handler('', pi.ctx);
  assert.deepEqual(pi.sent, [['/skill:inbox MP', { expandPromptTemplates: true }], ['/skill:inbox', { expandPromptTemplates: true }]]);
  assert.deepEqual(pi.calls, []);
});

test('pi extension /flow runs the flow skill', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  await pi.commands.get('flow')!.handler('fx FX-1', pi.ctx);
  await pi.commands.get('flow')!.handler('', pi.ctx);
  assert.deepEqual(pi.sent, [['/skill:flow fx FX-1', { expandPromptTemplates: true }], ['/skill:flow', { expandPromptTemplates: true }]]);
  assert.deepEqual(pi.calls, []);
  assert.equal(pi.commands.get('flow')!.getArgumentCompletions, undefined);
});

test('pi extension /epic runs the epic skill', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  await pi.commands.get('epic')!.handler('FX-1', pi.ctx);
  await pi.commands.get('epic')!.handler('', pi.ctx);
  assert.deepEqual(pi.sent, [['/skill:epic FX-1', { expandPromptTemplates: true }], ['/skill:epic', { expandPromptTemplates: true }]]);
  assert.deepEqual(pi.calls, []);
  assert.equal(pi.commands.get('epic')!.getArgumentCompletions, undefined);
});

test('pi extension /grill runs the grill skill', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  await pi.commands.get('grill')!.handler('FX-1 plan', pi.ctx);
  await pi.commands.get('grill')!.handler('', pi.ctx);
  assert.deepEqual(pi.sent, [['/skill:grill FX-1 plan', { expandPromptTemplates: true }], ['/skill:grill', { expandPromptTemplates: true }]]);
  assert.deepEqual(pi.calls, []);
  assert.equal(pi.commands.get('grill')!.getArgumentCompletions, undefined);
});

test('pi extension mypi_ask asks one question with the recommendation first and the engineer\'s own answer last', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  const tool = pi.tools.get('mypi_ask');
  assert.equal(tool.label, 'mypi ask');
  assert.match(tool.description, /«Свой ответ» for a typed answer/);
  assert.equal(tool.executionMode, 'sequential');
  assert.equal('exposure' in tool, false);
  assert.equal(tool.parameters.properties.options.minItems, 2);
  assert.equal(tool.parameters.properties.options.maxItems, 4);
  assert.deepEqual(tool.parameters.required, ['question', 'options']);
  const ask = async (answers: (string | undefined)[], hasUI = true) => {
    const selects: unknown[][] = [], inputs: unknown[][] = [];
    const signal = new AbortController().signal;
    const ctx = { hasUI, ui: {
      async select(...args: unknown[]) { selects.push(args); return answers.shift(); },
      async input(...args: unknown[]) { inputs.push(args); return answers.shift(); },
    } };
    const from = pi.emits.length;
    const result = await tool.execute('call-1', { question: 'Q?', options: ['A', 'B'] }, signal, undefined, ctx);
    return { result, selects, inputs, signal, emits: pi.emits.slice(from) };
  };
  const recommended = await ask(['A (рекомендую)']);
  assert.deepEqual(recommended.result.details, { answer: 'A', custom: false });
  assert.equal(recommended.result.content[0].text, JSON.stringify({ answer: 'A', custom: false }));
  assert.equal(recommended.result.isError, undefined);
  assert.deepEqual(recommended.selects, [['Q?', ['A (рекомендую)', 'B', 'Не понимаю вопрос — поясни', 'Свой ответ'], { signal: recommended.signal }]]);
  assert.deepEqual(recommended.inputs, []);
  assert.deepEqual(recommended.emits, pair);
  const b = await ask(['B']);
  assert.deepEqual(b.result.details, { answer: 'B', custom: false });
  assert.deepEqual(b.emits, pair);
  const explain = await ask(['Не понимаю вопрос — поясни']);
  assert.deepEqual(explain.result.details, { answer: null, explain: true });
  assert.equal(explain.result.content[0].text, JSON.stringify({ answer: null, explain: true }));
  assert.equal(explain.result.isError, undefined);
  assert.deepEqual(explain.inputs, []);
  assert.deepEqual(explain.emits, pair);
  const own = await ask(['Свой ответ', ' текст ']);
  assert.deepEqual(own.result.details, { answer: 'текст', custom: true });
  assert.deepEqual(own.inputs, [['Свой ответ:', undefined, { signal: own.signal }]]);
  assert.deepEqual(own.emits, pair);
  const escape = await ask([undefined]);
  assert.deepEqual(escape.result.details, { answer: null, cancelled: true });
  assert.equal(escape.result.content[0].text, JSON.stringify({ answer: null, cancelled: true }));
  assert.equal(escape.result.isError, undefined);
  assert.deepEqual(escape.inputs, []);
  assert.deepEqual(escape.emits, pair);
  const inputEscape = await ask(['Свой ответ', undefined]);
  assert.deepEqual(inputEscape.result.details, { answer: null, cancelled: true });
  assert.deepEqual(inputEscape.emits, pair);
  const blank = await ask(['Свой ответ', '  ']);
  assert.deepEqual(blank.result.details, { answer: null, cancelled: true });
  assert.deepEqual(blank.emits, pair);
  const headless = await ask(['A (рекомендую)'], false);
  assert.equal(headless.result.isError, true);
  assert.deepEqual(headless.result.details, { answer: null, error: 'no-ui' });
  assert.deepEqual(headless.selects, []);
  assert.deepEqual(headless.emits, []);
  const from = pi.emits.length;
  let during: unknown[][] = [];
  const throwing = { hasUI: true, ui: {
    async select() { during = pi.emits.slice(from); throw new Error('boom'); },
    async input() { return undefined; },
  } };
  await assert.rejects(tool.execute('call-1', { question: 'Q?', options: ['A', 'B'] }, new AbortController().signal, undefined, throwing), /boom/);
  assert.deepEqual(during, [pair[0]]);
  assert.deepEqual(pi.emits.slice(from), pair);
});

test('pi extension mypi_ask in the TUI shows an inline panel with a scrollable question and a visible selection', async () => {
  const wrapped = wrapQuestion('Первый абзац.\n\nВторой абзац длиннее ширины экрана\n' + 'x'.repeat(25) + '\n\tтаб\x1b[31m красный\n  отступ', 10);
  assert.deepEqual(wrapped, ['Первый', 'абзац.', '', 'Второй', 'абзац', 'длиннее', 'ширины', 'экрана', 'xxxxxxxxxx', 'xxxxxxxxxx', 'xxxxx', '  таб', 'красный', '  отступ']);
  assert.deepEqual(wrapQuestion('漢字漢字漢字 ab', 4), ['漢字', '漢字', '漢字', 'ab']);
  for (const line of [...wrapped, ...wrapQuestion('漢字漢字漢字 ab', 4)]) assert.ok(cellWidth(line) <= 10);
  assert.deepEqual(wrapQuestion('abc', 0), ['a', 'b', 'c']);
  assert.equal(cellWidth('─'), 1);
  assert.equal(cellWidth('…'), 1);
  assert.equal(cellWidth('中'), 2);
  assert.equal(cellWidth('🚀🟢'), 4);
  assert.equal(cellWidth('☰'), 2);
  assert.equal(cellWidth('䷀'), 2);
  assert.equal(cellWidth('𝌀'), 2);
  for (const line of wrapQuestion('🟢'.repeat(30), 40)) assert.ok(cellWidth(line) <= 40, line);
  const pi = stub();
  const ctrlG = '\x07', external = 'app.editor.external';
  const pastedMarker = '[paste #1 +3 lines]', pastedText = 'Начало\n\nКонец';
  const transfers: [string, AbortSignal][] = [];
  const sigint = () => process.listeners('SIGINT');
  let atEdit: ReturnType<typeof sigint> = [];
  let edit = async (): Promise<string | undefined> => undefined;
  install(pi.api, root, serve, undefined, undefined, undefined, undefined, async (draft, signal) => {
    transfers.push([draft, signal]);
    atEdit = sigint();
    return edit();
  });
  const tool = pi.tools.get('mypi_ask');
  const threeCellGrapheme = 'किः';
  const open = (question: string, rows = 20, columns = 40, mode = 'tui', answers: (string | number | undefined)[] = [], preAborted = false, options = ['A', 'B'],
    sessionManager?: { getSessionFile(): string | undefined; getBranch?(): readonly unknown[] }, altBinding?: { id: string; key?: string }, hyperlinks: boolean | 'missing' = true) => {
    const inputs: unknown[][] = [], selects: unknown[][] = [];
    const seen: { opts?: unknown; renders: number; customs: number; finishes: number; reads: number; lifecycle: string[]; component?: any;
      sigint: ReturnType<typeof sigint>[]; failOn?: (phase: 'stop' | 'start' | 'full render' | 'finish') => void } =
      { renders: 0, customs: 0, finishes: 0, reads: 0, lifecycle: [], sigint: [] };
    const controller = new AbortController();
    const terminal = { rows, columns };
    const editors: Editor[] = [];
    const marker = '\x1b_pi:test-cursor\x07';
    class Editor {
      focused = false;
      text = '';
      cursor = 0;
      events: string[] = [];
      frames: { width: number; focused: boolean }[] = [];
      verticalWidths: number[] = [];
      onSubmit?: (value: string) => void;
      constructor() { editors.push(this); }
      invalidate() {}
      getLines() { return this.text.split('\n'); }
      getExpandedText() { return this.text.replaceAll(pastedMarker, pastedText); }
      replacements = 0;
      setText(text: string) {
        this.replacements++;
        this.text = text.replace(/\r\n?/g, '\n').replaceAll('\t', '    ');
        this.cursor = this.text.length;
      }
      render(width: number) {
        assert.ok(!this.text.includes(threeCellGrapheme) || width >= 4, `editor rendered a three-cell grapheme at width ${width}`);
        this.frames.push({ width, focused: this.focused });
        const text = this.focused ? this.text.slice(0, this.cursor) + marker + this.text.slice(this.cursor) : this.text;
        return text.split('\n');
      }
      handleInput(data: string) {
        this.events.push(data);
        if (data === 'tui.input.submit') {
          const submitted = this.text.trim();
          this.text = '';
          this.cursor = 0;
          this.onSubmit?.(submitted);
          return;
        }
        if (data === 'tui.editor.cursorLeft' || (data === altBinding?.key && altBinding.id === 'tui.editor.cursorLeft')) {
          const previousWidth = this.frames.at(-1)?.width ?? 81;
          assert.ok(!this.text.includes(threeCellGrapheme) || previousWidth >= 4, `editor moved with stale width ${previousWidth}`);
          this.cursor = Math.max(0, this.cursor - 1);
          return;
        }
        if (data === 'tui.editor.cursorRight') { this.cursor = Math.min(this.text.length, this.cursor + 1); return; }
        if (data === 'tui.editor.cursorUp') {
          this.verticalWidths.push(this.frames.at(-1)?.width ?? 81);
          return;
        }
        if (data === 'tui.input.tab' || data === 'tui.select.confirm' || data === '\x1bm' || data === '\x1b[109;3u' || data === '\x03' || data === ctrlG) return;
        const text = data.startsWith('\x1b[200~') && data.endsWith('\x1b[201~') ? data.slice(6, -6).replaceAll('\t', '    ')
          : data === 'tui.input.newLine' ? '\n' : data;
        this.text = this.text.slice(0, this.cursor) + text + this.text.slice(this.cursor);
        this.cursor += text.length;
      }
    }
    const askEditorHost = { Editor, CURSOR_MARKER: marker, ...(hyperlinks === 'missing' ? {} : { getCapabilities: () => ({ hyperlinks }) }),
      visibleWidth: (grapheme: string) => grapheme === threeCellGrapheme ? 3 : cellWidth(grapheme),
      matchesKey: (data: string, key: string) => key === 'escape' ? data === '\x1b' : key === 'alt+m' && (data === '\x1bm' || data === '\x1b[109;3u') };
    const ctx = { hasUI: true, mode, askEditorHost, sessionManager: sessionManager && {
      getSessionFile: () => sessionManager.getSessionFile(),
      getBranch: sessionManager.getBranch && (() => { seen.reads++; return sessionManager.getBranch!(); }),
    }, ui: {
      custom(factory: any, opts: unknown) {
        seen.customs++;
        seen.opts = opts;
        const tui = { terminal,
          stop() { seen.lifecycle.push('stop'); seen.sigint.push(sigint()); seen.failOn?.('stop'); },
          start() { seen.lifecycle.push('start'); seen.sigint.push(sigint()); seen.failOn?.('start'); },
          requestRender(force?: boolean) { seen.renders++; if (force) { seen.lifecycle.push('full render'); seen.failOn?.('full render'); } } };
        return new Promise(resolve => {
          seen.component = factory(tui, { fg: (_color: string, text: string) => text, bold: (text: string) => text },
            { matches: (data: string, id: string) => id === external ? data === (altBinding?.id === external ? altBinding.key : ctrlG)
                || (altBinding?.id === external && altBinding.key === '\x1bm' && data === '\x1b[109;3u')
              : data === id || (data === altBinding?.key && id === altBinding.id) || (data === ctrlG && id === 'tui.altScreen.searchNext') ||
              (data === '\x03' && id === 'tui.select.cancel') }, (value: unknown) => { seen.finishes++; seen.failOn?.('finish'); resolve(value); });
        });
      },
      async input(...args: unknown[]) { inputs.push(args); return answers.shift(); },
      async select(title: string, labels: string[], opts: unknown) {
        if (mode === 'tui') throw new Error('select in the TUI');
        selects.push([title, labels, opts]);
        const answer = answers.shift();
        return typeof answer === 'number' ? labels[answer] : answer;
      },
    } };
    if (preAborted) controller.abort();
    const from = pi.emits.length;
    const result = tool.execute('call-1', { question, options }, controller.signal, undefined, ctx);
    const keys = (...ids: string[]) => { for (const id of ids) seen.component.handleInput(id); };
    const emits = () => pi.emits.slice(from);
    return { result, inputs, selects, seen, controller, keys, emits, terminal, editors, marker, render: (width = terminal.columns) => seen.component.render(width) as string[] };
  };
  const hint = '↑↓ выбор · ←→ текст · Enter · Esc';
  const contextHint = '↑↓ выбор ←→ текст Enter Esc Tab агент';
  const text = (text: string) => ({ type: 'text', text });
  const message = (role: string, ...content: unknown[]) => ({ type: 'message', message: { role, content } });
  const call = { type: 'toolCall', id: 'call-1', name: 'mypi_ask', arguments: { question: 'CALL_ARGUMENT' } };
  const previous = message('assistant', text('Previous explanation.'));
  const toolResult = message('toolResult', text('TOOL_OUTPUT'));
  const branch = (...entries: unknown[]) => ({ getSessionFile: () => undefined, getBranch: () => entries });
  const choices = ['A (рекомендую)', 'B', 'Не понимаю вопрос — поясни', 'Свой ответ'];
  const tail = (cursor: number, labels = choices) => labels.map((label, index) => (index === cursor ? '› ' : '  ') + label);
  const within = (lines: string[], rows: number, width = 40) => {
    assert.equal(lines.length, rows);
    for (const line of lines) assert.ok(cellWidth(line) <= width, line);
  };
  const span = (target: string, text: string) => `\x1b]8;;${target}\x07${text}\x1b]8;;\x07`;
  const longUrl = 'https://example.test/0123456789012345678?q=a%2Fb&n=2#tail';
  const linked = open(longUrl + '\n\t\x1b[31mТекст\x1b]8;;https://hidden.test/\x07 без\x1b]8;;\x1b\\\x07\x85 ссылки');
  const linkedFrame = linked.render();
  linked.keys('tui.select.cancel');
  assert.deepEqual((await linked.result).details, { answer: null, cancelled: true });
  assert.deepEqual(linkedFrame, ['Вопрос',
    '\x1b]8;;https://example.test/0123456789012345678?q=a%2Fb&n=2#tail\x07https://example.test/0123456789012345678\x1b]8;;\x07',
    '\x1b]8;;https://example.test/0123456789012345678?q=a%2Fb&n=2#tail\x07?q=a%2Fb&n=2#tail\x1b]8;;\x07',
    '  Текст без ссылки', '', ...tail(0), hint]);
  const oscPairs = (frame: readonly string[]) => frame.flatMap(line => [...line.matchAll(/\x1b\]8;;([^\x00-\x1f\x7f-\x9f]+)\x07([^\x00-\x1f\x7f-\x9f]+)\x1b\]8;;\x07/g)]);
  const piOutput = (frame: readonly string[]) => frame.map(line => line.replaceAll('\u0e33', '\u0e4d\u0e32').replaceAll('\u0eb3', '\u0ecd\u0eb2'));
  assert.deepEqual(oscPairs(piOutput(linkedFrame)).map(([, target]) => target), [longUrl, longUrl]);
  const foldedCases = [
    ['https://example.test/คำ', 'https://example.test/ค%E0%B8%B3'],
    ['https://example.test/ຳ?q=ำ#ຳ', 'https://example.test/%E0%BA%B3?q=%E0%B8%B3#%E0%BA%B3'],
  ] as const;
  const folded = open(foldedCases.map(([raw]) => raw).join('\n'));
  const foldedFrame = folded.render();
  folded.keys('tui.select.cancel');
  assert.deepEqual((await folded.result).details, { answer: null, cancelled: true });
  assert.deepEqual(oscPairs(foldedFrame).map(([, , label]) => label), foldedCases.map(([raw]) => raw));
  const delivered = oscPairs(piOutput(foldedFrame)).map(([, target]) => target!);
  assert.deepEqual(delivered.map(target => new URL(target).href), foldedCases.map(([raw]) => new URL(raw).href));
  assert.deepEqual(delivered, foldedCases.map(([, wire]) => wire));
  assert.deepEqual(foldedFrame, ['Вопрос', ...foldedCases.map(([raw, wire]) => `\x1b]8;;${wire}\x07${raw}\x1b]8;;\x07`), '', ...tail(0), hint]);
  const wireLimit = 'https://example.test/' + 'x'.repeat(8162) + 'ำ';
  const wireBoundary = open(`[At limit](${wireLimit})\n[Over-limit](${wireLimit}x)`, 20, 96);
  const wireFrame = wireBoundary.render();
  wireBoundary.keys('tui.select.cancel');
  assert.deepEqual((await wireBoundary.result).details, { answer: null, cancelled: true });
  const wireAtLimit = 'https://example.test/' + 'x'.repeat(8162) + '%E0%B8%B3';
  assert.equal(wireAtLimit.length, 8192);
  assert.deepEqual(oscPairs(piOutput(wireFrame)).map(([, target, label]) => [target, label]), [[wireAtLimit, 'At limit']]);
  assert.equal(wireFrame[1], `\x1b]8;;${wireAtLimit}\x07At limit\x1b]8;;\x07`);
  assert.equal(wireFrame[2], '[Over-limit](https://example.test/' + 'x'.repeat(62));
  assert.ok(wireFrame.slice(2).every(line => !line.includes('\x1b')));
  const cases = [
    ['https://example.test/отчёт?q=a%2f+b&q=%E0%B8%B3#%E0%BA%B3',
      '\x1b]8;;https://example.test/отчёт?q=a%2f+b&q=%E0%B8%B3#%E0%BA%B3\x07https://example.test/отчёт?q=a%2f+b&q=%E0%B8%B3#%E0%BA%B3\x1b]8;;\x07'],
    ['See (HTTP://Example.test/a(b)?x=1#ok).', 'See (\x1b]8;;HTTP://Example.test/a(b)?x=1#ok\x07HTTP://Example.test/a(b)?x=1#ok\x1b]8;;\x07).'],
    ['"https://example.test/a!"', '"\x1b]8;;https://example.test/a!\x07https://example.test/a!\x1b]8;;\x07"'],
    ['Открыть (https://example.test/a(b)?v=1#top)?',
      'Открыть (\x1b]8;;https://example.test/a(b)?v=1#top\x07https://example.test/a(b)?v=1#top\x1b]8;;\x07)?'],
    ['См. «https://example.test/a»', 'См. «\x1b]8;;https://example.test/a\x07https://example.test/a\x1b]8;;\x07»'],
    ['«https://example.test/a#top?»?', '«\x1b]8;;https://example.test/a#top?\x07https://example.test/a#top?\x1b]8;;\x07»?'],
    ['http://example.test, next', '\x1b]8;;http://example.test\x07http://example.test\x1b]8;;\x07, next'],
    ['https:///bad.test https://?x https://:0 http://example.test:', 'https:///bad.test https://?x https://:0 http://example.test:'],
    ['https://example.test\\bad https://a@@b.test https://0x7f.1/', 'https://example.test\\bad https://a@@b.test https://0x7f.1/'],
    ['ftp://example.test javascript:open(https://nested.test) //example.test', 'ftp://example.test javascript:open(https://nested.test) //example.test'],
    ['ht\x07tps://example.test https://exam\x9b31mple.test', 'https://example.test https://example.test'],
    ['ht\x07tps://outer.test/?next=[https://inner.test/] https://valid.test/#end?',
      'https://outer.test/?next=[https://inner.test/] \x1b]8;;https://valid.test/#end?\x07https://valid.test/#end?\x1b]8;;\x07'],
    ['htt\x9b0mps://outer.test/?next=[nested](https://inner.test/)', 'https://outer.test/?next=[nested](https://inner.test/)'],
    ['[ht\x07tps://outer.test/?next=[https://inner.test/]]', '[https://outer.test/?next=[https://inner.test/]]'],
    ['https://example.test/?valid=1\x07#tail https://a.test/?bad=\x9d8;;https://hidden.test\x9cend',
      'https://example.test/?valid=1#tail https://a.test/?bad=end'],
    ['https://example.test/%ZZ(https://nested.test) https://a.test/?q=\tbad',
      'https://example.test/%ZZ(https://nested.test) https://a.test/?q= bad'],
    ['Safe\x1b]8;;https://hidden.test\x1b\\.\x90 https://hidden.test\x9c\x7f\x1b[\nNext\x1b]8;; https://hidden.test', 'Safe.\nNext'],
  ];
  const boundaries = [
    'См. «(https://example.test/a)»',
    '"(https://example.test/a(b)?v=1#top?)"?',
    '//outer.test/?next=[https://inner.test/] https://valid.test/#end?',
    'https\x1b://outer.test/?next=[https://inner.test/] https://valid.test/#end?',
    'path/to/entry?next=[nested](https://inner.test/)',
    '[https://example.test/]',
  ].join('\n');
  const boundaryLines = [
    'См. «(\x1b]8;;https://example.test/a\x07https://example.test/a\x1b]8;;\x07)»',
    '"(\x1b]8;;https://example.test/a(b)?v=1#top?\x07https://example.test/a(b)?v=1#top?\x1b]8;;\x07)"?',
    '//outer.test/?next=[https://inner.test/] \x1b]8;;https://valid.test/#end?\x07https://valid.test/#end?\x1b]8;;\x07',
    'https//outer.test/?next=[https://inner.test/] \x1b]8;;https://valid.test/#end?\x07https://valid.test/#end?\x1b]8;;\x07',
    'path/to/entry?next=[nested](https://inner.test/)',
    '[\x1b]8;;https://example.test/\x07https://example.test/\x1b]8;;\x07]',
  ];
  const structural = [
    ['https://valid.test/before\nДо\x1b[31\x1b]8;;\nhttps://hidden.test/', [
      '\x1b]8;;https://valid.test/before\x07https://valid.test/before\x1b]8;;\x07', 'До',
    ]],
    ['До\x9b31\x9d8;;\nhttps://hidden.test/\x9c после https://valid.test/after', [
      'До после \x1b]8;;https://valid.test/after\x07https://valid.test/after\x1b]8;;\x07',
    ]],
    ['См. «https://example.test/a»…\nСравнить «https://example.test/a»/«https://example.test/b»?\n«(https://[::1]/a(b)?q=a%2Fb#tail?)»!', [
      'См. «\x1b]8;;https://example.test/a\x07https://example.test/a\x1b]8;;\x07»…',
      'Сравнить «\x1b]8;;https://example.test/a\x07https://example.test/a\x1b]8;;\x07»/«\x1b]8;;https://example.test/b\x07https://example.test/b\x1b]8;;\x07»?',
      '«(\x1b]8;;https://[::1]/a(b)?q=a%2Fb#tail?\x07https://[::1]/a(b)?q=a%2Fb#tail?\x1b]8;;\x07)»!',
    ]],
    ['Сравнить («https://a.test/a» или «https://b.test/b»)?\n((https://a.test/a)/(https://b.test/b))', [
      'Сравнить («\x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07» или «\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»)?',
      '((\x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07)/(\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07))',
    ]],
    ['Сравнить «https://a.test/a»/(«https://b.test/b»)?\n«https://a.test/a»/[Сводка](https://b.test/b)\n[Сводка](https://a.test/a)/«https://b.test/b»', [
      'Сравнить «\x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07»/(«\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»)?',
      '«\x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07»/\x1b]8;;https://b.test/b\x07Сводка\x1b]8;;\x07',
      '\x1b]8;;https://a.test/a\x07Сводка\x1b]8;;\x07/«\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»',
    ]],
    ['("[Сводка](https://a.test/a)")"https://b.test/b"', [
      '("\x1b]8;;https://a.test/a\x07Сводка\x1b]8;;\x07")"\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07"',
    ]],
    ['«[Сводка: отчёт](https://a.test/a)»/(«https://[::1]/a(b)?q=a%2Fb#tail?»)?', [
      '«\x1b]8;;https://a.test/a\x07Сводка:\x1b]8;;\x07',
      '\x1b]8;;https://a.test/a\x07отчёт\x1b]8;;\x07»/(«\x1b]8;;https://[::1]/a(b)?q=a%2Fb#tail?\x07https://[::1]/a(b)?q=a%2Fb#tail\x1b]8;;\x07',
      '\x1b]8;;https://[::1]/a(b)?q=a%2Fb#tail?\x07?\x1b]8;;\x07»)?',
    ], 40],
    ['«https://example.test/\x07a»/«https://hidden.test/» https://valid.test/', [
      '«https://example.test/a»/«https://hidden.test/» \x1b]8;;https://valid.test/\x07https://valid.test/\x1b]8;;\x07',
    ]],
    ['[Сводка](https://a.test/a)/«https://bad.test/\x07path»/[Скрыто](https://hidden.test/) https://b.test/b\n[Битая](https://bad.test/\x07path)[Скрыто](https://hidden.test/) https://b.test/b', [
      '\x1b]8;;https://a.test/a\x07Сводка\x1b]8;;\x07/«https://bad.test/path»/[Скрыто](https://hidden.test/) \x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07',
      '[Битая](https://bad.test/path)[Скрыто](https://hidden.test/) \x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07',
    ]],
  ] as const;
  const phraseCases = [
    ['См. (отчёт https://example.test/a)…',
      'См. (отчёт \x1b]8;;https://example.test/a\x07https://example.test/a\x1b]8;;\x07)…'],
    ['Сравнить (отчёт https://a.test/a)/«https://b.test/b»?',
      'Сравнить (отчёт \x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07)/«\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»?'],
    ['См. (полный отчёт за месяц https://example.test/a(b)?q=a%2Fb#tail)…',
      'См. (полный отчёт за месяц \x1b]8;;https://example.test/a(b)?q=a%2Fb#tail\x07https://example.test/a(b)?q=a%2Fb#tail\x1b]8;;\x07)…'],
    ['Сравнить («https://a.test/a» или «https://b.test/b»)/«https://c.test/c»?',
      'Сравнить («\x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07» или «\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»)/«\x1b]8;;https://c.test/c\x07https://c.test/c\x1b]8;;\x07»?'],
    ['Сравнить («https://a.test/a» или «https://b.test/b»)/[Сводка](https://c.test/c)?',
      'Сравнить («\x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07» или «\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»)/\x1b]8;;https://c.test/c\x07Сводка\x1b]8;;\x07?'],
    ['«См. [отчёт [Сводка](https://[::1]/a(b)[v]?q=a%2Fb#tail?)]»/<https://b.test/b>',
      '«См. [отчёт \x1b]8;;https://[::1]/a(b)[v]?q=a%2Fb#tail?\x07Сводка\x1b]8;;\x07]»/<\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07>'],
    ['См. (отчёт https://bad.test/\x07path)/«https://hidden.test/» https://valid.test/',
      'См. (отчёт https://bad.test/path)/«https://hidden.test/» \x1b]8;;https://valid.test/\x07https://valid.test/\x1b]8;;\x07'],
    ['[Битая](https://bad.test/%ZZ)/[Скрыто](https://hidden.test/) https://valid.test/',
      '[Битая](https://bad.test/%ZZ)/[Скрыто](https://hidden.test/) \x1b]8;;https://valid.test/\x07https://valid.test/\x1b]8;;\x07'],
    ['See ‘the team’s report https://a.test/a’/«https://b.test/b»?',
      'See ‘the team’s report \x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07’/«\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»?'],
    ["'https://example.test/O'Reilly'/«https://b.test/b»",
      "'\x1b]8;;https://example.test/O'Reilly\x07https://example.test/O'Reilly\x1b]8;;\x07'/«\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»"],
    ["See 'l'équipe https://a.test/a'/([[Сводка](https://b.test/b)])",
      "See 'l'équipe \x1b]8;;https://a.test/a\x07https://a.test/a\x1b]8;;\x07'/([\x1b]8;;https://b.test/b\x07Сводка\x1b]8;;\x07])"],
    ['‘зв’язок https://a.test/п’ять’/[[https://label.test/](https://b.test/b)]',
      '‘зв’язок \x1b]8;;https://a.test/п’ять\x07https://a.test/п’ять\x1b]8;;\x07’/[\x1b]8;;https://b.test/b\x07https://label.test/\x1b]8;;\x07]'],
    ["'https://bad.test/O'\x07Reilly'/«https://hidden.test/» https://valid.test/",
      "'https://bad.test/O'Reilly'/«https://hidden.test/» \x1b]8;;https://valid.test/\x07https://valid.test/\x1b]8;;\x07"],
    ['Сравнить [[https://label.test/](https://bad.test/%ZZ) или https://b.test/b]',
      'Сравнить [[https://label.test/](https://bad.test/%ZZ) или \x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07]'],
    ['([[Сводка](https://bad.test/\x07path)]/[Скрыто](https://hidden.test/)) «https://b.test/b»',
      '([[Сводка](https://bad.test/path)]/[Скрыто](https://hidden.test/)) «\x1b]8;;https://b.test/b\x07https://b.test/b\x1b]8;;\x07»'],
  ] as const;
  for (const hyperlinks of [false, 'missing'] as const) {
    const fallback = open(longUrl, 20, 40, 'tui', [], false, undefined, undefined, undefined, hyperlinks);
    assert.deepEqual(fallback.render(), ['Вопрос', 'https://example.test/0123456789012345678', '?q=a%2Fb&n=2#tail', '', ...tail(0), hint]);
    fallback.keys('tui.select.up', 'tui.select.confirm');
    assert.deepEqual(fallback.render(), ['https://example.test/0123456789012345678', '?q=a%2Fb&n=2#tail', 'Свой ответ', '', 'Esc к списку']);
    fallback.keys('\x1b', 'tui.select.cancel');
    assert.deepEqual((await fallback.result).details, { answer: null, cancelled: true });
  }
  const oversized = open('https://example.test/' + 'x'.repeat(8192), 8);
  assert.deepEqual(oversized.render(), ['https://example.test/xxxxxxxxxxxxxxxxxxx', ...tail(0), hint + ' · ↓']);
  oversized.keys('tui.select.cancel');
  assert.deepEqual((await oversized.result).details, { answer: null, cancelled: true });
  const unsafeLabels = open([
    '[x](https://a.test/ https://nested.test/)', '[x]\x1b[0m(https://a.test/)', '[](https://a.test/)', 'ftp://a.test/[x](https://nested.test/)',
    '[Сводка]( https://example.test/?v=1#top затем https://valid.test/', '[другая]( \t ', 'https://valid.test/after',
  ].join('\n'), 20, 72);
  const indentedLabel = open('[  A](https://example.test/)', 20, 1);
  const labelFrames = [unsafeLabels.render(), indentedLabel.render()];
  for (const panel of [unsafeLabels, indentedLabel]) {
    panel.keys('tui.select.cancel');
    assert.deepEqual((await panel.result).details, { answer: null, cancelled: true });
  }
  assert.deepEqual(labelFrames, [
    ['Вопрос', '[x](https://a.test/ https://nested.test/)', '[x](https://a.test/)', '[](https://a.test/)', 'ftp://a.test/[x](https://nested.test/)',
      '[Сводка]( https://example.test/?v=1#top затем \x1b]8;;https://valid.test/\x07https://valid.test/\x1b]8;;\x07', '[другая](',
      '\x1b]8;;https://valid.test/after\x07https://valid.test/after\x1b]8;;\x07', ...tail(0), hint],
    ['…', ' ', ' ', '\x1b]8;;https://example.test/\x07A\x1b]8;;\x07', '', '›', '…', '…', '…', '…'],
  ]);
  const graphemeLink = open(`[${threeCellGrapheme}](https://example.test/)`, 8, 3);
  assert.equal(graphemeLink.render()[0], `\x1b]8;;https://example.test/\x07${threeCellGrapheme}\x1b]8;;\x07`);
  assert.equal(graphemeLink.render(1)[0], '…');
  graphemeLink.keys('tui.select.cancel');
  assert.deepEqual((await graphemeLink.result).details, { answer: null, cancelled: true });
  const short = open('Факт один.\n\nФакт два.');
  assert.deepEqual(short.seen.opts, { blocked: { kind: 'question', message: 'mypi_ask' } });
  assert.equal(short.seen.component.capturesViewportInput, true);
  const shortLines = short.render();
  within(shortLines, 10);
  assert.deepEqual(shortLines, ['Вопрос', 'Факт один.', '', 'Факт два.', '', ...tail(0), hint]);
  assert.deepEqual(short.emits(), [pair[0]]);
  short.keys('tui.select.confirm');
  short.controller.abort();
  assert.deepEqual((await short.result).details, { answer: 'A', custom: false });
  assert.equal(short.seen.finishes, 1);
  assert.deepEqual(short.emits(), pair);
  for (const [manager, hasText, reads] of [
    [branch(previous, message('assistant', text('Current explanation.'), call), toolResult), true, 1],
    [branch(previous, message('assistant', text('\x1b[31m  '), call, text('AFTER_CALL')), toolResult), true, 1],
    [branch(toolResult), false, 1],
    [branch(), false, 1],
    [{ getSessionFile: () => undefined, getBranch() { throw new Error('unavailable'); } }, false, 1],
    [{ getSessionFile: () => undefined }, false, 0],
  ] as const) {
    const panel = open('Факт один.\n\nФакт два.', 20, 40, 'tui', [], false, undefined, manager);
    assert.equal(panel.seen.reads, reads);
    const frame = [...shortLines.slice(0, -1), hasText ? contextHint : hint];
    assert.deepEqual(panel.render(), frame);
    panel.seen.component.invalidate();
    assert.deepEqual(panel.render(), frame);
    assert.equal(panel.seen.reads, reads);
    panel.keys('tui.select.cancel');
    assert.deepEqual((await panel.result).details, { answer: null, cancelled: true });
  }
  const tab = 'tui.input.tab', escape = 'tui.select.cancel', enter = 'tui.select.confirm';
  const malformed = open('Q?', 20, 40, 'tui', [], false, undefined,
    branch({ type: 'message', get message() { throw new Error('unreadable entry'); } }));
  if (malformed.seen.customs) malformed.keys(escape);
  await assert.rejects(malformed.result, /unreadable entry/);
  assert.equal(malformed.seen.customs, 0);
  assert.deepEqual(malformed.emits(), pair);
  const messageTitle = 'Последнее сообщение агента', messageHint = '↑↓ PgUp/PgDn · Esc к списку';
  const current = message('assistant', text('\tFirst reason.\x1b[31m'),
    { type: 'thinking', thinking: 'PRIVATE_THINKING', thinkingSignature: 'PRIVATE_SIGNATURE' },
    { ...call, id: 'sibling-call' }, { ...text('Second \x1b]8;;PRIVATE_URL\x1b\\reason.\x1b]8;;\x07'), textSignature: 'TEXT_SIGNATURE' },
    call, text('AFTER_CALL'));
  const user = message('user', text('USER_PROMPT'));
  const system = message('system', text('SYSTEM_PROMPT'));
  const service = { ...message('assistant', text('SERVICE_MESSAGE')), type: 'custom_message' };
  for (const [manager, expected] of [
    [branch(previous, user, current, toolResult, system, service), ['  First reason.', 'Second reason.']],
    [branch(message('assistant', text('Earlier explanation.'), { ...call, id: 'old-call' }, text('Still earlier.')),
      message('assistant', text(' \x1b[0m\x1b]8;;PRIVATE_URL\x07'), call, text('AFTER_CALL')), toolResult),
    ['Earlier explanation.', 'Still earlier.']],
    [branch(message('assistant', text('Before the earlier call.'), { ...call, arguments: { question: 'EARLIER_CALL_ARGUMENT' } },
      text('After the earlier call.')), message('assistant', call), toolResult), ['Before the earlier call.', 'After the earlier call.']],
    [branch(previous), ['Previous explanation.']],
    [branch(user, system, service, toolResult, message('assistant', { type: 'thinking', thinking: 'PRIVATE_THINKING' }, call)), []],
  ] as const) {
    const panel = open('Q?', 20, 40, 'tui', [], false, undefined, manager);
    const frame = panel.render();
    panel.keys(tab);
    if (expected.length === 0) {
      assert.equal(panel.render(), frame);
      assert.equal(panel.seen.renders, 0);
    } else {
      assert.deepEqual(panel.render(), [messageTitle, ...expected, messageHint]);
      panel.keys(escape);
      assert.deepEqual(panel.render(), frame);
    }
    assert.equal(panel.seen.reads, 1);
    assert.deepEqual(panel.emits(), [pair[0]]);
    panel.keys(escape);
    assert.deepEqual((await panel.result).details, { answer: null, cancelled: true });
  }
  const messageParagraphs = Array.from({ length: 8 }, (_, i) => `Довод ${i + 1}`);
  const messageText = ['\tНачало\x1b[31m', ...messageParagraphs, '漢'.repeat(21), 'x'.repeat(80) + 'end',
    '\x1b]8;;HIDDEN\x07Последняя \x9d8;;HIDDEN_C1\x9cстрока\x9b0m'].join('\n\n');
  const messageBranch = branch(message('assistant', text(messageText), call));
  const messageLines = ['  Начало', '', ...messageParagraphs.flatMap(paragraph => [paragraph, '']), '漢'.repeat(20), '漢', '',
    'x'.repeat(40), 'x'.repeat(40), 'end', '', 'Последняя строка'];
  for (const manager of [undefined, messageBranch]) {
    const blankSeparators = open('Q?\n\n', 12, 40, 'tui', [], false, undefined, manager);
    const blankFrame = blankSeparators.render();
    within(blankFrame, 8);
    assert.deepEqual(blankFrame, ['Вопрос', 'Q?', '', ...tail(0), manager ? contextHint : hint]);
    blankSeparators.keys('tui.select.pageDown');
    assert.deepEqual(blankSeparators.render(), blankFrame);
    if (manager) {
      blankSeparators.keys(tab);
      const firstMessage = blankSeparators.render();
      within(firstMessage, 8);
      assert.deepEqual(firstMessage, [messageTitle, ...messageLines.slice(0, 6), messageHint]);
      blankSeparators.keys('tui.select.pageDown');
      assert.deepEqual(blankSeparators.render(), [messageTitle, ...messageLines.slice(6, 12), messageHint]);
      blankSeparators.keys(escape);
      assert.deepEqual(blankSeparators.render(), blankFrame);
    }
    blankSeparators.keys(escape);
    assert.deepEqual((await blankSeparators.result).details, { answer: null, cancelled: true });
  }
  const burst = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch);
  burst.render();
  burst.keys(tab, 'tui.select.pageDown');
  const firstReaderPage = burst.render();
  burst.keys(escape);
  burst.terminal.rows = 8;
  burst.render();
  burst.keys(tab, 'tui.select.pageDown');
  assert.deepEqual([firstReaderPage, burst.render()], [
    [messageTitle, ...messageLines.slice(11, 22), messageHint],
    [messageTitle, ...messageLines.slice(4, 8), messageHint],
  ]);
  burst.keys('tui.select.pageUp', 'tui.select.pageUp', 'tui.select.down');
  assert.deepEqual(burst.render(), [messageTitle, ...messageLines.slice(1, 5), messageHint]);
  burst.keys('tui.select.pageDown', escape, tab);
  assert.deepEqual(burst.render(), [messageTitle, ...messageLines.slice(0, 4), messageHint]);
  burst.keys(escape, escape);
  assert.deepEqual((await burst.result).details, { answer: null, cancelled: true });
  const paragraphs = Array.from({ length: 8 }, (_, index) => `Абзац ${index + 1}: факты о задаче и о том, что из них следует для выбора ответа.`);
  const question = [...paragraphs, 'Слово' + 'о'.repeat(45), '\tс табом', '漢字の行 とても長い 漢字の行', 'Конец'].join('\n\n');
  const lines = wrapQuestion(question, 40);
  const readable = lines.filter(line => line.trim() !== '');
  const long = open(question);
  const first = long.render();
  within(first, 13);
  assert.deepEqual(first, ['Вопрос', ...lines.slice(0, 6), `↓ ещё ${lines.length - 6} строк`, ...tail(0), hint]);
  assert.equal(long.render(), first);
  long.keys('unknown');
  assert.equal(long.seen.renders, 0);
  assert.equal(long.render(), first);
  long.keys('tui.select.down');
  assert.equal(long.seen.renders, 1);
  assert.deepEqual(long.render(), [...first.slice(0, -5), ...tail(1), hint]);
  assert.deepEqual(first.slice(-5), [...tail(0), hint]);
  for (const manager of [undefined, messageBranch]) {
    const listHint = manager ? contextHint : hint;
    const scrollHint = listHint + (manager ? ' ' : ' · ');
    for (const { rows, text, win, height, forward, back } of [
      { rows: 20, text: lines, win: 6, height: 13, forward: 'tui.editor.cursorRight', back: 'tui.select.pageUp' },
      { rows: 8, text: readable, win: 1, height: 6, forward: 'tui.select.pageDown', back: 'tui.editor.cursorLeft' },
    ]) {
      const panel = rows === 20 && !manager ? long : open(question, rows, 40, 'tui', [], false, undefined, manager);
      if (rows === 8) {
        assert.deepEqual(panel.render(), [readable[0], ...tail(0), scrollHint + '↓']);
        panel.keys('tui.select.up');
        assert.deepEqual(panel.render(), [readable[0], ...tail(3), scrollHint + '↓']);
        panel.keys('tui.select.down', 'tui.select.down');
      } else if (manager) panel.keys('tui.select.down');
      const last = text.length - win;
      const page = (start: number) => {
        const frame = panel.render();
        within(frame, height);
        const rest = last - start;
        const bottom = win === 1 ? scrollHint + (start === 0 ? '↓' : rest === 0 ? '↑' : '↑↓') : listHint;
        assert.deepEqual(frame.slice(-5), [...tail(1), bottom]);
        assert.deepEqual(frame.slice(0, -5), win === 1 ? [text[start]] : [
          start === 0 ? 'Вопрос' : `Вопрос · ↑ ещё ${start} строк`, ...text.slice(start, start + win),
          rest === 0 ? '— конец вопроса —' : `↓ ещё ${rest} строк`,
        ]);
      };
      let start = 0;
      page(start);
      for (let i = 0; i < Math.ceil(last / win); i++) {
        panel.keys(forward);
        start = Math.min(last, start + win);
        page(start);
      }
      assert.equal(start, last);
      panel.keys(forward, forward);
      page(last);
      for (let i = 0; i < Math.ceil(last / win); i++) {
        panel.keys(back);
        start = Math.max(0, start - win);
        page(start);
      }
      assert.equal(start, 0);
      panel.keys(back);
      page(0);
      panel.keys(enter);
      assert.deepEqual((await panel.result).details, { answer: 'B', custom: false });
      assert.deepEqual(panel.emits(), pair);
    }
  }
  const resized = open(question);
  resized.render();
  resized.keys('tui.select.down', 'tui.editor.cursorRight');
  const beforeResize = resized.render();
  resized.terminal.rows = 8;
  const lower = resized.render();
  within(lower, 6);
  assert.deepEqual(lower.slice(-5), [...tail(1), hint + ' · ↑↓']);
  assert.notEqual(lower, beforeResize);
  resized.terminal.rows = 200;
  resized.terminal.columns = 20;
  const expanded = resized.render();
  const rewrapped = wrapQuestion(question, 20);
  within(expanded, rewrapped.length + 7, 20);
  assert.deepEqual(expanded.slice(0, -6), ['Вопрос', ...rewrapped]);
  assert.equal(expanded.find(line => line.startsWith('› ')), '› B');
  resized.terminal.rows = 20;
  resized.terminal.columns = 40;
  assert.deepEqual(resized.render(), [...first.slice(0, -5), ...tail(1), hint]);
  const cached = resized.render();
  resized.seen.component.invalidate();
  assert.notEqual(resized.render(), cached);
  assert.deepEqual(resized.render(), cached);
  resized.keys('tui.select.cancel');
  const cancelled = await resized.result;
  assert.deepEqual(cancelled.details, { answer: null, cancelled: true });
  assert.deepEqual(resized.inputs, []);
  assert.deepEqual(resized.emits(), pair);
  for (const [rows, height] of [[5, 3], [4, 2], [3, 1], [1, 1]] as const) {
    const cramped = open(question, rows);
    for (let cursor = 0; cursor < choices.length; cursor++) {
      const frame = cramped.render();
      within(frame, height);
      assert.deepEqual(frame, [...(height === 3 ? [readable[0]] : []), tail(cursor)[cursor],
        ...(height === 3 ? [hint + ' · ↓'] : height === 2 ? [hint] : [])]);
      cramped.keys('tui.select.down');
    }
    assert.ok(cramped.render().includes(tail(0)[0]!));
    cramped.keys('tui.select.cancel');
    assert.deepEqual((await cramped.result).details, { answer: null, cancelled: true });
  }
  const fourChoices = ['A (рекомендую)', 'B', 'C', 'D', ...choices.slice(2)];
  const four = open('Что приложить?', 20, 40, 'tui', [], false, ['A', 'B', 'C', 'D']);
  assert.deepEqual(four.render(), ['Вопрос', 'Что приложить?', '', ...tail(0, fourChoices), hint]);
  four.terminal.rows = 7;
  for (const [cursor, start] of [0, 0, 1, 2, 3, 3].entries()) {
    const frame = four.render();
    within(frame, 5);
    assert.deepEqual(frame, ['Что приложить?', ...tail(cursor, fourChoices).slice(start, start + 3), hint]);
    four.keys('tui.select.down');
  }
  four.keys('tui.select.up', 'tui.select.up', 'tui.select.up', 'tui.select.confirm');
  assert.deepEqual((await four.result).details, { answer: 'D', custom: false });
  const wideLabel = '漢字🟢'.repeat(6);
  const narrow = open('漢字漢字漢字 ab', 20, 40, 'tui', [], false, ['A', wideLabel]);
  narrow.keys('tui.select.down');
  const narrowView = narrow.render(10);
  within(narrowView, 9, 10);
  assert.deepEqual(narrowView.slice(1, -6), wrapQuestion('漢字漢字漢字 ab', 10));
  assert.equal(narrowView.find(line => line.startsWith('› ')), '› 漢字🟢…');
  narrow.terminal.rows = 1;
  assert.deepEqual(narrow.render(1), ['›']);
  narrow.keys('tui.select.confirm');
  assert.deepEqual((await narrow.result).details, { answer: wideLabel, custom: false });
  const startDraft = (panel: ReturnType<typeof open>) => panel.keys('tui.select.up', enter);
  const own = open('Q?');
  startDraft(own);
  own.seen.component.focused = true;
  const emptyDraft = own.render();
  assert.ok(emptyDraft.includes('Свой ответ'));
  assert.equal(own.editors.length, 1);
  assert.deepEqual(own.inputs, []);
  own.keys('  ', 'tui.input.submit');
  assert.deepEqual(own.render(), emptyDraft);
  assert.equal(own.seen.finishes, 0);
  own.keys('\x1b[200~Первый абзац.\n\nВторой абзац.  \x1b[201~');
  assert.ok(own.render().includes('Первый абзац.'));
  assert.equal(own.seen.finishes, 0);
  own.keys('tui.input.submit');
  assert.deepEqual((await own.result).details, { answer: 'Первый абзац.\n\nВторой абзац.', custom: true });
  assert.equal(own.seen.finishes, 1);
  assert.deepEqual(own.emits(), pair);

  const thinDraft = open('Q?', 20, 20);
  thinDraft.seen.component.focused = true;
  startDraft(thinDraft);
  thinDraft.keys('漢字', 'tui.editor.cursorLeft');
  const wideFrame = thinDraft.render();
  assert.ok(wideFrame.includes(`漢${thinDraft.marker}字`));
  const wideEditor = thinDraft.editors[0]!;
  const editorFrames = wideEditor.frames.length;
  for (const width of [2, 1, 0]) {
    thinDraft.terminal.columns = width;
    const frame = thinDraft.render();
    assert.equal(wideEditor.frames.length, editorFrames, `editor rendered at width ${width}`);
    assert.ok(frame.length <= Number(width > 0));
    assert.ok(frame.every(line => cellWidth(line) <= width));
    assert.equal(thinDraft.seen.finishes, 0);
  }
  thinDraft.terminal.columns = 20;
  assert.deepEqual(thinDraft.render(), wideFrame);
  assert.deepEqual(thinDraft.editors, [wideEditor]);
  thinDraft.keys('注', 'tui.input.submit');
  assert.deepEqual((await thinDraft.result).details, { answer: '漢注字', custom: true });
  assert.equal(thinDraft.seen.finishes, 1);
  assert.deepEqual(thinDraft.emits(), pair);

  const threeCellDraft = open('Q?', 20, 4);
  threeCellDraft.seen.component.focused = true;
  startDraft(threeCellDraft);
  threeCellDraft.keys(`${threeCellGrapheme}Z`, 'tui.editor.cursorLeft');
  const fittingFrame = threeCellDraft.render();
  assert.ok(fittingFrame.includes(`${threeCellGrapheme}${threeCellDraft.marker}Z`));
  threeCellDraft.terminal.columns = 3;
  assert.deepEqual(threeCellDraft.render(), ['…']);
  assert.equal(threeCellDraft.seen.finishes, 0);
  threeCellDraft.terminal.columns = 4;
  assert.deepEqual(threeCellDraft.render(), fittingFrame);
  assert.equal(threeCellDraft.editors.length, 1);
  threeCellDraft.keys('!', 'tui.input.submit');
  assert.deepEqual((await threeCellDraft.result).details, { answer: `${threeCellGrapheme}!Z`, custom: true });
  assert.equal(threeCellDraft.seen.finishes, 1);
  assert.deepEqual(threeCellDraft.emits(), pair);

  const burstDraft = open('Q?', 20, 3);
  burstDraft.seen.component.focused = true;
  startDraft(burstDraft);
  assert.ok(burstDraft.render().includes(burstDraft.marker));
  const burstEditor = burstDraft.editors[0]!;
  assert.deepEqual(burstEditor.frames.at(-1), { width: 3, focused: true });
  const pasteGrapheme = `\x1b[200~${threeCellGrapheme}Z\x1b[201~`;
  burstDraft.keys(pasteGrapheme, 'tui.editor.cursorLeft');
  assert.deepEqual(burstEditor.events, [pasteGrapheme, 'tui.editor.cursorLeft']);
  assert.deepEqual(burstDraft.render(), ['…']);
  assert.equal(burstDraft.seen.finishes, 0);
  burstDraft.terminal.columns = 4;
  assert.ok(burstDraft.render().includes(`${threeCellGrapheme}${burstDraft.marker}Z`));
  assert.deepEqual(burstDraft.editors, [burstEditor]);
  burstDraft.keys('!', 'tui.input.submit');
  assert.deepEqual((await burstDraft.result).details, { answer: `${threeCellGrapheme}!Z`, custom: true });
  assert.equal(burstDraft.seen.finishes, 1);
  assert.deepEqual(burstDraft.emits(), pair);

  const resizedDraft = open('Q?', 20, 40, 'tui', [], false, undefined, branch(previous));
  const draftLine = '0123456789'.repeat(3);
  const up = 'tui.editor.cursorUp';
  resizedDraft.seen.component.focused = true;
  startDraft(resizedDraft);
  resizedDraft.keys(draftLine);
  resizedDraft.render(40);
  const resizedEditor = resizedDraft.editors[0]!;
  assert.deepEqual(resizedEditor.frames, [{ width: 40, focused: true }]);
  resizedDraft.keys('\x1bm');
  resizedDraft.terminal.columns = 22;
  assert.ok(resizedDraft.render(20).at(-1)?.includes('Esc к полю'));
  resizedDraft.keys(escape, up, up);
  assert.deepEqual(resizedEditor.verticalWidths, [20, 20]);
  assert.equal(resizedEditor.frames.length, 2);
  resizedDraft.keys('\x1bm');
  resizedDraft.terminal.columns = 42;
  assert.ok(resizedDraft.render(40).at(-1)?.includes('Esc к полю'));
  resizedDraft.keys(escape, up);
  assert.deepEqual(resizedEditor.verticalWidths, [20, 20, 40]);
  resizedDraft.keys('\x1b');
  assert.ok(resizedDraft.render(24).includes(tail(3)[3]!));
  resizedDraft.keys(enter, up);
  assert.deepEqual(resizedEditor.verticalWidths, [20, 20, 40, 24]);
  assert.deepEqual(resizedEditor.events, [draftLine, up, up, up, up]);
  assert.deepEqual(resizedDraft.editors, [resizedEditor]);
  assert.equal(resizedDraft.seen.finishes, 0);
  resizedDraft.keys('tui.input.submit');
  assert.deepEqual((await resizedDraft.result).details, { answer: draftLine, custom: true });
  assert.equal(resizedDraft.seen.finishes, 1);
  assert.deepEqual(resizedDraft.emits(), pair);

  const abandon = open('Q?');
  startDraft(abandon);
  abandon.keys('Черновик', '\x1b');
  assert.deepEqual(abandon.render().slice(-5), [...tail(3), hint]);
  assert.equal(abandon.seen.finishes, 0);
  abandon.keys(escape);
  assert.deepEqual((await abandon.result).details, { answer: null, cancelled: true });
  assert.deepEqual(abandon.inputs, []);
  assert.deepEqual(abandon.emits(), pair);
  const explain = open('Q?');
  explain.keys('tui.select.down', 'tui.select.down', 'tui.select.confirm');
  assert.deepEqual((await explain.result).details, { answer: null, explain: true });
  assert.deepEqual(explain.inputs, []);
  assert.deepEqual(explain.emits(), pair);
  const aborted = open('Q?');
  aborted.controller.abort();
  aborted.keys('tui.select.confirm');
  assert.deepEqual((await aborted.result).details, { answer: null, cancelled: true });
  assert.equal(aborted.seen.finishes, 1);
  assert.deepEqual(aborted.emits(), pair);
  const preAborted = open('Q?', 20, 40, 'tui', [], true, undefined, branch(previous));
  assert.deepEqual((await preAborted.result).details, { answer: null, cancelled: true });
  assert.equal(preAborted.seen.customs, 0);
  assert.equal(preAborted.seen.reads, 0);
  assert.deepEqual(preAborted.emits(), pair);
  const rpc = open('Q?', 20, 40, 'rpc', ['B'], false, undefined, branch(previous));
  assert.equal(rpc.seen.reads, 0);
  assert.deepEqual((await rpc.result).details, { answer: 'B', custom: false });
  assert.deepEqual(rpc.selects, [['Q?', ['A (рекомендую)', 'B', 'Не понимаю вопрос — поясни', 'Свой ответ'], { signal: rpc.controller.signal }]]);
  assert.equal(rpc.seen.customs, 0);
  assert.deepEqual(rpc.emits(), pair);

  pi.state.key = 'MP-12';
  await pi.start('startup');
  const original = pi.state.result;
  pi.state.result = (command, args) => args[1] === 'ask' ? { code: 0, killed: false, stdout: '{"ask":true}\n', stderr: '' } : original(command, args);
  const beforeTransfer = pi.calls.length;
  const transfer = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch);
  await settled();
  transfer.seen.component.focused = true;
  startDraft(transfer);
  transfer.keys(`# Отчёт\n\n${pastedMarker}\n`);
  const transferEditor = transfer.editors[0]!;
  const expandedDraft = '# Отчёт\n\nНачало\n\nКонец\n';
  const revised = '# Отчёт\n\n    Только лог\n\n';
  assert.ok(transfer.render().includes(pastedMarker));
  const terminalCycle = ['stop', 'start', 'full render'];
  const beforeEdit = sigint();
  const assertEditListeners = (seen: typeof transfer.seen, ...during: ReturnType<typeof sigint>[]) => {
    const [stop, start] = seen.sigint.slice(-2);
    assert.ok(stop);
    assert.equal(stop.length, beforeEdit.length + 1, 'expected a temporary SIGINT listener at tui.stop');
    assert.deepEqual(stop.slice(0, -1), beforeEdit);
    for (const snapshot of [...during, start]) assert.deepEqual(snapshot, stop);
    assert.deepEqual(sigint(), beforeEdit);
  };
  const editorWarning = 'Сбой редактора · текст не изменён';
  const revisedSave = '# Отчёт\r\n\r\n\tТолько лог\r\n\r\n';
  let atLaunch: unknown;
  edit = async () => {
    atLaunch = [transfer.seen.lifecycle.slice(), transferEditor.focused];
    return revisedSave;
  };
  transfer.keys(ctrlG);
  await settled();
  assert.deepEqual(transfers.slice(), [[expandedDraft, transfer.controller.signal]]);
  assert.deepEqual(atLaunch, [['stop'], false]);
  assert.equal(transferEditor.text, revised);
  assert.equal(transferEditor.cursor, revised.length);
  assert.equal(transferEditor.replacements, 1);
  assert.equal(transferEditor.focused, true);
  assert.deepEqual(transfer.seen.lifecycle, terminalCycle);
  assertEditListeners(transfer.seen, atEdit);
  transfer.keys('tui.editor.cursorLeft', 'tui.editor.cursorLeft');
  const position = transferEditor.cursor;
  const unsafe = ['\x1b[31m', '\x9b31m', '\x00', '\x7f'];
  for (const [reply, failed] of [[async () => revised, false],
    [async () => revisedSave, false], [async () => undefined, false],
    [async () => { throw new Error('sensitive editor detail'); }, true],
    ...unsafe.map(control => [async () => `${control}saved log detail`, true] as const)] as const) {
    const before = transfer.seen.lifecycle.length;
    edit = reply;
    transfer.keys(ctrlG);
    await settled();
    assert.deepEqual(transfers.at(-1), [revised, transfer.controller.signal]);
    assert.equal(transferEditor.text, revised);
    assert.equal(transferEditor.cursor, position);
    assert.equal(transferEditor.replacements, 1);
    assert.equal(transferEditor.focused, true);
    assert.deepEqual(transfer.seen.lifecycle.slice(before), terminalCycle);
    assertEditListeners(transfer.seen, atEdit);
    const frame = transfer.render();
    assert.equal(frame.includes(editorWarning), failed);
    const rendered = frame.join('\n').replaceAll(transfer.marker, '');
    for (const secret of ['sensitive editor detail', 'saved log detail', ...unsafe]) assert.ok(!rendered.includes(secret));
    assert.equal(transfer.seen.finishes, 0);
    assert.deepEqual(transfer.emits(), [pair[0]]);
    assert.deepEqual(pi.calls.slice(beforeTransfer).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
  }
  transfer.keys('!');
  assert.equal(transferEditor.text, '# Отчёт\n\n    Только лог!\n\n');
  assert.ok(!transfer.render().includes(editorWarning));
  edit = async () => '';
  transfer.keys(ctrlG);
  await settled();
  assert.equal(transfers.length, 6 + unsafe.length);
  assert.equal(transferEditor.text, '');
  assert.equal(transferEditor.cursor, 0);
  assert.equal(transferEditor.replacements, 2);
  assert.equal(transferEditor.focused, true);
  transfer.keys('tui.input.submit');
  assert.deepEqual(transfer.editors, [transferEditor]);
  assert.equal(transfer.seen.customs, 1);
  assert.equal(transfer.seen.finishes, 0);
  assert.deepEqual(transfer.emits(), [pair[0]]);
  assert.deepEqual(transfer.inputs, []);
  assert.deepEqual(transfer.selects, []);
  transfer.keys('\x1b', escape);
  assert.deepEqual((await transfer.result).details, { answer: null, cancelled: true });
  assert.deepEqual(transfer.emits(), pair);
  assert.deepEqual(pi.calls.slice(beforeTransfer).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
  edit = async () => undefined;

  const beforeHandoff = pi.calls.length;
  const handoff = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch);
  await settled();
  handoff.seen.component.focused = true;
  const beforeLaunch = transfers.length;
  handoff.keys(ctrlG, tab, ctrlG);
  assert.equal(handoff.render()[0], 'Последнее сообщение агента');
  assert.equal(transfers.length, beforeLaunch);
  handoff.keys(escape);
  startDraft(handoff);
  const handoffEditor = handoff.editors[0]!;
  const paste = '\x1b[200~# Черновик\n\nДо\x07После\x1b[201~';
  handoff.keys(paste, tab, 'tui.input.newLine');
  assert.deepEqual(handoffEditor.events, [paste, tab, 'tui.input.newLine']);
  assert.equal(transfers.length, beforeLaunch);
  const submit = handoffEditor.onSubmit!;
  let save!: (text: string) => void;
  edit = () => new Promise(resolve => { save = resolve; });
  const originalDraft = '# Черновик\n\nДо\x07После\n';
  handoff.keys(ctrlG, ctrlG, 'tui.input.submit', '\x1b', '\x1bm', 'x');
  submit('not an answer');
  assert.deepEqual(transfers.slice(beforeLaunch), [[originalDraft, handoff.controller.signal]]);
  assert.deepEqual(handoffEditor.events, [paste, tab, 'tui.input.newLine']);
  assert.equal(handoffEditor.text, originalDraft);
  assert.equal(handoff.seen.finishes, 0);
  assert.deepEqual(handoff.emits(), [pair[0]]);
  assert.deepEqual(handoff.seen.lifecycle, ['stop']);
  const handoffPending = sigint();
  const edited = '# Отчёт\n\nТолько лог';
  save(edited);
  await settled();
  assert.deepEqual(handoff.seen.lifecycle, terminalCycle);
  assertEditListeners(handoff.seen, atEdit, handoffPending);
  assert.equal(handoffEditor.focused, true);
  assert.equal(handoffEditor.text, edited);
  handoff.keys('tui.editor.cursorLeft');
  assert.ok(handoff.render().includes(`Только ло${handoff.marker}г`));
  assert.deepEqual(handoffEditor.frames.at(-1), { width: 40, focused: true });
  for (const [readerKey, width] of [['\x1bm', 34], ['\x1b[109;3u', 30]] as const) {
    handoff.keys(readerKey);
    assert.equal(handoff.render()[0], 'Последнее сообщение агента');
    handoff.terminal.rows = 8;
    handoff.terminal.columns = width;
    within(handoff.render(), 6, width);
    assert.equal(handoff.render()[0], 'Последнее сообщение агента');
    handoff.keys(escape);
    const frame = handoff.render();
    within(frame.map(line => line.replaceAll(handoff.marker, '')), 6, width);
    assert.ok(frame.includes(`Только ло${handoff.marker}г`));
    assert.deepEqual(handoffEditor.frames.at(-1), { width, focused: true });
  }
  assert.deepEqual(handoff.editors, [handoffEditor]);
  assert.equal(handoff.seen.reads, 1);
  assert.equal(handoff.seen.customs, 1);
  assert.deepEqual(handoff.emits(), [pair[0]]);
  handoff.keys('!');
  assert.ok(handoff.render().includes(`Только ло!${handoff.marker}г`));
  assert.equal(handoff.seen.finishes, 0);
  handoff.keys('tui.input.submit');
  submit('duplicate');
  const handoffAnswer = { answer: '# Отчёт\n\nТолько ло!г', custom: true };
  assert.deepEqual(await handoff.result, { details: handoffAnswer, content: [{ type: 'text', text: JSON.stringify(handoffAnswer) }] });
  assert.equal(handoff.seen.finishes, 1);
  assert.deepEqual(handoff.emits(), pair);
  const askCalls = () => pi.calls.slice(beforeHandoff).map(call => (call[1] as string[]).slice(1, 3));
  assert.deepEqual(askCalls(), [['ask', 'check'], ['journal', 'add']]);
  assert.equal(JSON.parse((pi.calls.at(-1)![1] as string[])[6]!).chosen, handoffAnswer.answer);

  const interrupted = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch);
  await settled();
  interrupted.seen.component.focused = true;
  startDraft(interrupted);
  interrupted.keys('Черновик', ctrlG);
  const interruptedEditor = interrupted.editors[0]!;
  const lateSubmit = interruptedEditor.onSubmit!;
  interrupted.controller.abort();
  interrupted.keys(ctrlG, 'tui.input.submit', '\x1b');
  lateSubmit('not an answer');
  await settled();
  assert.equal(interrupted.seen.finishes, 0);
  assert.deepEqual(interrupted.emits(), [pair[0]]);
  assert.deepEqual(interrupted.seen.lifecycle, ['stop']);
  assert.deepEqual(transfers.at(-1), ['Черновик', interrupted.controller.signal]);
  const interruptedPending = sigint();
  save('not to be applied');
  assert.deepEqual((await interrupted.result).details, { answer: null, cancelled: true });
  assertEditListeners(interrupted.seen, atEdit, interruptedPending);
  interrupted.keys(enter, 'tui.input.submit');
  lateSubmit('still not an answer');
  assert.equal(interruptedEditor.text, 'Черновик');
  assert.equal(interruptedEditor.replacements, 0);
  assert.equal(interruptedEditor.focused, false);
  assert.equal(interrupted.seen.finishes, 1);
  assert.deepEqual(interrupted.seen.lifecycle, terminalCycle);
  assert.deepEqual(interrupted.emits(), pair);
  assert.deepEqual(askCalls(), [['ask', 'check'], ['journal', 'add'], ['ask', 'check']]);

  const cleanupMessage = 'mypi_ask could not remove the temporary draft';
  const cleanupWarning = 'Не удалось удалить временный файл';
  for (const [abort, failedCleanup] of [[true, true], [false, true], [true, false]] as const) {
    const before = pi.calls.length;
    const panel = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch);
    const outcome = panel.result.then((value: unknown) => ({ value }), (error: unknown) => ({ error }));
    await settled();
    panel.seen.component.focused = true;
    startDraft(panel);
    panel.keys('Original draft', 'tui.editor.cursorLeft');
    const field = panel.editors[0]!;
    const position = field.cursor;
    let fail!: (error: Error) => void;
    edit = () => new Promise((_resolve, reject) => { fail = reject; });
    let lifecycleAtFinish: string[] | undefined;
    panel.seen.failOn = phase => { if (phase === 'finish') lifecycleAtFinish = panel.seen.lifecycle.slice(); };
    panel.keys(ctrlG);
    if (abort) panel.controller.abort();
    assert.equal(panel.seen.finishes, 0);
    assert.deepEqual(panel.emits(), [pair[0]]);
    assert.deepEqual(panel.seen.lifecycle, ['stop']);
    const pending = sigint();
    const cause = new Error('private draft and path');
    const failure = failedCleanup ? Object.assign(new DraftCleanupError(), { cause }) : new Error(cleanupMessage, { cause });
    fail(failure);
    await settled();
    assert.deepEqual(panel.seen.lifecycle, terminalCycle);
    assertEditListeners(panel.seen, atEdit, pending);
    assert.equal(field.text, 'Original draft');
    assert.equal(field.cursor, position);
    assert.equal(field.replacements, 0);
    assert.deepEqual(panel.editors, [field]);
    if (!abort) {
      assert.equal(panel.seen.finishes, 0);
      assert.deepEqual(panel.emits(), [pair[0]]);
      const frame = panel.render();
      assert.ok(frame.includes(cleanupWarning));
      assert.ok(!frame.join('\n').includes(cause.message));
      assert.ok(frame.includes(`Original draf${panel.marker}t`));
      panel.keys('!');
      assert.equal(field.text, 'Original draf!t');
      assert.ok(!panel.render().includes(cleanupWarning));
      panel.keys('\x1b', escape);
    }
    const result = await outcome;
    if (abort && failedCleanup) {
      assert.deepEqual(result, { error: new DraftCleanupError() });
      assert.deepEqual(lifecycleAtFinish, terminalCycle);
    } else {
      const details = { answer: null, cancelled: true };
      assert.deepEqual(result, { value: { details, content: [{ type: 'text', text: JSON.stringify(details) }] } });
    }
    const renders = panel.seen.renders;
    panel.keys('tui.input.submit', ctrlG, '\x1b');
    field.onSubmit!('Late answer');
    panel.controller.abort();
    assert.equal(panel.seen.renders, renders);
    assert.equal(panel.seen.finishes, 1);
    assert.deepEqual(panel.emits(), pair);
    assert.deepEqual(pi.calls.slice(before).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
  }

  for (const [failAt, finishThrows] of [['stop', false], ['start', false], ['full render', true]] as const) {
    const before = pi.calls.length;
    const panel = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch);
    let failure: unknown;
    void panel.result.catch((error: unknown) => { failure = error; });
    await settled();
    panel.seen.component.focused = true;
    startDraft(panel);
    panel.keys('Original draft', 'tui.editor.cursorLeft');
    const field = panel.editors[0]!;
    const position = field.cursor;
    panel.seen.failOn = phase => {
      if (phase === failAt || (finishThrows && phase === 'finish')) throw new Error(field.text);
    };
    const beforeLaunch = transfers.length;
    edit = async () => 'Saved replacement';
    panel.keys(ctrlG);
    await settled();
    assert.deepEqual(panel.seen.lifecycle, failAt === 'start' ? ['stop', 'start'] : terminalCycle);
    assert.equal(field.text, 'Original draft');
    assert.equal(field.replacements, 0);
    assert.equal(field.cursor, position);
    if (failAt === 'stop') {
      assertEditListeners(panel.seen);
      assert.equal(transfers.length, beforeLaunch);
      assert.equal(panel.seen.finishes, 0);
      assert.ok(panel.render().includes(editorWarning));
      panel.keys('\x1b', escape);
      assert.deepEqual((await panel.result).details, { answer: null, cancelled: true });
    } else {
      assertEditListeners(panel.seen, atEdit);
      assert.equal(panel.seen.finishes, 1);
      assert.ok(failure instanceof Error);
      assert.equal(failure.message, 'mypi_ask could not restore the terminal after external editing');
    }
    panel.keys('tui.input.submit', ctrlG, '\x1b');
    field.onSubmit!('Late answer');
    panel.controller.abort();
    assert.equal(panel.seen.finishes, 1);
    assert.deepEqual(panel.emits(), pair);
    assert.deepEqual(pi.calls.slice(before).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
  }
  edit = async () => undefined;

  const matching = ['Пример', 'Свой ответ'];
  const rpcLabels = ['Пример (рекомендую)', 'Свой ответ (вариант 2)', choices[2], choices[3]];
  const custom = 'Первый.\n\n| Второй.';
  for (const mode of ['tui', 'rpc']) {
    for (const index of [1, 3]) {
      const before = pi.calls.length;
      const panel = open('Что добавить?', 20, 40, mode, [index, ` ${custom} `], false, matching, branch(previous));
      await settled();
      if (mode === 'tui') {
        assert.deepEqual(panel.render().slice(-5), [...tail(0, [rpcLabels[0]!, matching[1]!, choices[2]!, choices[3]!]), contextHint]);
        if (index === 1) panel.keys('tui.select.down', enter);
        else {
          startDraft(panel);
          assert.ok(panel.render().includes('Свой ответ'));
          panel.editors[0]!.onSubmit!(` ${custom} \n  `);
        }
        assert.equal(panel.seen.customs, 1);
        assert.equal(panel.seen.reads, 1);
        assert.equal(panel.seen.finishes, 1);
        assert.equal(panel.editors.length, Number(index === 3));
        assert.deepEqual(panel.selects, []);
        assert.deepEqual(panel.inputs, []);
      } else {
        assert.deepEqual(panel.selects, [['Что добавить?', rpcLabels, { signal: panel.controller.signal }]]);
        assert.deepEqual(panel.inputs, index === 3 ? [['Свой ответ:', undefined, { signal: panel.controller.signal }]] : []);
        assert.equal(panel.seen.customs, 0);
        assert.equal(panel.seen.reads, 0);
      }
      const chosen = index === 3 ? custom : 'Свой ответ';
      const details = { answer: chosen, custom: index === 3 };
      assert.deepEqual(await panel.result, { details, content: [{ type: 'text', text: JSON.stringify(details) }] });
      assert.deepEqual(panel.emits(), pair);
      assert.deepEqual(pi.calls.slice(before), [
        ['node', [cli, 'ask', 'check', '--agent', 'pi', '--native-id', 's1', '--call', 'call-1', '--question', 'Что добавить?',
          '--options', JSON.stringify(matching)], { cwd: root, timeout: 20000 }],
        ['node', [cli, 'journal', 'add', '--kind', 'decision', '--data',
          JSON.stringify({ by: 'engineer', question: 'Что добавить?', options: matching, chosen, session: 's1' }), '-s', 'task:MP-12'],
        { cwd: root, timeout: 5000 }],
      ]);
    }
  }
  const takenSuffix = [...matching, 'Свой ответ (вариант 2)', 'Свой ответ'];
  const duplicate = open('Что добавить?', 20, 40, 'rpc', [2], false, takenSuffix);
  assert.deepEqual((await duplicate.result).details, { answer: takenSuffix[2], custom: false });
  assert.deepEqual(duplicate.selects, [['Что добавить?', [rpcLabels[0], 'Свой ответ (вариант 3)', takenSuffix[2], 'Свой ответ (вариант 4)', choices[2], choices[3]],
    { signal: duplicate.controller.signal }]]);
  assert.deepEqual(duplicate.inputs, []);

  const callsFrom = pi.calls.length;
  const reading = open(question, 20, 40, 'tui', [], false, undefined, messageBranch);
  await settled();
  reading.render();
  reading.keys('tui.select.down', 'tui.editor.cursorRight');
  const saved = reading.render();
  assert.deepEqual(saved, ['Вопрос · ↑ ещё 6 строк', ...lines.slice(6, 12), `↓ ещё ${lines.length - 12} строк`, ...tail(1), contextHint]);
  reading.keys(tab);
  const messagePage = (start: number) => {
    const frame = reading.render();
    within(frame, 13);
    assert.deepEqual(frame, [messageTitle, ...messageLines.slice(start, start + 11), messageHint]);
  };
  messagePage(0);
  reading.keys(enter, 'tui.editor.cursorLeft', 'tui.editor.cursorRight', tab);
  messagePage(0);
  const lastMessage = messageLines.length - 11;
  for (let start = 1; start <= lastMessage; start++) {
    reading.keys('tui.select.down');
    messagePage(start);
  }
  reading.keys('tui.select.down', 'tui.select.pageDown');
  messagePage(lastMessage);
  for (let start = lastMessage - 1; start >= 0; start--) {
    reading.keys('tui.select.up');
    messagePage(start);
  }
  reading.keys('tui.select.pageUp');
  messagePage(0);
  reading.keys('tui.select.pageDown');
  messagePage(11);
  reading.keys('tui.select.pageDown');
  messagePage(lastMessage);
  reading.keys('tui.select.pageUp');
  messagePage(lastMessage - 11);
  reading.keys(enter, escape);
  assert.deepEqual(reading.render(), saved);
  assert.equal(reading.seen.customs, 1);
  assert.equal(reading.seen.finishes, 0);
  assert.deepEqual(reading.emits(), [pair[0]]);
  assert.equal(reading.seen.reads, 1);
  assert.deepEqual(pi.calls.slice(callsFrom).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
  reading.keys(enter);
  const answer = { answer: 'B', custom: false };
  assert.deepEqual(await reading.result, { details: answer, content: [{ type: 'text', text: JSON.stringify(answer) }] });
  assert.equal(reading.seen.finishes, 1);
  assert.deepEqual(reading.emits(), pair);
  assert.deepEqual(pi.calls.slice(callsFrom + 1), [['node', [cli, 'journal', 'add', '--kind', 'decision', '--data',
    JSON.stringify({ by: 'engineer', question, options: ['A', 'B'], chosen: 'B', session: 's1' }), '-s', 'task:MP-12'], { cwd: root, timeout: 5000 }]]);

  const numbered = Array.from({ length: 12 }, (_, index) => `Question line ${index + 1}`);
  const lastLine = open(numbered.join('\n'), 8, 40, 'tui', [], false, undefined, messageBranch);
  await settled();
  lastLine.render();
  lastLine.keys('tui.select.down', ...numbered.slice(1).map(() => 'tui.select.pageDown'));
  const lastFrame = lastLine.render();
  assert.deepEqual(lastFrame, ['Question line 12', ...tail(1), contextHint + ' ↑']);
  lastLine.keys('tui.select.pageDown', tab);
  lastLine.terminal.rows = 20;
  assert.deepEqual(lastLine.render(), [messageTitle, ...messageLines.slice(0, 11), messageHint]);
  lastLine.terminal.rows = 8;
  lastLine.keys(escape);
  assert.deepEqual(lastLine.render(), lastFrame);
  lastLine.keys(tab, escape, 'tui.select.pageUp', tab);
  assert.deepEqual(lastLine.render(), [messageTitle, ...messageLines.slice(0, 4), messageHint]);
  lastLine.terminal.rows = 20;
  lastLine.keys(escape);
  assert.deepEqual(lastLine.render(), ['Вопрос', ...numbered.slice(0, 6), '↓ ещё 6 строк', ...tail(1), contextHint]);
  lastLine.keys(escape);
  assert.deepEqual((await lastLine.result).details, { answer: null, cancelled: true });

  const resizeReading = open(question, 20, 40, 'tui', [], false, undefined, messageBranch);
  await settled();
  resizeReading.render();
  resizeReading.keys('tui.select.down', 'tui.editor.cursorRight', tab);
  resizeReading.terminal.rows = 8;
  assert.deepEqual(resizeReading.render(), [messageTitle, ...messageLines.slice(0, 4), messageHint]);
  resizeReading.terminal.rows = 20;
  assert.deepEqual(resizeReading.render(), [messageTitle, ...messageLines.slice(0, 11), messageHint]);
  resizeReading.terminal.rows = 12;
  const resizedMessage = resizeReading.render(40);
  within(resizedMessage, 8);
  assert.deepEqual(resizedMessage, [messageTitle, ...messageLines.slice(0, 6), messageHint]);
  const narrowMessage = resizeReading.render(20);
  within(narrowMessage, 8, 20);
  assert.deepEqual(narrowMessage.slice(1, -1), messageLines.slice(0, 6));
  resizeReading.keys('tui.select.pageDown');
  assert.deepEqual(resizeReading.render(20).slice(1, -1), messageLines.slice(6, 12));
  resizeReading.keys('tui.select.pageDown');
  assert.deepEqual(resizeReading.render(20).slice(1, -1), messageLines.slice(12, 18));
  resizeReading.keys('tui.select.down', 'tui.select.down');
  assert.deepEqual(resizeReading.render(20).slice(1, -1), [...messageLines.slice(14, 18), '漢'.repeat(10), '漢'.repeat(10)]);
  resizeReading.terminal.rows = 200;
  assert.deepEqual(resizeReading.render(), [messageTitle, ...messageLines, messageHint]);
  for (const [rows, frame] of [[4, [messageLines[0], messageHint]], [3, [messageLines[0]]], [0, []]] as const) {
    resizeReading.terminal.rows = rows;
    assert.deepEqual(resizeReading.render(), frame);
  }
  resizeReading.terminal.rows = 8;
  assert.deepEqual(resizeReading.render(), [messageTitle, ...messageLines.slice(0, 4), messageHint]);
  resizeReading.keys(escape, 'tui.select.pageDown');
  assert.deepEqual(resizeReading.render(), [readable[7], ...tail(1), contextHint + ' ↑↓']);
  resizeReading.keys(tab);
  assert.deepEqual(resizeReading.render(), [messageTitle, ...messageLines.slice(0, 4), messageHint]);
  resizeReading.keys(escape, 'tui.select.pageUp');
  assert.deepEqual(resizeReading.render(), [readable[6], ...tail(1), contextHint + ' ↑↓']);
  const narrowList = resizeReading.render(25);
  within(narrowList, 6, 25);
  assert.equal(narrowList.at(-1), '↑↓ ←→ Enter Esc Tab ↑↓');
  resizeReading.keys(tab);
  resizeReading.terminal.rows = 4;
  assert.deepEqual(resizeReading.render(), [messageLines[0], messageHint]);
  resizeReading.keys(escape, 'tui.select.pageDown');
  for (const cursor of [1, 2, 3, 0]) {
    assert.deepEqual(resizeReading.render(), [tail(cursor)[cursor], contextHint]);
    resizeReading.keys('tui.select.down');
  }
  resizeReading.terminal.rows = 20;
  assert.deepEqual(resizeReading.render(), saved);
  resizeReading.terminal.rows = 8;
  const narrowQuestion = wrapQuestion(question, 25).filter(line => line.trim() !== '');
  resizeReading.render(25);
  resizeReading.keys(...narrowQuestion.map(() => 'tui.select.pageDown'));
  assert.equal(resizeReading.render(25)[0], narrowQuestion.at(-1));
  resizeReading.keys(tab);
  resizeReading.render(40);
  resizeReading.keys(escape, 'tui.select.pageUp');
  const beforeLast = [readable.at(-2), ...tail(1), contextHint + ' ↑↓'];
  assert.deepEqual(resizeReading.render(), beforeLast);
  resizeReading.keys('tui.select.pageDown', 'tui.select.pageDown', 'tui.select.pageUp');
  assert.deepEqual(resizeReading.render(), beforeLast);
  resizeReading.terminal.rows = 20;
  resizeReading.keys(tab);
  assert.deepEqual(resizeReading.render(), [messageTitle, ...messageLines.slice(0, 11), messageHint]);
  resizeReading.keys(escape, enter);
  assert.deepEqual((await resizeReading.result).details, answer);
  assert.equal(resizeReading.seen.customs, 1);
  assert.equal(resizeReading.seen.finishes, 1);
  assert.deepEqual(resizeReading.emits(), pair);

  const readerHint = '↑↓ PgUp/PgDn · Esc к полю';
  const altM = '\x1bm', csiAltM = '\x1b[109;3u', fieldEscape = '\x1b';
  const pageUp = 'tui.select.pageUp', pageDown = 'tui.select.pageDown';
  const summaryUrl = 'https://example.test/?v=1#top';
  const otherUrl = 'https://example.test/a(b)?x=a+b&x=%2F%23#two';
  const labelUrl = 'https://example.test/draft';
  const linkedQuestion = [
    `[Сводка](${summaryUrl}) и [Сводка](${otherUrl})[Сводка](${summaryUrl}) рядом`,
    `[Длинная подпись 漢 и ещё слово](${labelUrl})`, longUrl,
    '[битая](https://example.test/ next', '[плохая](https://a.test/?q=\x07end)', '[x](https:///bad.test) рядом', 'Конец',
  ].join('\n');
  const summaries = `${span(summaryUrl, 'Сводка')} и ${span(otherUrl, 'Сводка')}${span(summaryUrl, 'Сводка')}`;
  const [urlHead, urlTail] = ['https://example.test/0123456789012345678', '?q=a%2Fb&n=2#tail'];
  const invalid = ['[битая](https://example.test/ next', '[плохая](https://a.test/?q=end)', '[x](https:///bad.test) рядом', 'Конец'];
  const question40 = [`${summaries} рядом`, span(labelUrl, 'Длинная подпись 漢 и ещё слово'), span(longUrl, urlHead), span(longUrl, urlTail), ...invalid];
  const plain40 = ['Сводка и СводкаСводка рядом', 'Длинная подпись 漢 и ещё слово', urlHead, urlTail, ...invalid];
  const url24 = ['https://example.test/012', '3456789012345678?q=a%2Fb', '&n=2#tail'];
  const plain24 = ['Сводка и СводкаСводка', 'рядом', 'Длинная подпись 漢 и ещё', 'слово', ...url24,
    '[битая](https://example.', 'test/ next', '[плохая](https://a.test/', '?q=end)', '[x](https:///bad.test)', 'рядом', 'Конец'];
  const question24 = [summaries, 'рядом', span(labelUrl, 'Длинная подпись 漢 и ещё'), span(labelUrl, 'слово'),
    ...url24.map(text => span(longUrl, text)), ...plain24.slice(7)];
  const linkOptions = ['A', 'https://choice.test/'];
  const linkTail = (cursor: number) => tail(cursor, [choices[0]!, linkOptions[1]!, ...choices.slice(2)]);
  const linkBranch = branch(message('assistant', text('https://reader.test/'), call));
  const linkedCheck = ['node', [cli, 'ask', 'check', '--agent', 'pi', '--native-id', 's1', '--call', 'call-1', '--question', linkedQuestion,
    '--options', JSON.stringify(linkOptions)], { cwd: root, timeout: 20000 }];
  const linkDecision = (chosen: string) => ['node', [cli, 'journal', 'add', '--kind', 'decision', '--data',
    JSON.stringify({ by: 'engineer', question: linkedQuestion, options: linkOptions, chosen, session: 's1' }), '-s', 'task:MP-12'],
    { cwd: root, timeout: 5000 }];
  const linksFrom = pi.calls.length;
  const linkedDraft = open(linkedQuestion, 20, 40, 'tui', [], false, linkOptions, linkBranch);
  await settled();
  const linkedWithin = (frame: string[], rows: number, width: number, index: number, raw: string[], plain: string[]) => {
    assert.deepEqual(frame.slice(index, index + raw.length), raw);
    const visible = frame.map((line, i) => i >= index && i < index + raw.length
      ? line.replace(/\x1b\]8;;[^\x07]+\x07([^\x1b]+)\x1b\]8;;\x07/g, '$1') : line);
    assert.deepEqual(visible.slice(index, index + plain.length), plain);
    assert.ok(visible.every(line => !line.includes('\x1b')));
    within(visible, rows, width);
  };
  const list40 = linkedDraft.render();
  linkedWithin(list40, 13, 40, 1, question40.slice(0, 6), plain40.slice(0, 6));
  assert.deepEqual(list40, ['Вопрос', ...question40.slice(0, 6), '↓ ещё 2 строк', ...linkTail(0), contextHint]);
  assert.equal(linkedDraft.render(), list40);
  linkedDraft.seen.component.invalidate();
  assert.notEqual(linkedDraft.render(), list40);
  assert.deepEqual(linkedDraft.render(), list40);
  linkedDraft.keys('tui.select.down', tab);
  assert.deepEqual(linkedDraft.render(), [messageTitle, 'https://reader.test/', messageHint]);
  linkedDraft.keys(escape);
  assert.deepEqual(linkedDraft.render(), [...list40.slice(0, -5), ...linkTail(1), contextHint]);
  linkedDraft.terminal.rows = 8;
  const list40x8 = linkedDraft.render();
  linkedWithin(list40x8, 6, 40, 0, question40.slice(0, 1), plain40.slice(0, 1));
  assert.deepEqual(list40x8, [`${summaries} рядом`, ...linkTail(1), contextHint + ' ↓']);
  linkedDraft.terminal.rows = 20;
  linkedDraft.terminal.columns = 24;
  linkedWithin(linkedDraft.render(), 13, 24, 1, question24.slice(0, 6), plain24.slice(0, 6));
  linkedDraft.terminal.rows = 8;
  for (const key of [pageDown, pageUp]) {
    const indices = [...question24.keys()];
    for (const index of key === pageDown ? indices : indices.reverse()) {
      const frame = linkedDraft.render();
      linkedWithin(frame, 6, 24, 0, [question24[index]!], [plain24[index]!]);
      assert.deepEqual(frame.slice(1, 5), [...linkTail(1).slice(0, 2), '  Не понимаю вопрос — п…', '  Свой ответ']);
      linkedDraft.keys(key);
    }
  }
  linkedDraft.terminal.rows = 4;
  assert.deepEqual(linkedDraft.render(), ['› https://choice.test/', '↑↓ ←→ Enter Esc Tab']);
  linkedDraft.terminal.rows = 20;
  linkedDraft.terminal.columns = 40;
  linkedDraft.keys(pageUp, 'tui.select.up');
  assert.deepEqual(linkedDraft.render(), list40);
  assert.equal(linkedDraft.render(1)[1], span(summaryUrl, 'С'));
  assert.deepEqual(linkedDraft.render(0), Array<string>(13).fill(''));
  assert.deepEqual(linkedDraft.render(), list40);
  linkedDraft.seen.component.focused = true;
  startDraft(linkedDraft);
  const draftUrl = 'https://draft.test/';
  linkedDraft.keys(draftUrl, 'tui.editor.cursorLeft');
  const linkedEditor = linkedDraft.editors[0]!;
  const editorLine = `https://draft.test${linkedDraft.marker}/`;
  const draftHint = 'Esc к списку · Alt+M агент';
  const draft40 = [...question40, 'Свой ответ', editorLine, draftHint];
  const originalDraft40 = linkedDraft.render();
  assert.deepEqual(originalDraft40, draft40);
  for (const invalidate of [false, true]) {
    linkedDraft.terminal.rows = 4;
    if (invalidate) linkedDraft.seen.component.invalidate();
    const hidden = linkedDraft.render();
    assert.deepEqual(hidden, [editorLine, draftHint]);
    assert.equal(hidden.join('\n').split(linkedDraft.marker).length - 1, 1);
    assert.ok(hidden.every(line => !line.includes('\x1b]8;')));
    linkedDraft.terminal.rows = 20;
    if (invalidate) linkedDraft.seen.component.invalidate();
    assert.deepEqual(linkedDraft.render(), draft40);
    assert.deepEqual(originalDraft40, draft40);
    assert.deepEqual(linkedDraft.editors, [linkedEditor]);
    assert.equal(linkedEditor.text, draftUrl);
    assert.equal(linkedEditor.cursor, draftUrl.length - 1);
    assert.equal(linkedEditor.focused, true);
  }
  assert.equal(linkedDraft.seen.finishes, 0);
  assert.deepEqual(linkedDraft.emits(), [pair[0]]);
  assert.deepEqual(pi.calls.slice(linksFrom), [linkedCheck]);
  linkedDraft.keys(altM);
  assert.equal(linkedEditor.focused, false);
  linkedDraft.terminal.columns = 24;
  assert.deepEqual(linkedDraft.render(), [messageTitle.slice(0, 23) + '…', 'https://reader.test/', '↑↓ · Esc к полю']);
  linkedDraft.keys(escape);
  assert.deepEqual(linkedDraft.render(), [...question24.slice(0, 10), 'Свой ответ', editorLine, 'Esc · Alt+M агент']);
  assert.equal(linkedEditor.focused, true);
  assert.equal(linkedEditor.cursor, draftUrl.length - 1);
  assert.deepEqual(linkedDraft.editors, [linkedEditor]);
  const linksTransferred = transfers.length;
  linkedDraft.keys(ctrlG);
  await settled();
  assert.deepEqual(transfers.slice(linksTransferred), [[draftUrl, linkedDraft.controller.signal]]);
  assert.deepEqual(linkedDraft.render(), [...question24.slice(0, 10), 'Свой ответ', editorLine, 'Esc · Alt+M агент']);
  assert.equal(linkedEditor.text, draftUrl);
  assert.equal(linkedEditor.cursor, draftUrl.length - 1);
  assert.equal(linkedEditor.focused, true);
  assert.equal(linkedEditor.replacements, 0);
  edit = async () => 'https://saved.test/';
  linkedDraft.keys(ctrlG);
  await settled();
  edit = async () => undefined;
  assert.deepEqual(transfers.slice(linksTransferred), [[draftUrl, linkedDraft.controller.signal], [draftUrl, linkedDraft.controller.signal]]);
  assert.deepEqual(linkedDraft.seen.lifecycle, [...terminalCycle, ...terminalCycle]);
  assert.deepEqual(linkedDraft.render(), [...question24.slice(0, 10), 'Свой ответ', `https://saved.test/${linkedDraft.marker}`, 'Esc · Alt+M агент']);
  assert.equal(linkedEditor.text, 'https://saved.test/');
  assert.equal(linkedEditor.cursor, 'https://saved.test/'.length);
  assert.equal(linkedEditor.focused, true);
  assert.equal(linkedEditor.replacements, 1);
  linkedDraft.keys('tui.editor.cursorLeft', fieldEscape);
  assert.deepEqual(linkedDraft.render().slice(-5, -1), ['  A (рекомендую)', '  https://choice.test/', '  Не понимаю вопрос — п…', '› Свой ответ']);
  assert.equal(linkedDraft.seen.finishes, 0);
  assert.deepEqual(linkedDraft.emits(), [pair[0]]);
  assert.deepEqual(pi.calls.slice(linksFrom), [linkedCheck]);
  linkedDraft.keys(enter, 'new', 'tui.input.submit');
  const linkedTyped = { answer: 'https://saved.testnew/', custom: true };
  assert.deepEqual(await linkedDraft.result, { details: linkedTyped, content: [{ type: 'text', text: JSON.stringify(linkedTyped) }] });
  assert.deepEqual(pi.calls.slice(linksFrom), [linkedCheck, linkDecision(linkedTyped.answer)]);
  assert.equal(linkedDraft.seen.finishes, 1);
  assert.deepEqual(linkedDraft.emits(), pair);

  for (const action of ['choose', 'cancel', 'abort', 'rpc', 'explain']) {
    const before = pi.calls.length;
    const panel = open(linkedQuestion, 20, 40, action === 'rpc' ? 'rpc' : 'tui', [], false, linkOptions, linkBranch);
    await settled();
    if (action === 'rpc') {
      assert.deepEqual(panel.selects, [[linkedQuestion, [choices[0], linkOptions[1], ...choices.slice(2)], { signal: panel.controller.signal }]]);
      assert.equal(panel.seen.customs, 0);
    } else if (action === 'choose') panel.keys('tui.select.down', enter);
    else if (action === 'explain') panel.keys('tui.select.down', 'tui.select.down', enter);
    else if (action === 'cancel') panel.keys(escape);
    else panel.controller.abort();
    const details = action === 'choose' ? { answer: linkOptions[1]!, custom: false }
      : action === 'explain' ? { answer: null, explain: true } : { answer: null, cancelled: true };
    assert.deepEqual(await panel.result, { details, content: [{ type: 'text', text: JSON.stringify(details) }] });
    assert.deepEqual(pi.calls.slice(before), action === 'choose' ? [linkedCheck, linkDecision(linkOptions[1]!)] : [linkedCheck]);
    assert.equal(panel.seen.finishes, Number(action !== 'rpc'));
    assert.deepEqual(panel.emits(), pair);
  }
  const reaskFrom = pi.calls.length;
  const reask = open(linkedQuestion, 20, 40, 'tui', [], false, linkOptions, linkBranch);
  await settled();
  assert.deepEqual(reask.render(), list40);
  assert.equal(reask.seen.finishes, 0);
  assert.deepEqual(reask.emits(), [pair[0]]);
  reask.keys(escape);
  assert.deepEqual((await reask.result).details, { answer: null, cancelled: true });
  assert.deepEqual(pi.calls.slice(reaskFrom), []);
  assert.equal(reask.seen.finishes, 1);
  assert.deepEqual(reask.emits(), pair);
  const a = 'https://a.test/a', b = 'https://b.test/b', valid = 'https://valid.test/';
  const colored = [
    [`See ‘the teams’ report ${a}’/«${b}»?`, [`See ‘the teams’ report ${span(a, a)}’/«${span(b, b)}»?`]],
    [`See ‘\x1b[1mreport\x1b[0m ${a}’/«${b}»?`, [`See ‘report ${span(a, a)}’/«${span(b, b)}»?`]],
    [`\x1b[31m[See https://label.test/](https://bad.test/%ZZ)\x1b[0m ${valid}`, [`[See https://label.test/](https://bad.test/%ZZ) ${span(valid, valid)}`]],
    [`\x1b[31m[See https://label.test/](${b})\x1b[0m ${valid}`, [`${span(b, 'See https://label.test/')} ${span(valid, valid)}`]],
  ] as const;
  const linkCases: (readonly [string, readonly string[], number?, number?])[] = [
    ...colored,
    [`[A](${a})\u0301 [B](${b})`, [`A\u0301 ${span(b, 'B')}`]],
    [`[[See https://label.test/](https://bad.test/%ZZ)] ${valid}`, [`[[See https://label.test/](https://bad.test/%ZZ)] ${span(valid, valid)}`]],
    [`[[See https://label.test/](${b})] ${valid}`, [`[${span(b, 'See https://label.test/')}] ${span(valid, valid)}`]],
    [`См. (полный отчёт за месяц https://[::1]/a(b)?q=a%2Fb#tail?)…`,
      [`См. (полный отчёт за месяц ${span('https://[::1]/a(b)?q=a%2Fb#tail?', 'https://[::1]/a(b)?q=a%2Fb#tail?')})…`]],
    [`\x1bP hidden\nhttps://hidden.test/\x1b\\\x98 hide\x9c\x1b^ hide\x1b\\\x9f hide\x9c${valid}\r\nEnd\x1b_\nhttps://hidden.test/`,
      [span(valid, valid), 'End']],
    [`https://bad.test/\x1b[31m[x](https://hidden.test/) ${valid}`, [`https://bad.test/[x](https://hidden.test/) ${span(valid, valid)}`]],
    [`//outer.test/?next=[See https://hidden.test/](https://inner.test/) ${valid}`, [`//outer.test/?next=[See https://hidden.test/](https://inner.test/) ${span(valid, valid)}`]],
    [`[broken]( \r\n${valid}`, ['[broken](', span(valid, valid)]],
    [`[See https://label.test/]\t(${b}) ${valid}`, [`[See https://label.test/] (${b}) ${span(valid, valid)}`]],
    [cases.map(([raw]) => raw).join('\n'), cases.flatMap(([, line]) => line!.split('\n')), 96, 39],
    [boundaries, boundaryLines],
    ...structural,
    ...phraseCases.map(([raw, line]) => [raw, [line]] as const),
    [[`«${a}»,далее`, `Отчёт:\t[Сводка](${a})`, `«${a}»\t«${b}»`, `«${a}»,далее\t[Сводка](${b})`, 'Конец\t'].join('\n'), [
      `«${span(a, a)}»,далее`, `Отчёт: ${span(a, 'Сводка')}`, `«${span(a, a)}» «${span(b, b)}»`,
      `«${span(a, a)}»,далее ${span(b, 'Сводка')}`, 'Конец',
    ]],
    [[
      `[Bad](https://bad.test/%ZZ)\t[Good](${valid})`,
      `«https://bad.test/%ZZ»\t«${valid}»`,
      `[Bad](https://bad.test/%ZZ) [Good](${valid})`,
      `«https://bad.test/%ZZ» «${valid}»`,
      `[Bad](https://bad.test/%ZZ)/[Hidden\t${b}](${b})\t[Good](${valid})`,
      `«https://bad.test/%ZZ»/\x1b]8;;\t${b}\x07«${b}»\t«${valid}»`,
      `tail[Hidden](${b})\t[Good](${valid})`,
      `«${a}»,tail[Hidden](${b})\t[Good](${valid})`,
    ].join('\n'), [
      `[Bad](https://bad.test/%ZZ) ${span(valid, 'Good')}`,
      `«https://bad.test/%ZZ» «${span(valid, valid)}»`,
      `[Bad](https://bad.test/%ZZ) ${span(valid, 'Good')}`,
      `«https://bad.test/%ZZ» «${span(valid, valid)}»`,
      `[Bad](https://bad.test/%ZZ)/[Hidden ${b}](${b}) ${span(valid, 'Good')}`,
      `«https://bad.test/%ZZ»/«${b}» «${span(valid, valid)}»`,
      `tail[Hidden](${b}) ${span(valid, 'Good')}`,
      `«${span(a, a)}»,tail[Hidden](${b}) ${span(valid, 'Good')}`,
    ], 96, 24],
  ];
  const matrixFrames = [];
  for (const [raw, , width = 96, rows = 20] of linkCases) {
    const before = pi.calls.length;
    const panel = open(raw, rows, width);
    await settled();
    const list = panel.render();
    startDraft(panel);
    matrixFrames.push([list, panel.render()]);
    assert.equal(panel.seen.finishes, 0);
    panel.keys(fieldEscape, escape);
    assert.deepEqual((await panel.result).details, { answer: null, cancelled: true });
    assert.equal(panel.seen.finishes, 1);
    assert.deepEqual(panel.emits(), pair);
    assert.deepEqual(pi.calls.slice(before), [
      ['node', [cli, 'ask', 'check', '--agent', 'pi', '--native-id', 's1', '--call', 'call-1', '--question', raw,
        '--options', '["A","B"]'], { cwd: root, timeout: 20000 }],
    ]);
  }
  assert.deepEqual(matrixFrames.slice(0, colored.length).map(frames => frames.map(frame => oscPairs(frame).map(([, target]) => target))), [
    [[a, b], [a, b]], [[a, b], [a, b]], [[valid], [valid]], [[b, valid], [b, valid]],
  ]);
  for (const [index, [raw, expected]] of linkCases.entries()) {
    assert.deepEqual(matrixFrames[index], [
      ['Вопрос', ...expected, '', ...tail(0), hint], [...expected, 'Свой ответ', '', 'Esc к списку'],
    ], JSON.stringify(raw));
  }
  const phrase = open(phraseCases[2][0]);
  await settled();
  const phraseTarget = 'https://example.test/a(b)?q=a%2Fb#tail';
  const phrase40 = ['См. (полный отчёт за месяц', span(phraseTarget, phraseTarget) + ')…'];
  const phrase24 = ['См. (полный отчёт за', 'месяц', span(phraseTarget, 'https://example.test/a(b'), span(phraseTarget, ')?q=a%2Fb#tail') + ')…'];
  const phraseList = ['Вопрос', ...phrase40, '', ...tail(0), hint];
  assert.deepEqual(phrase.render(), phraseList);
  phrase.terminal.rows = 8;
  assert.deepEqual(phrase.render(), [phrase40[0], ...tail(0), hint + ' · ↓']);
  phrase.terminal.rows = 20;
  phrase.terminal.columns = 24;
  linkedWithin(phrase.render(), 11, 24, 1, phrase24, ['См. (полный отчёт за', 'месяц', 'https://example.test/a(b', ')?q=a%2Fb#tail)…']);
  phrase.terminal.rows = 8;
  phrase.render();
  phrase.keys(pageDown, pageDown, pageDown);
  assert.equal(phrase.render()[0], phrase24[3]);
  phrase.keys(pageUp, pageUp, pageUp);
  phrase.terminal.rows = 20;
  phrase.terminal.columns = 40;
  assert.deepEqual(phrase.render(), phraseList);
  assert.equal(phrase.render(), phrase.render());
  phrase.seen.component.invalidate();
  assert.deepEqual(phrase.render(), phraseList);
  startDraft(phrase);
  assert.deepEqual(phrase.render(), [...phrase40, 'Свой ответ', '', 'Esc к списку']);
  assert.deepEqual(phrase.render(24), [...phrase24, 'Свой ответ', '', 'Esc к списку']);
  assert.deepEqual(phrase.render(), [...phrase40, 'Свой ответ', '', 'Esc к списку']);
  phrase.controller.abort();
  assert.deepEqual((await phrase.result).details, { answer: null, cancelled: true });
  const beforeDraft = pi.calls.length;
  const draft = open(question, 20, 40, 'tui', [], false, undefined, messageBranch);
  await settled();
  draft.seen.component.focused = true;
  draft.render();
  draft.keys(pageDown, 'tui.select.up', enter, csiAltM, pageDown);
  assert.deepEqual(draft.render(), [...firstReaderPage.slice(0, -1), readerHint]);
  assert.equal(draft.editors[0]!.focused, false);
  draft.keys(pageDown, escape, altM);
  assert.deepEqual(draft.render(), [messageTitle, ...messageLines.slice(0, 11), readerHint]);
  draft.keys(pageDown, pageDown);
  const lastPage = draft.render();
  assert.deepEqual(lastPage, [messageTitle, ...messageLines.slice(-11), readerHint]);
  draft.keys(pageDown, pageDown, pageUp);
  assert.deepEqual(draft.render(), [messageTitle, ...messageLines.slice(lastMessage - 11, lastMessage), readerHint]);
  draft.keys(escape, fieldEscape);
  assert.deepEqual(draft.render(), [...saved.slice(0, -5), ...tail(3), contextHint]);
  draft.keys(enter);
  const editor = draft.editors[0]!;
  assert.ok(draft.render().at(-1)?.includes('Alt+M агент'));
  draft.keys('Сначала', 'tui.input.newLine', 'Добавьте пример.', ...Array<string>(7).fill('tui.editor.cursorLeft'));
  assert.ok(draft.render().includes(`Добавьте ${draft.marker}пример.`));
  assert.equal(editor.focused, true);
  const inputBeforeReading = editor.events.slice();
  draft.keys(altM, enter, 'tui.input.submit', pageDown);
  assert.equal(editor.focused, false);
  draft.terminal.rows = 8;
  draft.terminal.columns = 20;
  const compactReader = draft.render();
  within(compactReader, 6, 20);
  assert.deepEqual(compactReader.slice(1), [...messageLines.slice(4, 8), '↑↓ · Esc к полю']);
  assert.deepEqual(editor.events, inputBeforeReading);
  draft.keys(escape, 'ещё ');
  assert.ok(draft.render().includes(`Добавьте ещё ${draft.marker}пример.`));
  assert.deepEqual(editor.frames.at(-1), { width: 20, focused: true });
  draft.seen.component.focused = false;
  assert.ok(draft.render().includes('Добавьте ещё пример.'));
  assert.ok(draft.render().every(line => !line.includes(draft.marker)));
  draft.seen.component.focused = true;
  assert.ok(draft.render().includes(`Добавьте ещё ${draft.marker}пример.`));
  draft.keys(...Array<string>(7).fill('tui.editor.cursorRight'));
  const pasted = '\x1b[200~\n\nВторой абзац.\t2 | А\nещё\n3\n4\n5\n6\n7\x1b[201~';
  draft.keys(pasted, 'tui.input.tab', '\x03', enter);
  assert.deepEqual(editor.events.slice(-4), [pasted, 'tui.input.tab', '\x03', enter]);
  for (const rows of [8, 4, 3, 0, 12]) {
    draft.terminal.rows = rows;
    const frame = draft.render();
    assert.ok(frame.length <= ({ 8: 6, 4: 2, 3: 1, 0: 0, 12: 8 } as Record<number, number>)[rows]!);
    assert.equal(frame.some(line => line.includes(`7${draft.marker}`)), rows > 0);
    assert.equal(draft.render(), frame);
  }
  draft.terminal.columns = 40;
  draft.seen.component.invalidate();
  assert.ok(draft.render().some(line => line.includes(draft.marker)));
  assert.deepEqual(editor.frames.at(-1), { width: 40, focused: true });
  assert.equal(draft.editors.length, 1);
  assert.equal(draft.seen.reads, 1);
  assert.equal(draft.seen.customs, 1);
  assert.equal(draft.seen.finishes, 0);
  assert.deepEqual(draft.inputs, []);
  assert.deepEqual(draft.emits(), [pair[0]]);
  const draftCheck = ['node', [cli, 'ask', 'check', '--agent', 'pi', '--native-id', 's1', '--call', 'call-1', '--question', question,
    '--options', '["A","B"]'], { cwd: root, timeout: 20000 }];
  assert.deepEqual(pi.calls.slice(beforeDraft), [draftCheck]);
  draft.keys('tui.input.submit');
  const chosen = 'Сначала\nДобавьте ещё пример.\n\nВторой абзац.    2 | А\nещё\n3\n4\n5\n6\n7';
  const typed = { answer: chosen, custom: true };
  assert.deepEqual(await draft.result, { details: typed, content: [{ type: 'text', text: JSON.stringify(typed) }] });
  assert.deepEqual(pi.calls.slice(beforeDraft), [draftCheck, ['node', [cli, 'journal', 'add', '--kind', 'decision', '--data',
    JSON.stringify({ by: 'engineer', question, options: ['A', 'B'], chosen, session: 's1' }), '-s', 'task:MP-12'], { cwd: root, timeout: 5000 }]]);
  assert.equal(draft.seen.finishes, 1);
  assert.deepEqual(draft.emits(), pair);

  for (const [manager, binding, key] of [[undefined, undefined, altM], [messageBranch, 'tui.editor.cursorLeft', altM],
    [messageBranch, 'tui.editor.cursorLeft', csiAltM], [messageBranch, 'tui.altScreen.halfPageUp', altM]] as const) {
    const before = pi.calls.length;
    const panel = open('Q?', 20, 40, 'tui', [], false, undefined, manager, binding ? { id: binding, key } : undefined);
    await settled();
    panel.seen.component.focused = true;
    startDraft(panel);
    panel.keys('AB', key);
    const frame = panel.render();
    assert.ok(frame.includes(binding === 'tui.editor.cursorLeft' ? `A${panel.marker}B` : `AB${panel.marker}`));
    assert.deepEqual(panel.editors[0]!.events, ['AB', key]);
    assert.ok(!frame.some(line => line.includes('Alt+M')), `unexpected Alt+M hint for ${JSON.stringify(key)}`);
    panel.keys(fieldEscape);
    assert.deepEqual(panel.render().slice(-5), [...tail(3), manager ? contextHint : hint]);
    panel.keys(enter, fieldEscape, escape);
    assert.deepEqual((await panel.result).details, { answer: null, cancelled: true });
    assert.deepEqual(pi.calls.slice(before).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
  }

  const remapped = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch, { id: external, key: altM });
  await settled();
  remapped.seen.component.focused = true;
  startDraft(remapped);
  const beforeRemap = transfers.length;
  remapped.keys('AB', ctrlG, altM);
  await settled();
  remapped.keys(csiAltM);
  await settled();
  assert.deepEqual(transfers.slice(beforeRemap), [['AB', remapped.controller.signal], ['AB', remapped.controller.signal]]);
  assert.deepEqual(remapped.editors[0]!.events, ['AB', ctrlG]);
  assert.ok(remapped.render().includes(`AB${remapped.marker}`));
  assert.ok(!remapped.render().some(line => line.includes('Alt+M')));
  remapped.keys(fieldEscape, escape);
  assert.deepEqual((await remapped.result).details, { answer: null, cancelled: true });

  for (const [key, hasExpandedText] of [[undefined, true], [ctrlG, false], ['tui.input.submit', true]] as const) {
    const before: number = transfers.length;
    const panel = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch, { id: external, ...(key === undefined ? {} : { key }) });
    await settled();
    startDraft(panel);
    const field = panel.editors[0]!;
    panel.keys('AB');
    if (!hasExpandedText) {
      Object.defineProperty(field, 'getExpandedText', { value: undefined });
      panel.keys('tui.editor.cursorLeft');
    }
    assert.ok(!panel.render().includes(editorWarning));
    const renders = panel.seen.renders;
    panel.keys(key ?? ctrlG);
    if (!hasExpandedText) {
      assert.ok(panel.render().includes(editorWarning), 'expected an editor warning before the next input');
      assert.equal(panel.seen.renders, renders + 1);
      assert.equal(field.text, 'AB');
      assert.equal(field.cursor, 1);
      assert.equal(field.replacements, 0);
      assert.equal(panel.seen.finishes, 0);
    }
    panel.keys('C');
    await settled();
    assert.equal(transfers.length - before, Number(key === 'tui.input.submit'));
    if (key !== 'tui.input.submit') assert.deepEqual(panel.seen.lifecycle, []);
    assert.equal(field.text, !hasExpandedText ? 'ACB' : key === 'tui.input.submit' ? 'AB' : 'ABC');
    assert.ok(!panel.render().includes(editorWarning));
    assert.equal(panel.seen.finishes, 0);
    panel.keys(fieldEscape, escape);
    assert.deepEqual((await panel.result).details, { answer: null, cancelled: true });
  }

  for (const read of [false, true]) {
    const before = pi.calls.length;
    const panel = open('Q?', 20, 40, 'tui', [], false, undefined, messageBranch);
    await settled();
    startDraft(panel);
    panel.keys('Черновик');
    const submit = panel.editors[0]!.onSubmit!;
    if (read) panel.keys(altM);
    panel.controller.abort();
    panel.keys(enter, 'tui.input.submit', escape, 'tui.input.submit');
    submit('Поздний ответ');
    assert.deepEqual((await panel.result).details, { answer: null, cancelled: true });
    assert.equal(panel.seen.finishes, 1);
    assert.deepEqual(panel.emits(), pair);
    assert.deepEqual(pi.calls.slice(before).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
  }

  const beforeAbort = pi.calls.length;
  const abortedReading = open('Q?', 20, 40, 'tui', [], false, undefined, branch(previous));
  await settled();
  abortedReading.render();
  abortedReading.keys(tab);
  assert.deepEqual(abortedReading.render(), [messageTitle, 'Previous explanation.', messageHint]);
  assert.deepEqual(abortedReading.emits(), [pair[0]]);
  abortedReading.controller.abort();
  abortedReading.keys(enter, escape, enter);
  assert.deepEqual((await abortedReading.result).details, { answer: null, cancelled: true });
  assert.equal(abortedReading.seen.finishes, 1);
  assert.deepEqual(abortedReading.emits(), pair);
  assert.deepEqual(pi.calls.slice(beforeAbort).map(call => (call[1] as string[]).slice(1, 3)), [['ask', 'check']]);
});

test('pi extension external editor preserves unchanged draft bytes and cleans up its private file', async () => {
  const draft = '# Отчёт\n\n\tЧерновик\n\n';
  const changed = '# Новый отчёт\r\n\r\n  Только лог\r\n\r\n';
  const settings = stub().api as { getSettings(): { externalEditor: string } };
  for (const { configured, visual, editor, command, flags = [], change, expected, error, abort = false } of [
    { configured: settings.getSettings().externalEditor, visual: 'visual', editor: 'editor', command: 'configured', flags: ['-f'] },
    { configured: ' ', visual: 'visual', editor: 'editor', command: 'visual', change: (path: string) => {
      writeFileSync(path + '.new', changed);
      renameSync(path + '.new', path);
    }, expected: '# Новый отчёт\r\n\r\n  Только лог\r\n' },
    { visual: '', editor: 'editor -f', command: 'editor', flags: ['-f'], change: (path: string) => writeFileSync(path, ''), expected: '' },
    { command: 'nano', change: (path: string) => { writeFileSync(path, changed); throw new Error('editor failed'); }, error: /editor failed/ },
    { command: 'nano', abort: true, change: (path: string) => writeFileSync(path, changed), error: { name: 'AbortError' } },
    { command: 'nano', change: (path: string) => rmSync(path), error: { code: 'ENOENT' } },
    { command: 'nano', change: (path: string) => {
      renameSync(path, path + '.old');
      symlinkSync(path + '.old', path);
    }, error: { code: 'ELOOP' } },
    { command: 'nano', change: (path: string) => { rmSync(path); mkdirSync(path); }, error: /regular file/ },
    { command: 'nano', change: (path: string) => writeFileSync(path, Buffer.from([0xff])), error: { code: 'ERR_ENCODING_INVALID_ENCODED_DATA' } },
  ]) {
    const controller = new AbortController();
    let path: string | undefined;
    let launches = 0;
    const result = editDraftFile(draft, controller.signal, configured, visual, editor, async (program, args, signal) => {
      launches++;
      path = args.at(-1);
      assert.ok(path !== undefined && isAbsolute(path));
      assert.equal(program, command);
      assert.deepEqual(args, [...flags, join(dirname(path), 'prompt.md')]);
      assert.equal(signal, controller.signal);
      assert.equal(statSync(dirname(path)).mode & 0o777, 0o700);
      assert.equal(statSync(path).mode & 0o777, 0o600);
      assert.deepEqual(readFileSync(path), Buffer.from(draft, 'utf8'));
      change?.(path);
      if (abort) controller.abort();
    });
    if (error) await assert.rejects(result, error);
    else assert.equal(await result, expected);
    assert.equal(launches, 1, `expected exactly one launch for ${command}`);
    assert.ok(path !== undefined);
    assert.equal(existsSync(path), false);
    assert.equal(existsSync(dirname(path)), false);
  }
  await assert.rejects(editDraftFile(draft, AbortSignal.abort(), undefined, undefined, undefined,
    async () => assert.fail('launched after abort')), { name: 'AbortError' });
});

test('pi extension /open suggests keys of the session\'s project from the CLI', async () => {
  const pi = stub();
  let clock = 1000;
  install(pi.api, root, serve, undefined, process.pid, undefined, () => clock);
  pi.state.key = 'MP-74';
  const projects = { code: 0, killed: false, stderr: '', stdout: JSON.stringify({ projects: [{ id: 1, org: 'yokeloop', slug: 'mypi', code: 'MP' },
    { id: 2, org: 'acme', slug: 'shop', code: 'SH' }] }) };
  const tasks = { code: 0, killed: false, stderr: '', stdout: JSON.stringify([
    { projectId: 1, number: 74, title: 'Completions', status: 'planning', isTerminal: false, key: 'MP-74' },
    { projectId: 2, number: 3, title: 'Cart', status: 'open', isTerminal: false, key: 'SH-3' }]) };
  let taskList: unknown = tasks;
  pi.state.result = (_command, args) => args[1] === 'session' ? pi.registration() : args[1] === 'project' ? projects : args[1] === 'task' ? taskList
    : { code: 0, killed: false, stdout: '# mypi warmup\n', stderr: '' };
  await pi.start('startup');
  const open = pi.commands.get('open')!;
  const lists = () => pi.calls.filter(call => (call[1] as string[])[1] === 'project').length;
  assert.deepEqual(await open.getArgumentCompletions!('MP-'), [{ value: 'MP-74 ', label: 'MP-74', description: 'planning · Completions' }]);
  assert.deepEqual(pi.calls.filter(call => ['project', 'task'].includes((call[1] as string[])[1]!)), [
    ['node', [cli, 'project', 'list'], { cwd: root, timeout: 5000 }], ['node', [cli, 'task', 'list'], { cwd: root, timeout: 5000 }]]);
  await open.getArgumentCompletions!('S');
  assert.equal(lists(), 1);
  clock += 15_000;
  taskList = { code: 1, killed: false, stdout: '', stderr: 'boom' };
  assert.equal(await open.getArgumentCompletions!(''), null);
  assert.equal(lists(), 2);
  taskList = tasks;
  assert.deepEqual((await open.getArgumentCompletions!('') as { label: string }[]).map(item => item.label), ['MP', 'MP-74']);
  assert.equal(lists(), 3);
  assert.deepEqual([...pi.commands.keys()], ['open', 'inbox', 'flow', 'epic', 'grill']);
  assert.equal(pi.commands.get('inbox')!.getArgumentCompletions, undefined);
});

function sockets(t: TestContext) {
  const run = mkdtempSync(join(tmpdir(), 'mypi-pi-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const served: { path: string; stale: boolean }[] = [];
  const batches: ((events: { id: number; text: string }[]) => Promise<number[]>)[] = [];
  const counts = { close: 0 };
  const fake = { refuse: false };
  const serve = async (path: string, onBatch: (events: { id: number; text: string }[]) => Promise<number[]>) => {
    served.push({ path, stale: existsSync(path) });
    if (fake.refuse) throw new Error('EACCES');
    writeFileSync(path, '');
    batches.push(onBatch);
    return { close: async () => { counts.close++; } };
  };
  return { run, served, batches, counts, fake, serve };
}

const settled = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

test('pi extension opens its event socket for the key, re-registers with it and closes it on every shutdown', async t => {
  const pi = stub();
  const { run, served, counts, serve } = sockets(t);
  install(pi.api, root, serve, run);
  pi.state.key = 'MP';
  const path = join(run, 'mypi', `MP-${process.pid}.sock`);
  mkdirSync(join(run, 'mypi'), { mode: 0o700 });
  writeFileSync(path, 'stale');
  await pi.start('startup');
  assert.deepEqual(pi.calls, [reg('s1'), warm('MP'), reg('s1', '--socket', path)]);
  assert.deepEqual(served, [{ path, stale: false }]);
  assert.equal(statSync(join(run, 'mypi')).mode & 0o777, 0o700);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  await pi.stop('reload');
  assert.equal(counts.close, 1);
  assert.equal(existsSync(path), false);
  assert.equal(pi.calls.length, 3);
  await pi.start('reload');
  assert.deepEqual(pi.calls.slice(3), [reg('s1'), reg('s1', '--socket', path)]);
  assert.equal(served.length, 2);
  writeFileSync(path + '.new', 'other');
  renameSync(path + '.new', path);
  await pi.stop('new');
  assert.equal(counts.close, 2);
  assert.equal(existsSync(path), true);
  rmSync(path);
  pi.state.header = { parentSession: '/p.jsonl' };
  await pi.start('startup');
  assert.deepEqual(pi.calls.slice(5), [reg('s1', '--fork'), reg('s1', '--fork', '--socket', path)]);
  await pi.stop('quit');
  assert.equal(counts.close, 3);
  assert.equal(existsSync(path), false);
  assert.deepEqual(pi.calls.at(-1), ['node', [cli, 'session', 'unregister', '--pid', String(process.pid)], { cwd: root, timeout: 5000 }]);
});

test('pi extension subscribes from session_start after the socket and aborts on shutdown', async t => {
  const pi = stub();
  const { run, serve } = sockets(t);
  const runs: { args: string[]; signal: AbortSignal; after: unknown[] }[] = [];
  const fake: RunCli = (args, { signal }) => {
    runs.push({ args, signal, after: pi.calls.at(-1)! });
    return new Promise(resolve => signal.addEventListener('abort', () => resolve({ code: 0, signal: null, stdout: '', stderr: '' })));
  };
  install(pi.api, root, serve, run, process.pid, fake);
  pi.state.key = 'MP';
  const path = join(run, 'mypi', `MP-${process.pid}.sock`);
  await pi.start('startup');
  assert.deepEqual(runs.map(r => r.args), [[cli, 'session', 'subscribe', '--pid', String(process.pid)]]);
  assert.deepEqual(runs[0]!.after, reg('s1', '--socket', path));
  await pi.start('reload');
  assert.equal(runs.length, 2);
  assert.deepEqual([runs[0]!.signal.aborted, runs[1]!.signal.aborted], [true, false]);
  await pi.stop('quit');
  assert.equal(runs[1]!.signal.aborted, true);
});

test('pi extension gives each process its own socket', async t => {
  const { run } = sockets(t);
  const served: string[] = [];
  const serve = async (path: string) => {
    served.push(path);
    writeFileSync(path, '');
    return { close: async () => { rmSync(path, { force: true }); } };
  };
  const a = stub(), b = stub();
  install(a.api, root, serve, run, 101);
  install(b.api, root, serve, run, 102);
  a.state.key = b.state.key = 'MP';
  b.state.id = 's2';
  await a.start('startup');
  await b.start('startup');
  assert.deepEqual(served, [join(run, 'mypi', 'MP-101.sock'), join(run, 'mypi', 'MP-102.sock')]);
  assert.deepEqual(b.calls.at(-1), ['node', [cli, 'session', 'register', '--agent', 'pi', '--pid', '102', '--native-id', 's2', '--socket', served[1]],
    { cwd: root, timeout: 5000 }]);
  await a.stop('quit');
  assert.equal(existsSync(served[0]!), false);
  assert.equal(existsSync(served[1]!), true);
  assert.deepEqual(a.calls.at(-1), ['node', [cli, 'session', 'unregister', '--pid', '101'], { cwd: root, timeout: 5000 }]);
});

test('pi extension marks only interactive input', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  const input = (source: string) => (pi.handlers.get('input') as unknown as (event: { text: string; source: string }) => Promise<unknown>)({ text: 'hi', source });
  assert.deepEqual(await input('interactive'), { action: 'continue' });
  assert.deepEqual(pi.calls, []);
  pi.state.key = 'MP';
  await pi.start('startup');
  const before = pi.calls.length;
  assert.deepEqual(await input('interactive'), { action: 'continue' });
  assert.deepEqual(pi.calls.slice(before), [
    ['node', [cli, 'session', 'prompt', '--agent', 'pi', '--native-id', 's1', '--no-deliver'], { cwd: root, timeout: 2000 }],
    ['node', [cli, 'session', 'prompt', '--agent', 'pi', '--native-id', 's1'], { cwd: root, timeout: 5000 }]]);
  for (const source of ['extension', 'rpc']) assert.deepEqual(await input(source), { action: 'continue' });
  assert.equal(pi.calls.length, before + 2);
});

test('pi extension passes an engineer command to session prompt once', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  const input = (text: string) => (pi.handlers.get('input') as unknown as (event: { text: string; source: string }) => Promise<unknown>)({ text, source: 'interactive' });
  pi.state.key = 'MP';
  await pi.start('startup');
  for (const [text, command] of [['/do MP-1', ['--command', '/do MP-1']], [' Принято ', ['--command', ' Принято ']], ['привет', []]] as const) {
    const before = pi.calls.length;
    await input(text);
    assert.deepEqual(pi.calls.slice(before), [
      ['node', [cli, 'session', 'prompt', '--agent', 'pi', '--native-id', 's1', '--no-deliver'], { cwd: root, timeout: 2000 }],
      ['node', [cli, 'session', 'prompt', '--agent', 'pi', '--native-id', 's1', ...command], { cwd: root, timeout: 5000 }]], text);
  }
});

const delivery = ['node', [cli, 'session', 'prompt', '--agent', 'pi', '--native-id', 's1'], { cwd: root, timeout: 5000 }];
const pointerAnswer = (answer: () => unknown) => (_command: string, args: string[]): unknown =>
  args.includes('--no-deliver') ? answer() : new Promise<never>(() => {});

test('pi extension waits only for the pointer call and never for delivery', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  const input = (source: string) => (pi.handlers.get('input') as unknown as (event: { text: string; source: string }) => Promise<unknown>)({ text: 'hi', source });
  pi.state.key = 'MP';
  await pi.start('startup');
  pi.state.result = pointerAnswer(() => ({ code: 0, killed: false, stdout: '', stderr: '' }));
  let waiting: Promise<unknown> = Promise.resolve();
  for (let i = 0; i < 50; i++) waiting = waiting.then(() => undefined);
  assert.deepEqual(await Promise.race([input('interactive'), waiting.then(() => 'still waiting')]), { action: 'continue' });
  assert.deepEqual(pi.calls.at(-2), ['node', [cli, 'session', 'prompt', '--agent', 'pi', '--native-id', 's1', '--no-deliver'], { cwd: root, timeout: 2000 }]);
  assert.deepEqual(pi.calls.at(-1), delivery);
});

test('pi extension puts the pointer before the text and after a slash command', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  const input = (text: string, images?: unknown[]) => (pi.handlers.get('input') as unknown as
    (event: { text: string; source: string; images?: unknown[] }) => Promise<unknown>)({ text, source: 'interactive', ...(images === undefined ? {} : { images }) });
  pi.state.key = 'MP';
  await pi.start('startup');
  const line = pointerLine({ key: 'MP', agent: 'claude', device: 'laptop', entries: 1, commits: null });
  pi.state.result = pointerAnswer(() => ({ code: 0, killed: false, stdout: line + '\n', stderr: '' }));
  assert.deepEqual(await input('привет'), { action: 'transform', text: line + '\n\nпривет' });
  assert.deepEqual(pi.calls.at(-1), delivery);
  assert.deepEqual(await input('/skill:review x'), { action: 'transform', text: '/skill:review x\n\n' + line });
  const images = [{ type: 'image', data: 'a', mimeType: 'image/png' }];
  assert.deepEqual(await input('привет', images), { action: 'transform', text: line + '\n\nпривет', images });
});

test('pi extension continues when the pointer call fails', async () => {
  const pi = stub();
  install(pi.api, root, serve, undefined);
  const input = () => (pi.handlers.get('input') as unknown as (event: { text: string; source: string }) => Promise<unknown>)({ text: 'hi', source: 'interactive' });
  pi.state.key = 'MP';
  await pi.start('startup');
  const line = pointerLine({ key: 'MP', agent: 'claude', device: 'laptop', entries: 1, commits: null });
  const answers: (() => unknown)[] = [
    () => ({ code: 1, killed: false, stdout: line, stderr: '' }),
    () => ({ code: 0, killed: true, stdout: line, stderr: '' }),
    () => ({ code: 0, killed: false, stdout: '{"key":"MP"}', stderr: '' }),
    () => Promise.reject(new Error('boom')),
  ];
  for (const answer of answers) {
    const before = pi.calls.length;
    pi.state.result = pointerAnswer(answer);
    assert.deepEqual(await input(), { action: 'continue' });
    assert.deepEqual(pi.calls.slice(before).at(-1), delivery);
    assert.equal(pi.calls.length, before + 2);
  }
});

test('pi extension warns when its event socket cannot open and does not register a socket', async t => {
  const pi = stub();
  const { run, fake, serve } = sockets(t);
  install(pi.api, root, serve, run);
  pi.state.key = 'MP';
  fake.refuse = true;
  await pi.start('startup');
  assert.deepEqual(pi.calls, [reg('s1'), warm('MP')]);
  assert.deepEqual(pi.notes, [['mypi event socket failed: EACCES', 'warning']]);
});

test('pi extension injects a batch as one follow-up, waits for the turn to start when idle and acknowledges repeats once', async t => {
  const pi = stub();
  const { run, batches, serve } = sockets(t);
  install(pi.api, root, serve, run);
  pi.state.key = 'MP';
  await pi.start('startup');
  assert.equal(statSync(join(run, 'mypi')).mode & 0o777, 0o700);
  const batch = batches[0]!;
  const agentStart = () => pi.handlers.get('agent_start')!(undefined, pi.ctx);
  const follow = { deliverAs: 'followUp' };
  let first: number[] | undefined;
  void batch([{ id: 1, text: 'a' }, { id: 2, text: 'b' }]).then(ids => { first = ids; });
  await settled();
  assert.deepEqual(pi.sent, [['a\n\nb', follow]]);
  assert.equal(first, undefined);
  await agentStart();
  await settled();
  assert.deepEqual(first, [1, 2]);
  assert.deepEqual(await batch([{ id: 1, text: 'a' }, { id: 2, text: 'b' }]), [1, 2]);
  assert.equal(pi.sent.length, 1);
  pi.state.idle = false;
  assert.deepEqual(await batch([{ id: 2, text: 'b' }, { id: 3, text: 'c' }]), [2, 3]);
  assert.deepEqual(pi.sent.at(-1), ['c', follow]);
  pi.state.idle = true;
  const acked: number[][] = [];
  void batch([{ id: 4, text: 'd' }]).then(ids => { acked.push(ids); });
  void batch([{ id: 5, text: 'e' }]).then(ids => { acked.push(ids); });
  await settled();
  assert.deepEqual(pi.sent.slice(2), [['d', follow]]);
  await agentStart();
  await settled();
  assert.deepEqual(pi.sent.slice(2), [['d', follow], ['e', follow]]);
  assert.deepEqual(acked, [[4], [5]]);
});

test('pi extension recognises the parent-message frame by the same pattern as the engine', () => {
  const literal = (path: string, prefix: string) => {
    const line = readFileSync(join(root, path), 'utf8').split('\n').find(l => l.startsWith(prefix));
    assert.ok(line !== undefined, path);
    return line.slice(prefix.length);
  };
  assert.equal(literal('.pi/extensions/mypi-lib/install.ts', 'const PARENT_MESSAGE = '),
    literal('src/modules/events/public.ts', 'export const PARENT_MESSAGE = '));
});

test('pi extension refuses an unbuilt engine', () => {
  const pi = stub();
  assert.throws(() => install(pi.api, join(root, 'missing'), serve, undefined), /mypi is not built/);
  assert.deepEqual(pi.servers, []);
  assert.equal(pi.handlers.size, 0);
});

test('pi extension keeps its socket in TMPDIR on macOS without XDG_RUNTIME_DIR', () => {
  const tmp = () => '/tmp/x';
  assert.equal(runtimeDir({}, 'darwin', tmp), '/tmp/x');
  assert.equal(runtimeDir({ XDG_RUNTIME_DIR: '' }, 'darwin', tmp), '/tmp/x');
  assert.equal(runtimeDir({ XDG_RUNTIME_DIR: '/run/user/1' }, 'darwin', tmp), '/run/user/1');
  assert.equal(runtimeDir({}, 'linux', tmp), undefined);
  assert.equal(runtimeDir({ XDG_RUNTIME_DIR: '/run/user/1' }, 'linux', tmp), '/run/user/1');
});
