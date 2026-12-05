import {
  isLikeC4Config,
  isLikeC4NonJsonConfig,
  LikeC4ProjectConfigOps,
  type LikeC4ProjectConfig,
  type LikeC4StylesConfig,
} from '@likec4/config';
import { Sizes } from '@likec4/core/styles';
import type { LikeC4StyleDefaults } from '@likec4/core/types';
import { defu } from 'defu';
import JSON5 from 'json5';
import { basename, posix } from 'node:path';
import { compareWorkspaceKeys, type WorkspaceCandidate } from './paths.js';

/** A rejected configuration and the caller-facing path and field that failed. */
export class WorkspaceConfigError extends Error {
  constructor(
    readonly file: string,
    readonly field: string | undefined,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(field ? `${file} (${field}): ${detail}` : `${file}: ${detail}`, options);
    this.name = 'WorkspaceConfigError';
  }
}

type ReadonlyConfig<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends object ? { readonly [K in keyof T]: ReadonlyConfig<T[K]> } : T;

type ConfigValue = string | number | boolean | null | readonly ConfigValue[] | { readonly [key: string]: ConfigValue };

type ProjectStyleDefaults = {
  readonly [K in keyof LikeC4StyleDefaults]?: LikeC4StyleDefaults[K] extends object
    ? Readonly<Partial<LikeC4StyleDefaults[K]>>
    : LikeC4StyleDefaults[K];
};

export type EffectiveProjectConfig = ReadonlyConfig<
  Omit<LikeC4ProjectConfig, 'extends' | 'generators' | 'imageAliases' | 'inferTechnologyFromIcon' | 'implicitViews' | 'metadata' | 'styles'> & {
    imageAliases: Record<string, string>;
    inferTechnologyFromIcon: boolean;
    implicitViews: boolean;
  }
> & {
  readonly metadata?: Readonly<Record<string, ConfigValue>>;
  readonly styles?: ReadonlyConfig<Omit<LikeC4StylesConfig, 'defaults'>> & {
    readonly defaults?: ProjectStyleDefaults;
  };
};

export interface LoadedProjectConfig {
  readonly file: string;
  readonly directory: string;
  readonly config: EffectiveProjectConfig;
}

interface ConfigInput {
  readonly rootName: string;
  readonly candidates: readonly WorkspaceCandidate[];
  read(candidate: WorkspaceCandidate): string;
  resolveExtends(declaring: WorkspaceCandidate, path: string): WorkspaceCandidate;
}

export function isProjectConfig(key: string): boolean {
  return isLikeC4Config(posix.basename(key));
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function defaultSize(candidate: WorkspaceCandidate, key: 'padding' | 'text', value: unknown): (typeof Sizes)[number] | undefined {
  if (value === undefined) return undefined;
  const size = Sizes.find(token => token === value);
  if (size === undefined) {
    throw new WorkspaceConfigError(candidate.key, `styles.defaults.${key}`, `expected one of ${Sizes.join(', ')}`);
  }
  return size;
}

function validate(
  candidate: WorkspaceCandidate,
  data: Record<string, unknown>,
): LikeC4ProjectConfig {
  const styles = data.styles;
  if (!isRecord(styles) || !isRecord(styles.defaults)
    || (styles.defaults.padding === undefined && styles.defaults.text === undefined)) {
    return validateNative(candidate, data);
  }

  // LikeC4 1.60 accepts these size defaults in the model's style layer.
  const { padding, text, ...nativeDefaults } = styles.defaults;
  const config = validateNative(candidate, { ...data, styles: { ...styles, defaults: nativeDefaults } });
  const spacing = defaultSize(candidate, 'padding', padding);
  const textSize = defaultSize(candidate, 'text', text);
  const styleDefaults = {
    ...config.styles?.defaults,
    ...(spacing !== undefined && { padding: spacing }),
    ...(textSize !== undefined && { text: textSize }),
  };
  return { ...config, styles: { ...config.styles, defaults: styleDefaults } };
}

function validateNative(candidate: WorkspaceCandidate, data: Record<string, unknown>): LikeC4ProjectConfig {
  try {
    return LikeC4ProjectConfigOps.validate(data);
  } catch (error) {
    const detail = message(error);
    // The pinned public validator formats Zod issue locations in its Error.
    const field = /^  → at (.+)$/m.exec(detail)?.[1];
    throw new WorkspaceConfigError(candidate.key, field, detail, { cause: error });
  }
}

function freezeSnapshot<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(freezeSnapshot);
    Object.freeze(value);
  }
  return value;
}

export function effectiveProjectConfig(data: LikeC4ProjectConfig): EffectiveProjectConfig {
  const { extends: _extends, generators: _generators, ...settings } = data;
  return freezeSnapshot({
    ...settings,
    imageAliases: { '@': './images', ...data.imageAliases },
    inferTechnologyFromIcon: data.inferTechnologyFromIcon ?? true,
    implicitViews: data.implicitViews ?? false,
  });
}

export function loadProjectConfigs(input: ConfigInput): readonly LoadedProjectConfig[] {
  const roots = new Map<string, WorkspaceCandidate>();
  for (const candidate of input.candidates.filter(({ key }) => isProjectConfig(key))) {
    const directory = posix.dirname(candidate.key);
    if (isLikeC4NonJsonConfig(posix.basename(candidate.key))) {
      throw new WorkspaceConfigError(candidate.key, undefined, 'executable project configurations are unsupported');
    }
    const previous = roots.get(directory);
    if (previous) {
      throw new WorkspaceConfigError(candidate.key, undefined, `competing configuration '${previous.key}'`);
    }
    roots.set(directory, candidate);
  }

  const parsed = new Map<string, Record<string, unknown>>();
  const fragments = new Map<string, LikeC4ProjectConfig>();
  function parse(candidate: WorkspaceCandidate, declaredBy?: WorkspaceCandidate): Record<string, unknown> {
    const cached = parsed.get(candidate.physicalPath);
    if (cached) return cached;
    let text: string;
    try {
      text = input.read(candidate);
    } catch (error) {
      if (declaredBy) {
        throw new WorkspaceConfigError(declaredBy.key, 'extends', `'${candidate.key}': ${message(error)}`, { cause: error });
      }
      throw new WorkspaceConfigError(candidate.key, undefined, message(error), { cause: error });
    }
    let value: unknown;
    try {
      value = JSON5.parse(text.trim() || '{}');
    } catch (error) {
      throw new WorkspaceConfigError(candidate.key, undefined, message(error), { cause: error });
    }
    if (!isRecord(value)) {
      throw new WorkspaceConfigError(candidate.key, undefined, 'configuration must be a JSON object');
    }
    parsed.set(candidate.physicalPath, value);
    return value;
  }

  function collect(
    candidate: WorkspaceCandidate,
    config: LikeC4ProjectConfig,
    stack: readonly WorkspaceCandidate[],
  ): LikeC4StylesConfig[] {
    const nextStack = [...stack, candidate];
    const paths = typeof config.extends === 'string' ? [config.extends] : config.extends ?? [];
    const styles: LikeC4StylesConfig[] = [];
    for (const path of paths) {
      let ancestor: WorkspaceCandidate;
      try {
        if (isLikeC4NonJsonConfig(basename(path))) {
          throw new Error('executable project configurations are unsupported');
        }
        ancestor = input.resolveExtends(candidate, path);
        if (isLikeC4NonJsonConfig(basename(ancestor.physicalPath))) {
          throw new Error(`'${ancestor.key}' resolves to an executable project configuration`);
        }
      } catch (error) {
        throw new WorkspaceConfigError(candidate.key, 'extends', `'${path}': ${message(error)}`, { cause: error });
      }
      if (nextStack.some(item => item.physicalPath === ancestor.physicalPath)) {
        const chain = [...nextStack.map(item => item.key), ancestor.key].join(' -> ');
        throw new WorkspaceConfigError(candidate.key, 'extends', `inheritance cycle: ${chain}`);
      }
      let fragment = fragments.get(ancestor.physicalPath);
      if (!fragment) {
        const data = parse(ancestor, candidate);
        fragment = validate(ancestor, { name: 'fragment', extends: data['extends'], styles: data['styles'] });
        fragments.set(ancestor.physicalPath, fragment);
      }
      styles.push(...collect(ancestor, fragment, nextStack));
    }
    if (config.styles) styles.push(config.styles);
    return styles;
  }

  return [...roots.entries()].sort(([a], [b]) => compareWorkspaceKeys(a, b)).map(([directory, candidate]) => {
    const { generators: _generators, ...authored } = parse(candidate);
    const name = directory === '.' ? input.rootName : posix.basename(directory);
    const config = validate(candidate, { name, ...authored });
    const styles = collect(candidate, config, []);
    return {
      file: candidate.key,
      directory: directory === '.' ? '' : directory,
      config: effectiveProjectConfig(styles.length > 0
        ? { ...config, styles: defu({}, ...styles.reverse()) }
        : config),
    };
  });
}
