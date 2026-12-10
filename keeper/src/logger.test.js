import { describe, it } from 'node:test';
import assert from 'node:assert';
import { Writable } from 'node:stream';
import { createLogger, REDACTED_VALUE, serializeSafeError } from './logger.js';
import { registerKeeper } from './registration.js';

const SYNTHETIC_SECRET = 'SABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVW';
const SYNTHETIC_BEARER = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.synthetic-auth-token';
const SYNTHETIC_SIGNED_XDR = 'AAAAAgAAAAC' + 'Q'.repeat(96) + '==';
const SAFE_TX_HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const SAFE_CORRELATION_ID = '550e8400-e29b-41d4-a716-446655440000';
const SAFE_CONTRACT_ID = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function createCaptureStream() {
  let buffer = '';
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      buffer += chunk.toString('utf8');
      callback();
    },
  });
  return {
    stream,
    output: () => buffer,
  };
}

function buildNestedSensitiveError() {
  const rootCause = new Error(
    `RPC rejected envelope ${SYNTHETIC_SIGNED_XDR} for key ${SYNTHETIC_SECRET}`,
  );
  rootCause.signedXdr = SYNTHETIC_SIGNED_XDR;
  rootCause.headers = { Authorization: `Bearer ${SYNTHETIC_BEARER}` };

  const outer = new Error(`signing failed with Authorization: Bearer ${SYNTHETIC_BEARER}`, {
    cause: rootCause,
  });
  outer.keeperSecret = SYNTHETIC_SECRET;
  outer.signedPayload = SYNTHETIC_SIGNED_XDR;
  outer.txHash = SAFE_TX_HASH;
  outer.correlationId = SAFE_CORRELATION_ID;
  return outer;
}

describe('Keeper log redaction policy (#535)', () => {
  for (const mode of ['production', 'pretty']) {
    it(`redacts secrets, auth headers, and signed payloads in nested errors (${mode} mode) while keeping safe metadata`, () => {
      const capture = createCaptureStream();
      const log = createLogger({
        level: 'debug',
        pretty: mode === 'pretty',
        destination: capture.stream,
      });

      const nestedErr = buildNestedSensitiveError();
      log.error(
        {
          correlationId: SAFE_CORRELATION_ID,
          txHash: SAFE_TX_HASH,
          method: 'release',
          contractId: SAFE_CONTRACT_ID,
          keeperSecret: SYNTHETIC_SECRET,
          headers: { Authorization: `Bearer ${SYNTHETIC_BEARER}` },
          signedPayload: SYNTHETIC_SIGNED_XDR,
          err: nestedErr,
        },
        `invocation failed for secret=${SYNTHETIC_SECRET}`,
      );

      const emitted = capture.output();
      assert.ok(emitted.length > 0, 'expected emitted log output');

      // Sensitive fixtures must never appear anywhere in emitted output.
      assert.ok(!emitted.includes(SYNTHETIC_SECRET), `${mode} log leaked Stellar secret`);
      assert.ok(!emitted.includes(SYNTHETIC_BEARER), `${mode} log leaked bearer token`);
      assert.ok(!emitted.includes(SYNTHETIC_SIGNED_XDR), `${mode} log leaked signed XDR payload`);
      assert.ok(emitted.includes(REDACTED_VALUE), `${mode} log should contain redaction marker`);

      // Safe operator diagnostics must remain available.
      assert.ok(emitted.includes(SAFE_TX_HASH), `${mode} log dropped txHash`);
      assert.ok(emitted.includes(SAFE_CORRELATION_ID), `${mode} log dropped correlationId`);
      assert.ok(emitted.includes('release'), `${mode} log dropped method`);
      assert.ok(emitted.includes(SAFE_CONTRACT_ID), `${mode} log dropped contractId`);
    });
  }

  it('redacts sensitive config and error payloads during keeper registration diagnostics', async () => {
    const capture = createCaptureStream();
    const log = createLogger({
      level: 'debug',
      pretty: false,
      destination: capture.stream,
    });

    const failingClient = {
      isRegistered: async () => {
        const err = new Error(`upstream auth failed: Bearer ${SYNTHETIC_BEARER} secret=${SYNTHETIC_SECRET}`);
        err.envelopeXdr = SYNTHETIC_SIGNED_XDR;
        throw err;
      },
    };

    const result = await registerKeeper(
      failingClient,
      { coordinatorContractId: SAFE_CONTRACT_ID, keeperSecret: SYNTHETIC_SECRET },
      log,
    );

    assert.strictEqual(result, 'failed');
    const emitted = capture.output();
    assert.ok(!emitted.includes(SYNTHETIC_SECRET));
    assert.ok(!emitted.includes(SYNTHETIC_BEARER));
    assert.ok(!emitted.includes(SYNTHETIC_SIGNED_XDR));
    assert.ok(emitted.includes(SAFE_CONTRACT_ID));
  });

  it('handles circular references safely in serializeSafeError', () => {
    const err = new Error(`leaked ${SYNTHETIC_SECRET}`);
    err.self = err;
    const serialized = serializeSafeError(err);
    assert.ok(!serialized.message.includes(SYNTHETIC_SECRET));
    assert.strictEqual(serialized.self, '[Circular]');
  });
});
