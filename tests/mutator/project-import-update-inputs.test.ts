import { expect, it } from 'vitest';
import {
  InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type ImportPatch, type UpdateImportSelector,
} from '../../src/index.js';

const a = 'app/a.c4';
const b = 'app/b.c4';
const shared = 'shared/readonly.c4';
const multiline = 'remote\nteam';
const config = {
  'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
  'p/likec4.config.json': '{name:"p"}', 'q/likec4.config.json': '{name:"q"}',
  'dups/likec4.config.json': '{name:"dups"}', 'line/likec4.config.json': JSON.stringify({ name: multiline }),
};
const head = "import remote, keep from 'p'\nspecification { element service }\nmodel { client = service 'Original' }\n";
const base = {
  [a]: head + 'likec4lib { icons { tech:sample } }\n',
  [b]: 'model { other = service }\n',
  [shared]: "import remote from 'p'\n",
  'p/main.c4': 'specification { element service }\nmodel { remote = service { leaf = service } keep = service renamed = service other = service duplicate = service }\n',
  'q/main.c4': 'specification { element service }\nmodel { remote = service renamed = service }\n',
  'dups/main.c4': 'model { duplicate = service }\n',
  'dups/other.c4': 'model { duplicate = service }\n',
  'line/main.c4': 'model { remote = service }\n',
};

async function open(overrides: Record<string, string> = {}) {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: { ...base, ...overrides }, configs: config })).bind('app');
}

function selected(app: LikeC4Mutator, file = a, name = 'remote') {
  const item = app.listImports().filter(entry => entry.file === file).flatMap(entry => entry.items).find(item => item.name === name);
  expect(item).toBeDefined();
  return { address: item!.address };
}

function refusal(app: LikeC4Mutator, selector: unknown, patch: unknown, field: string): InvalidWriteError {
  const original = app.serialize();
  let error: unknown;
  try { app.updateImport(selector as UpdateImportSelector, patch as ImportPatch); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field });
  expect(app.serialize()).toEqual(original);
  return error as InvalidWriteError;
}

it('row 26 keeps addresses on no-op and validates the selector first', async () => {
  const app = await open();
  const address = selected(app);
  for (const patch of [{}, { project: 'p', name: 'remote' }]) {
    expect(app.updateImport(address, patch)).toEqual({ changedFiles: [] });
    expect(app.serialize()).toEqual(base);
    expect(selected(app)).toEqual(address);
  }
  refusal(app, { address: { ...address.address, project: 'q' } }, {}, 'address');
  refusal(app, { project: 'p', name: 'absent' }, {}, 'name');
  refusal(LikeC4Mutator.fromFiles({ [a]: base[a] }), address, {}, 'address');
  refusal(LikeC4Mutator.fromFiles({ [a]: base[a] }), { project: 'p', name: 'remote' }, {}, 'name');
  refusal(app, selected(app, shared), {}, 'address');
  refusal(app, { project: 'p', name: 'remote', file: shared }, {}, 'file');
  refusal(app, { project: 'p', name: 'remote' }, {}, 'name');
  app.updateElement('other', { title: 'Changed' });
  expect(app.updateImport(address, { project: 'q' })).toEqual({ changedFiles: [a] });
});

it('row 26 rejects a restored issuer revision and accepts a restored content address', async () => {
  const app = await open();
  const selector = selected(app);
  app.updateElement('client', { title: 'Changed' });
  app.updateElement('client', { title: 'Original' });
  expect(app.serialize()).toEqual(base);
  refusal(app, selector, {}, 'address');
  const { revision: _revision, ...address } = selector.address;
  expect(app.updateImport({ address }, { project: 'q' })).toEqual({ changedFiles: [a] });
});

it('row 27 rejects malformed selector and patch fields before reading the model', async () => {
  const app = await open();
  const selector = selected(app);
  const icon = app.listLibraryIcons().find(item => item.name === 'tech:sample')!.address;
  expect(icon).toBeDefined();
  for (const [input, patch, field] of [
    [null, {}, 'address'], [[], {}, 'address'],
    [selector, undefined, 'patch'], [selector, null, 'patch'], [selector, [], 'patch'], [selector, 'name', 'patch'],
    [selector, { bad: true }, 'patch.bad'], [selector, { project: 1 }, 'patch.project'],
    [selector, Object.defineProperty({}, 'name', { value: 1 }), 'patch.name'],
    [selector, Object.defineProperty({}, 'bad', { value: 'unknown' }), 'patch.bad'],
    [{ address: { ...selector.address, project: 'q' } }, null, 'patch'],
    [{ address: icon }, null, 'address.kind'], [{ name: 'remote' }, null, 'project'],
    [{ address: { ...selector.address, bogus: true } }, {}, 'address.bogus'],
    [{ ...selector, project: 'p' }, {}, 'address'],
    [{ ...selector, name: 'remote' }, {}, 'address'],
    [{ ...selector, file: a }, {}, 'address'],
    [{ name: 'remote' }, {}, 'project'], [{ project: 'p' }, {}, 'name'],
    [{ project: 'p', name: 'remote', file: 42 }, {}, 'file'],
  ] as const) refusal(app, input, patch, field);
  for (const [invalid, field] of [
    [{ project: '' }, 'project'], [{ project: 7 }, 'project'],
    [{ file: '' }, 'file'], [{ file: undefined }, 'file'],
    [{ offset: '7' }, 'offset'], [{ offset: -1 }, 'offset'],
    [{ end: '8' }, 'end'], [{ end: selector.address.offset }, 'end'],
    [{ fingerprint: 'bad' }, 'fingerprint'],
    [{ revision: { issuer: '', version: 0 } }, 'revision.issuer'],
    [{ revision: { issuer: 'other', version: 0.5 } }, 'revision.version'],
  ] as const) {
    refusal(app, { address: { ...selector.address, ...invalid } }, {}, `address.${field}`);
  }
});

it('row 29 checks provider writability, unique roots and local name collisions in order', async () => {
  const app = await open({ [a]: head + 'model { holder = service { renamed = service } }\n',
    [b]: 'model { other = service keep = service }\n', 'app/c.c4': 'model { other = service }\n' });
  const selector = selected(app);
  for (const [patch, field] of [
    [{ project: 'app' }, 'patch.project'], [{ project: 'missing' }, 'patch.project'],
    [{ project: 'app', name: 'renamed' }, 'patch.project'], [{ project: 'missing', name: 'renamed' }, 'patch.project'],
    [{ project: 'dups' }, 'patch.project'], [{ project: 'dups', name: 'duplicate' }, 'patch.name'],
    [{ project: 'q', name: 'absent' }, 'patch.name'], [{ project: 'q', name: 'two words' }, 'patch.name'],
    [{ project: multiline, name: 'two words' }, 'patch.project'], [{ name: 'keep' }, 'patch.name'],
    [{ name: 'renamed' }, 'patch.name'], [{ name: 'other' }, 'patch.name'],
  ] as const) refusal(app, selector, patch, field);
  const duplicate = await open({ [a]: "import duplicate from 'p'\n" + head });
  refusal(duplicate, selected(duplicate, a, 'duplicate'), { project: 'dups' }, 'patch.project');
  const self = await open({ [a]: "import remote from 'app'\n" + head.replace("import remote, keep from 'p'\n", '') });
  refusal(self, selected(self), { name: 'client' }, 'patch.name');
  const reserved = await open({
    [b]: "import this from 'p'\n", 'p/main.c4': base['p/main.c4'] + 'model { this = service }\n',
  });
  expect(reserved.listImports().find(entry => entry.file === b)?.items[0]?.target?.fqn).toBe('@p.this');
  refusal(reserved, selected(reserved), { name: 'this' }, 'patch.name');
  const unloaded = await open({ [a]: "import remote from 'missing'\n" + head.replace("import remote, keep from 'p'\n", '') });
  const unresolved = selected(unloaded);
  refusal(unloaded, unresolved, { name: 'renamed' }, 'patch.name');
  for (const patch of [{}, { project: 'missing', name: 'remote' }]) {
    const original = unloaded.serialize();
    expect(unloaded.updateImport(unresolved, patch)).toEqual({ changedFiles: [] });
    expect(unloaded.serialize()).toEqual(original);
    expect(selected(unloaded)).toEqual(unresolved);
  }
});

it.each([false, true])('row 30 checks membership then syntax then references (address: %s)', async useAddress => {
  for (const suffix of ['model { broken = }\n', 'model { client -> remote.leaf }\nmodel { broken = }\n']) {
    const app = await open({ [a]: head + suffix });
    const selector = useAddress ? selected(app) : { project: 'p', name: 'remote', file: a };
    refusal(app, selector, { name: 'keep' }, 'patch.name');
    const error = refusal(app, selector, { project: 'q' }, useAddress ? 'address' : 'name');
    expect(error.cause).toMatchObject({ code: 'INVALID_EDIT_SYNTAX' });
    expect(error.related).toBeUndefined();
  }
});
