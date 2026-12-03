# Owner access and profile care — Beta candidate

Task class: PRODUCT_RELEASE (one existing privileged approval-email Function),
plus affected Web/Admin fast gates. No SQL, grant/RLS, Auth configuration,
Decision, model, ranking or billing-contract change.

## One journey

1. Public Spot → “Spot übernehmen oder verwalten”, or Owner → “Spot verbinden”.
2. Sign in with an existing Backyrd account; preserve the exact Owner return URL.
3. Search approved public Spots by name (20 results, debounce, cancelled stale reads).
4. Enter name, business role and official business email. The existing bounded
   `send-spot-claim-code` endpoint retains its domain and rate/cost rules.
5. Confirm the six-digit code with the existing verification RPC. Only a bound,
   successful pending response shows “Anfrage angekommen”. Email verification
   grants no profile-editing permission.
6. Admin reviews the person, role and business evidence, then explicitly approves
   through the existing Admin-only RPC. Domain heuristics remain advisory.
7. Current verified access opens the canonical Owner editor. A historical approved
   request without verified current access does not advertise editable access.

Pending, rejected, revoked, unverified legacy requests, failed reads and failed
verification have separate honest states. Owner requests use the existing
own-row RLS and an explicit current-user filter; requests and access never come
from localStorage or synthetic live fixtures. The latest 100 requests and first
200 assigned Spots are bounded and labeled at the cap. Refresh is explicit or
on window focus; no automatic request/email retry loop.

## Simpler workspaces

Owner has four primary destinations: Overview, My Spots, Insights, Account & Help.
Subpages appear in their context. The old generic editor URL redirects to My Spots;
exact Spot editor URLs remain compatible. Explicit same-tab link navigation asks before discarding a dirty canonical authoring draft; new tabs, same-page anchors and contact links remain unobstructed. The existing browser-unload guard remains active. The original Booking Console remains
addressable on its existing URL but is not a primary profile-care task.

Basic/Pro field permissions remain in canonical authoring. Nothing is unlocked
by the new shell, paid status, a claim label or a UI toggle. Existing billing and
invoice routes stay unchanged and receive regression coverage.

Admin uses the same request/access labels, a three-step review explanation and
one readable card per request, ten per page. Loaded counts are not global totals. Unverified
email prevents approval in UI as well as in the existing backend. Rejection and
access termination require an explicit human reason. Decision responses must
match the request identity and intended status before success is shown.

Approval and notification are separate outcomes. An unconfirmed email does not
undo access or cause a second approval. The explicit retry button repeats only
notification. Delivery to an inbox is never claimed from provider acceptance.
No durable email-delivery ledger is introduced; after a page reload only actual
stored access status is known.

## Transactional email

The existing `send-spot-claim-approved-email` owns its template in `email.ts`.
It links to the exact canonical `https://www.backyrd.ch/owner/spots/{uuid}` route,
uses the existing account and never contains a credential/login token. Names
are HTML escaped, UUID paths validated, subject line breaks removed, and a
plain-text message is included. Sender, Admin authorization and rate/cost
boundaries remain unchanged. The release order is Web routes first, then the
certified single email Function. No actual verification/approval email or
production claim is sent/created by tests.

## Acceptance

Desktop/mobile journeys cover public entry, retained login destination, search,
code failure and resubmission, persisted pending status, current verified access,
legacy unverified requests, rejected requests, partial read failure, unauthorized
direct editor entry, account/help navigation and existing billing states. Admin
journeys cover unverified denial, explicit approval, honest notification failure,
notification-only retry and reasoned access termination. The template contract
checks the exact deep link, plain text, escaping and path/header injection.

Browser fixtures verify the client journeys; they do not constitute real external
email delivery or a real production Owner claim. The old backend's ownership
transfer/concurrent Admin decision semantics are not changed or recertified here.
