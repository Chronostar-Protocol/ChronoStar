import { scValToNative } from '@stellar/stellar-sdk';
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PLAN_SCHEMA_VERSION,
  OBSERVATION_DISCLAIMER,
  buildExecutionPlan,
  buildExecutionPlanFromFixture,
  loadExecutionPlanFromFixtureFile,
  formatExecutionPlanJson,
} from './planner.js';

const VAULT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const STREAM_ID = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const DCA_ID = 'CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE';

describe('Deterministic read-only execution planner (#537)', () => {
  const tempDirs = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
    }
  });

  it('discovers actions across vault, stream, and dca without signing secret or writes', async () => {
    let invokeCalls = 0;
    let claimCalls = 0;
    const mockClient = {
      async readContract(contractId, method, args) {
        if (method === 'current_ledger') return 500;
        if (contractId === VAULT_ID && method === 'vault_count') return 2;
        if (contractId === VAULT_ID && method === 'get_vault') {
          const id = Number(scValToNative(args[0]));
          return id === 1
            ? [{ status: ['Active'], release_ledger: 450 }]
            : [{ status: ['Released'], release_ledger: 400 }];
        }
        if (contractId === STREAM_ID && method === 'stream_count') return 2;
        if (contractId === STREAM_ID && method === 'get_stream') {
          const id = Number(scValToNative(args[0]));
          return id === 1
            ? [{ status: ['Active'], end_ledger: 490, grace_period_ledgers: 10 }]
            : [{ status: ['Paused'], end_ledger: 400, grace_period_ledgers: 0 }];
        }
        if (contractId === DCA_ID && method === 'dca_count') return 1;
        if (contractId === DCA_ID && method === 'get_dca') {
          return [{ status: ['Active'], next_execution_ledger: 525 }];
        }
        return null;
      },
      async invokeContract() {
        invokeCalls += 1;
      },
      async claimExecution() {
        claimCalls += 1;
      },
    };

    const plan = await buildExecutionPlan(mockClient, {
      keeperSecret: '',
      networkPassphrase: 'Test SDF Network ; September 2015',
      rpcUrl: 'http://127.0.0.1:8000',
      vaultContractId: VAULT_ID,
      streamContractId: STREAM_ID,
      dcaContractId: DCA_ID,
    });

    assert.equal(invokeCalls, 0, 'planner must never invoke write transactions');
    assert.equal(claimCalls, 0, 'planner must never acquire coordinator claims');
    assert.equal(plan.schemaVersion, PLAN_SCHEMA_VERSION);
    assert.equal(plan.observationOnly, true);
    assert.equal(plan.disclaimer, OBSERVATION_DISCLAIMER);
    assert.equal(plan.observedLedger, 500);
    assert.deepEqual(plan.summary, { total: 5, due: 2, skipped: 3 });

    assert.deepEqual(
      plan.actions.map((a) => `${a.resource}:${a.id}:${a.due}`),
      ['vault:1:true', 'vault:2:false', 'stream:1:true', 'stream:2:false', 'dca:1:false'],
    );
    assert.match(plan.actions[0].reason, /ledger 500/);
    assert.match(plan.actions[1].reason, /Released/);
    assert.match(plan.actions[3].reason, /Paused/);
    assert.match(plan.actions[4].reason, /25 ledgers remaining/);
  });

  it('replays sanitized offline fixture deterministically without contacting any RPC', () => {
    const fixture = {
      observedLedger: 1000,
      deployment: {
        networkPassphrase: 'Test SDF Network ; September 2015',
        contracts: { vault: VAULT_ID, stream: STREAM_ID, dca: DCA_ID },
      },
      dcas: [{ id: 2, status: ['Active'], next_execution_ledger: 999 }],
      vaults: [
        { id: 3, status: ['Active'], release_ledger: 1050 },
        { id: 1, status: ['Active'], release_ledger: 1000 },
      ],
      streams: [{ id: 1, status: ['Completed'], end_ledger: 900, grace_period_ledgers: 5 }],
    };

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chronostar-plan-'));
    tempDirs.push(dir);
    const fixtureFile = path.join(dir, 'discovery-fixture.json');
    fs.writeFileSync(fixtureFile, JSON.stringify(fixture, null, 2));

    const planA = buildExecutionPlanFromFixture(fixture);
    const planB = loadExecutionPlanFromFixtureFile(fixtureFile);

    assert.equal(formatExecutionPlanJson(planA), formatExecutionPlanJson(planB));
    assert.equal(planA.source, 'fixture');
    assert.equal(planA.deployment.rpcUrl, null);
    assert.deepEqual(
      planA.actions.map((a) => `${a.resource}:${a.id}`),
      ['vault:1', 'vault:3', 'stream:1', 'dca:2'],
    );
    assert.deepEqual(planA.summary, { total: 4, due: 2, skipped: 2 });
  });
});
