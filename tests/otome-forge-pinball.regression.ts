// Otome Hearth Pinball's table (0.65.0): the physics the client runs (C/lib/pinball-physics.ts). A top lane scores
// once for each passage through it: the passage that lights the third lane resets the set while the ball is still in
// that lane, and the next step must not light it again at the raised multiplier.
// Run: node_modules/.bin/tsx --tsconfig tests/tsconfig.regressions.json --test tests/otome-forge-pinball.regression.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  LAYOUT,
  newBall,
  stepTable,
  type TableEvent,
} from "../packages/otome-forge/src/engine/packages/client/src/features/otome-forge/lib/pinball-physics.ts";

const still = { left: false, right: false };
const noJitter = () => 0.5;
const lanePoints = (events: TableEvent[]) =>
  events.filter((event) => event.kind === "score" && (event.what === "lane" || event.what === "lanes"));

test("Pinball: the passage that completes the top lanes scores once, and a later passage scores again", () => {
  const table = newBall();
  table.mode = "play";
  table.lit = [true, true, false];
  // In the third lane, rolling down slowly: it stays inside the lane for several steps.
  table.ball = { p: { x: LAYOUT.lanes[2]!, y: LAYOUT.laneY - 4 }, v: { x: 0, y: 200 } };

  const first = lanePoints(stepTable(table, still, noJitter));
  assert.deepEqual(
    first.map((event) => event.kind === "score" && event.what),
    ["lane", "lanes"],
    "Lighting the third lane scores the lane and the set",
  );
  assert.equal(table.multiplier, 2);
  assert.deepEqual(table.lit, [false, false, false]);

  for (let step = 0; step < 4; step += 1) {
    assert.equal(lanePoints(stepTable(table, still, noJitter)).length, 0, "The same passage never scores again");
  }
  assert.deepEqual(table.lit, [false, false, false]);

  // Out of the lanes, then back into the first one: a new passage lights it.
  table.ball = { p: { x: 166, y: 300 }, v: { x: 0, y: 0 } };
  stepTable(table, still, noJitter);
  table.ball = { p: { x: LAYOUT.lanes[0]!, y: LAYOUT.laneY - 4 }, v: { x: 0, y: 200 } };
  const later = lanePoints(stepTable(table, still, noJitter));
  assert.equal(later.length, 1);
  assert.deepEqual(table.lit, [true, false, false]);
});
