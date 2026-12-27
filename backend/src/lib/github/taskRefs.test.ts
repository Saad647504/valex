import { describe, expect, it } from 'vitest';
import { parseTaskReferences } from './taskRefs';

describe('parseTaskReferences', () => {
  it('finds a plain reference with no finishing keyword', () => {
    expect(parseTaskReferences('progress on FT-14', 'FT')).toEqual([{ taskNumber: 14, finishes: false }]);
  });

  it('recognizes fixes/closes/resolves, in any tense, as finishing', () => {
    for (const verb of ['fixes', 'fixed', 'fix', 'closes', 'closed', 'close', 'resolves', 'resolved', 'resolve']) {
      expect(parseTaskReferences(`${verb} FT-14`, 'FT')).toEqual([{ taskNumber: 14, finishes: true }]);
    }
  });

  it('is case-insensitive on both the keyword and the key', () => {
    expect(parseTaskReferences('Fixes ft-14', 'FT')).toEqual([{ taskNumber: 14, finishes: true }]);
  });

  it('finds several references in one message, each independently', () => {
    expect(parseTaskReferences('fixes FT-1, also touches FT-2', 'FT')).toEqual([
      { taskNumber: 1, finishes: true },
      { taskNumber: 2, finishes: false },
    ]);
  });

  it("never matches another project's key, even one letter off", () => {
    expect(parseTaskReferences('fixes FTX-14 and FT2-14', 'FT')).toEqual([]);
  });

  it('never matches a key that happens to be a regex metacharacter soup, safely', () => {
    // Project keys are alphanumeric only (enforced at creation), but the
    // parser must not misbehave even if one somehow weren't.
    expect(() => parseTaskReferences('fixes FT-14', 'F.T')).not.toThrow();
  });

  it('finds nothing in a message with no reference at all', () => {
    expect(parseTaskReferences('just a regular commit message', 'FT')).toEqual([]);
  });
});
