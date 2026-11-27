import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { findViolations, stripComments } from '../../../scripts/check-layers.mjs';

const SRC = '/p/src';
const check = (layer: string, rel: string, text: string): { target: string }[] => findViolations(layer, rel, text, SRC);

describe('check-layers import scanning', () => {
  it('flags a plain forbidden import', () => {
    expect(check('gameplay', 'gameplay/a.ts', "import x from '../graphics/y';")).toHaveLength(1);
  });
  it('flags a forbidden import that has a trailing // comment', () => {
    expect(check('gameplay', 'gameplay/a.ts', "import x from '../ui/y'; // note")).toHaveLength(1);
  });
  it('ignores a forbidden import inside a line or block comment', () => {
    expect(check('gameplay', 'gameplay/a.ts', "// import x from '../ui/y';\nconst a = 1;")).toHaveLength(0);
    expect(check('gameplay', 'gameplay/a.ts', "/* import x from '../ui/y';\n import z from '../audio/q'; */\nconst a = 1;")).toHaveLength(0);
  });
  it('does not let a trailing comment or block comment hide a real import on a later line', () => {
    const t = "const u = 'http://x'; // see /* here\nimport x from '../audio/y';";
    expect(check('gameplay', 'gameplay/a.ts', t)).toHaveLength(1);
    expect(check('gameplay', 'gameplay/a.ts', "/* a */ import x from '../audio/y';")).toHaveLength(1);
  });
  it('keeps // inside strings intact', () => {
    expect(stripComments("const u = 'http://x'; // c")).toBe("const u = 'http://x'; ");
  });
  it('engine may not import gameplay, graphics, ui, audio or app', () => {
    for (const t of ['gameplay', 'graphics', 'ui', 'audio', 'app']) {
      expect(check('engine', 'engine/core/a.ts', `import x from '../../${t}/y'; // c`), t).toHaveLength(1);
    }
  });
  it('engine may import engine and external packages', () => {
    expect(check('engine', 'engine/core/a.ts', "import a from '../contracts';\nimport z from 'zod';")).toHaveLength(0);
  });
  it('graphics may not import gameplay but may import engine', () => {
    expect(check('graphics', 'graphics/a.ts', "import a from '../gameplay/x';")).toHaveLength(1);
    expect(check('graphics', 'graphics/a.ts', "import a from '../engine/x';")).toHaveLength(0);
  });
});
