import { AsyncLocalStorage } from 'node:async_hooks';
import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';

type LikeC4Services = ReturnType<typeof createLanguageServices>;

let _services: LikeC4Services | null = null;

export function createIsolatedServices(): LikeC4Services {
  return createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts });
}

export function getServices(): LikeC4Services {
  if (!_services) {
    _services = createIsolatedServices();
  }
  return _services;
}

const CONSOLE_METHODS = ['debug', 'dir', 'error', 'info', 'log', 'table', 'trace', 'warn'] as const;
type ConsoleMethod = (typeof CONSOLE_METHODS)[number];

/** Set inside the async context whose console output is discarded. */
const discardConsole = new AsyncLocalStorage<true>();

/** The console methods replaced while at least one scoped operation runs, and how many run. */
let capture: { originals: Record<ConsoleMethod, Console[ConsoleMethod]>; wrappers: Record<ConsoleMethod, Console[ConsoleMethod]>; active: number } | undefined;

/**
 * Run `work` with console output of its own async context discarded.  The
 * console methods are wrapped while any scoped operation runs; a call made outside every
 * scoped operation (the caller's own output, also during an overlapping operation)
 * goes to the original method.  The last operation to finish restores the
 * originals, on every exit path, unless something else has replaced a method
 * since.
 */
export async function withConsoleDiscarded<T>(work: () => Promise<T>): Promise<T> {
  if (!capture) {
    const originals = {} as Record<ConsoleMethod, Console[ConsoleMethod]>;
    const wrappers = {} as Record<ConsoleMethod, Console[ConsoleMethod]>;
    for (const method of CONSOLE_METHODS) {
      const original = console[method];
      originals[method] = original;
      wrappers[method] = function (this: Console, ...args: unknown[]): void {
        if (discardConsole.getStore()) return;
        (original as (...a: unknown[]) => void).apply(this, args);
      } as Console[ConsoleMethod];
      console[method] = wrappers[method] as never;
    }
    capture = { originals, wrappers, active: 0 };
  }
  const current = capture;
  current.active++;
  try {
    return await discardConsole.run(true, work);
  } finally {
    current.active--;
    if (current.active === 0) {
      for (const method of CONSOLE_METHODS) {
        if (console[method] === current.wrappers[method]) console[method] = current.originals[method] as never;
      }
      capture = undefined;
    }
  }
}
