# Persona Stats

## 1.2.0 — 2026-12-10
- Track optional RPG pools (HP, MP and the other pools from the persona's Roleplay Stats), an outfit line and custom fields, each switched on under Persona fields in the agent's settings. Requires capability API 1.854 or newer.
- A switched-off field leaves the prompt together with its own guidance. Attributes such as STR stay card values.

## 1.1.0 — 2026-12-09
- Use one incremental output contract, without conditional host preambles or legacy resend-all instructions. Requires Engine 2.5.3 with capability API 1.852 or newer.
- Report only changed totals for configured status bars. Respect each bar maximum, preserve unchanged values and return an empty object when nothing changes. Deleted chat bars stay deleted. Custom resources are supported; unconfigured default bars are no longer invented.
