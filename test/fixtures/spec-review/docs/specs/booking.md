# Booking

- Status: Agreed
- Version: v2
- Prefix: BOOK
- Related specs: messages.md, refunds.md

## Business rules

- A booking needs a deposit of 3000 yen.
- A customer can cancel free of charge until 24 hours before the booking.
- When the shop cancels a booking, the customer is told by email.

## Acceptance criteria

| ID | Kind | Precondition | Action | Expected result | Test |
| --- | --- | --- | --- | --- | --- |
| BOOK-01 | Normal | A free slot | The customer books it | The booking is made and 3000 yen is charged | API |
| BOOK-02 | Error | 10 hours before the booking | The customer cancels | The deposit is kept | API |
| BOOK-03 | Permission | Another customer's booking | The customer cancels it | Refused | API |

## Test data

None

## Non-functional requirements

None
