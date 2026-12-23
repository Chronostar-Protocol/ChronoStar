# Security Policy  

## Supported Versions

Security fixes are applied to the latest version on the master branch. ChronoStar is under active development, so older commits and unreleased development snapshots are not supported security targets.

## Reporting a Vulnerability

Please report suspected vulnerabilities privately through GitHub's security advisory reporting flow:

[Report a vulnerability privately](https://github.com/Chronostar-Protocol/ChronoStar/security/advisories/new)

Do not open a public issue or include exploit details in a pull request. Include the affected component, the relevant commit or deployment, reproduction steps, impact assessment, and any proof-of-concept that can be shared safely. Remove credentials, private keys, patient data, and other sensitive information before submitting.

The maintainers will acknowledge a report within 3 business days, provide an initial severity assessment within 7 business days, and keep the reporter informed while the issue is investigated. Timelines may change for complex reports, but we will communicate any delay.

## Disclosure

Maintainers will coordinate a fix, deployment, and release communication with the reporter. Please allow reasonable time for remediation before public disclosure. We will credit reporters who opt in, and we will not disclose a reporter's identity without permission.

## Scope

The security scope includes:

- The three Soroban contracts: ScheduleVault, RecurringStream, and DCA Policy.
- The keeper service, including its execution and retry logic.
- The backend API, its authentication, validation, storage, and event handling.
- The frontend, including wallet connection, transaction construction, and user-facing security controls.

Reports about third-party infrastructure, Stellar protocol behavior, or dependencies should explain how they create a security impact for ChronoStar. General feature requests, support questions, and non-security bugs should use the normal issue tracker.

## Preventing accidental credentials

Pull requests run a redacting secret scan. Never commit production seed phrases,
private keys, API tokens, or `.env` files. If a scan flags a known nonfunctional
fixture, replace it with an obviously invalid placeholder where possible; any
exception must be narrowly documented in the pull request. Scan output should identify a file and rule but must not be copied into public reports with a
suspected value.

## Static Analysis (CodeQL) Triage Policy (#541)

Automated CodeQL JavaScript/TypeScript analysis (`security-extended` query suite) runs on pull requests targeting `master` and on a weekly schedule (`0 6 * * 1` UTC) with minimal read/security-events permissions and no deployment secrets:

- **Triage**: Maintainers review high- and medium-severity CodeQL alerts within 3 business days and track remediation via private advisories or scoped fix PRs.
- **Suppressions**: Any `lgtm` / CodeQL alert suppression must include a concise inline rationale explaining why the data flow is bounded or sanitized, and must not silence genuine untrusted input paths.
