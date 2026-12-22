import { config } from '../config.js';

const HEADER = 'X-ChronoStar-Metadata';

export async function readDeploymentMetadata(clients) {
  const entries = Object.entries(clients).filter(([, entry]) => entry.contractId);
  const rpcClient = entries.map(([, entry]) => entry.client)
    .find((client) => typeof client?.getObservedLedger === 'function');
  let observedLedger = null;
  if (rpcClient) {
    // Metadata is informative: do not fail a successful aggregate read for it.
    let timeout;
    try {
      const value = await Promise.race([
        rpcClient.getObservedLedger(),
        new Promise((resolve) => { timeout = setTimeout(() => resolve(null), 500); }),
      ]);
      if (Number.isSafeInteger(value) && value >= 0) observedLedger = value;
    } catch {
      // An unavailable observation is represented explicitly as null.
    } finally {
      clearTimeout(timeout);
    }
  }
  const deployedNetwork = entries.map(([, entry]) => entry.client?.networkPassphrase).find(Boolean);
  return {
    networkPassphrase: deployedNetwork ?? config.networkPassphrase,
    contractIds: Object.fromEntries(entries.map(([kind, entry]) => [kind, entry.contractId])),
    observedLedger,
    generatedAt: new Date().toISOString(),
  };
}

export function setDeploymentMetadata(res, metadata) {
  // Encode as ASCII JSON so even a custom non-ASCII passphrase is header-safe.
  res.setHeader(HEADER, JSON.stringify(metadata).replace(/[^\x20-\x7e]/g, (char) =>
    '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')));
  res.append('Access-Control-Expose-Headers', HEADER);
}
