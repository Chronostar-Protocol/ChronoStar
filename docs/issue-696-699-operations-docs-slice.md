# Operations and deployment documentation slice

This slice records the assigned operations and documentation boundaries:

- Keep deployment environment names aligned with the backend configuration readers.
- Use `/healthz` consistently in deployment instructions and smoke checks.
- Report only a redacted event-store driver identifier in health diagnostics.
- Keep unrelated scratch and issue-planning files out of the published docs tree.

These rules make deployments reproducible while avoiding secrets and accidental publication of planning material.
