import { describe, expect, it } from 'vitest';
import { freighterMock } from '../../e2e/support/freighter';

const ALLOWED_RESPONSE_FIELDS = new Set([
  'source',
  'messageId',
  'isConnected',
  'publicKey',
  'error',
  'isAllowed',
]);

function requestMock(type: string, messageId: number): Record<string, unknown> {
  const responses: Record<string, unknown>[] = [];
  const listener = (event: MessageEvent) => {
    if (event.data?.source === 'FREIGHTER_EXTERNAL_MSG_RESPONSE') {
      responses.push(event.data);
    }
  };
  window.addEventListener('message', listener);
  try {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { source: 'FREIGHTER_EXTERNAL_MSG_REQUEST', type, messageId },
      }),
    );
  } finally {
    window.removeEventListener('message', listener);
  }
  expect(responses).toHaveLength(1);
  return responses[0];
}

describe('freighterMock', () => {
  it('responds with messageId and only known Freighter fields', () => {
    // eslint-disable-next-line no-eval
    eval(freighterMock());

    for (const [type, messageId] of [
      ['REQUEST_CONNECTION_STATUS', 1],
      ['REQUEST_PUBLIC_KEY', 2],
      ['REQUEST_ALLOWED_STATUS', 3],
    ] as const) {
      const response = requestMock(type, messageId);
      expect(response.messageId).toBe(messageId);
      expect(response).not.toHaveProperty('messagedId');
      for (const field of Object.keys(response)) {
        expect(ALLOWED_RESPONSE_FIELDS.has(field), `unknown field: ${field}`).toBe(true);
      }
    }
  });
});
