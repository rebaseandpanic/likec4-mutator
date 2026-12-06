import { AsyncLocalStorage } from 'node:async_hooks';
import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts, type LikeC4Services } from '@likec4/language-server/module';
import { DefaultLexer, type Lexer, type Module, type TokenizeOptions } from 'langium';

type LanguageServices = ReturnType<typeof createLanguageServices>;

class SourceLexer extends DefaultLexer {
  override tokenize(text: string, options?: TokenizeOptions) {
    // Keep token coordinates in the original UTF-16 source stored by the parser.
    return super.tokenize(text.startsWith('\uFEFF') ? ' ' + text.slice(1) : text, options);
  }
}

const sourceModule: Module<LikeC4Services, { parser: { Lexer: Lexer } }> = {
  parser: { Lexer: services => new SourceLexer(services) },
};

let _services: LanguageServices | null = null;

export function createIsolatedServices(): LanguageServices {
  return createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }, sourceModule);
}

export function getServices(): LanguageServices {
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
