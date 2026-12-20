import { StrKey } from '@stellar/stellar-sdk';

const publicBaseUrlInput = process.env.PUBLIC_BASE_URL;

export function normalizePublicBaseUrl(value) {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || !/^https?:\/\/[^/\\?#\s]+/i.test(value) || /[\s\\?#]/.test(value)) {
    throw new TypeError('PUBLIC_BASE_URL must be an absolute HTTP(S) URL without credentials, query, or fragment');
  }
  const url = new URL(value);
  if (url.username || url.password || !url.hostname || value.split('/')[2].includes('@')) {
    throw new TypeError('PUBLIC_BASE_URL must be an absolute HTTP(S) URL without credentials, query, or fragment');
  }
  return url.href.replace(/\/+$/, '');
}

function validatedPublicBaseUrl(value) {
  try {
    return normalizePublicBaseUrl(value);
  } catch {
    // Keep malformed values out of OpenAPI even if the app starts in degraded mode.
    return '';
  }
}

export const config = {
  vaultContractId: process.env.VAULT_CONTRACT_ID || '',
  streamContractId: process.env.STREAM_CONTRACT_ID || '',
  dcaContractId: process.env.DCA_CONTRACT_ID || '',
  rpcUrl: process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org',
  networkPassphrase: process.env.STELLAR_NETWORK_PASSPHRASE || 'Test SDF Network ; September 2015',
  port: parseInt(process.env.PORT || '3001', 10),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  publicBaseUrl: validatedPublicBaseUrl(publicBaseUrlInput),
  maxSseConnections: parseInt(process.env.MAX_SSE_CONNECTIONS || '100', 10),
  maxSsePerIp: parseInt(process.env.MAX_SSE_PER_IP || '10', 10),
};

const CONTRACT_ID_VARS = [
  ['vaultContractId', 'VAULT_CONTRACT_ID'],
  ['streamContractId', 'STREAM_CONTRACT_ID'],
  ['dcaContractId', 'DCA_CONTRACT_ID'],
];


export function getConfigProblems(cfg = config) {
  const problems = [];

  const anyContract = CONTRACT_ID_VARS.some(([key]) => cfg[key]);
  if (!anyContract) {
    problems.push('At least one of VAULT_CONTRACT_ID, STREAM_CONTRACT_ID, DCA_CONTRACT_ID must be set');
  }
  for (const [key, envName] of CONTRACT_ID_VARS) {
    if (cfg[key] && !StrKey.isValidContract(cfg[key])) {
      problems.push(`${envName} is not a valid Stellar contract address`);
    }
  }

  try {
    const url = new URL(cfg.rpcUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      problems.push('STELLAR_RPC_URL must use http or https');
    }
  } catch {
    problems.push('STELLAR_RPC_URL is not a valid URL');
  }

  try {
    normalizePublicBaseUrl(cfg === config ? publicBaseUrlInput : cfg.publicBaseUrl);
  } catch {
    problems.push('PUBLIC_BASE_URL must be an absolute HTTP(S) URL without credentials, query, or fragment');
  }

  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) {
    problems.push('PORT must be a whole number between 1 and 65535');
  }

  if (!cfg.networkPassphrase) {
    problems.push('STELLAR_NETWORK_PASSPHRASE must not be empty');
  }

  if (!Number.isInteger(cfg.maxSseConnections) || cfg.maxSseConnections < 1) {
    problems.push('MAX_SSE_CONNECTIONS must be a whole number greater than 0');
  }

  if (!Number.isInteger(cfg.maxSsePerIp) || cfg.maxSsePerIp < 1) {
    problems.push('MAX_SSE_PER_IP must be a whole number greater than 0');
  }

  return problems;
}


export function validateConfig(cfg = config) {
  const problems = getConfigProblems(cfg);
  if (problems.length > 0) {
    throw new Error(
      `Invalid backend configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
  }
}

function parseTrustProxy(value) {
  if (value === undefined || value === '') {
    return process.env.NODE_ENV === 'production' ? 1 : false;
  }
  if (value === 'true') return true;
  if (value === 'false') return false;
  const hops = Number(value);
  return Number.isInteger(hops) && hops >= 0 ? hops : value;
}
