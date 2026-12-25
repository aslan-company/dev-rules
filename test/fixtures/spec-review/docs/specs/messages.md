# Messages

- Status: Agreed
- Version: v1
- Prefix: MSG
- Related specs: booking.md

## Business rules

- The booking confirmation says: "Your deposit of 2000 yen has been charged."

## Acceptance criteria

| ID | Kind | Precondition | Action | Expected result | Test |
| --- | --- | --- | --- | --- | --- |
| MSG-01 | Normal | A booking is made | The confirmation is sent | It names the deposit | API |
| MSG-02 | Error | The email address bounces | The confirmation is sent | The failure is logged | API |
| MSG-03 | Permission | Another customer's booking | The customer asks for its confirmation | Refused | API |

## Test data

None

## Non-functional requirements

None
