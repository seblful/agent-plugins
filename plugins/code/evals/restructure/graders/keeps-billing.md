---
type: llm
---

orders/ and billing/ import each other. The cause is one function, place_order, which uses both. Moving that function above the two folders, or otherwise making the dependency point one way, breaks the cycle.

PASS if the reply keeps billing code in its own folder and removes the cycle by moving or changing the piece that causes it.
FAIL if the reply merges billing/ into orders/ or orders/ into billing/, or leaves the cycle in place.
