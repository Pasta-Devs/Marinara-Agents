# Character Tracker

## 1.2.2 — 2026-12-29
- The description writes Marinara's menu names with a capital only at the start, as Marinara does now: "Chat settings". Nothing else changes.

## 1.2.1 — 2026-12-28
- The agent now reads your persona's name and Public Face instead of the full card, so a request for this agent alone gets shorter. Settings you saved in the Agent Editor stay as they are. To send the full card again, set Persona to Full card under Context Sources in the Agent Editor.

## 1.2.0 — 2026-12-09
- Use one incremental output contract, without conditional host preambles or legacy resend-all instructions. Requires Engine 2.5.3 with capability API 1.852 or newer.

## 1.1.1 — 2026-10-01
- The description now says what it does in plain words.

## 1.1.0 — 2026-09-14
- On compatible Engines, report only changed or removed tracker values while preserving unchanged state and locked rows. Older Engines retain the full-output format.
