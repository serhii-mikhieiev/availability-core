import test from "node:test";
import assert from "node:assert/strict";

import {
  TerminfinderError,
  findPreferredAlternatives,
  findSlots,
  isSlotAvailable,
  mergeIntervals,
  zonedDateTimeToEpoch,
  type BusyInterval,
  type FinderConfig,
  type SearchInput,
} from "../src/core/terminfinder.ts";

function config(overrides: Partial<FinderConfig> = {}): FinderConfig {
  const hours = [{ start: "08:00", end: "17:00" }];
  return {
    timeZone: "Europe/Berlin",
    ambiguousTimePolicy: "reject",
    slotStepMinutes: 15,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    minimumLeadMinutes: 0,
    maxSearchOperations: 2500,
    respectCurrentTime: false,
    workingHours: {
      monday: hours,
      tuesday: hours,
      wednesday: hours,
      thursday: hours,
      friday: hours,
      saturday: [],
      sunday: [],
    },
    ...overrides,
  };
}

function at(date: string, time: string): number {
  return zonedDateTimeToEpoch(date, time, "Europe/Berlin");
}

function baseInput(busyIntervals: BusyInterval[] = []): SearchInput {
  return {
    employees: [
      { id: "a", displayName: "Calendar A" },
      { id: "b", displayName: "Calendar B" },
    ],
    busyIntervals,
    request: {
      participantIds: ["a", "b"],
      durationMinutes: 60,
      earliestDate: "2026-10-02",
      latestDate: "2026-10-02",
      limit: 1,
    },
    config: config(),
  };
}

test("findet das früheste gemeinsame Fenster für zwei Mitarbeiter", () => {
  const slots = findSlots(
    baseInput([
      { employeeId: "a", startMs: at("2026-10-02", "08:00"), endMs: at("2026-10-02", "10:00") },
      { employeeId: "b", startMs: at("2026-10-02", "09:00"), endMs: at("2026-10-02", "11:00") },
    ]),
  );
  assert.deepEqual(slots, [
    { startMs: at("2026-10-02", "11:00"), endMs: at("2026-10-02", "12:00") },
  ]);
});

test("vereinigt Duplikate, Überlappungen und verschachtelte Intervalle", () => {
  const merged = mergeIntervals([
    { employeeId: "a", startMs: 100, endMs: 300 },
    { employeeId: "a", startMs: 100, endMs: 300 },
    { employeeId: "a", startMs: 200, endMs: 500 },
    { employeeId: "a", startMs: 250, endMs: 350 },
  ]);
  assert.deepEqual(merged, [{ employeeId: "a", startMs: 100, endMs: 500 }]);
});

test("behandelt das Ende als exklusiv", () => {
  const input = baseInput([
    { employeeId: "a", startMs: at("2026-10-02", "08:00"), endMs: at("2026-10-02", "12:00") },
    { employeeId: "b", startMs: at("2026-10-02", "08:00"), endMs: at("2026-10-02", "12:00") },
  ]);
  input.request.durationMinutes = 120;
  const [slot] = findSlots(input);
  assert.deepEqual(slot, {
    startMs: at("2026-10-02", "12:00"),
    endMs: at("2026-10-02", "14:00"),
  });
  assert.equal(isSlotAvailable(input, slot), true);
});

test("prüft den Mindestvorlauf mit der aktuellen Recheck-Zeit erneut", () => {
  const input = baseInput();
  input.request.durationMinutes = 30;
  input.request.nowMs = at("2026-10-02", "10:00");
  input.config = config({ respectCurrentTime: true, minimumLeadMinutes: 60 });
  const slot = {
    startMs: at("2026-10-02", "11:00"),
    endMs: at("2026-10-02", "11:30"),
  };

  assert.equal(isSlotAvailable(input, slot), true);
  input.request.nowMs = at("2026-10-02", "10:01");
  assert.equal(isSlotAvailable(input, slot), false);
});

test("erneut suchen beginnt am Ende des abgelehnten Termins", () => {
  const input = baseInput();
  input.request.durationMinutes = 120;
  input.request.notBeforeMs = at("2026-10-02", "12:00");
  const [slot] = findSlots(input);
  assert.equal(slot.startMs, at("2026-10-02", "12:00"));
  assert.equal(slot.endMs, at("2026-10-02", "14:00"));
});

test("Core lehnt einen beschädigten Cursor ab, statt NO_SLOT zu liefern", () => {
  const input = baseInput();
  input.request.notBeforeMs = Number.NaN;
  assert.throws(
    () => findSlots(input),
    (error) => error instanceof TerminfinderError && error.code === "INVALID_NOT_BEFORE",
  );
});

test("Core validiert Wunschzeit auch bei direktem n8n-Runtime-Aufruf", () => {
  const input = baseInput();
  input.request.preferredTime = "10:00" as unknown as SearchInput["request"]["preferredTime"];
  assert.throws(
    () => findSlots(input),
    (error) => error instanceof TerminfinderError && error.code === "INVALID_PREFERRED_TIME",
  );
});

test("unbekannter Mitarbeiter ist ein Fehler und nicht frei", () => {
  const input = baseInput();
  input.request.participantIds = ["a", "missing"];
  assert.throws(
    () => findSlots(input),
    (error) => error instanceof TerminfinderError && error.code === "UNKNOWN_EMPLOYEE",
  );
});

test("akzeptiert beliebige mathematisch sichere positive Dauern in ganzen Minuten", () => {
  for (const durationMinutes of [20, 37, 60, 125, 481]) {
    const input = baseInput();
    input.request.durationMinutes = durationMinutes;
    const [slot] = findSlots(input);
    assert.equal(slot.startMs, at("2026-10-02", "08:00"));
    assert.equal(slot.endMs - slot.startMs, durationMinutes * 60_000);
  }
});

test("lehnt unsichere oder überlaufende Dauern ab", () => {
  for (const durationMinutes of [Number.MAX_SAFE_INTEGER, 1e308]) {
    const input = baseInput();
    input.request.durationMinutes = durationMinutes;
    assert.throws(
      () => findSlots(input),
      (error) => error instanceof TerminfinderError && error.code === "INVALID_DURATION",
    );
  }
});

test("normalisiert unsortierte allgemeine und mitarbeiterspezifische Arbeitsfenster", () => {
  const baseHours = config().workingHours;
  const input = baseInput();
  input.config = config({
    workingHours: {
      ...baseHours,
      friday: [
        { start: "13:00", end: "17:00" },
        { start: "08:00", end: "10:00" },
      ],
    },
    employeeWorkingHours: {
      a: {
        ...baseHours,
        friday: [
          { start: "14:00", end: "17:00" },
          { start: "08:00", end: "10:00" },
        ],
      },
    },
  });
  const [slot] = findSlots(input);
  assert.deepEqual(slot, {
    startMs: at("2026-10-02", "08:00"),
    endMs: at("2026-10-02", "09:00"),
  });
});

test("vereinigt überlappende, angrenzende und doppelte Arbeitsfenster ohne Slots zu duplizieren", () => {
  const baseHours = config().workingHours;
  const input = baseInput();
  input.request.limit = 8;
  input.config = config({
    workingHours: {
      ...baseHours,
      friday: [
        { start: "10:00", end: "17:00" },
        { start: "08:00", end: "12:00" },
        { start: "08:00", end: "12:00" },
        { start: "17:00", end: "18:00" },
      ],
    },
  });
  const slots = findSlots(input);
  assert.equal(slots.length, 8);
  assert.equal(new Set(slots.map((slot) => `${slot.startMs}-${slot.endMs}`)).size, slots.length);
  assert.deepEqual(slots[0], {
    startMs: at("2026-10-02", "08:00"),
    endMs: at("2026-10-02", "09:00"),
  });
});

test("lehnt gefährliche oder mehrdeutige Finder-Konfigurationen ab", () => {
  const invalidConfigs: FinderConfig[] = [
    config({ bufferBeforeMinutes: -15 }),
    config({ bufferAfterMinutes: -1 }),
    config({ minimumLeadMinutes: -1 }),
    config({ slotStepMinutes: 0 }),
    config({ slotStepMinutes: 1.5 }),
    config({ maxSearchOperations: 0 }),
    config({ timeZone: "Berlin" }),
    config({ ambiguousTimePolicy: "whatever" as FinderConfig["ambiguousTimePolicy"] }),
    config({ respectCurrentTime: "yes" as unknown as boolean }),
    config({
      workingHours: {
        ...config().workingHours,
        friday: [{ start: "17:00", end: "08:00" }],
      },
    }),
  ];
  for (const invalidConfig of invalidConfigs) {
    const input = baseInput();
    input.config = invalidConfig;
    assert.throws(
      () => findSlots(input),
      (error) => error instanceof TerminfinderError && error.code === "INVALID_CONFIG",
    );
  }
});

test("lehnt unbekannte Mitarbeiter-IDs in employeeWorkingHours ohne stillen Fallback ab", () => {
  const input = baseInput();
  input.config = config({
    employeeWorkingHours: {
      "typo-a": config().workingHours,
    },
  });
  assert.throws(
    () => findSlots(input),
    (error) =>
      error instanceof TerminfinderError &&
      error.code === "INVALID_CONFIG" &&
      error.message.includes("typo-a"),
  );
});

test("erzeugt keine irreführenden Slots in Arbeitsfenstern über DST-Übergänge", () => {
  for (const date of ["2026-03-29", "2026-10-25"]) {
    const input = baseInput();
    input.request.durationMinutes = 30;
    input.request.earliestDate = date;
    input.request.latestDate = date;
    input.config = config({
      workingHours: {
        monday: [],
        tuesday: [],
        wednesday: [],
        thursday: [],
        friday: [],
        saturday: [],
        sunday: [{ start: "01:00", end: "04:00" }],
      },
    });
    assert.throws(
      () => findSlots(input),
      (error) =>
        error instanceof TerminfinderError &&
        error.code === "DST_TRANSITION_WINDOW_UNSUPPORTED",
      date,
    );
  }
});

test("begrenzt tatsächliche Rechenarbeit statt den Datumsbereich pauschal zu verbieten", () => {
  const fast = baseInput();
  fast.request.latestDate = "2036-12-31";
  fast.config = config({ maxSearchOperations: 4 });
  assert.equal(findSlots(fast).length, 1);

  const exhausted = baseInput();
  exhausted.request.durationMinutes = 600;
  exhausted.request.latestDate = "2036-12-31";
  exhausted.config = config({ maxSearchOperations: 20 });
  assert.throws(
    () => findSlots(exhausted),
    (error) => error instanceof TerminfinderError && error.code === "SEARCH_BUDGET_EXCEEDED",
  );

  const alternatives = baseInput();
  alternatives.request.durationMinutes = 600;
  alternatives.request.latestDate = "2036-12-31";
  alternatives.request.preferredTime = { start: "09:00", end: "10:00" };
  alternatives.config = config({ maxSearchOperations: 20 });
  assert.throws(
    () => findPreferredAlternatives(alternatives),
    (error) => error instanceof TerminfinderError && error.code === "SEARCH_BUDGET_EXCEEDED",
  );
});

test("begrenzt den Suchzeitraum nicht auf 45 Tage", () => {
  const input = baseInput();
  input.request.latestDate = "2027-12-31";
  assert.equal(findSlots(input).length, 1);
});

test("meldet korrekt, wenn kein Slot existiert", () => {
  const input = baseInput([
    { employeeId: "a", startMs: at("2026-10-02", "08:00"), endMs: at("2026-10-02", "17:00") },
  ]);
  assert.deepEqual(findSlots(input), []);
});

test("unbenutzte Wunschzeit verändert das bisherige Suchverhalten nicht", () => {
  const input = baseInput();
  const [slot] = findSlots(input);
  assert.deepEqual(slot, {
    startMs: at("2026-10-02", "08:00"),
    endMs: at("2026-10-02", "09:00"),
  });
});

test("Wunschzeit begrenzt das tägliche Suchfenster ohne 15-Minuten-Eingabelimit", () => {
  const input = baseInput();
  input.request.preferredTime = { start: "09:10", end: "12:43" };
  const [slot] = findSlots(input);
  assert.deepEqual(slot, {
    startMs: at("2026-10-02", "09:15"),
    endMs: at("2026-10-02", "10:15"),
  });
});

test("ein einzelnes Von begrenzt die Suche nur nach unten", () => {
  const input = baseInput();
  input.request.preferredTime = { start: "14:00" };
  const [slot] = findSlots(input);
  assert.deepEqual(slot, {
    startMs: at("2026-10-02", "14:00"),
    endMs: at("2026-10-02", "15:00"),
  });
});

test("ein einzelnes Bis begrenzt die Suche nur nach oben", () => {
  const input = baseInput();
  input.request.preferredTime = { end: "10:00" };
  const [slot] = findSlots(input);
  assert.deepEqual(slot, {
    startMs: at("2026-10-02", "08:00"),
    endMs: at("2026-10-02", "09:00"),
  });
});

test("meldet keinen Slot, wenn alle Zeiten innerhalb der Wunschzeit belegt sind", () => {
  const input = baseInput([
    { employeeId: "a", startMs: at("2026-10-02", "09:00"), endMs: at("2026-10-02", "12:00") },
  ]);
  input.request.preferredTime = { start: "09:00", end: "12:00" };
  assert.deepEqual(findSlots(input), []);
});

test("Alternativen liegen frei vor und nach der Wunschzeit", () => {
  const input = baseInput([
    { employeeId: "a", startMs: at("2026-10-02", "09:00"), endMs: at("2026-10-02", "12:00") },
    { employeeId: "b", startMs: at("2026-10-02", "09:00"), endMs: at("2026-10-02", "13:00") },
  ]);
  input.request.preferredTime = { start: "09:00", end: "12:00" };
  assert.deepEqual(findSlots(input), []);

  const alternatives = findPreferredAlternatives(input);
  assert.ok(alternatives.before);
  assert.ok(alternatives.after);
  assert.deepEqual(alternatives.before, {
    startMs: at("2026-10-02", "08:00"),
    endMs: at("2026-10-02", "09:00"),
  });
  assert.deepEqual(alternatives.after, {
    startMs: at("2026-10-02", "13:00"),
    endMs: at("2026-10-02", "14:00"),
  });

  const unrestricted = {
    ...input,
    request: { ...input.request, preferredTime: undefined },
  };
  assert.equal(isSlotAvailable(unrestricted, alternatives.before), true);
  assert.equal(isSlotAvailable(unrestricted, alternatives.after), true);
});

test("lehnt nicht existierende und mehrdeutige DST-Zeiten ab", () => {
  assert.throws(
    () => zonedDateTimeToEpoch("2026-03-29", "02:30", "Europe/Berlin"),
    (error) => error instanceof TerminfinderError && error.code === "NONEXISTENT_LOCAL_TIME",
  );
  assert.throws(
    () => zonedDateTimeToEpoch("2026-10-25", "02:30", "Europe/Berlin"),
    (error) => error instanceof TerminfinderError && error.code === "AMBIGUOUS_LOCAL_TIME",
  );
});
