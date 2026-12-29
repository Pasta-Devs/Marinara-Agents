# Persona Stats

## 1.2.3 — 2026-12-29
- The description writes Marinara's menu names with a capital only at the start, as Marinara does now: "Chat settings". Nothing else changes.

## 1.2.2 — 2026-12-28
- The agent no longer reads the character cards unless you ask for them. It tracks only your persona, so a request for this agent alone gets shorter. Settings you saved in the Agent Editor stay as they are. To send the cards again, set Characters to Full card under Context Sources in the Agent Editor.

## 1.2.1 — 2026-12-28
- Follow the minimum of a status bar that does not start at 0. A bar without one still starts at 0.

## 1.2.0 — 2026-12-10
- Track optional RPG pools (HP, MP and the other pools from the persona's Roleplay Stats), an outfit line and custom fields, each switched on under Persona fields in the agent's settings. Requires capability API 1.854 or newer.
- A switched-off field leaves the prompt together with its own guidance. Attributes such as STR stay card values.

## 1.1.0 — 2026-12-09
- Use one incremental output contract, without conditional host preambles or legacy resend-all instructions. Requires Engine 2.5.3 with capability API 1.852 or newer.
- Report only changed totals for configured status bars. Respect each bar maximum, preserve unchanged values and return an empty object when nothing changes. Deleted chat bars stay deleted. Custom resources are supported; unconfigured default bars are no longer invented.
