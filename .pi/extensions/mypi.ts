import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { editDraftFile, install } from './mypi-lib/install.js';
import type { ExtensionAPI } from './mypi-lib/install.js';
import { serveEvents } from './mypi-lib/event-socket.js';
import { spawnCli } from './mypi-lib/cli-runner.js';
import { runtimeDir } from './mypi-lib/runtime-dir.js';

function spawnDraftEditor(command: string, args: string[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(command, args, { stdio: 'inherit', shell: false });
    const abort = () => { child.kill('SIGKILL'); };
    let failed = false;
    child.on('error', () => { failed = true; });
    child.once('close', (code, exitSignal) => {
      signal.removeEventListener('abort', abort);
      if (!signal.aborted && !failed && code === 0 && exitSignal === null) resolve();
      else reject(new Error('External editor did not close successfully'));
    });
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

export default function mypi(pi: ExtensionAPI): void {
  install(pi, realpathSync(fileURLToPath(new URL('../../', import.meta.url))), serveEvents, runtimeDir(process.env), process.pid, spawnCli, undefined,
    (draft, signal) => editDraftFile(draft, signal, pi.getSettings().externalEditor, process.env.VISUAL, process.env.EDITOR, spawnDraftEditor));
}
