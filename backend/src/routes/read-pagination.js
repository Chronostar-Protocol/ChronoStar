import { ErrorCode, sendError } from '../errors.js';

const MAX_U64 = 18446744073709551615n;
const MAX_U32 = 4294967295n;
export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 100;

function unsigned(raw, max) {
  if (typeof raw !== 'string' || raw.length > 20 || !/^[1-9][0-9]*$/.test(raw)) return null;
  const value = BigInt(raw);
  return value <= max ? value : null;
}

export function readPositiveId(raw) {
  return unsigned(raw, MAX_U64);
}

export function safeIdValue(id) {
  return id <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(id) : id.toString();
}

export function readPagination(query, res, { defaultLimit = DEFAULT_LIST_LIMIT,
  maxLimit = MAX_LIST_LIMIT, cursor = false, start = false } = {}) {
  const requested = query.limit === undefined ? BigInt(defaultLimit) : unsigned(query.limit, MAX_U32);
  if (requested === null) {
    sendError(res, 400, ErrorCode.INVALID_LIMIT, 'Invalid limit parameter. Must be a positive integer.');
    return null;
  }
  const limit = Number(requested > BigInt(maxLimit) ? BigInt(maxLimit) : requested);
  const after = cursor && query.cursor !== undefined ? readPositiveId(query.cursor) : undefined;
  if (after === null) {
    sendError(res, 400, 'INVALID_CURSOR', 'Invalid cursor parameter. Must be a positive u64 id.');
    return null;
  }
  const from = start && query.start !== undefined ? unsigned(query.start, MAX_U32) : 1n;
  if (from === null) {
    sendError(res, 400, 'INVALID_START', 'Invalid start parameter. Must be a positive u32 integer.');
    return null;
  }
  return { limit, after, start: Number(from) };
}

/** Keep only the next limit+1 candidate ids, even for large contract registries. */
export function pageIds(registries, { limit, after }) {
  const next = new Map();
  let largest = 0n;
  for (const registry of registries) {
    for (const raw of registry ?? []) {
      if (typeof raw === 'number' && !Number.isSafeInteger(raw)) continue;
      const id = readPositiveId(String(raw));
      if (id === null || (after !== undefined && id <= after) || next.has(id)) continue;
      if (next.size < limit + 1) {
        next.set(id, true);
        if (id > largest) largest = id;
      } else if (id < largest) {
        next.delete(largest);
        next.set(id, true);
        largest = 0n;
        for (const candidate of next.keys()) if (candidate > largest) largest = candidate;
      }
    }
  }
  const ids = [...next.keys()].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const nextCursor = ids.length > limit ? ids[limit - 1].toString() : null;
  return { ids: ids.slice(0, limit).map(safeIdValue), nextCursor };
}

export function setPageHeaders(req, res, nextCursor, limit) {
  res.append('Access-Control-Expose-Headers', 'X-Next-Cursor, Link');
  if (nextCursor === null) return;
  const query = new URLSearchParams({ cursor: nextCursor, limit: String(limit) });
  // Use the registered route and sanitized path parameter, not any forwarded host.
  res.setHeader('X-Next-Cursor', nextCursor);
  const path = req.baseUrl + '/' + encodeURIComponent(req.params.address);
  res.setHeader('Link', '<' + path + '?' + query + '>; rel="next"');
}
