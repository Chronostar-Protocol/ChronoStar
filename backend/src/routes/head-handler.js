/**
 * Explicit metadata-only HEAD handler for expensive read endpoints (#532).
 *
 * Prevents Express from routing HEAD requests through GET handlers that trigger
 * full contract registry scans or event-store appends. Intentionally omits
 * dynamic Content-Length (which would require enumerating records).
 */
export function sendHeadMetadata(_req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Head-Metadata-Only', 'true');
  return res.status(200).end();
}
