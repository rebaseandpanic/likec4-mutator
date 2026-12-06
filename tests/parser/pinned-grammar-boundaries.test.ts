import { expect, it } from 'vitest';
import { C4Parser } from '../../src/index.js';
import { buildLikeC4Model, computedViews } from '../helpers/likec4-model.js';

const parser = new C4Parser();

const incomingView = (predicate: string) => `specification {
  element service
  relationship http-request
}
model {
  frontend = service
  backend = service
  frontend -[http-request]-> backend
}
views {
  view traffic {
    include ${predicate}
  }
}
`;

it.each([
  { rejected: '-[http-request]-> backend', accepted: 'frontend -[http-request]-> backend' },
  { rejected: '.http-request backend', accepted: '-> backend where kind is http-request' },
])('rejects the incoming predicate $rejected and accepts $accepted', ({ rejected, accepted }) => {
  const invalid = incomingView(rejected);
  const start = invalid.indexOf(rejected, invalid.indexOf('include '));
  const end = start + rejected.length;
  const diagnostics = parser.parse(invalid).errors;
  expect(diagnostics.some(error => error.offset >= start && error.offset < end)).toBe(true);
  expect(parser.parse(incomingView(accepted)).errors).toEqual([]);
});

const applications = (deploymentRule: string) => `specification {
  element service
  deploymentNode vm
}
model { backend = service }
deployment { vm prod { app = instanceOf backend } }
global { style applications backend { color red } }
views {
  deployment view deployed {
    include prod.app
${deploymentRule}  }
  view logical {
    include backend
    global style applications
  }
}
`;

it('rejects the deployment global-style rule and accepts the deployment and logical controls', async () => {
  const rule = 'global style applications';
  const invalid = applications(`    ${rule}\n`);
  const start = invalid.indexOf(rule);
  const diagnostics = parser.parse(invalid).errors;
  expect(diagnostics.some(error => error.offset >= start && error.offset < start + rule.length)).toBe(true);

  const valid = applications('');
  expect(parser.parse(valid).errors).toEqual([]);
  const files = { 'model.c4': valid };
  const native = await buildLikeC4Model(files);
  expect(native.errors).toEqual([]);
  const computed = await computedViews(files);
  expect(computed.logical?.nodeDetails.backend?.color).toBe('red');
  expect(computed.deployed?.nodes).toContain('prod.app');
});
