// Otome Hearth Pinball's table (0.65.0): the physics the client runs (C/lib/pinball-physics.ts). A top lane scores
// once for each passage through it: the passage that lights the third lane resets the set while the ball is still in
// that lane, and the next step must not light it again at the raised multiplier. The events its sounds play from
// (0.66.0): a launch, a flipper going up (from rest, or turning back up as it falls) and a hard hit each make one, and
// a held flipper, a ball at rest or a rolling ball makes none.
// Run: node_modules/.bin/tsx --tsconfig tests/tsconfig.regressions.json --test tests/otome-forge-pinball.regression.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  LAYOUT,
  launch,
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

test("Pinball: a launch, a flip and a hard hit each make one event; a ball at rest or rolling makes none", () => {
  const kinds = (events: TableEvent[]) => events.map((event) => event.kind);
  const table = newBall();
  for (let step = 0; step < 120; step += 1) {
    assert.deepEqual(stepTable(table, still, noJitter), [], "A ball resting in the lane is silent");
  }

  launch(table, 0.8);
  assert.deepEqual(stepTable(table, still, noJitter), [{ kind: "launch", pull: 0.8 }]);
  assert.ok(!kinds(stepTable(table, still, noJitter)).includes("launch"), "One launch, one event");

  // A flipper held up: one flip as it leaves rest, none while it stays up; down to rest and up again, one more.
  const held = { left: true, right: false };
  const flips = (input: typeof still, steps: number) => {
    let count = 0;
    for (let step = 0; step < steps; step += 1) {
      count += kinds(stepTable(table, input, noJitter)).filter((kind) => kind === "flip").length;
    }
    return count;
  };
  assert.equal(flips(held, 60), 1);
  assert.equal(flips(still, 60), 0);
  assert.equal(flips(held, 10), 1);
  // Let go for one step and pressed again while it falls: it turns back up, and that is a flip too.
  assert.equal(flips(held, 60), 0, "Held up, still silent");
  const up = table.angles[0];
  assert.equal(flips(still, 1), 0);
  assert.ok(table.angles[0] > up && table.angles[0] < newBall().angles[0], "Falling, not yet at rest");
  assert.equal(flips(held, 1), 1, "Turning back up from the fall");
  assert.equal(flips(held, 60), 0);

  // Into the left wall hard: one bounce. Along it slowly: none.
  const hit = newBall();
  hit.mode = "play";
  hit.ball = { p: { x: 30, y: 200 }, v: { x: -700, y: 0 } };
  let bounces = 0;
  for (let step = 0; step < 30; step += 1)
    bounces += kinds(stepTable(hit, still, noJitter)).filter((kind) => kind === "bounce").length;
  assert.equal(bounces, 1);
  const roll = newBall();
  roll.mode = "play";
  roll.ball = { p: { x: 19, y: 200 }, v: { x: -20, y: 0 } };
  for (let step = 0; step < 30; step += 1) assert.ok(!kinds(stepTable(roll, still, noJitter)).includes("bounce"));
});
