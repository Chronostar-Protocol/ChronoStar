# Backend event-store safety slice

This slice records the invariants for the assigned backend work:

- Validate and normalize `EVENT_STORE_PATH` and event-size bounds before the store opens.
- Hold the store lock while creating backups so snapshots cannot contain partial writes.
- Rebuild derived keys and deduplicate restored records before accepting an import.
- Count every non-2xx load-test response as an error, grouped by status class.

These boundaries keep configuration, persistence, and load-test failures actionable without exposing secrets or accepting corrupt state.
