# Refunds

- Status: Agreed
- Version: v1
- Prefix: REF
- Related specs: booking.md

## Business rules

- A cancellation more than 48 hours before the booking refunds the deposit in full.
- What happens to the deposit when the shop cancels is not decided yet.

## Acceptance criteria

| ID | Kind | Precondition | Action | Expected result | Test |
| --- | --- | --- | --- | --- | --- |
| REF-01 | Normal | 72 hours before the booking | The customer cancels | The deposit is refunded | API |
| REF-02 | Boundary | 30 hours before the booking | The customer cancels | The deposit is kept | API |
| REF-03 | Permission | Another customer's booking | The customer asks for a refund | Refused | API |

## Test data

None

## Non-functional requirements

None
