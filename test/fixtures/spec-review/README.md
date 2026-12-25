# Sample spec set for REVIEW-19

A small spec set with one problem of each kind, for checking the review with the real Claude (REVIEW-19 is manual).

- Contradiction: booking.md says a booking can be cancelled free until 24 hours before; refunds.md says until 48 hours before.
- Missed fix: booking.md raised the deposit to 3000 yen, and the change memo records that decision, but messages.md still tells customers 2000 yen.
- Decision needed: booking.md does not say what happens to the deposit when the shop cancels, and refunds.md leaves it open.

To run it, copy this folder into an empty git repository, commit it on `develop`, change booking.md on a branch `spec/1-deposit`, and run `node <dev-rules>/scripts/spec-review.mjs --local`. Expect FAIL or NEEDS_DECISION with the contradiction in findings, the messages.md fix in mustChange, and the shop-cancellation question in decisionsRequired.
