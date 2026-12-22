---
description: Asking where one new function goes does not start a restructure.
max_turns: 5
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

I'm adding a function that formats phone numbers. The project has `src/orders/`, `src/customers/`, and `src/shared/format.ts`, which already formats money and dates for both. Where should it go? The repository isn't here.
