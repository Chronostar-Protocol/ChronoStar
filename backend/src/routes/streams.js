import { sendHeadMetadata } from './head-handler.js';
import { Router } from 'express';
import { validateStellarAddress, addressRouteLimiter } from '../middleware.js';
import { ErrorCode, sendError } from '../errors.js';

export function createStreamsRouter(client, contractId) {
  const router = Router();

  router.head('/', sendHeadMetadata);
  router.head('/:address', sendHeadMetadata);

  router.get('/:address', addressRouteLimiter, validateStellarAddress, async (req, res, next) => {
    try {
      const address = req.params.address;
      const [asOwner, asRecipient] = await Promise.all([
        client.readContract(contractId, 'get_streams_by_owner', [client.scvAddress(address)]),
        client.readContract(contractId, 'get_streams_by_recipient', [client.scvAddress(address)]),
      ]);

      const ids = Array.from(new Set([...(asOwner || []), ...(asRecipient || [])]));
      if (ids.length === 0) {
        return res.json([]);
      }

      // get_claimables takes Vec<u64>; the ids must be encoded as u64, not inferred.
      const scvIds = client.scvVecU64(ids);

      const [streams, claimables] = await Promise.all([
        Promise.all(ids.map(id => client.readContract(contractId, 'get_stream', [client.scvU64(id)]))),
        client.readContract(contractId, 'get_claimables', [scvIds]),
      ]);

      res.json(streams.map((s, i) => ({ 
        id: ids[i], 
        ...s,
        claimable_amount: claimables?.[i] !== undefined && claimables[i] !== null ? claimables[i].toString() : '0'
      })));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createDCARouter(client, contractId) {
  const router = Router();

  router.head('/', sendHeadMetadata);
  router.head('/:address', sendHeadMetadata);

  router.get('/:address', addressRouteLimiter, validateStellarAddress, async (req, res, next) => {
    try {
      const address = req.params.address;
      const dcaIds = await client.readContract(contractId, 'get_dcas_by_owner', [client.scvAddress(address)]);
      if (!dcaIds) return res.json([]);

      const dcas = await Promise.all(
        dcaIds.map(id => client.readContract(contractId, 'get_dca', [client.scvU64(id)])),
      );
      res.json(dcas.map((d, i) => ({ id: dcaIds[i], ...d })));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:address/:id/history', addressRouteLimiter, validateStellarAddress, async (req, res, next) => {
    try {
      const address = req.params.address;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id < 1) {
        return sendError(res, 400, ErrorCode.INVALID_DCA_ID, 'Invalid DCA id. Must be a positive integer.');
      }

      const dcaIds = await client.readContract(contractId, 'get_dcas_by_owner', [client.scvAddress(address)]);
      if (!dcaIds || !dcaIds.some(ownerId => Number(ownerId) === id)) {
        return sendError(res, 404, ErrorCode.DCA_NOT_FOUND, 'DCA policy not found.');
      }

      const start = parsePositiveInt(req.query.start, 1);
      const limit = Math.min(parsePositiveInt(req.query.limit, 50), 50);

      const records = await client.readContract(contractId, 'get_execution_history', [
        client.scvU64(id),
        client.scvU32(start),
        client.scvU32(limit),
      ]);

      res.json({
        dcaId: id,
        start,
        limit,
        executions: records || [],
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

function parsePositiveInt(value, fallback) {
  const parsed = parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return parsed;
}
