# Inventory Tracker

## 1.3.0 — 2026-12-09
- Use one incremental output contract, without conditional host preambles or legacy resend-all instructions. Requires Engine 2.5.3 with capability API 1.852 or newer.

## 1.2.2 — 2026-11-03 [highlight]
- Fixed the tracker often missing purchases, drops and pickups. The agent is now shown that every change belongs under currencies, equipped or inventory, so it stops sending changes in a form the tracker ignored.

## 1.2.1 — 2026-10-01
- The description now says what it does in plain words.

## 1.2.0 — 2026-09-14
- Track established item descriptions and storage locations on compatible Engines, preserving unchanged details and locked values.

## 1.1.0 — 2026-09-14
- On compatible Engines, report only changed or removed tracker values while preserving unchanged state and locked rows. Older Engines retain the full-output format.
