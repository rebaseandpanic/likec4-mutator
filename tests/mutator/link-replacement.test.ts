import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { buildLikeC4Model } from '../helpers/likec4-model.js';

const sourceWith = (links: string[]) => 'specification { element service }\nmodel {\n  app = service {\n'
  + links.map(link => '    ' + link + '\n').join('') + '  }\n}\n';
const same = 'https://same.example';

it.each([
  {
    name: 'tab normalized to a space',
    old: ["link: https://same.example 'A B'", "link https://same.example 'B';"],
    links: [{ url: same, label: 'A\tB' }, { url: same, label: 'C' }],
    written: ["link: https://same.example 'A B'", "link https://same.example 'C';"],
    effective: [{ url: same, title: 'A B' }, { url: same, title: 'C' }],
  },
  {
    name: 'empty and omitted labels',
    old: ["link: https://same.example '';", "link https://same.example 'B'"],
    links: [{ url: same }, { url: same, label: 'C' }],
    written: ['link: https://same.example ;', "link https://same.example 'C'"],
    effective: [{ url: same }, { url: same, title: 'C' }],
  },
])('matches rendered labels before applying the unique URL fallback ($name)', async ({ old, links, written, effective }) => {
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': sourceWith(old) });
  expect(mutator.updateElement('app', { links }).changedFiles).toEqual(['model.c4']);
  const edited = mutator.serialize();
  expect(edited['model.c4']).toBe(sourceWith(written));
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.app?.links?.map(({ url, title }) => ({ url, title }))).toEqual(effective);
});

it.each([
  {
    name: 'exact reordered labels',
    old: ["link: https://same.example 'A';", "link https://same.example 'B'"],
    next: [{ url: same, label: 'B' }, { url: same, label: 'A' }],
    written: ["link https://same.example 'B'", "link: https://same.example 'A';"],
    effective: [{ url: same, title: 'B' }, { url: same, title: 'A' }],
  },
  {
    name: 'added exact duplicate',
    old: ["link: https://same.example 'A'", "link https://same.example 'A';"],
    next: [{ url: same, label: 'A' }, { url: same, label: 'A' }, { url: same, label: 'A' }],
    written: ["link: https://same.example 'A'", "link https://same.example 'A';", "link https://same.example 'A'"],
    effective: [{ url: same, title: 'A' }, { url: same, title: 'A' }, { url: same, title: 'A' }],
  },
  {
    name: 'removed exact duplicate',
    old: ["link: https://same.example 'A'", "link https://same.example 'A';"],
    next: [{ url: same, label: 'A' }],
    written: ["link: https://same.example 'A'"],
    effective: [{ url: same, title: 'A' }],
  },
  {
    name: 'ambiguous labels and changed URL encoding',
    old: ["link: https://same.example 'A';", "link: https://same.example 'B';", "link: https://case.example/%2f 'Encoded';"],
    next: [{ url: same, label: 'C' }, { url: same, label: 'D' }, { url: 'https://case.example/%2F', label: 'Encoded' }],
    written: ["link https://same.example 'C'", "link https://same.example 'D'", "link https://case.example/%2F 'Encoded'"],
    effective: [{ url: same, title: 'C' }, { url: same, title: 'D' }, { url: 'https://case.example/%2F', title: 'Encoded' }],
  },
  {
    name: 'semicolon inside a URI and standalone terminator',
    old: ["link: https://same.example; 'Included'", "link https://same.example 'Separated';"],
    next: [{ url: same }, { url: 'https://same.example;' }],
    written: ['link https://same.example ;', 'link: https://same.example;'],
    effective: [{ url: same }, { url: 'https://same.example;' }],
  },
])('moves only parsed separators on $name', async ({ old, next, written, effective }) => {
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': sourceWith(old) });
  mutator.updateElement('app', { links: next });
  const edited = mutator.serialize();
  expect(edited['model.c4']).toBe(sourceWith(written));
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.app?.links?.map(({ url, title }) => ({ url, title }))).toEqual(effective);
});

it.each([
  {
    position: 'at the end of a compact body',
    old: "link: https://same.example 'A'}",
    written: 'link: https://same.example }',
    links: [{ url: same }],
    original: [{ url: same, title: 'A' }],
    effective: [{ url: same }],
  },
  {
    position: 'before an adjacent link on the same line',
    old: "link: https://same.example 'A'link https://next.example 'B';}",
    written: "link: https://same.example link https://next.example 'B';}",
    links: [{ url: same }, { url: 'https://next.example', label: 'B' }],
    original: [{ url: same, title: 'A' }, { url: 'https://next.example', title: 'B' }],
    effective: [{ url: same }, { url: 'https://next.example', title: 'B' }],
  },
])('delimits an unlabeled URL $position without adding a terminator', async ({ old, written, links, original, effective }) => {
  const head = 'specification { element service }\nmodel { app = service { ';
  const tail = ' }\n';
  const before = { 'model.c4': head + old + tail };
  const nativeBefore = await buildLikeC4Model(before);
  expect(nativeBefore.errors).toEqual([]);
  expect(nativeBefore.elements.app?.links?.map(({ url, title }) => ({ url, title }))).toEqual(original);

  const mutator = LikeC4Mutator.fromFiles(before);
  expect(mutator.updateElement('app', { links }).changedFiles).toEqual(['model.c4']);
  const after = mutator.serialize();
  expect(after['model.c4']).toBe(head + written + tail);
  const nativeAfter = await buildLikeC4Model(after);
  expect(nativeAfter.errors).toEqual([]);
  expect(nativeAfter.elements.app?.links?.map(({ url, title }) => ({ url, title }))).toEqual(effective);
});

it('splits reordered CRLF links before the original LF comment and keeps the scoped binding', async () => {
  const file = 'app/model.c4';
  const start = 'specification { element service }\r\nmodel {\r\n  app = service {\r\n'
    + '    source = service\r\n    peer = service\r\n';
  const end = '      description \'Leave this property\'\r\n    }\r\n  }\r\n  other = service { peer = service }\r\n}';
  const source = start + "    source -> peer { technology 'Old' link: https://first.example 'A' // keep LF\n"
    + "      link https://second.example 'B';\r\n" + end;
  const options = { rootName: 'workspace', configs: { 'app/likec4.config.json': '{"name":"app"}' } };
  const mutator = (await LikeC4Workspace.fromFiles({ ...options, files: { [file]: source } })).bind('app');
  const endpoints = { source: 'app.source', target: 'app.peer' };
  const observe = () => mutator.getRelationships({ sourceFqn: 'app.source' }).map(({ targetFqn }) => targetFqn);
  expect(observe()).toEqual(['app.peer']);
  expect(mutator.updateRelationship(endpoints, {
    technology: 'New',
    links: [{ url: 'https://second.example', label: 'B' }, { url: 'https://first.example', label: 'A' }],
  }).changedFiles).toEqual([file]);
  expect(mutator.serialize()[file]).toBe(start + "    source -> peer { technology 'New'\r\n"
    + "      link https://second.example 'B';\r\n      link: https://first.example 'A'\r\n    // keep LF\n" + end);
  expect(observe()).toEqual(['app.peer']);
});

it('keeps a trailing comment when clearing links from a file without a final LF', () => {
  const source = 'specification { element service }\r\nmodel {\r\n  app = service {\r\n'
    + '    link: https://a.example // keep LF\n  }\r\n}';
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
  mutator.updateElement('app', { links: [] });
  expect(mutator.serialize()['model.c4']).toBe(
    'specification { element service }\r\nmodel {\r\n  app = service {\r\n    // keep LF\n  }\r\n}',
  );
});
