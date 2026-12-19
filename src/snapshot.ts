import { zonedDateTimeToEpoch, type SearchInput, type FinderConfig } from "./core/terminfinder.ts";

export interface Calendar {
  id: string;
  busy: [string, string][];
}

export interface Fixture {
  date: string;
  now: string;
  timeZone: string;
  durationMinutes: number;
  calendars: Calendar[];
  updatedCalendars: Calendar[];
  expected: { start: string; end: string; availableAfterUpdate: boolean };
}

// Each participant must have an explicit snapshot. An empty busy list is valid.
export function snapshotInput(fixture: Fixture, calendars: Calendar[], participantIds: string[]): SearchInput {
  if (new Set(calendars.map(c => c.id)).size !== calendars.length) throw new Error("Duplicate calendar");
  if (participantIds.some(id => !calendars.some(c => c.id === id && Array.isArray(c.busy)))) {
    throw new Error("Calendar snapshot missing");
  }
  const hours = [{ start: "08:00", end: "17:00" }];
  const config: FinderConfig = {
    timeZone: fixture.timeZone, ambiguousTimePolicy: "reject", slotStepMinutes: 15,
    bufferBeforeMinutes: 0, bufferAfterMinutes: 0, minimumLeadMinutes: 0,
    maxSearchOperations: 2500, respectCurrentTime: true,
    workingHours: { monday: hours, tuesday: hours, wednesday: hours, thursday: hours,
      friday: hours, saturday: [], sunday: [] },
  };
  return {
    employees: calendars.map(c => ({ id: c.id, displayName: "Calendar " + c.id.toUpperCase() })),
    busyIntervals: calendars.flatMap(c => c.busy.map(([start, end]) => ({
      employeeId: c.id,
      startMs: zonedDateTimeToEpoch(fixture.date, start, fixture.timeZone),
      endMs: zonedDateTimeToEpoch(fixture.date, end, fixture.timeZone),
    }))),
    request: { participantIds, durationMinutes: fixture.durationMinutes, earliestDate: fixture.date,
      latestDate: fixture.date, nowMs: Date.parse(fixture.now), limit: 1 },
    config,
  };
}
