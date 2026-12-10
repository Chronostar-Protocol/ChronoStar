import { describe, it, mock } from "node:test";
import assert from "node:assert";
import { StreamWatcher } from "./stream-watcher.js";

function mockReadContract(responses) {
  let i = 0;
  return mock.fn(() => Promise.resolve(responses[i++]));
}

function mockLogger() {
  const child = { info: mock.fn(), error: mock.fn() };
  return { child: mock.fn(() => child), info: mock.fn(), error: mock.fn() };
}

describe("StreamWatcher", () => {
  it("ticks a completed stream", async () => {
    const invokeContract = mock.fn();
    const client = {
      readContract: mockReadContract([1, 200, [{ status: ["Active"], end_ledger: 100 }]]),
      invokeContract,
    };

    const watcher = new StreamWatcher(client, "C...");
    await watcher.poll();

    assert.strictEqual(invokeContract.mock.callCount(), 1);
    assert.strictEqual(invokeContract.mock.calls[0].arguments[1], "tick");
  });

  it("attaches a correlation ID to all log entries in a poll cycle", async () => {
    const client = {
      readContract: mockReadContract([1, 200, [{ status: ["Active"], end_ledger: 100 }]]),
      invokeContract: mock.fn(),
    };
    const parent = mockLogger();

    const watcher = new StreamWatcher(client, "C...", parent);
    await watcher.poll();

    assert.strictEqual(parent.child.mock.callCount(), 1);
    const [bindings] = parent.child.mock.calls[0].arguments;
    assert.ok(bindings.correlationId);
    const cycleLogger = parent.child.mock.calls[0].result;
    assert.ok(cycleLogger);
    assert.strictEqual(cycleLogger.info.mock.callCount(), 2);
    assert.strictEqual(cycleLogger.error.mock.callCount(), 0);
  });

  it("generates a unique correlation ID per poll cycle", async () => {
    const client = {
      readContract: mockReadContract([1, 200, [{ status: ["Active"], end_ledger: 100 }]]),
      invokeContract: mock.fn(),
    };
    const parent = mockLogger();

    const watcher = new StreamWatcher(client, "C...", parent);
    await watcher.poll();
    await watcher.poll();

    assert.strictEqual(parent.child.mock.callCount(), 2);
    const first = parent.child.mock.calls[0].arguments[0].correlationId;
    const second = parent.child.mock.calls[1].arguments[0].correlationId;
    assert.notStrictEqual(first, second);
  });

  it("skips non-completed streams", async () => {
    const invokeContract = mock.fn();
    const client = {
      readContract: mockReadContract([1, 200, [{ status: ["Active"], end_ledger: 300 }]]),
      invokeContract,
    };

    const watcher = new StreamWatcher(client, "C...");
    await watcher.poll();

    assert.strictEqual(invokeContract.mock.callCount(), 0);
  });

  it("reads current_ledger once when polling multiple streams", async () => {
    const invokeContract = mock.fn();
    const client = {
      readContract: mockReadContract([
        2,
        200,
        [{ status: ["Active"], end_ledger: 100 }],
        [{ status: ["Active"], end_ledger: 300 }],
      ]),
      invokeContract,
    };

    const watcher = new StreamWatcher(client, "C...");
    await watcher.poll();

    const ledgerCalls = client.readContract.mock.calls.filter(
      ({ arguments: args }) => args[1] === "current_ledger",
    );
    assert.strictEqual(ledgerCalls.length, 1);
    assert.strictEqual(invokeContract.mock.callCount(), 1);
  });

  it("skips paused streams", async () => {
    const invokeContract = mock.fn();
    const client = {
      readContract: mockReadContract([1, 200, [{ status: ["Paused"], end_ledger: 100 }]]),
      invokeContract,
    };

    const watcher = new StreamWatcher(client, "C...");
    await watcher.poll();

    const ledgerCalls = client.readContract.mock.calls.filter(
      ({ arguments: args }) => args[1] === "current_ledger",
    );
    assert.strictEqual(ledgerCalls.length, 1);
    assert.strictEqual(invokeContract.mock.callCount(), 0);
  });

  describe('non-overlapping poll scheduling (#539)', () => {
    it('prevents a deferred initial poll from overlapping later scheduled polls and retains jitter', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      t.mock.method(Math, 'random', () => 0.75); // withJitter(1000) => 1100ms

      let resolveFirst;
      let pollCalls = 0;
      const client = { readContract: mock.fn(), invokeContract: mock.fn() };
      const watcher = new StreamWatcher(client, 'C...', mockLogger());
      watcher.poll = mock.fn(() => {
        pollCalls += 1;
        if (pollCalls === 1) {
          return new Promise((resolve) => {
            resolveFirst = resolve;
          });
        }
        return Promise.resolve();
      });

      const initialPromise = watcher.start(1000);
      assert.strictEqual(pollCalls, 1);
      assert.strictEqual(watcher.timer, null);

      t.mock.timers.tick(5000);
      await Promise.resolve();
      assert.strictEqual(pollCalls, 1);

      resolveFirst();
      await initialPromise;
      assert.notStrictEqual(watcher.timer, null);

      t.mock.timers.tick(1099);
      await Promise.resolve();
      assert.strictEqual(pollCalls, 1);

      t.mock.timers.tick(1);
      await Promise.resolve();
      assert.strictEqual(pollCalls, 2);

      watcher.stop();
    });

    it('makes start() idempotent so calling it twice does not create duplicate loops', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      t.mock.method(Math, 'random', () => 0.5); // withJitter(1000) => 1000ms

      const client = { readContract: mock.fn(), invokeContract: mock.fn() };
      const watcher = new StreamWatcher(client, 'C...', mockLogger());
      watcher.poll = mock.fn(() => Promise.resolve());

      const first = watcher.start(1000);
      const second = watcher.start(1000);
      assert.strictEqual(first, second);
      await first;
      assert.strictEqual(watcher.poll.mock.callCount(), 1);

      t.mock.timers.tick(1000);
      await watcher.activePoll;
      assert.strictEqual(watcher.poll.mock.callCount(), 2);

      watcher.stop();
    });

    it('does not schedule a follow-up poll if stopped while initial poll is in flight', async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      let resolveFirst;
      const client = { readContract: mock.fn(), invokeContract: mock.fn() };
      const watcher = new StreamWatcher(client, 'C...', mockLogger());
      watcher.poll = mock.fn(() => new Promise((resolve) => {
        resolveFirst = resolve;
      }));

      const initial = watcher.start(1000);
      watcher.stop();
      resolveFirst();
      await initial;

      assert.strictEqual(watcher.timer, null);
      t.mock.timers.tick(5000);
      assert.strictEqual(watcher.poll.mock.callCount(), 1);
    });
  });
});
