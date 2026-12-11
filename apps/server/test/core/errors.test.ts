import { describe, expect, it } from 'vitest';
import { mapError } from '../../src/core/errors.ts';

describe('mapError', () => {
  it('does not leak the raw parser message of a malformed JSON body', () => {
    const err = Object.assign(new SyntaxError('Unexpected token b in JSON at position 1'), {
      statusCode: 400,
      code: 'FST_ERR_CTP_INVALID_JSON_BODY',
    });
    const [status, body] = mapError(err);
    expect(status).toBe(422);
    expect(body.error.code).toBe('invalid');
    expect(JSON.stringify(body)).not.toMatch(/Unexpected|position/);
  });

  it('keeps generic messages of other client errors and hides unknown errors', () => {
    const [s413, b413] = mapError(Object.assign(new Error('Request body is too large'), { statusCode: 413 }));
    expect(s413).toBe(413);
    expect(b413.error.message).toBe('Request body is too large');
    const [s500, b500] = mapError(new Error('secret detail'));
    expect(s500).toBe(500);
    expect(JSON.stringify(b500)).not.toContain('secret');
  });
});
