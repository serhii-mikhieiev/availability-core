import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findSlots, formatSlot, isSlotAvailable } from "../src/core/terminfinder.ts";
import { snapshotInput, type Fixture } from "../src/snapshot.ts";
const fixture: Fixture = JSON.parse(readFileSync(new URL("../fixtures/synthetic/availability.json", import.meta.url), "utf8"));
const ids = fixture.calendars.map(c => c.id);
test("exclusive endpoint and fresh snapshot", () => {
  const input = snapshotInput(fixture, fixture.calendars, ids);
  const [slot] = findSlots(input);
  assert.ok(slot);
  const {start, end} = formatSlot(slot, fixture.timeZone);
  assert.deepEqual([start, end], ["11:00", "12:00"]);
  assert.equal(isSlotAvailable(input, slot), true);
  assert.equal(isSlotAvailable(snapshotInput(fixture, fixture.updatedCalendars, ids), slot), false);
});
test("missing snapshot is rejected", () => {
  assert.throws(() => snapshotInput(fixture, [fixture.calendars[0]], ids), /snapshot missing/);
});
test("duplicate calendar is rejected", () => {
  assert.throws(() => snapshotInput(fixture, [fixture.calendars[0], fixture.calendars[0]], ids), /Duplicate/);
});
