import { Router } from 'express';
import { pageIds, readPagination, setPageHeaders } from './read-pagination.js';
import { validateStellarAddress, addressRouteLimiter } from '../middleware.js';

export function createSchedulesRouter(client, contractId) {
  const router = Router();

  /**
   * Returns a page of vaults where the address is either the owner or the recipient.
   */
  router.get('/:address', addressRouteLimiter, validateStellarAddress, async (req, res, next) => {
    try {
      const pagination = readPagination(req.query, res, { cursor: true });
      if (!pagination) return;
      const address = req.params.address;
      const [ownerVaultIds, recipientVaultIds] = await Promise.all([
        client.readContract(contractId, 'get_vaults_by_owner', [client.scvAddress(address)]),
        client.readContract(contractId, 'get_vaults_by_recipient', [client.scvAddress(address)])
      ]);

      const { ids: vaultIds, nextCursor } = pageIds([ownerVaultIds, recipientVaultIds], pagination);
      setPageHeaders(req, res, nextCursor, pagination.limit);

      if (vaultIds.length === 0) return res.json([]);

      const vaults = await Promise.all(
        vaultIds.map(id => client.readContract(contractId, 'get_vault', [client.scvU64(id)])),
      );
      res.json(vaults.map((v, i) => ({ id: vaultIds[i], ...v })));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
