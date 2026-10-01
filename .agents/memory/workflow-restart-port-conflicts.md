---
name: Workflow restart port conflicts
description: Recover when a managed artifact workflow fails with EADDRINUSE while its prior process still responds.
---

When a managed artifact restart reports `EADDRINUSE` but localhost requests still succeed, the old service process may remain alive even though the workflow is marked failed.

**Why:** Repeating the restart launches another server on the same injected port without clearing the stale listener.

**How to apply:** Check workflow status and confirm the responding local port. Inspect the exact process command and process group before stopping anything; terminate only a verified stale service group, then restart the managed artifact workflow and confirm it is running.