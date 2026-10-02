---
name: Night transport request retention
description: Product requirement for submission availability and daily deletion in Colombo time.
---

Requests remain open for submission throughout the day. Permanently delete requests submitted before 1:00 PM Asia/Colombo each day. Requests submitted at or after the 1 PM boundary survive until the following day's cleanup.

**Why:** The user explicitly selected removal of the request cutoff and permanent daily deletion at 1:00 PM.

**How to apply:** Keep the request endpoint available all day; repeated cleanup checks or server restarts must not delete requests submitted after that day's 1 PM boundary.