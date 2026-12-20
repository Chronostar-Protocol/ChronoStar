import { config, getConfigProblems } from './config.js';
import { logger } from './logger.js';
import { SorobanClient } from './soroban-client.js';
import { createApp } from './app.js';

const configProblems = getConfigProblems();
let clients;
if (configProblems.length === 0) {
  const client = new SorobanClient();
  clients = {
    vault: { client, contractId: config.vaultContractId },
    stream: { client, contractId: config.streamContractId },
    dca: { client, contractId: config.dcaContractId },
  };
} else {
  logger.error({ problems: configProblems }, 'backend started in diagnostics-only mode');
}

const port = Number.isInteger(config.port) && config.port >= 1 && config.port <= 65535
  ? config.port
  : 3001;
const server = createApp(clients, logger, undefined, { configProblems }).listen(port, () => {
  logger.info({ port }, 'backend listening');
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    logger.info({ signal }, 'draining in-flight connections');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
