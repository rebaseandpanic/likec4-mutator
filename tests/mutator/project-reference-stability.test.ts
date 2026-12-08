import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const config = (name: string, shared = false) => ({ name, ...(shared ? { include: { paths: ['../shared'] } } : {}) });
const configs = {
  'provider/likec4.config.json': JSON.stringify(config('provider')),
  'app/likec4.config.json': JSON.stringify(config('app')),
};
const providerFile = 'provider/model.c4';
const appFile = 'app/model.c4';
const providerSource = `specification { element service }
model {
  remote = service {
    leaf = service
  }
  destination = service
  standalone = service
  standalone -> destination 'local edge'
}
`;
const appSource = `import remote from 'provider'
specification {
  element service
  deploymentNode zone
}
model { client = service }
`;

function assertBlockedAt(write: () => unknown, field: string, project: string, file: string, source: string, text: string): void {
  const offset = source.lastIndexOf(text);
  expect(offset).toBeGreaterThanOrEqual(0);
  const prefix = source.slice(0, offset).split('\n');
  const line = prefix.length - 1;
  const column = prefix.at(-1)!.length;
  let error: unknown;
  try {
    write();
  } catch (thrown) {
    error = thrown;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({
    field,
    related: [expect.objectContaining({
      project, file, line: line + 1, column: column + 1, construct: 'project-reference',
      range: { offset, end: offset + text.length, line, column },
    })],
  });
}

describe('physical bindings when moving to an authored extension', () => {
  const origin = 'provider/a.c4';
  const destination = 'provider/b.c4';
  const refs = 'provider/c.c4';
  const extra = 'provider/d.c4';
  const leaf = '      api = service {\n        handler = service\n      }\n';
  const sources = {
    [origin]: `specification { element service deploymentNode zone }
model {
  app = service {
    left = service {
${leaf}    }
    right = service
  }
  observer = service
  stable = service
}
deployment {
  zone prod {
    zone eu {
      replica = instanceOf app
    }
  }
  zone sink
}
`,
    [destination]: 'model {\n  extend app.right { first = service }\n  extend app.right {\n    second = service\n  }\n}\n',
    [refs]: "model {\n  observer -> app.left.api.handler 'follows'\n  observer -> stable 'stays'\n}\ndeployment { prod.eu.replica.left.api.handler -> sink 'deployed' }\n",
  };
  const prospective = {
    [origin]: sources[origin].replace(leaf, ''),
    [destination]: 'model {\n  extend app.right { first = service }\n  extend app.right {\n    second = service\n    api = service {\n      handler = service\n    }\n  }\n}\n',
    [refs]: "model {\n  observer -> app.right.api.handler 'follows'\n  observer -> stable 'stays'\n}\ndeployment { prod.eu.replica.right.api.handler -> sink 'deployed' }\n",
  };
  const target = { parent: 'app.right', extend: { file: destination, occurrence: 2 } };
  const location = (files: Record<string, string>, file: string, declaration: string) => {
    const offset = files[file]!.indexOf(declaration);
    expect(offset, declaration).toBeGreaterThanOrEqual(0);
    return { file, offset };
  };
  const options = (files: Record<string, string>, configured: boolean) => ({
    declarationLocations: true,
    deploymentPathLocations: true,
    configuredProjects: configured ? [{ root: 'provider', config: config('provider'), members: Object.keys(files) }] : [],
  });
  const open = async (files: Record<string, string>, configured: boolean) =>
    configured ? (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('provider') : LikeC4Mutator.fromFiles(files);

  async function independentlyLink(files: Record<string, string>, side: 'left' | 'right', configured: boolean) {
    const apiFile = side === 'left' ? origin : destination;
    const logicalPath = `app.${side}.api.handler`;
    const physicalPath = `prod.eu.replica.${side}.api.handler`;
    const terminal = location(files, apiFile, 'handler = service');
    const linked = (await linkedCatalogueReferences(files, options(files, configured))).filter(r => r.file === refs);
    expect(linked.find(r => r.text === logicalPath)).toMatchObject({
      ...location(files, refs, logicalPath), target: { model: logicalPath }, declaration: terminal,
    });
    expect(linked.find(r => r.text === 'stable')).toMatchObject({
      ...location(files, refs, 'stable'), target: { model: 'stable' }, declaration: location(files, origin, 'stable = service'),
    });
    expect(linked.find(r => r.text === physicalPath)).toMatchObject({
      ...location(files, refs, physicalPath), target: { deployment: 'prod.eu.replica', element: logicalPath }, declaration: terminal,
    });

    // Link each prefix in the same authored scope to observe the intermediate declarations.
    const probes = {
      ...files,
      [refs]: files[refs]!
        + 'deployment {\n  prod -> sink\n  prod.eu -> sink\n  prod.eu.replica -> sink\n}\n'
        + `model {\n  observer -> app\n  observer -> app.${side}\n  observer -> app.${side}.api\n}\n`,
    };
    const prefixes = (await linkedCatalogueReferences(probes, options(probes, configured))).filter(r => r.file === refs);
    expect(prefixes.filter(r => ['prod', 'prod.eu', 'prod.eu.replica'].includes(r.text)).map(r => r.declaration)).toEqual([
      location(files, origin, 'zone prod'), location(files, origin, 'zone eu'), location(files, origin, 'replica = instanceOf'),
    ]);
    expect(prefixes.filter(r => ['app', `app.${side}`, `app.${side}.api`].includes(r.text)).map(r => r.declaration)).toEqual([
      location(files, origin, 'app = service'), location(files, origin, `${side} = service`), location(files, apiFile, 'api = service'),
    ]);
  }

  it.each([false, true])('preserves rewritten and shifted sites with configured workspace %s', async configured => {
    const travelers = leaf.replace('        handler = service\n', "        handler = service\n        -> marker 'travels'\n");
    const original = {
      ...sources,
      [origin]: sources[origin]
        .replace('deploymentNode zone }', 'deploymentNode zone tag tracked }')
        .replace(leaf, "      marker = service 'Original'\n" + travelers)
        .replace('    right = service\n', "    right = service { marker = service 'Other' }\n"),
      [extra]: 'model {\n  extend app.left.api { #tracked }\n}\n',
    };
    const expected = {
      ...prospective,
      [origin]: original[origin].replace(travelers, ''),
      [destination]: prospective[destination].replace('      handler = service\n', "      handler = service\n      -> app.left.marker 'travels'\n"),
      [extra]: 'model {\n  extend app.right.api { #tracked }\n}\n',
    };
    await independentlyLink(original, 'left', configured);
    const checkAdditionalSites = async (files: Record<string, string>, side: 'left' | 'right') => {
      const linked = await linkedCatalogueReferences(files, options(files, configured));
      const movedFile = side === 'left' ? origin : destination;
      const spelling = side === 'left' ? 'marker' : 'app.left.marker';
      const movingEdge = "-> " + spelling + " 'travels'";
      const movingOffset = location(files, movedFile, movingEdge).offset + 3;
      expect(linked.find(r => r.file === movedFile && r.offset === movingOffset)).toMatchObject({
        role: 'relationship-endpoint', text: spelling, target: { model: 'app.left.marker' },
        declaration: location(files, origin, "marker = service 'Original'"),
      });
      const header = 'app.' + side + '.api';
      expect(linked.find(r => r.file === extra && r.role === 'extend-element-target')).toMatchObject({
        ...location(files, extra, header), text: header, target: { model: header },
      });
    };
    await checkAdditionalSites(original, 'left');
    const m = await open(original, configured);
    expect(m.getElement('app.left.api')?.extendedBy).toMatchObject([{ file: extra, tags: ['tracked'] }]);
    const selection = m.getElement('app.right')!.extendedBy[1]!.address;
    expect(selection).toEqual(target.extend);
    const result = m.moveElement('app.left.api', { ...target, extend: selection! });
    expect(result.fqn).toBe('app.right.api');
    expect([...result.changedFiles].sort()).toEqual([origin, destination, refs, extra]);
    expect(m.serialize()).toEqual(expected);
    expect(m.getElement('app.right.api')?.children).toEqual(['app.right.api.handler']);
    expect(m.getElement('app.right.api')).toMatchObject({
      sourceRange: { offset: location(expected, destination, 'api = service').offset },
      extendedBy: [{ file: extra, tags: ['tracked'], sourceRange: { offset: location(expected, extra, 'extend app.right.api').offset } }],
    });
    expect(m.getElement('app.left.api')).toBeNull();
    await expectValidLikeC4(m.serialize(), options(expected, configured));
    await independentlyLink(m.serialize(), 'right', configured);
    await checkAdditionalSites(m.serialize(), 'right');
  });

  it.each([false, true])('refuses an unprovable deployment instance on a rewritten endpoint with configured workspace %s', async configured => {
    const duplicate = 'deployment { extend prod.eu { replica = instanceOf app } }\n';
    // From the authored node body the short name resolves to its own instance,
    // even though the identical deployment id has a second declaration.
    const deploymentStart = sources[origin].indexOf('deployment {');
    const nestedDeployment = sources[origin].slice(deploymentStart).replace('      replica = instanceOf app\n',
      "      replica = instanceOf app\n      replica.left.api.handler -> sink 'deployed'\n");
    const scoped = {
      ...sources,
      [origin]: sources[origin].slice(0, deploymentStart),
      [refs]: sources[refs].slice(0, sources[refs].indexOf('deployment {')) + nestedDeployment,
    };
    const files = { ...scoped, [extra]: duplicate };
    const predicted = {
      ...files,
      [origin]: files[origin].replace(leaf, ''),
      [destination]: prospective[destination],
      [refs]: files[refs].replace('replica.left.api.handler', 'replica.right.api.handler'),
    };
    const oldSpelling = 'replica.left.api.handler';
    for (const [input, side, apiFile] of [[files, 'left', origin], [predicted, 'right', destination]] as const) {
      const path = 'replica.' + side + '.api.handler';
      const linked = await linkedCatalogueReferences(input, options(input, configured));
      const instance = location(input, refs, 'replica = instanceOf app');
      const terminal = location(input, apiFile, 'handler = service');
      expect(linked.find(r => r.file === refs && r.text === path)).toMatchObject({
        ...location(input, refs, path), target: { deployment: 'prod.eu.replica', element: 'app.' + side + '.api.handler' },
        declaration: terminal,
        deploymentPath: [instance, location(input, origin, side + ' = service'), location(input, apiFile, 'api = service'), terminal],
      });
      expect(linked.filter(r => r.role === 'instance-of').map(r => [r.file, r.target])).toEqual(expect.arrayContaining([
        [refs, { model: 'app' }], [extra, { model: 'app' }],
      ]));
    }
    const m = await open(files, configured);
    const previous = m.listDeploymentRelationships();
    expect(previous).toMatchObject([{ source: { element: 'app.left.api.handler' } }]);
    const independent = await open(files, configured);
    expect(independent.addElement('app.right', { name: 'independent', kind: 'service', extend: target.extend })).toBe('app.right.independent');
    expect(independent.serialize()).toEqual({
      ...files,
      [destination]: files[destination].replace('    second = service\n', '    second = service\n    independent = service\n'),
    });
    expect(independent.listDeploymentRelationships()).toEqual(previous);
    const oldOffset = files[refs].indexOf(oldSpelling);
    const oldLine = files[refs].slice(0, oldOffset).split('\n').length;
    expect(() => m.moveElement('app.left.api', target)).toThrow(expect.objectContaining({
      name: 'InvalidWriteError', field: 'parent',
      related: [expect.objectContaining({ file: refs, line: oldLine, column: 7 })],
    }));
    expect(m.serialize()).toEqual(files);
    expect(m.listDeploymentRelationships()).toEqual(previous);
  });

  it('refuses to carry a relationship to the equally named declaration in another file', async () => {
    const traveler = '  traveler = service {\n    -> slot\n  }\n';
    const files = {
      [origin]: "specification { element service }\nmodel {\n  slot = service 'First'\n" + traveler + '}\n',
      [destination]: "model {\n  slot = service 'Other'\n  landing = service\n  extend landing {\n  }\n}\n",
    };
    const after = {
      [origin]: files[origin].replace(traveler, ''),
      [destination]: files[destination].replace('  extend landing {\n  }', '  extend landing {\n    traveler = service {\n      -> slot\n    }\n  }'),
    };
    for (const [input, file] of [[files, origin], [after, destination]] as const) {
      const linked = await linkedCatalogueReferences(input, options(input, true));
      expect(linked.find(r => r.file === file && r.text === 'slot')).toMatchObject({
        target: { model: 'slot' }, declaration: location(input, file, 'slot = service'),
      });
    }
    const m = await open(files, true);
    expect(() => m.moveElement('traveler', { parent: 'landing', extend: { file: destination } }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'parent' }));
    expect(m.serialize()).toEqual(files);
    expect(m.getRelationships({ sourceFqn: 'traveler' })).toMatchObject([{ targetFqn: 'slot' }]);
  });

  it('protects a configured consumer that imports the moved subtree through its root', async () => {
    const consumer = "import app from 'provider'\nmodel { client = service client -> app.left.api.handler }\n";
    const files = { ...sources, [appFile]: consumer };
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
    const provider = workspace.bind('provider');
    expect(workspace.bind('app').getRelationships()[0]?.targetFqn).toBe('@provider.app.left.api.handler');
    assertBlockedAt(() => provider.moveElement('app.left.api', target), 'parent', 'app', appFile, consumer, 'app.left.api.handler');
    expect(provider.serialize()).toEqual(files);
    expect(workspace.bind('app').getRelationships()[0]?.targetFqn).toBe('@provider.app.left.api.handler');
  });

  it('protects a moved name in unrecovered text in a distinct file', async () => {
    const files = { ...sources, [extra]: "model { observer -> -> api.witness 'unrecovered' }\n" };
    const m = await open(files, true);
    expect(m.validate()).not.toEqual([]);
    expect(() => m.moveElement('app.left.api', target)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'fqn' }));
    expect(m.serialize()).toEqual(files);
  });

  it.each(['icon ./api.svg', 'link ./readme.md'])('refuses to change the physical base of %s', async property => {
    const src = 'provider/old/a.c4';
    const files = {
      [src]: sources[origin].replace('        handler', `        ${property}\n        handler`),
      [destination]: sources[destination],
    };
    const m = await open(files, true);
    expect(() => m.moveElement('app.left.api', target)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'parent' }));
    expect(m.serialize()).toEqual(files);
  });
});

it.each([
  { operation: 'rename', field: 'newName', write: (provider: LikeC4Mutator) => provider.renameElement('remote', 'renamed') },
  { operation: 'move', field: 'parent', write: (provider: LikeC4Mutator) => provider.moveElement('remote', { parent: 'destination' }) },
  { operation: 'cascade', field: 'fqn', write: (provider: LikeC4Mutator) => provider.removeElement('remote', { cascade: true }) },
])('R05 rejects a provider root $operation at the surviving import item', async ({ field, write }) => {
  const files = { [providerFile]: providerSource, [appFile]: appSource };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const provider = workspace.bind('provider');
  expect(workspace.bind('app').listImports()[0]?.items[0]?.target?.fqn).toBe('@provider.remote');
  assertBlockedAt(() => write(provider), field, 'app', appFile, appSource, 'remote');
  expect(provider.serialize()).toEqual(files);
  expect(provider.getElement('remote.leaf')?.fqn).toBe('remote.leaf');
});

const descendantConsumers: ReadonlyArray<{ name: string; dsl: string; read: (app: LikeC4Mutator) => unknown; target: unknown }> = [
  {
    name: 'logical relationship', dsl: 'model { client -> remote.leaf }',
    read: app => app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn,
    target: '@provider.remote.leaf',
  },
  {
    name: 'view predicate', dsl: 'views { view scoped { include remote.leaf } }',
    read: app => app.getView('scoped')?.rules[0]?.items?.[0]?.expression,
    target: { type: 'element', ref: { text: 'remote.leaf', target: '@provider.remote.leaf' } },
  },
  {
    name: 'global style', dsl: 'global { style accent remote.leaf { color amber } }',
    read: app => app.getGlobals().styles[0]?.targets[0]?.expression,
    target: { type: 'element', ref: { text: 'remote.leaf', target: { model: '@provider.remote.leaf' } } },
  },
  {
    name: 'dynamic step', dsl: 'views { dynamic view flow { client -> remote.leaf } }',
    read: app => app.getView('flow')?.steps?.[0],
    target: expect.objectContaining({
      type: 'step', step: expect.objectContaining({ target: { text: 'remote.leaf', target: '@provider.remote.leaf' } }),
    }),
  },
  {
    name: 'deployed instance', dsl: 'deployment { zone prod { replica = instanceOf remote.leaf } }',
    read: app => app.getDeploymentInstance('prod.replica')?.element,
    target: '@provider.remote.leaf',
  },
];

it('R05 rejects moving a reference onto a physically different declaration with the same FQN', async () => {
  const origin = 'provider/a.c4';
  const destination = 'provider/z.c4';
  const firstSlot = "slot = service 'First'";
  const otherSlot = "slot = service 'Other'";
  const traveler = '  traveler = service {\n    -> slot\n  }\n';
  const source = `specification { element service }
model {
  ${firstSlot}
${traveler}}
`;
  const offset = source.indexOf(firstSlot);
  const destinationPrefix = '\r\nmodel {\r\n  ';
  const comment = '//'.padEnd(offset - destinationPrefix.length, '-');
  const destinationBody = `${comment}${destinationPrefix}${otherSlot}\r\n`;
  const files = {
    [origin]: source,
    [destination]: destinationBody + '}\r\n',
  };
  const configuredProjects = [{ root: 'provider', config: config('provider'), members: [origin, destination] }];
  const provider = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'provider/likec4.config.json': configs['provider/likec4.config.json'],
  } })).bind('provider');
  const selected = async (sources: Record<string, string>, file: string) => {
    const linked = await linkedCatalogueReferences(sources, { configuredProjects, declarationLocations: true });
    return linked.find(ref => ref.file === file && ref.role === 'relationship-endpoint' && ref.text === 'slot');
  };
  const sourceRange = { offset, end: offset + firstSlot.length };
  for (const [file, text] of Object.entries(files)) {
    expect(LikeC4Mutator.fromFiles({ [file]: text }).getElement('slot')).toMatchObject({ sourceRange });
  }
  expect(provider.getRelationships({ sourceFqn: 'traveler' })).toMatchObject([{ targetFqn: 'slot' }]);
  const first = { target: { model: 'slot' }, declaration: { file: origin, offset } };
  expect(await selected(files, origin)).toMatchObject(first);
  // Independent counterexample: transplanting the spelling in this scope selects the second declaration.
  const other = {
    [origin]: source.replace(traveler, ''),
    [destination]: destinationBody + traveler.replaceAll('\n', '\r\n') + '}\r\n',
  };
  expect(await selected(other, destination)).toMatchObject({
    target: { model: 'slot' }, declaration: { file: destination, offset },
  });
  assertBlockedAt(() => provider.moveElement('traveler', { parent: null, file: destination }), 'file', 'provider', origin, source, 'slot');
  expect(provider.serialize()).toEqual(files);
  expect(provider.getElement('traveler')?.fqn).toBe('traveler');
  expect(provider.getRelationships({ sourceFqn: 'traveler' })).toMatchObject([{ targetFqn: 'slot' }]);
  expect(await selected(provider.serialize(), origin)).toMatchObject(first);
});

it('R05 keeps the exact targets of a moved branch through reference rewrites and CRLF layout', async () => {
  const origin = 'provider/a.c4';
  const destination = 'provider/z.c4';
  const viewFile = 'provider/zz-view.c4';
  const incoming = "observer -> home.traveler.module 'Follow the traveler'";
  const rewrittenIncoming = "observer -> landing.traveler.module 'Follow the traveler'";
  const observer = "observer = service 'Landing observer'";
  const compact = `${incoming} /* Keep this note */ ${observer} endpoint = service 'Different name in the new scope'`;
  const landing = `model {\r\n  landing = service {\r\n    ${compact}\r\n`;
  // The view target and the first carried endpoint share a numeric offset in distinct files.
  const endpointOffset = (landing + '    traveler = service {\r\n      -> ').length;
  const viewPrefix = 'views { view focused of ';
  const files = {
    [origin]: `specification { element service }
model {
  holder = service { endpoint = service 'Original' }
  container = service { terminal = service }
  home = service {
    traveler = service {
      -> endpoint 'early rewrite'
      module = service
      module -> endpoint 'rewrite'
      module -> stable 'leave form'
      module -> terminal 'disambiguate'
      module -> landing.observer 'Keep the peer'
    }
  }
  stable = service
}
`,
    [destination]: `model {\r\n  landing = service { ${compact} }\r\n}\r\n`,
    [viewFile]: `${' '.repeat(endpointOffset - viewPrefix.length)}${viewPrefix}home.traveler { include * } }
import client from 'app'
model {
  other = service { terminal = service }
  other -> client
}
`,
    [appFile]: 'specification { element service }\nmodel { client = service }\n',
  };
  const configuredProjects = [
    { root: 'app', config: config('app'), members: [appFile] },
    { root: 'provider', config: config('provider'), members: [origin, destination, viewFile] },
  ];
  const provider = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('provider');
  expect(provider.getRelationships({ sourceFqn: 'home.traveler.module' }).map(rel => rel.targetFqn))
    .toEqual(['holder.endpoint', 'stable', 'container.terminal', 'landing.observer']);
  expect(provider.getView('focused')?.of?.target).toBe('home.traveler');
  expect(provider.getRelationships({ sourceFqn: 'other' })[0]?.targetFqn).toBe('@app.client');
  const before = await linkedCatalogueReferences(files, { configuredProjects, declarationLocations: true });
  expect(before.find(ref => ref.file === origin && ref.text === 'landing.observer')).toMatchObject({
    target: { model: 'landing.observer' }, declaration: { file: destination, offset: files[destination].indexOf(observer) },
  });
  expect(before.find(ref => ref.file === destination && ref.text === 'home.traveler.module')).toMatchObject({
    target: { model: 'home.traveler.module' }, declaration: { file: origin, offset: files[origin].indexOf('module = service') },
  });
  expect(provider.moveElement('home.traveler', { parent: 'landing' })).toMatchObject({
    fqn: 'landing.traveler', changedFiles: [origin, destination, viewFile],
  });
  const updated = provider.serialize();
  expect(updated[destination]).toContain("-> holder.endpoint 'early rewrite'\r\n");
  expect(updated[destination]).toContain("module -> holder.endpoint 'rewrite'\r\n");
  expect(updated[destination]).toContain("module -> stable 'leave form'\r\n");
  expect(updated[destination]).toContain("module -> container.terminal 'disambiguate'\r\n");
  expect(updated[destination]).toContain(`${rewrittenIncoming} /* Keep this note */ ${observer}`);
  expect(updated[destination]).toContain("module -> landing.observer 'Keep the peer'\r\n");
  expect(updated[destination]!.replace(/\r\n/g, '')).not.toContain('\n');
  expect(provider.getRelationships({ sourceFqn: 'landing.traveler' }).map(rel => rel.targetFqn)).toEqual(['holder.endpoint']);
  expect(provider.getRelationships({ sourceFqn: 'landing.traveler.module' }).map(rel => rel.targetFqn))
    .toEqual(['holder.endpoint', 'stable', 'container.terminal', 'landing.observer']);
  expect(provider.getRelationships({ sourceFqn: 'other' })[0]?.targetFqn).toBe('@app.client');
  expect(provider.listImports()[0]?.items[0]?.target).toMatchObject({ fqn: '@app.client', file: appFile });
  await expectValidLikeC4(updated, { configuredProjects });
  const linked = await linkedCatalogueReferences(updated, { configuredProjects, declarationLocations: true });
  const inMovedBranch = (name: string) => linked.filter(ref => ref.file === destination && ref.text === name);
  const originalEndpoint = {
    declaration: { file: origin, offset: updated[origin]!.indexOf('endpoint = service') }, target: { model: 'holder.endpoint' },
  };
  expect(inMovedBranch('holder.endpoint')).toMatchObject([{
    ...originalEndpoint, offset: endpointOffset + rewrittenIncoming.length - incoming.length,
  }, originalEndpoint]);
  expect(linked.find(ref => ref.file === viewFile && ref.role === 'view-of')).toMatchObject({
    offset: endpointOffset, target: { model: 'landing.traveler' },
    declaration: { file: destination, offset: updated[destination]!.indexOf('traveler = service') },
  });
  expect(linked.find(ref => ref.file === viewFile && ref.role === 'relationship-endpoint' && ref.text === 'client')).toMatchObject({
    target: { model: 'client' }, declaration: { file: appFile, offset: files[appFile].indexOf('client = service') },
  });
  expect(inMovedBranch('stable')).toMatchObject([{
    declaration: { file: origin, offset: updated[origin]!.indexOf('stable = service') }, target: { model: 'stable' },
  }]);
  expect(inMovedBranch('container.terminal')).toMatchObject([{
    declaration: { file: origin, offset: updated[origin]!.indexOf('terminal = service') },
    target: { model: 'container.terminal' },
  }]);
  expect(inMovedBranch('landing.observer')).toMatchObject([{
    declaration: { file: destination, offset: updated[destination]!.indexOf(observer) },
    target: { model: 'landing.observer' },
  }]);
  expect(inMovedBranch('landing.traveler.module')).toMatchObject([{
    declaration: { file: destination, offset: updated[destination]!.indexOf('module = service') },
    target: { model: 'landing.traveler.module' },
  }]);
  expect(inMovedBranch('module')).toMatchObject([
    { declaration: { file: destination, offset: updated[destination]!.indexOf('module = service') } },
    { declaration: { file: destination, offset: updated[destination]!.indexOf('module = service') } },
    { declaration: { file: destination, offset: updated[destination]!.indexOf('module = service') } },
    { declaration: { file: destination, offset: updated[destination]!.indexOf('module = service') } },
  ]);
});

it.each([
  { label: 'one declared view', otherView: '' },
  { label: 'an element view with the same ID', otherView: 'views { view trace { include * } }\n' },
])('R05 carries a relation navigation to the only eligible dynamic view with $label', async ({ otherView }) => {
  const origin = 'provider/a.c4';
  const destination = 'provider/z.c4';
  const source = `specification { element service }
views { dynamic view trace { traveler -> endpoint } }
model {
  endpoint = service
  traveler = service {
    -> endpoint { navigateTo trace }
  }
}
`;
  const files = { [origin]: source, [destination]: otherView + 'model { landing = service }\n' };
  const ws = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'provider/likec4.config.json': configs['provider/likec4.config.json'],
  } });
  const provider = ws.bind('provider');
  const configuredProjects = [{ root: 'provider', config: config('provider'), members: [origin, destination] }];
  const navigation = async (sources: Record<string, string>) => (await linkedCatalogueReferences(sources, { configuredProjects }))
    .filter(ref => ref.role === 'navigate-to').map(({ file, text, target }) => ({ file, text, target }));
  const dynamic = () => provider.listViews().filter(view => view.id === 'trace' && view.type === 'dynamic');
  expect(dynamic()).toMatchObject([{ id: 'trace', file: origin }]);
  expect(await navigation(files)).toEqual([{ file: origin, text: 'trace', target: { view: 'trace' } }]);
  expect(provider.moveElement('traveler', { parent: 'landing' }).fqn).toBe('landing.traveler');
  expect(dynamic()).toMatchObject([{ id: 'trace', file: origin }]);
  const moved = provider.serialize();
  expect(await navigation(moved)).toEqual([{ file: destination, text: 'trace', target: { view: 'trace' } }]);
  expect(provider.renameElement('landing.traveler', 'renamed').fqn).toBe('landing.renamed');
  expect(dynamic()).toMatchObject([{ id: 'trace', file: origin }]);
  const renamed = provider.serialize();
  expect(await navigation(renamed)).toEqual([{ file: destination, text: 'trace', target: { view: 'trace' } }]);
  if (!otherView) await expectValidLikeC4(renamed, { configuredProjects });
});

it('R05 rejects a carried view reference whose original physical declaration cannot be established', async () => {
  const origin = 'provider/a.c4';
  const destination = 'provider/z.c4';
  const source = `specification { element service }
views { dynamic view trace { traveler -> endpoint } }
model {
  endpoint = service
  traveler = service {
    -> endpoint { navigateTo trace }
  }
}
`;
  const files = {
    [origin]: source,
    [destination]: 'views { dynamic view trace { endpoint -> traveler } }\n',
  };
  const provider = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'provider/likec4.config.json': configs['provider/likec4.config.json'],
  } })).bind('provider');
  expect(provider.getView('trace')?.id).toBe('trace');
  const linked = await linkedCatalogueReferences(files, { projects: ['provider'] });
  expect(linked.find(ref => ref.file === origin && ref.role === 'navigate-to' && ref.text === 'trace')?.target).toEqual({ view: 'trace' });
  assertBlockedAt(() => provider.moveElement('traveler', { parent: null, file: destination }),
    'file', 'provider', origin, source, 'trace');
  expect(provider.serialize()).toEqual(files);
});

it('R05 rejects switching to another file-local import of the same provider root', async () => {
  const destination = 'app/target.c4';
  const declaration = "  client = service { -> remote.leaf 'Keeps its provider' }\n";
  const source = `import remote from 'provider'\nspecification { element service }\nmodel {\n${declaration}}\n`;
  const targetModel = "import remote from 'provider'\nmodel {\n  other = service\n";
  const files = { [appFile]: source, [destination]: targetModel + '}\n', [providerFile]: providerSource };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const app = workspace.bind('app');
  const imports = app.listImports();
  expect(imports.map(({ file, items }) => ({ file, target: items[0]?.target?.fqn }))).toEqual([
    { file: appFile, target: '@provider.remote' }, { file: destination, target: '@provider.remote' },
  ]);
  const configuredProjects = [
    { root: 'app', config: config('app'), members: [appFile, destination] },
    { root: 'provider', config: config('provider'), members: [providerFile] },
  ];
  const endpoint = async (sources: Record<string, string>) => (await linkedCatalogueReferences(sources, {
    configuredProjects, declarationLocations: true,
  })).filter(ref => ref.role === 'relationship-endpoint' && ref.text === 'remote.leaf');
  const originalTarget = {
    target: { model: 'remote.leaf' }, declaration: { file: providerFile, offset: providerSource.indexOf('leaf = service') },
  };
  expect(await endpoint(files)).toMatchObject([{ file: appFile, ...originalTarget }]);
  expect(await endpoint({
    ...files, [appFile]: source.replace(declaration, ''), [destination]: targetModel + declaration + '}\n',
  })).toMatchObject([{ file: destination, ...originalTarget }]);

  assertBlockedAt(() => app.moveElement('client', { parent: null, file: destination }), 'file', 'app', appFile, source, 'remote.leaf');
  expect(app.serialize()).toEqual(files);
  expect(app.listImports()).toEqual(imports);
  expect(app.getRelationships({ sourceFqn: 'client' })).toMatchObject([{ targetFqn: '@provider.remote.leaf' }]);
});

it('R05 keeps a live import and its descendant bound when the same root moves to another owned file', async () => {
  const destination = 'provider/destination.c4';
  const files = {
    [providerFile]: providerSource,
    [destination]: 'model { auxiliary = service }\n',
    [appFile]: `${appSource}model { client -> remote.leaf }\n`,
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const provider = workspace.bind('provider');
  expect(workspace.bind('app').listImports()[0]?.items[0]?.target).toMatchObject({ project: 'provider', file: providerFile, fqn: '@provider.remote' });
  expect(workspace.bind('app').getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');

  expect(provider.moveElement('remote', { parent: null, file: destination })).toMatchObject({ fqn: 'remote' });
  const updated = provider.serialize();
  expect(updated[providerFile]).not.toContain('remote = service');
  expect(updated[destination]).toContain('leaf = service');
  expect(updated[appFile]).toBe(files[appFile]);
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: updated, configs })).bind('app');
  expect(app.listImports()[0]?.items[0]?.target).toMatchObject({ project: 'provider', file: destination, fqn: '@provider.remote' });
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  const configuredProjects = [
    { root: 'app', config: config('app'), members: [appFile] },
    { root: 'provider', config: config('provider'), members: [destination, providerFile] },
  ];
  await expectValidLikeC4(updated, { configuredProjects });
  const linked = await linkedCatalogueReferences(updated, { configuredProjects });
  expect(linked.find(ref => ref.file === appFile && ref.text === 'remote.leaf')?.target).toEqual({ model: 'remote.leaf' });
});

it('R05 retains live bindings through compact-body formatting and refuses a subsequent descendant retarget', async () => {
  const source = `${appSource}model { client -> remote.leaf }\n`;
  const files = {
    [providerFile]: `import client from 'app'
specification { element service }
model {
  remote = service { branch = service { leaf = service 'leaf' }
    leafReplica = service
    leafReplica -> client
  }
}
`,
    [appFile]: source,
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const provider = workspace.bind('provider');
  expect(provider.getRelationships({ sourceFqn: 'remote.leafReplica' })[0]?.targetFqn).toBe('@app.client');
  expect(workspace.bind('app').getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.branch.leaf');

  expect(provider.addElement('remote', { name: 'peer', kind: 'service' })).toBe('remote.peer');
  const updated = provider.serialize();
  expect(updated[providerFile]).toContain('remote = service {\n');
  expect(updated[appFile]).toBe(source);
  expect(provider.getRelationships({ sourceFqn: 'remote.leafReplica' })[0]?.targetFqn).toBe('@app.client');
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: updated, configs })).bind('app');
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.branch.leaf');
  const configuredProjects = [
    { root: 'app', config: config('app'), members: [appFile] },
    { root: 'provider', config: config('provider'), members: [providerFile] },
  ];
  await expectValidLikeC4(updated, { configuredProjects });
  const linked = await linkedCatalogueReferences(updated, { configuredProjects });
  expect(linked.find(ref => ref.file === appFile && ref.text === 'remote.leaf')?.target).toEqual({ model: 'remote.branch.leaf' });
  expect(linked.find(ref => ref.file === providerFile && ref.role === 'relationship-endpoint' && ref.text === 'client')?.target)
    .toEqual({ model: 'client' });

  assertBlockedAt(() => provider.addElement('remote', { name: 'leaf', kind: 'service' }), 'name', 'app', appFile, source, 'remote.leaf');
  expect(provider.serialize()).toEqual(updated);
  expect(provider.getElement('remote.branch.leaf')?.title).toBe('leaf');
  expect(provider.getElement('remote.leaf')).toBeNull();
});

it.each(descendantConsumers)('R05 keeps the import root and rolls back the live $name', async ({ dsl, read, target }) => {
  const source = `${appSource}${dsl}\n`;
  const files = {
    [providerFile]: providerSource,
    'provider/import.c4': "import client from 'app'\n",
    [appFile]: source,
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const app = workspace.bind('app');
  const provider = workspace.bind('provider');
  const beforeAddress = provider.listImports()[0]?.items[0]?.address;
  expect(beforeAddress?.file).toBe('provider/import.c4');
  const beforeImport = app.listImports()[0]?.items[0];
  expect(beforeImport?.target?.fqn).toBe('@provider.remote');
  expect(read(app)).toEqual(target);

  assertBlockedAt(() => provider.renameElement('remote.leaf', 'renamed'), 'newName', 'app', appFile, source, 'remote.leaf');
  expect(provider.serialize()).toEqual(files);
  expect(provider.listImports()[0]?.items[0]?.address).toEqual(beforeAddress);
  const rebound = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: provider.serialize(), configs })).bind('app');
  expect(read(rebound)).toEqual(target);
  expect(rebound.listImports()[0]?.items[0]).toMatchObject({
    target: beforeImport?.target,
    address: { fingerprint: beforeImport?.address.fingerprint, offset: beforeImport?.address.offset, end: beforeImport?.address.end },
  });
});

it('R05 checks the shared occurrence under both project contexts', async () => {
  const sharedFile = 'shared/references.c4';
  const shared = "import remote from 'provider'\nmodel { client -> remote.leaf }\n";
  const files = {
    [providerFile]: `import client from 'app'\n${providerSource}model { standalone -> client 'observes' }\n`,
    [appFile]: 'specification { element service }\nmodel { client = service }\n',
    'peer/model.c4': 'specification { element service }\nmodel { client = service; remote = service { leaf = service } }\n',
    [sharedFile]: shared,
  };
  const withShared = {
    ...configs,
    'app/likec4.config.json': JSON.stringify(config('app', true)),
    'peer/likec4.config.json': JSON.stringify(config('peer', true)),
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: withShared });
  const provider = workspace.bind('provider');
  const target = (name: string) => workspace.bind(name).getRelationships({ sourceFqn: 'client' })[0]?.targetFqn;
  expect(target('app')).toBe('@provider.remote.leaf');
  expect(target('peer')).toBe('remote.leaf');
  const leaf = provider.getElement('remote.leaf');
  expect(leaf).toMatchObject({ fqn: 'remote.leaf', title: 'leaf' });
  const imports = provider.listImports();
  expect(imports[0]?.items[0]).toMatchObject({
    address: { file: providerFile, project: 'provider', revision: { version: 0 } },
    target: { project: 'app', file: appFile, fqn: '@app.client' },
  });
  const liveLink = () => provider.getRelationships({ sourceFqn: 'standalone', targetFqn: '@app.client' });
  expect(liveLink()).toMatchObject([{ targetFqn: '@app.client', title: 'observes' }]);

  assertBlockedAt(() => provider.renameElement('remote.leaf', 'renamed'), 'newName', 'app', sharedFile, shared, 'remote.leaf');
  expect(provider.serialize()).toEqual(files);
  expect(provider.getElement('remote.leaf')).toEqual(leaf);
  expect(provider.getElement('remote.renamed')).toBeNull();
  expect(provider.listImports()).toEqual(imports);
  expect(liveLink()).toMatchObject([{ targetFqn: '@app.client', title: 'observes' }]);

  assertBlockedAt(() => provider.removeElement('remote.leaf', { cascade: true }), 'fqn', 'app', sharedFile, shared, 'remote.leaf');
  expect(provider.serialize()).toEqual(files);
  expect(provider.getElement('remote.leaf')).toEqual(leaf);
  expect(provider.listImports()).toEqual(imports);
  expect(liveLink()).toMatchObject([{ targetFqn: '@app.client', title: 'observes' }]);
});

it('R05 permits a shared-file consumer to stay unresolved in its other contribution', async () => {
  const ownerFile = 'aa-app/model.c4';
  const peerFile = 'zz-peer/model.c4';
  const sharedFile = 'shared/references.c4';
  const files = {
    [ownerFile]: `specification { element service deploymentNode zone }
model { remote = service { inner = service { leaf = service } } }
deployment { zone host { zone branch { zone leaf } } zone origin }
`,
    [peerFile]: 'specification { element service deploymentNode zone }\ndeployment { zone host { zone leaf } zone origin }\n',
    [sharedFile]: `model {
  client = service
  client -> remote.leaf
}
views {
  view sharedView {
    include client, remote.inner.leaf
  }
}
deployment { origin -> host.leaf }
`,
  };
  const appConfig = config('app', true);
  const peerConfig = config('peer', true);
  const withShared = {
    'aa-app/likec4.config.json': JSON.stringify(appConfig),
    'zz-peer/likec4.config.json': JSON.stringify(peerConfig),
  };
  const configuredProjects = [
    { root: 'aa-app', config: appConfig, members: [ownerFile, sharedFile] },
    { root: 'zz-peer', config: peerConfig, members: [peerFile, sharedFile] },
  ];
  const open = (sources: Record<string, string>) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs: withShared });
  const workspace = await open(files);
  const app = workspace.bind('app');
  const peer = workspace.bind('peer');
  expect(app.project?.files).toEqual([ownerFile, sharedFile]);
  expect(peer.project?.files).toEqual([sharedFile, peerFile]);
  const targets = (selected: LikeC4Mutator) => selected.getRelationships({ sourceFqn: 'client' }).map(relation => relation.targetFqn);
  const assertSharedPredicate = (selected: LikeC4Mutator, target: string | null) => {
    expect(selected.getView('sharedView')).toMatchObject({ file: sharedFile, rules: [{ items: [
      { expression: { ref: { text: 'client', target: 'client' } } },
      { expression: { ref: { text: 'remote.inner.leaf', target } } },
    ] }] });
  };
  expect(targets(app)).toEqual(['remote.inner.leaf']);
  expect(targets(peer)).toEqual(['remote.leaf']);
  assertSharedPredicate(app, 'remote.inner.leaf');
  assertSharedPredicate(peer, null);
  expect(app.listDeploymentRelationships({ source: 'origin' })).toMatchObject([{ target: { id: 'host.branch.leaf' } }]);
  expect(peer.listDeploymentRelationships({ source: 'origin' })).toMatchObject([{ target: { id: 'host.leaf' } }]);

  const shared = files[sharedFile];
  assertBlockedAt(() => app.removeElement('remote.inner.leaf', { cascade: true }),
    'fqn', 'app', sharedFile, shared, 'remote.leaf');
  expect(app.serialize()).toEqual(files);
  assertBlockedAt(() => app.addElement('remote', { name: 'leaf', kind: 'service' }),
    'name', 'app', sharedFile, shared, 'remote.leaf');
  expect(app.serialize()).toEqual(files);
  assertBlockedAt(() => app.addDeploymentNode('host', { name: 'leaf', kind: 'zone' }),
    'name', 'app', sharedFile, shared, 'host.leaf');
  expect(app.serialize()).toEqual(files);
  expect(app.listDeploymentRelationships({ source: 'origin' })).toMatchObject([{ target: { id: 'host.branch.leaf' } }]);

  app.updateElement('remote.inner.leaf', { title: 'Still linked' });
  const updated = app.serialize();
  expect(updated[sharedFile]).toBe(files[sharedFile]);
  expect(updated[peerFile]).toBe(files[peerFile]);
  expect(app.getElement('remote.inner.leaf')?.title).toBe('Still linked');
  expect(targets(app)).toEqual(['remote.inner.leaf']);
  assertSharedPredicate(app, 'remote.inner.leaf');
  const updatedPeer = (await open(updated)).bind('peer');
  expect(targets(updatedPeer)).toEqual(['remote.leaf']);
  assertSharedPredicate(updatedPeer, null);

  // The installed linker builds one physical shared document in its first owner's scope.
  // The SDK assertions above also observe the separate unresolved peer contribution.
  await expectValidLikeC4(updated, { configuredProjects });
  const linked = await linkedCatalogueReferences(updated, { configuredProjects });
  expect(linked.find(ref => ref.file === sharedFile && ref.text === 'remote.leaf')?.target).toEqual({ model: 'remote.inner.leaf' });
});

it('R05 refuses a label that would change the attachment of a shared extension with an imported endpoint', async () => {
  const sharedFile = 'shared/relations.c4';
  const files = {
    [providerFile]: providerSource,
    [appFile]: `${appSource}model {\n  client -> remote.leaf 'current'\n  client -> remote.leaf 'reserved'\n}\n`,
    [sharedFile]: `import remote from 'provider'\nmodel {\n  extend client -> remote.leaf 'reserved' { metadata { owner 'Shared' } }\n  extend client { metadata { owner 'Shared element' } }\n}\n`,
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    ...configs,
    'app/likec4.config.json': JSON.stringify(config('app', true)),
  } })).bind('app');
  const selector = { source: 'client', target: '@provider.remote.leaf' };
  const expected = [
    { title: 'current', targetFqn: '@provider.remote.leaf', owner: undefined },
    { title: 'reserved', targetFqn: '@provider.remote.leaf', owner: 'Shared' },
  ];
  const relations = () => app.getRelationships({ sourceFqn: 'client', targetFqn: '@provider.remote.leaf' })
    .map(({ title, targetFqn, metadata }) => ({ title, targetFqn, owner: metadata?.owner }));
  expect(relations()).toEqual(expected);
  expect(() => app.updateRelationship({ ...selector, matchTitle: 'current' }, { label: 'reserved' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'label',
      related: [expect.objectContaining({ file: sharedFile, construct: 'extend-block' })],
    }));
  expect(() => app.updateRelationship({ ...selector, matchTitle: 'reserved' }, { label: 'different' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'label' }));
  expect(app.serialize()).toEqual(files);
  expect(relations()).toEqual(expected);
  expect(() => app.updateRelationship({ ...selector, matchTitle: 'reserved' }, { metadata: { owner: null } }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'source' }));
  expect(app.serialize()).toEqual(files);
  expect(relations()).toEqual(expected);
  expect(app.getElement('client')?.metadata).toMatchObject({ owner: 'Shared element' });
  expect(() => app.updateElement('client', { metadata: { owner: null } }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
  expect(app.serialize()).toEqual(files);
  expect(app.getElement('client')?.metadata).toMatchObject({ owner: 'Shared element' });
});

it('R06 restricts structural edits to the selected owner and preserves foreign links after a permitted edit', async () => {
  const isolated = 'app/isolated.c4';
  const files = {
    [providerFile]: providerSource, [appFile]: `${appSource}model { client -> remote.leaf }\n`,
    [isolated]: 'model { shell = service { remote = service } }\n',
  };
  const configuredProjects = [
    { root: 'app', config: config('app'), members: [isolated, appFile] },
    { root: 'provider', config: config('provider'), members: [providerFile] },
  ];
  const assertWritesKeepLinks = async (sources: Record<string, string>) => {
    await expectValidLikeC4(sources, { configuredProjects });
    const linked = await linkedCatalogueReferences(sources, { configuredProjects });
    const endpoints = linked.filter(ref => ref.role === 'relationship-endpoint').map(({ file, text, target }) => ({ file, text, target }));
    expect(endpoints).toHaveLength(4);
    expect(endpoints).toEqual(expect.arrayContaining([
      { file: appFile, text: 'client', target: { model: 'client' } },
      { file: appFile, text: 'remote.leaf', target: { model: 'remote.leaf' } },
      { file: providerFile, text: 'renamed', target: { model: 'renamed' } },
      { file: providerFile, text: 'destination', target: { model: 'destination' } },
    ]));
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const app = workspace.bind('app');
  const imported = '@provider.remote';
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  const denied: ReadonlyArray<readonly [string, () => unknown]> = [
    ['parent', () => app.addElement(imported, { kind: 'service', name: 'unwanted' })],
    ['parent', () => app.moveElement('client', { parent: imported })],
    ['fqn', () => app.addElementExtend(imported, { file: appFile, metadata: { area: 'foreign' } })],
    ['source', () => app.addRelationshipExtend({ source: 'standalone', target: 'destination' }, { file: appFile, metadata: { area: 'foreign' } })],
    ['fqn', () => app.updateElement(imported, { title: 'Foreign' })],
    ['fqn', () => app.renameElement(imported, 'foreign')],
    ['fqn', () => app.moveElement(imported, { parent: null })],
    ['fqn', () => app.removeElement(imported, { cascade: true })],
    ['file', () => app.addElement(null, { kind: 'service', name: 'unwanted', file: providerFile })],
  ];
  for (const [field, write] of denied) {
    expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(files);
  }

  const importBefore = app.listImports()[0]?.items[0];
  expect(importBefore?.target?.fqn).toBe('@provider.remote');
  expect(app.renameElement('shell.remote', 'localChild')).toMatchObject({ fqn: 'shell.localChild', changedFiles: [isolated] });
  expect(app.listImports()[0]?.items[0]).toEqual(importBefore);
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  const appRenamed = app.serialize();
  expect(appRenamed[appFile]).toBe(files[appFile]);
  await expectValidLikeC4(appRenamed, { configuredProjects });

  const provider = workspace.bind('provider');
  expect(provider.renameElement('standalone', 'renamed').fqn).toBe('renamed');
  expect(provider.getRelationships({ sourceFqn: 'renamed' })[0]?.targetFqn).toBe('destination');
  const renamed = provider.serialize();
  await assertWritesKeepLinks(renamed);
  provider.updateElement('remote.leaf', { title: 'Updated by owner' });
  const updated = provider.serialize();
  expect(updated[appFile]).toBe(files[appFile]);
  expect(provider.getElement('remote.leaf')?.title).toBe('Updated by owner');
  const rebound = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: updated, configs })).bind('app');
  expect(rebound.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  await assertWritesKeepLinks(updated);
});
