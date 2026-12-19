import { InputError } from '@backstage/errors';
import {
  parseBindingKind,
  parseHistoryLimit,
  parseExpectedBindingGeneration,
  parseRollbackMessage,
} from './revisionRequestParsers';

describe('parseHistoryLimit', () => {
  it('accepts null, to clear the binding limit', () => {
    expect(parseHistoryLimit(null)).toBeNull();
  });

  it.each([0, 10, 1000])('accepts %p', limit => {
    expect(parseHistoryLimit(limit)).toBe(limit);
  });

  it.each([undefined, -1, 1001, 1.5, '3'])('rejects %p', limit => {
    expect(() => parseHistoryLimit(limit)).toThrow(InputError);
  });
});

describe('parseBindingKind', () => {
  it.each([undefined, null, 'component'])('treats %p as a component', kind => {
    expect(parseBindingKind(kind)).toBe('component');
  });

  it('accepts resource', () => {
    expect(parseBindingKind('resource')).toBe('resource');
  });

  it('accepts project', () => {
    expect(parseBindingKind('project')).toBe('project');
  });

  it('rejects any other kind', () => {
    expect(() => parseBindingKind('endpoint')).toThrow(InputError);
  });
});

describe('parseRollbackMessage', () => {
  it.each([undefined, null, '', '   '])('treats %p as no message', message => {
    expect(parseRollbackMessage(message)).toBeUndefined();
  });

  it('trims the message', () => {
    expect(parseRollbackMessage('  bad release  ')).toBe('bad release');
  });

  it('rejects a message that is not a string', () => {
    expect(() => parseRollbackMessage(42)).toThrow(InputError);
  });

  it('counts characters, not UTF-16 units, against the length limit', () => {
    expect(parseRollbackMessage('😀'.repeat(1024))).toBe('😀'.repeat(1024));
    expect(() => parseRollbackMessage('a'.repeat(1025))).toThrow(InputError);
  });
});

describe('parseExpectedBindingGeneration', () => {
  it.each([undefined, null])('treats %p as none', generation => {
    expect(parseExpectedBindingGeneration(generation)).toBeUndefined();
  });

  it('accepts a positive integer', () => {
    expect(parseExpectedBindingGeneration(12)).toBe(12);
  });

  it.each([0, -1, 1.5, '12', Number.MAX_SAFE_INTEGER + 1])(
    'rejects %p',
    generation => {
      expect(() => parseExpectedBindingGeneration(generation)).toThrow(
        InputError,
      );
    },
  );
});
