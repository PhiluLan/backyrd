# Admin community-content removal

The request is individual human removal from Admin, not an account sanction or
an automatic moderation verdict. No real content is removed by release tests.

## Operator flow

- Moments → **Inhalte verwalten**: search caption, person or Spot, filter status,
  browse twenty results per page, then choose **Moment löschen**.
- Reviews → select the Spot → **Review löschen** on the exact review.
- The dialog shows the selected content and requires an internal reason of
  10–2000 characters. Cancel performs no mutation. While a request runs, repeat
  submission and dismissal are blocked. Errors preserve the reason for an explicit
  retry; only an exact bound success response removes the card.
- The existing Moments analytics remain under **Einblicke**. The content list
  uses all matching published/hidden/deleted posts, not the analytics Top subset;
  unpublished drafts are excluded. Counts describe the selected filters.

## Canonical behavior

`admin_remove_community_content_v1` checks the current authenticated user's
server-side Admin flag and operates transactionally. Existing client RLS is not
expanded. It reuses the restricted immutable governance ledger for the actor,
reason, timestamp and source evidence. Retries return the same audit identity.

Moment removal sets its source status to deleted, retaining any source Review.
Review removal deletes the canonical Review row through existing FK cascades and
aggregate/invalidation triggers; mirrored review/decision-review Moments are
also removed. Ordinary own-row writes and UUID reuse cannot resurrect removed
content. The public Moment detail/feed paths obey the same source status.

The ledger preserves original Review/attachment references for accountable
support/recovery; actual Storage objects are not purged. The dialog deliberately
promises no direct undo. A recovery must be a separate authenticated human support
operation with its own evidence and authorization, never disabling guards from
an ordinary client. Existing Trust & Safety case handling remains the place for
policy judgments, appeals and separate proportionate account interventions. The author receives one neutral in-app information notice with a human contact path; an internal reason is never exposed. A Review removal does not send additional notices for each derived Moment.

## Verification and release

The SQL acceptance test covers Admin success, anonymous/ordinary-user denial,
input bounds, retry idempotency, audit evidence, source and mirrored-content
removal, consumer invisibility, denied identity reuse and no automatic sanction.
Eight browser cases cover mobile/desktop dialogs, cancel, required reason,
network failure/retry, incorrect success identity, browsing/search and Admin guard.
The backend migration must be verified live before the UI is published.

## Applied backend release

The backend is live from canonical Main `03a81a52f395348f87c888c06a47564bf7423645`,
certification run `47352316170`, production run `47353982070`. The independently
reproduced audit is `96f2515c82576df481b32769d8a8ada6eaf5b493ae74107a0975c41060322be7`.
Live function bodies, grants, migration ledger and both removal guards were
verified read-only. The durable receipt is
`delivery/production-state.json` → `supabase.adminCommunityContentRelease`.
No actual content or author notices were created/deleted for production testing.
The eight built-browser cases use isolated synthetic transport; an actual
authenticated live deletion remains deliberately unperformed.
