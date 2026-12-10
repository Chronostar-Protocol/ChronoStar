import {
  rpc,
  Contract,
  xdr,
  Address,
  Keypair,
  Account,
  MuxedAccount,
  TransactionBuilder,
  scValToNative,
} from "@stellar/stellar-sdk";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { ErrorCode } from "./errors.js";

export const DEFAULT_MAX_RPC_RESPONSE_BYTES = 2 * 1024 * 1024;

export class RpcResponseTooLargeError extends Error {
  constructor(limitBytes, observedBytes) {
    super(
      `Soroban RPC response exceeded byte budget of ${limitBytes} bytes (observed >= ${observedBytes} bytes)`,
    );
    this.name = "RpcResponseTooLargeError";
    this.code = ErrorCode.UPSTREAM_RESPONSE_TOO_LARGE;
    this.statusCode = 502;
    this.limitBytes = limitBytes;
    this.observedBytes = observedBytes;
  }
}

/**
 * Reads an HTTP fetch Response body with a strict streaming byte cap before
 * full buffering or JSON decoding (#528). Cancels the upstream body stream and
 * aborts the request controller immediately if the budget is exceeded.
 */
export async function readBoundedResponseBuffer(response, maxBytes, abortController = null) {
  if (!Number.isInteger(maxBytes) || maxBytes < 1) {
    throw new RangeError("maxBytes must be a positive integer");
  }

  const contentLengthHeader = response.headers?.get?.("content-length");
  if (contentLengthHeader !== null && contentLengthHeader !== undefined && contentLengthHeader !== "") {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel?.().catch(() => {});
      abortController?.abort?.();
      throw new RpcResponseTooLargeError(maxBytes, declared);
    }
  }

  if (!response.body || typeof response.body.getReader !== "function") {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new RpcResponseTooLargeError(maxBytes, buf.byteLength);
    }
    return buf;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : Buffer.from(value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        abortController?.abort?.();
        throw new RpcResponseTooLargeError(maxBytes, total);
      }
      chunks.push(chunk);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // reader already released or closed
    }
  }

  return Buffer.concat(chunks, total);
}

/**
 * Wraps a fetch implementation to enforce a strict transport-level response
 * byte budget before decoding JSON or buffering arbitrary upstream payloads.
 */
export function createBoundedFetch(maxBytes = config.maxRpcResponseBytes, baseFetch = globalThis.fetch) {
  if (!Number.isInteger(maxBytes) || maxBytes < 1) {
    throw new RangeError("maxBytes must be a positive integer");
  }
  return async function boundedFetch(url, init = {}) {
    const controller = new globalThis.AbortController();
    const upstreamSignal = init.signal;
    const onUpstreamAbort = () => controller.abort();
    if (upstreamSignal) {
      if (upstreamSignal.aborted) {
        controller.abort();
      } else {
        upstreamSignal.addEventListener("abort", onUpstreamAbort, { once: true });
      }
    }

    try {
      const response = await baseFetch(url, { ...init, signal: controller.signal });
      const buf = await readBoundedResponseBuffer(response, maxBytes, controller);
      return new globalThis.Response(buf, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } finally {
      if (upstreamSignal) {
        upstreamSignal.removeEventListener("abort", onUpstreamAbort);
      }
    }
  };
}


export class ContractSimulationError extends Error {
  constructor(diagnostic) {
    super(`Soroban simulation failed: ${diagnostic}`);
    this.name = "ContractSimulationError";
    this.statusCode = 502;
  }
}

export class SorobanClient {
  constructor(options = {}) {
    const rpcUrl = options.rpcUrl || config.rpcUrl;
    const isInsecureHttp = rpcUrl.startsWith("http://");
    this.maxResponseBytes = options.maxResponseBytes ?? config.maxRpcResponseBytes ?? DEFAULT_MAX_RPC_RESPONSE_BYTES;
    this.boundedFetch = createBoundedFetch(this.maxResponseBytes, options.fetchImpl || globalThis.fetch);
    this.server = new rpc.Server(rpcUrl, { allowHttp: isInsecureHttp });
    this.networkPassphrase = options.networkPassphrase || config.networkPassphrase;
    this.inflight = new Map();
  }

  async simulate(contractId, method, args) {
    const contract = new Contract(contractId);
    const op = contract.call(method, ...args);
    const source = Keypair.random();
    const acc = new Account(source.publicKey(), "0");
    const tx = new TransactionBuilder(acc, {
      fee: null,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(op)
      .setTimeout(0)
      .build();
    const simulation = await this.server.simulateTransaction(tx);
    return simulation;
  }

  async readContract(contractId, method, args) {
    const key = `${this.networkPassphrase}:${contractId}:${method}:${JSON.stringify(args, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`;
    if (this.inflight.has(key)) {
      return this.inflight.get(key);
    }

    const promise = (async () => {
      try {
        const sim = await this.simulate(contractId, method, args);
        if (rpc.Api.isSimulationError(sim) || sim?.error) {
          const diagnostic =
            typeof sim?.error === "string"
              ? sim.error
              : sim?.error?.message || sim?.error?.toString?.() || "unknown RPC error";
          throw new ContractSimulationError(diagnostic);
        }
        if (!sim?.result?.retval) return null;
        return normalizeNative(scValToNative(sim.result.retval));
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, promise);
    return promise;
  }

  scvU64(val) {
    return xdr.ScVal.scvU64(BigInt(val));
  }
  scvU32(val) {
    return xdr.ScVal.scvU32(Number(val));
  }
  /** Encodes a list of ids as a Soroban `Vec<u64>`. */
  scvVecU64(values) {
    return xdr.ScVal.scvVec(values.map((v) => xdr.ScVal.scvU64(BigInt(v))));
  }
  scvAddress(addr) {
    // Contracts only know account and contract addresses, so a muxed account
    // (M...) is looked up by the account it belongs to.
    const resolved = addr.startsWith("M")
      ? MuxedAccount.fromAddress(addr, "0").baseAccount().accountId()
      : addr;
    return Address.fromString(resolved).toScVal();
  }
}

function normalizeNative(value) {
  if (typeof value === "bigint") {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : value.toString();
  }
  if (Array.isArray(value)) {
    if (value.length === 1 && typeof value[0] === "string") {
      const ordinal = STATUS_ORDINALS[value[0]];
      if (ordinal !== undefined) return ordinal;
    }
    return value.map(normalizeNative);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, val]) => [key, normalizeNative(val)]),
    );
  }
  return value;
}

const STATUS_ORDINALS = {
  Active: 0,
  Released: 1,
  Completed: 1,
  Exhausted: 1,
  Cancelled: 2,
  Paused: 3,
  Reclaimed: 4,
};
