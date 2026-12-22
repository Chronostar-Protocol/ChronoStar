/**
 * Error responses share one shape: `{ error, code }`, where `error` is a
 * human-readable message and `code` is a stable machine-readable identifier.
 */
export const ErrorCode = {
  BAD_REQUEST: "BAD_REQUEST",
  INVALID_ADDRESS: "INVALID_ADDRESS",
  INVALID_DCA_ID: "INVALID_DCA_ID",
  INVALID_LIMIT: "INVALID_LIMIT",
  NOT_FOUND: "NOT_FOUND",
  DCA_NOT_FOUND: "DCA_NOT_FOUND",
  RATE_LIMITED: "RATE_LIMITED",
  INVALID_CONFIG: "INVALID_CONFIG",
  UPSTREAM_TIMEOUT: "UPSTREAM_TIMEOUT",
  UPSTREAM_UNAVAILABLE: "UPSTREAM_UNAVAILABLE",
  UPSTREAM_INVALID_RESPONSE: "UPSTREAM_INVALID_RESPONSE",
  UPSTREAM_SIMULATION_FAILED: "UPSTREAM_SIMULATION_FAILED",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  UPSTREAM_ERROR: "UPSTREAM_ERROR",
};

const upstreamResponses = {
  [ErrorCode.UPSTREAM_TIMEOUT]: [503, "Stellar RPC timed out. Retry shortly.", true],
  [ErrorCode.UPSTREAM_UNAVAILABLE]: [503, "Stellar RPC is unavailable. Retry shortly.", true],
  [ErrorCode.UPSTREAM_INVALID_RESPONSE]: [502, "Stellar RPC returned an invalid response. Retry shortly.", true],
  [ErrorCode.UPSTREAM_SIMULATION_FAILED]: [502, "Stellar RPC could not simulate this request.", false],
};

export class UpstreamRpcError extends Error {
  constructor(code, options) {
    super(upstreamResponses[code][1], options);
    this.name = "UpstreamRpcError";
    this.code = code;
    [this.statusCode, , this.retryable] = upstreamResponses[code];
  }
}

const timeoutCodes = new Set(["ETIMEDOUT", "ECONNABORTED", "ESOCKETTIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"]);
const unavailableCodes = new Set(["ECONNREFUSED", "ECONNRESET", "ENETUNREACH", "ENOTFOUND", "EAI_AGAIN"]);

export function classifyRpcFailure(error) {
  if (error instanceof UpstreamRpcError) return error;
  const status = Number(error?.response?.status ?? error?.status);
  const code = error?.code ?? error?.cause?.code;
  const options = { cause: error };
  if (status === 408 || status === 504 || timeoutCodes.has(code) || error?.name === "TimeoutError") {
    return new UpstreamRpcError(ErrorCode.UPSTREAM_TIMEOUT, options);
  }
  if (status === 429 || status === 502 || status === 503 || unavailableCodes.has(code)) {
    return new UpstreamRpcError(ErrorCode.UPSTREAM_UNAVAILABLE, options);
  }
  if (error instanceof SyntaxError || error?.code === "ERR_BAD_RESPONSE") {
    return new UpstreamRpcError(ErrorCode.UPSTREAM_INVALID_RESPONSE, options);
  }
  if (status >= 500) return new UpstreamRpcError(ErrorCode.UPSTREAM_UNAVAILABLE, options);
  return error;
}

export function sendError(res, status, code, message) {
  return res.status(status).json({ error: message, code });
}

/** Handler for requests that matched no route; always JSON. */
export function notFoundHandler(req, res) {
  return sendError(res, 404, ErrorCode.NOT_FOUND, "Route not found.");
}

/**
 * Final error handler. Client errors raised by middleware (for example a
 * malformed JSON body) keep their 4xx status; everything else is a 500 whose
 * body never contains the internal error text, which is only logged.
 */
export function createErrorHandler(log) {
  // Express identifies error handlers by their four-argument signature.
  // eslint-disable-next-line no-unused-vars
  return (err, _req, res, _next) => {
    if (err instanceof UpstreamRpcError) {
      log.warn({ code: err.code, status: err.statusCode }, "Stellar RPC request failed");
      if (err.retryable) res.set("Retry-After", "5");
      return sendError(res, err.statusCode, err.code, err.message);
    }
    const status = Number(err?.status ?? err?.statusCode);
    if (Number.isInteger(status) && status >= 400 && status < 500) {
      log.warn({ err: err.message, status }, "request rejected");
      const code = status === 404 ? ErrorCode.NOT_FOUND : ErrorCode.BAD_REQUEST;
      const message = status === 404 ? "Route not found." : "Bad request.";
      return sendError(res, status, code, message);
    }
    if (status === 502) {
      log.error({ err: err?.message }, 'upstream request failed');
      return sendError(res, 502, ErrorCode.UPSTREAM_ERROR, 'upstream simulation failed');
    }
    log.error({ err: err?.message });
    return sendError(res, 500, ErrorCode.INTERNAL_ERROR, "internal server error");
  };
}
