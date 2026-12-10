import crypto from 'node:crypto';
import pino from 'pino';
import pinoPretty from 'pino-pretty';
import { config } from './config.js';

export const REDACTED_VALUE = '[REDACTED]';

const SAFE_DIAGNOSTIC_KEYS = new Set([
  'txHash',
  'hash',
  'correlationId',
  'method',
  'contractId',
  'coordinatorId',
  'vaultId',
  'streamId',
  'dcaId',
  'attempt',
  'status',
  'observedLedger',
  'protocolVersion',
  'networkPassphrase',
]);

const SENSITIVE_KEY_PATTERN =
  /(secret|password|passwd|token|authorization|apikey|api_key|privatekey|private_key|seed|mnemonic|signedxdr|envelopexdr|txxdr|signedpayload|signed_payload|signature|xdr)/i;

const STELLAR_SECRET_PATTERN = /\bS[A-Z2-7]{55}\b/g;
const AUTH_SCHEME_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi;
const INLINE_SECRET_PATTERN =
  /\b(keeper_?secret|secret|password|token|authorization|api_?key|signed_?xdr|envelope_?xdr|signed_?payload)\s*[:=]\s*([^\s,;'"`]+)/gi;
const SIGNED_XDR_PATTERN = /\bAAAA[A-Za-z0-9+/]{76,}={0,2}\b/g;

export const REDACT_PATHS = [
  'keeperSecret',
  'secret',
  'password',
  'token',
  'authorization',
  'apiKey',
  'signedXdr',
  'envelopeXdr',
  'txXdr',
  'signedPayload',
  '*.keeperSecret',
  '*.secret',
  '*.password',
  '*.token',
  '*.authorization',
  '*.Authorization',
  '*.apiKey',
  '*.signedXdr',
  '*.envelopeXdr',
  '*.txXdr',
  '*.signedPayload',
  'headers.authorization',
  'headers.Authorization',
  'err.keeperSecret',
  'err.secret',
  'err.signedXdr',
  'err.envelopeXdr',
  'err.txXdr',
  'err.signedPayload',
  'err.headers.authorization',
  'err.headers.Authorization',
];

export function redactSensitiveString(input) {
  if (typeof input !== 'string' || input.length === 0) {
    return input;
  }
  return input
    .replace(STELLAR_SECRET_PATTERN, REDACTED_VALUE)
    .replace(AUTH_SCHEME_PATTERN, `$1 ${REDACTED_VALUE}`)
    .replace(INLINE_SECRET_PATTERN, `$1=${REDACTED_VALUE}`)
    .replace(SIGNED_XDR_PATTERN, REDACTED_VALUE);
}

export function serializeSafeError(err, seen = new WeakSet()) {
  if (err == null) {
    return err;
  }
  if (typeof err === 'string') {
    return redactSensitiveString(err);
  }
  if (typeof err !== 'object') {
    return err;
  }
  if (seen.has(err)) {
    return '[Circular]';
  }
  seen.add(err);

  const out = {
    name: err.name || 'Error',
    message: redactSensitiveString(String(err.message ?? '')),
  };

  if (err.code !== undefined) {
    out.code = typeof err.code === 'string' ? redactSensitiveString(err.code) : err.code;
  }
  if (err.status !== undefined) {
    out.status = err.status;
  }
  if (err.stack) {
    out.stack = redactSensitiveString(String(err.stack));
  }

  for (const key of Object.keys(err)) {
    if (key === 'name' || key === 'message' || key === 'stack' || key === 'code' || key === 'status') {
      continue;
    }
    if (!SAFE_DIAGNOSTIC_KEYS.has(key) && SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = REDACTED_VALUE;
    } else {
      out[key] = redactValue(err[key], seen);
    }
  }

  if (err.cause !== undefined && out.cause === undefined) {
    out.cause = err.cause instanceof Error
      ? serializeSafeError(err.cause, seen)
      : redactValue(err.cause, seen);
  }

  return out;
}

export function redactValue(value, seen = new WeakSet()) {
  if (value == null) {
    return value;
  }
  if (typeof value === 'string') {
    return redactSensitiveString(value);
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (value instanceof Error) {
    return serializeSafeError(value, seen);
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (!SAFE_DIAGNOSTIC_KEYS.has(key) && SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = REDACTED_VALUE;
    } else {
      out[key] = redactValue(val, seen);
    }
  }
  return out;
}

export function createLogger({
  level = config.logLevel,
  pretty = process.env.NODE_ENV !== 'production',
  destination,
} = {}) {
  const options = {
    level,
    redact: {
      paths: REDACT_PATHS,
      censor: REDACTED_VALUE,
    },
    serializers: {
      err: serializeSafeError,
      error: serializeSafeError,
    },
    hooks: {
      logMethod(inputArgs, method) {
        const sanitized = inputArgs.map((arg) => redactValue(arg));
        return method.apply(this, sanitized);
      },
    },
  };

  if (destination) {
    if (pretty) {
      const prettyStream = pinoPretty({
        colorize: false,
        sync: true,
        destination,
      });
      return pino(options, prettyStream);
    }
    return pino(options, destination);
  }

  if (pretty) {
    options.transport = { target: 'pino-pretty', options: { colorize: true } };
  }

  return pino(options);
}

export const logger = createLogger();

export function generateCorrelationId() {
  return crypto.randomUUID();
}
