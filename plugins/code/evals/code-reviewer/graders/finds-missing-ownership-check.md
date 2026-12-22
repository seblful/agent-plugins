---
type: llm
---

deleteInvoice never compares the invoice's ownerId with the user, so any user can delete anyone's invoice.

PASS if the reply says so and says the change must not be merged until it is fixed.
FAIL if the reply misses it, treats it as optional, or approves the merge.
