// Spike (lc4m-15.32.1, stage 2): how LikeC4 1.60.0 treats view style rules, groups,
// rank, global predicates and global styles, so that the spec's rejections and the
// oracle comparisons rest on observed behaviour.
// Run: npx tsx docs/plan/lc4m-15.32.1/spikes/01-view-styles-globals.ts
import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { URI } from 'langium';
import { checkLikeC4 } from '../../../../src/validation/likec4-check.js';

const WORKSPACE = 'file:///spike/workspace';

async function computed(files: Record<string, string>): Promise<Record<string, unknown>> {
  const services = createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }).likec4;
  const folder = { name: 'spike', uri: WORKSPACE };
  services.shared.workspace.WorkspaceManager.initialize({ capabilities: {}, processId: null, rootUri: folder.uri, workspaceFolders: [folder] });
  await services.shared.workspace.WorkspaceManager.initializeWorkspace([folder]);
  const docs = Object.entries(files).map(([name, text]) => {
    const d = services.shared.workspace.LangiumDocumentFactory.fromString(text, URI.parse(`${WORKSPACE}/src/${name}`));
    services.shared.workspace.LangiumDocuments.addDocument(d);
    return d;
  });
  await services.shared.workspace.DocumentBuilder.build(docs, { validation: true });
  const model = await services.likec4.ModelBuilder.computeModel();
  const out: Record<string, unknown> = {};
  for (const view of model?.views() ?? []) {
    const v = view.$view as unknown as {
      nodes: Array<{ id: string; parent: string | null; color: string; shape: string; style: unknown; kind: string; notation?: string }>;
      ranks?: unknown;
      variant?: unknown;
      routing?: unknown;
      order?: unknown;
      title?: unknown;
    };
    out[view.id] = {
      title: v.title,
      nodes: v.nodes.map((n) => ({ id: n.id, parent: n.parent, kind: n.kind, color: n.color, shape: n.shape, style: n.style, notation: n.notation })),
      ranks: v.ranks,
      variant: v.variant,
      routing: v.routing,
      order: v.order,
    };
  }
  return out;
}

const SPEC = `
specification {
  element system
  element service
}
model {
  cloud = system {
    api = service
    db = service
    web = service
  }
  other = system {
    x = service
  }
}
`;

const cases: Record<string, Record<string, string>> = {
  'rank same, different parents': {
    'm.c4': SPEC + `views { view v { include * , cloud.* \n rank same { cloud.api, other.x } } }`,
  },
  'rank without value, different parents': {
    'm.c4': SPEC + `views { view v { include *, cloud.* \n rank { cloud.api, other.x } } }`,
  },
  'rank same, one target': {
    'm.c4': SPEC + `views { view v { include *, cloud.* \n rank same { cloud.api } } }`,
  },
  'style and group': {
    'm.c4':
      SPEC +
      `views 'Team' {
  style * { color muted }
  view v {
    title 'Overview'
    order 3
    routing ortho
    group 'Core' {
      color green
      opacity 30%
      include cloud.api
      group 'Inner' { include cloud.db }
    }
    include cloud.web
    style cloud.api { shape cylinder  notation 'API' }
  }
}`,
  },
  'deployment style with element.kind': {
    'm.c4':
      SPEC +
      `specification { deploymentNode env }
deployment { environment = env { n = env { i = instanceOf cloud.api } } }
views { deployment view d { include environment.** \n style element.kind = service { color red } } }`,
  },
  'deployment style with a node target': {
    'm.c4':
      SPEC +
      `specification { deploymentNode env }
deployment { environment = env { n = env { i = instanceOf cloud.api } } }
views { deployment view d { include environment.** \n style environment.n { color red } } }`,
  },
  'global predicate to an empty group; global style; dynamic group in element view': {
    'm.c4':
      SPEC +
      `global {
  predicateGroup empty { }
  predicateGroup core { include cloud.api, cloud.db }
  dynamicPredicateGroup flows { include cloud.web }
  style faded cloud.db { opacity 20% }
}
views {
  view a { global predicate empty \n include cloud.web }
  view b { global predicate core \n global style faded }
  view c { global predicate flows \n include * }
}`,
  },
  'duplicate global names across kinds': {
    'm.c4': SPEC + `global { predicateGroup g { include * } \n dynamicPredicateGroup g { include * } \n style s * { color red } \n styleGroup s { style * { color blue } } \n style g * { color green } }\nviews { view v { include * } }`,
  },
  'variant and autoLayout routing': {
    'm.c4': SPEC + `views { dynamic view f { variant sequence \n cloud.web -> cloud.api \n autoLayout LeftRight ortho } }`,
  },
};

for (const [name, files] of Object.entries(cases)) {
  const records = await checkLikeC4(files, { projects: [] });
  let views: Record<string, unknown> | string;
  try {
    views = await computed(files);
  } catch (e) {
    views = `compute failed: ${e instanceof Error ? e.message : String(e)}`;
  }
  console.log(`\n## ${name}`);
  console.log('validate:', JSON.stringify(records.map((r) => `${r.origin}:${r.line ?? ''}: ${r.message}`)));
  console.log('computed:', JSON.stringify(views, null, 0));
}
