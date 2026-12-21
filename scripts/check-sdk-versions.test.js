import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collectSdkVersions, findDrift, majorOf, matrixRanges, main } from './check-sdk-versions.js';

function fixture(workspaces, matrixRows) {
  const root = mkdtempSync(path.join(tmpdir(), 'sdk-drift-'));
  for (const [name, declared, locked] of workspaces) {
    mkdirSync(path.join(root, name));
    writeFileSync(path.join(root, name, 'package.json'), JSON.stringify({ dependencies: { '@stellar/stellar-sdk': declared } }));
    if (locked) {
      writeFileSync(
        path.join(root, name, 'package-lock.json'),
        JSON.stringify({ packages: { 'node_modules/@stellar/stellar-sdk': { version: locked } } })
      );
    }
  }
  if (matrixRows) {
    const doc = path.join(root, 'docs/src/content/docs/getting-started');
    mkdirSync(doc, { recursive: true });
    writeFileSync(
      path.join(doc, 'version-compatibility.md'),
      ['| Component | Package | Version range |', '|---|---|---|', ...matrixRows].join('\n')
    );
  }
  return root;
}

describe('check-sdk-versions (#712)', () => {
  it('parses majors from ranges', () => {
    assert.equal(majorOf('^17.1.0'), 17);
    assert.equal(majorOf('~13.3'), 13);
    assert.equal(majorOf(undefined), null);
  });

  it('reports no drift when every workspace, lockfile and matrix row agree', () => {
    const root = fixture(
      [['backend', '^17.1.0', '17.2.1'], ['frontend', '^17.1.0', '17.2.1'], ['keeper', '^17.1.0', '17.1.0']],
      ['| Backend / Frontend / Keeper | `@stellar/stellar-sdk` | `^17.1.0` |']
    );
    try {
      assert.equal(main([], root), 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('flags a workspace on a different major and fails without --report', () => {
    const root = fixture([['backend', '^13.0.0', '13.3.0'], ['keeper', '^17.1.0', '17.1.0']], null);
    try {
      const problems = findDrift(collectSdkVersions(root));
      assert.equal(problems.length, 1);
      assert.match(problems[0], /backend=\^13\.0\.0, keeper=\^17\.1\.0/);
      assert.equal(main([], root), 1);
      assert.equal(main(['--report'], root), 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('flags a lockfile that does not match its manifest', () => {
    const problems = findDrift([{ workspace: 'frontend', declared: '^17.1.0', locked: '13.3.0' }]);
    assert.deepEqual(problems, ['frontend: package.json declares ^17.1.0 but package-lock.json has 13.3.0']);
  });

  it('flags a compatibility matrix row that disagrees with the manifest', () => {
    const matrix = matrixRanges('| Backend / Keeper | `@stellar/stellar-sdk` | `^17.1.0` |');
    const problems = findDrift([{ workspace: 'backend', declared: '^13.0.0', locked: null }], matrix);
    assert.ok(problems.some((p) => /lists \^17\.1\.0 but package\.json declares \^13\.0\.0/.test(p)));
  });
});
