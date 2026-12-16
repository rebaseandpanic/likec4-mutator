import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { expectDeploymentNodesAgreeWithLikeC4, expectElementStylesAgreeWithLikeC4, expectValidLikeC4 } from '../helpers/likec4-model.js';

const file = 'spec.c4';
describe.each(['element', 'deploymentNode'] as const)('reset %s kind', type => {
  const use = type === 'element' ? 'model { inherited = service }\n' : 'deployment { service inherited }\n';
  const declaration = (body: string) => 'specification {\n  ' + type + ' service {\n' + body + '  }\n}\n';
  const open = (source: string) => LikeC4Mutator.fromFiles({ [file]: source, 'use.c4': use });
  const detail = (m: LikeC4Mutator) => {
    const spec = m.getSpecification()!;
    return (type === 'element' ? spec.elementKindDetails : spec.deploymentNodeKindDetails)[0]!;
  };

  it.each([
    ['single', '    // owned\n    style { color /* own */ red } // tail\n', ''],
    ['adjacent', '    // keep above\n    style { color red } style { shape queue } // keep tail\n',
      '    // keep above\n    // keep tail\n'],
    ['separate', '    /* owned */\n    style { color red }\n    style { shape queue }\n', ''],
  ])('removes all %s blocks and their own comments (row 59)', async (_, styles, kept) => {
    const prefix = "    title 'Service' // keep\n";
    const suffix = "    // keep below\n    technology 'Node'\n";
    const source = declaration(prefix + styles + suffix).replaceAll('\n', '\r\n');
    const m = open(source);
    expect(detail(m).style?.color).toBe('red');
    expect(m.updateKind(type, 'service', { style: null })).toEqual({ changedFiles: [file] });
    const files = m.serialize();
    expect(files).toEqual({ [file]: declaration(prefix + kept + suffix).replaceAll('\n', '\r\n'), 'use.c4': use });
    expect(detail(m).style).toBeUndefined();
    await expectValidLikeC4(files);
    if (type === 'element') {
      const node = m.getElement('inherited')!;
      expect(node.style?.color).toBeUndefined();
      expect(node.style?.shape).toBeUndefined();
      await expectElementStylesAgreeWithLikeC4(files, [{
        fqn: node.fqn, ownStyle: node.ownStyle, kindStyle: node.fromSpecification?.style, style: node.style,
      }]);
    } else {
      const node = m.getDeploymentNode('inherited')!;
      expect(node.style?.color).toBeUndefined();
      expect(node.style?.shape).toBeUndefined();
      await expectDeploymentNodesAgreeWithLikeC4(files, m.listDeploymentNodes());
    }
  });

  it('combines adjacent title edits with a reset and preserves no-op results (row 60)', async () => {
    const m = open(declaration("    title 'Old' style { color red } style { shape queue } // keep\n"));
    const expected = (title: string) => declaration("    title '" + title + "' // keep\n");
    expect(m.updateKind(type, 'service', { title: 'New', style: null })).toEqual({ changedFiles: [file] });
    expect(m.serialize()[file]).toBe(expected('New'));
    expect(m.updateKind(type, 'service', { style: null })).toEqual({ changedFiles: [] });
    expect(m.serialize()[file]).toBe(expected('New'));
    expect(m.updateKind(type, 'service', { style: null, title: 'Last' })).toEqual({ changedFiles: [file] });
    expect(m.serialize()[file]).toBe(expected('Last'));
    await expectValidLikeC4(m.serialize());
    const bare = open('specification { ' + type + ' service }\n');
    expect(bare.updateKind(type, 'service', { style: null })).toEqual({ changedFiles: [] });
    expect(bare.serialize()[file]).toBe('specification { ' + type + ' service }\n');
  });

  it.each([
    { mode: 'clear', links: [], written: '' },
    { mode: 'replace', links: [{ url: 'https://example.org', label: 'New docs' }], written: "    link https://example.org 'New docs'\n" },
  ])('combines title, whole style reset and $mode links before a comment (row 60)', async ({ links, written }) => {
    const m = open(declaration(
      "    title 'Old' style { color red } link https://example.com 'Docs' // keep\n"
      + "    // owned\n    style { shape queue } // owned tail\n",
    ));
    expect(m.updateKind(type, 'service', { title: 'New', style: null, links })).toEqual({ changedFiles: [file] });
    expect(m.serialize()[file]).toBe(declaration("    title 'New'\n    // keep\n" + written));
    expect(detail(m).style).toBeUndefined();
    await expectValidLikeC4(m.serialize());
  });

  it('skips a write only for the empty style reset on a read-only kind (row 60)', async () => {
    const files = { 'app/use.c4': use, 'shared/spec.c4': 'specification { ' + type + ' service }\n' };
    const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files,
      configs: { 'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}' } })).bind('app');
    expect(m.updateKind(type, 'service', { style: null })).toEqual({ changedFiles: [] });
    expect(() => m.updateKind(type, 'service', { title: null })).toThrow(expect.objectContaining({ field: 'name' }));
    expect(m.serialize()).toEqual(files);
  });

  it('distinguishes clearing every field from resetting a block (row 60)', () => {
    const source = declaration('    style {\n      color red\n    }\n');
    const fields = open(source);
    fields.updateKind(type, 'service', { style: { color: null } });
    expect(fields.serialize()[file]).toBe(declaration('    style {\n    }\n'));
    const whole = open(source);
    whole.updateKind(type, 'service', { style: null });
    expect(whole.serialize()[file]).toBe(declaration(''));
  });

  it('retains duplicate selection and addKind validation (row 60)', () => {
    const source = declaration('    style { color red }\n').repeat(2);
    const m = open(source);
    const previous = m.getSpecification();
    expect(() => m.updateKind(type, 'service', { style: null })).toThrow(expect.objectContaining({
      name: 'InvalidWriteError', field: 'name', related: [
        { file, line: 2, column: type.length + 4, construct: 'kind-declaration' },
        { file, line: 7, column: type.length + 4, construct: 'kind-declaration' },
      ],
    }));
    expect(() => m.addKind(type, 'fresh', { style: null as never })).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'style' }));
    expect(m.serialize()).toEqual({ [file]: source, 'use.c4': use });
    expect(m.getSpecification()).toEqual(previous);
  });
});
