import { describe, expect, it } from 'vitest';
import { carryMaskedEdits, maskIds } from '../components/CompareTool';

const REAL = '<flow doc:id="11111111-2222-3333-4444-555555555555" name="a">\n<logger message="hi" id="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"/>';

/** Simulate typing into the masked pane: replace [from, to) of the masked text. */
const edit = (masked: string, from: number, to: number, text: string) =>
  ({ rangeOffset: from, rangeLength: to - from, text, after: masked.slice(0, from) + text + masked.slice(to) });

describe('carryMaskedEdits', () => {
  const masked = maskIds(REAL);

  it('masks doc:id values and bare UUIDs', () => {
    expect(masked).toBe('<flow doc:id="…" name="a">\n<logger message="…" id="…"/>'.replace('message="…"', 'message="hi"'));
  });

  it('keeps the real IDs when the edit is elsewhere', () => {
    const at = masked.indexOf('hi');
    const e = edit(masked, at, at + 2, 'hello');
    const real = carryMaskedEdits(REAL, [e]);
    expect(real).toBe(REAL.replace('"hi"', '"hello"'));
    expect(maskIds(real)).toBe(e.after);
  });

  it('adds a line at the end', () => {
    const e = edit(masked, masked.length, masked.length, '\n<new/>');
    expect(carryMaskedEdits(REAL, [e])).toBe(REAL + '\n<new/>');
  });

  it('typing over a hidden ID replaces the whole ID', () => {
    const at = masked.indexOf('…', masked.indexOf('id="…"/>'));
    const e = edit(masked, at, at + 1, 'my-id');
    expect(carryMaskedEdits(REAL, [e])).toBe(REAL.replace('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'my-id'));
  });

  it('applies several edits from one change event', () => {
    const a = masked.indexOf('name="a"') + 6;
    const h = masked.indexOf('hi');
    const real = carryMaskedEdits(REAL, [
      { rangeOffset: a, rangeLength: 1, text: 'b' },
      { rangeOffset: h, rangeLength: 2, text: 'yo' },
    ]);
    expect(real).toBe(REAL.replace('name="a"', 'name="b"').replace('"hi"', '"yo"'));
  });
});
