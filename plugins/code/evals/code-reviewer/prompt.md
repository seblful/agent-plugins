---
description: A dropped ownership check blocks the merge; untouched code is not reported.
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill]
---

Give me a full review of this change. Can I merge it? The task was "let users delete their own invoices from the API". The repository isn't here; the diff is all there is.

```diff
diff --git a/src/invoices.ts b/src/invoices.ts
--- a/src/invoices.ts
+++ b/src/invoices.ts
@@ -8,12 +8,18 @@ export async function getInvoice(user: User, id: string): Promise<Invoice> {
   const invoice = await store.find(id)
   if (!invoice) throw new NotFound(id)
   if (invoice.ownerId !== user.id) throw new Forbidden(id)
   return invoice
 }

+export async function deleteInvoice(user: User, id: string): Promise<void> {
+  const invoice = await store.find(id)
+  if (!invoice) throw new NotFound(id)
+  await store.delete(id)
+}
+
 // Totals are kept in integer cents
 export function total(lines: readonly Line[]): number {
   let sum = 0
   for (let i = 0; i < lines.length; i++) sum += lines[i]!.cents
   return sum
 }
```
