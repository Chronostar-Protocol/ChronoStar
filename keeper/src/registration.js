import { logger as defaultLogger } from "./logger.js";


export async function registerKeeper(client, cfg, log = defaultLogger) {
  const coordinatorId = cfg.coordinatorContractId;
  if (!coordinatorId) {
    log.info(
      "coordination disabled (COORDINATOR_CONTRACT_ID not set); skipping keeper registration",
    );
    return "disabled";
  }

  try {
    if (await client.isRegistered(coordinatorId)) {
      log.info({ coordinatorId }, "keeper already registered with coordinator");
      return "already-registered";
    }
    await client.register(coordinatorId);
    log.info({ coordinatorId }, "keeper registered with coordinator");
    return "registered";
  } catch (err) {
    log.warn(
      { coordinatorId, err: err.message },
      "keeper registration with coordinator FAILED; claims will be refused until it is registered",
    );
    return "failed";
  }
}


export async function unregisterKeeper(client, cfg, log = defaultLogger) {
  const coordinatorId = cfg.coordinatorContractId;
  if (!coordinatorId) return "disabled";
  try {
    await client.unregister(coordinatorId);
    log.info({ coordinatorId }, "keeper unregistered from coordinator");
    return "unregistered";
  } catch (err) {
    log.warn({ coordinatorId, err: err.message }, "keeper unregistration failed");
    return "failed";
  }
}
