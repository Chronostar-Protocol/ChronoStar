import { config } from './config.js';
import { SorobanClient } from './soroban-client.js';
import {
  buildExecutionPlan,
  loadExecutionPlanFromFixtureFile,
  formatExecutionPlanJson,
} from './planner.js';

function parseArgs(argv) {
  const args = { fixture: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--fixture' && argv[i + 1]) {
      args.fixture = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

async function main() {
  const { fixture } = parseArgs(process.argv.slice(2));
  let plan;
  if (fixture) {
    plan = loadExecutionPlanFromFixtureFile(fixture);
  } else {
    const readOnlyClient = new SorobanClient();
    plan = await buildExecutionPlan(readOnlyClient, config);
  }
  process.stdout.write(formatExecutionPlanJson(plan));
}

main().catch((err) => {
  process.stderr.write(`plan failed: ${err.message}\n`);
  process.exit(1);
});
