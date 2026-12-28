import { describe, expect, it } from 'vitest';
import { statusFromColumnName } from './taskStatus';

describe('statusFromColumnName', () => {
  it('recognizes every project\'s own default "To Do" column, space and all', () => {
    // Every new project's first column is created with this exact name
    // (see projects.routes.ts) - a plain `includes('todo')` check never
    // matches it, so moving a card back from Done into it would silently
    // leave the status at DONE.
    expect(statusFromColumnName('To Do', 'DONE')).toBe('TODO');
  });

  it('still recognizes the keyword without a space', () => {
    expect(statusFromColumnName('Todo', 'DONE')).toBe('TODO');
  });

  it('recognizes progress/done columns regardless of case', () => {
    expect(statusFromColumnName('In Progress', 'TODO')).toBe('IN_PROGRESS');
    expect(statusFromColumnName('DONE', 'TODO')).toBe('DONE');
  });

  it('leaves status unchanged for a column name matching no keyword', () => {
    expect(statusFromColumnName('Someday', 'IN_PROGRESS')).toBe('IN_PROGRESS');
  });
});
