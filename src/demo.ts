import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { findSlots, formatSlot, isSlotAvailable } from "./core/terminfinder.ts";
import { snapshotInput, type Fixture } from "./snapshot.ts";

const fixture: Fixture = JSON.parse(readFileSync(new URL("../fixtures/synthetic/availability.json", import.meta.url), "utf8"));
const participants = fixture.calendars.map(c => c.id);
const [slot] = findSlots(snapshotInput(fixture, fixture.calendars, participants));
assert.ok(slot);
const formatted = formatSlot(slot, fixture.timeZone);
assert.equal(formatted.start, fixture.expected.start);
assert.equal(formatted.end, fixture.expected.end);
const available = isSlotAvailable(snapshotInput(fixture, fixture.updatedCalendars, participants), slot);
assert.equal(available, fixture.expected.availableAfterUpdate);
console.log(formatted.start + "–" + formatted.end + " → " + (available ? "available" : "unavailable"));
