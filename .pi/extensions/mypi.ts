import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { install } from './mypi-lib/install.js';
import type { ExtensionAPI } from './mypi-lib/install.js';
import { serveEvents } from './mypi-lib/event-socket.js';
import { spawnCli } from './mypi-lib/cli-runner.js';
import { runtimeDir } from './mypi-lib/runtime-dir.js';
import { composeRpiv } from './mypi-lib/rpiv.js';
import type { RpivTool } from './mypi-lib/rpiv.js';

export default async function mypi(pi: ExtensionAPI): Promise<void> {
  const pkg = '@juicesharp/rpiv-ask-user-question';
  let rpiv: RpivTool | Error | undefined;
  if (process.env['MYPI_ASK_RPIV_PROBE'] === '1') {
    try { rpiv = await composeRpiv((await import(pkg)).default); } catch (error) {
      rpiv = new Error(`RPIV: cannot load ${pkg}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  install(pi, realpathSync(fileURLToPath(new URL('../../', import.meta.url))), serveEvents, runtimeDir(process.env), process.pid, spawnCli, undefined, rpiv);
}
