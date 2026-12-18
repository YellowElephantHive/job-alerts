# Job Alert Retention and Portfolio Policy

Effective 2026-09-30. This policy separates evidence preservation from recommendation ranking.

## Non-destructive recordkeeping

- Never delete a unique job because it is low priority, closed, rejected, expired, or absent from a later source refresh.
- Preserve status changes (`Active`, `Inactive`, `Applied`, `Rejected`, `Closed`, `Skip`) as transitions on the same record.
- Preserve the original fit score, priority rationale, source, retrieval date, and later judgment changes.
- Distinct requisition IDs or URLs remain distinct rows even when company and title match.
- Exact duplicates may share one canonical row only when the requisition/URL proves they are the same posting. Log the duplicate source and timestamp; do not silently omit it.
- Filters decide what is notified or recommended. They do not authorize deletion from raw history.

## Two rankings, two purposes

1. **Raw fit score** measures candidate-to-role fit and remains unchanged.
2. **Portfolio rank** determines application order while managing concentration risk.

The default Top 10 portfolio uses soft constraints:

- no more than 2 roles from one normalized company family;
- target at least 7 distinct company families;
- target at least 3 role families;
- exclude only hard blockers and non-actionable statuses from the ranked view, never from stored history;
- if the eligible pool cannot satisfy every target, accept an unmet role-family target first, then relax the company cap only as needed to fill the queue; record the exception.

The workbook or report must show both the raw score and portfolio rank. Diversity never inflates a weak role's fit score.

## Source-diversity audit

Each refresh should report:

- number of unique jobs ingested, exact duplicates linked, and status changes;
- company concentration in the raw intake and Top 10;
- distinct companies and role families represented in the Top 10;
- any relaxed constraint and why;
- source mix, so an overrepresented alert feed is visible rather than mistaken for market reality.

## Five-step execution decision

1. **Question:** The old assumptions that expired jobs should be erased and highest score alone should set application order do not serve auditability or option diversity.
2. **Delete:** Remove destructive history deletion and silent omission. Do not delete job evidence.
3. **Simplify:** Use one canonical record plus status history; keep raw fit and portfolio rank as separate fields.
4. **Accelerate:** Run deduplication, status updates, and portfolio selection in one refresh, then surface only exceptions for manual review.
5. **Automate:** Automate the stable rules above, with counts, constraint-relaxation labels, and an append-only decision log as monitoring and rollback evidence.

## Review trigger

Review after three tracker refreshes or on 2026-10-14, whichever comes first. Change the defaults only if they consistently hide materially stronger roles, fail to reach the diversity targets despite a broad pool, or create excessive manual correction.
