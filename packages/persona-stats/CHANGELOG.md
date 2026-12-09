# Persona Stats

## 1.1.0 — 2026-12-09
- Use one incremental output contract, without conditional host preambles or legacy resend-all instructions. Requires Engine 2.5.3 with capability API 1.852 or newer.
- Report only changed totals for configured status bars. Respect each bar maximum, preserve unchanged values and return an empty object when nothing changes. Deleted chat bars stay deleted. Custom resources are supported; unconfigured default bars are no longer invented.
