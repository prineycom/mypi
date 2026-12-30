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
    let escalation: ReturnType<typeof setTimeout> | undefined;
    const abort = () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      escalation = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      }, 5_000);
    };
    let failed = false;
    child.on('error', () => { failed = true; });
    child.once('close', (code, exitSignal) => {
      clearTimeout(escalation);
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
    async (draft, signal) => {
      const ignoreSigint = () => {};
      process.on('SIGINT', ignoreSigint);
      try {
        return await editDraftFile(draft, signal, pi.getSettings().externalEditor, process.env.VISUAL, process.env.EDITOR, spawnDraftEditor);
      } finally {
        process.off('SIGINT', ignoreSigint);
      }
    });
}
