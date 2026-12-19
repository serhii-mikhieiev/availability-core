export type AmbiguousTimePolicy = "reject" | "earlier" | "later";

export interface Employee {
  id: string;
  displayName: string;
}

export interface BusyInterval {
  employeeId: string;
  startMs: number;
  endMs: number;
  sourceId?: string;
}

export interface TimeWindow {
  start: string;
  end: string;
}

export interface PreferredTimeWindow {
  start?: string;
  end?: string;
}

export interface WeeklyWorkingHours {
  monday: TimeWindow[];
  tuesday: TimeWindow[];
  wednesday: TimeWindow[];
  thursday: TimeWindow[];
  friday: TimeWindow[];
  saturday: TimeWindow[];
  sunday: TimeWindow[];
}

export interface FinderConfig {
  timeZone: string;
  ambiguousTimePolicy: AmbiguousTimePolicy;
  slotStepMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  minimumLeadMinutes: number;
  maxSearchOperations: number;
  respectCurrentTime: boolean;
  workingHours: WeeklyWorkingHours;
  employeeWorkingHours?: Record<string, WeeklyWorkingHours>;
}

export interface SearchRequest {
  participantIds: string[];
  durationMinutes: number;
  earliestDate: string;
  latestDate: string;
  preferredTime?: PreferredTimeWindow;
  notBeforeMs?: number;
  nowMs?: number;
  limit?: number;
}

export interface SlotCandidate {
  startMs: number;
  endMs: number;
}

export interface PreferredAlternatives {
  before?: SlotCandidate;
  after?: SlotCandidate;
}

export interface SearchInput {
  employees: Employee[];
  busyIntervals: BusyInterval[];
  request: SearchRequest;
  config: FinderConfig;
}

export class TerminfinderError extends Error {
  code: string;
  details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = "TerminfinderError";
    this.code = code;
    this.details = details;
  }
}

const DAY_NAMES: Array<keyof WeeklyWorkingHours> = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

function assertFiniteNumber(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new TerminfinderError("INVALID_NUMBER", `${name} muss eine endliche Zahl sein.`);
  }
}

function parseDateParts(date: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    throw new TerminfinderError("INVALID_DATE", `Ungültiges Datum: ${date}`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new TerminfinderError("INVALID_DATE", `Ungültiges Datum: ${date}`);
  }
  return { year, month, day };
}

function parseTimeParts(time: string): { hour: number; minute: number } {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) {
    throw new TerminfinderError("INVALID_TIME", `Ungültige Uhrzeit: ${time}`);
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    throw new TerminfinderError("INVALID_TIME", `Ungültige Uhrzeit: ${time}`);
  }
  return { hour, minute };
}

function formatPartsAt(epochMs: number, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch (error) {
    throw new TerminfinderError("INVALID_TIME_ZONE", `Unbekannte Zeitzone: ${timeZone}`, error);
  }

  const values: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(epochMs))) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

function sameLocalParts(
  actual: ReturnType<typeof formatPartsAt>,
  expected: ReturnType<typeof formatPartsAt>,
): boolean {
  return (
    actual.year === expected.year &&
    actual.month === expected.month &&
    actual.day === expected.day &&
    actual.hour === expected.hour &&
    actual.minute === expected.minute &&
    actual.second === expected.second
  );
}

export function zonedDateTimeToEpoch(
  date: string,
  time: string,
  timeZone: string,
  ambiguousTimePolicy: AmbiguousTimePolicy = "reject",
): number {
  const dateParts = parseDateParts(date);
  const timeParts = parseTimeParts(time);
  const target = {
    ...dateParts,
    ...timeParts,
    second: 0,
  };
  const naiveUtc = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute,
    target.second,
  );

  const offsets = new Set<number>();
  for (const probeHours of [-36, -12, 0, 12, 36]) {
    const probe = naiveUtc + probeHours * 60 * 60 * 1000;
    const local = formatPartsAt(probe, timeZone);
    const localAsUtc = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second,
    );
    offsets.add(localAsUtc - probe);
  }

  const candidates = [...offsets]
    .map((offset) => naiveUtc - offset)
    .filter((candidate) => sameLocalParts(formatPartsAt(candidate, timeZone), target))
    .sort((a, b) => a - b);

  if (candidates.length === 0) {
    throw new TerminfinderError(
      "NONEXISTENT_LOCAL_TIME",
      `Die lokale Zeit ${date} ${time} existiert in ${timeZone} nicht.`,
    );
  }
  if (candidates.length > 1 && ambiguousTimePolicy === "reject") {
    throw new TerminfinderError(
      "AMBIGUOUS_LOCAL_TIME",
      `Die lokale Zeit ${date} ${time} ist in ${timeZone} mehrdeutig.`,
    );
  }
  return ambiguousTimePolicy === "later" ? candidates[candidates.length - 1] : candidates[0];
}

export function localDateAt(epochMs: number, timeZone: string): string {
  const parts = formatPartsAt(epochMs, timeZone);
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function formatSlot(
  slot: SlotCandidate,
  timeZone: string,
  locale = "de-DE",
): { date: string; start: string; end: string; timeZone: string } {
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const timeFormatter = new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return {
    date: dateFormatter.format(new Date(slot.startMs)),
    start: timeFormatter.format(new Date(slot.startMs)),
    end: timeFormatter.format(new Date(slot.endMs)),
    timeZone,
  };
}

function addCalendarDays(date: string, days: number): string {
  const parts = parseDateParts(date);
  const result = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return result.toISOString().slice(0, 10);
}

function differenceInCalendarDays(start: string, end: string): number {
  const a = parseDateParts(start);
  const b = parseDateParts(end);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) /
      86_400_000,
  );
}

function dayName(date: string): keyof WeeklyWorkingHours {
  const parts = parseDateParts(date);
  return DAY_NAMES[new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()];
}

function invalidConfig(message: string, details?: unknown): never {
  throw new TerminfinderError("INVALID_CONFIG", message, details);
}

function assertSafeMinuteValue(
  value: unknown,
  name: string,
  allowZero: boolean,
): asserts value is number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    (allowZero ? value < 0 : value <= 0) ||
    !Number.isSafeInteger(value * 60_000)
  ) {
    invalidConfig(
      `${name} muss eine ${allowZero ? "nichtnegative" : "positive"} sichere ganze Anzahl von Minuten sein.`,
    );
  }
}

function configTimeMinutes(value: unknown, name: string): number {
  if (typeof value !== "string") {
    invalidConfig(`${name} muss eine Uhrzeit im Format HH:MM sein.`);
  }
  try {
    const parts = parseTimeParts(value);
    return parts.hour * 60 + parts.minute;
  } catch (error) {
    invalidConfig(`${name} muss eine gültige Uhrzeit im Format HH:MM sein.`, error);
  }
}

function validateWeeklyWorkingHours(
  value: unknown,
  name: string,
): asserts value is WeeklyWorkingHours {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    invalidConfig(`${name} muss ein vollständiger Wochenplan sein.`);
  }
  const weekly = value as Record<string, unknown>;
  const knownDays = new Set<string>(DAY_NAMES);
  const unknownDays = Object.keys(weekly).filter((key) => !knownDays.has(key));
  if (unknownDays.length > 0) {
    invalidConfig(`${name} enthält unbekannte Wochentage: ${unknownDays.join(", ")}.`);
  }
  for (const day of DAY_NAMES) {
    const windows = weekly[day];
    if (!Array.isArray(windows)) {
      invalidConfig(`${name}.${day} muss ein Array aus Arbeitsfenstern sein.`);
    }
    for (const [index, windowValue] of windows.entries()) {
      if (windowValue === null || typeof windowValue !== "object" || Array.isArray(windowValue)) {
        invalidConfig(`${name}.${day}[${index}] muss ein Arbeitsfenster sein.`);
      }
      const window = windowValue as Record<string, unknown>;
      const unknownFields = Object.keys(window).filter((key) => key !== "start" && key !== "end");
      if (unknownFields.length > 0) {
        invalidConfig(
          `${name}.${day}[${index}] enthält unbekannte Felder: ${unknownFields.join(", ")}.`,
        );
      }
      const start = configTimeMinutes(window.start, `${name}.${day}[${index}].start`);
      const end = configTimeMinutes(window.end, `${name}.${day}[${index}].end`);
      if (end <= start) {
        invalidConfig(
          `${name}.${day}[${index}] muss innerhalb eines Tages enden und nach dem Start beginnen.`,
        );
      }
    }
  }
}

export function validateFinderConfig(config: FinderConfig): void {
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    invalidConfig("Die Terminfinder-Konfiguration muss ein Objekt sein.");
  }

  if (typeof config.timeZone !== "string" || config.timeZone.length === 0) {
    invalidConfig("timeZone muss eine gültige IANA-Zeitzone sein.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: config.timeZone }).format(0);
  } catch (error) {
    invalidConfig(`Unbekannte IANA-Zeitzone: ${config.timeZone}.`, error);
  }

  if (!(["reject", "earlier", "later"] as unknown[]).includes(config.ambiguousTimePolicy)) {
    invalidConfig("ambiguousTimePolicy muss reject, earlier oder later sein.");
  }
  assertSafeMinuteValue(config.slotStepMinutes, "slotStepMinutes", false);
  assertSafeMinuteValue(config.bufferBeforeMinutes, "bufferBeforeMinutes", true);
  assertSafeMinuteValue(config.bufferAfterMinutes, "bufferAfterMinutes", true);
  assertSafeMinuteValue(config.minimumLeadMinutes, "minimumLeadMinutes", true);
  if (!Number.isSafeInteger(config.maxSearchOperations) || config.maxSearchOperations <= 0) {
    invalidConfig("maxSearchOperations muss eine positive sichere ganze Zahl sein.");
  }
  if (typeof config.respectCurrentTime !== "boolean") {
    invalidConfig("respectCurrentTime muss ein boolescher Wert sein.");
  }

  validateWeeklyWorkingHours(config.workingHours, "workingHours");
  if (config.employeeWorkingHours !== undefined) {
    if (
      config.employeeWorkingHours === null ||
      typeof config.employeeWorkingHours !== "object" ||
      Array.isArray(config.employeeWorkingHours)
    ) {
      invalidConfig("employeeWorkingHours muss ein Objekt mit Mitarbeiter-Wochenplänen sein.");
    }
    for (const [employeeId, weekly] of Object.entries(config.employeeWorkingHours)) {
      if (employeeId.length === 0) {
        invalidConfig("employeeWorkingHours enthält eine leere Mitarbeiter-ID.");
      }
      validateWeeklyWorkingHours(weekly, `employeeWorkingHours.${employeeId}`);
    }
  }
}

class SearchOperationBudget {
  private used = 0;
  private readonly maximum: number;

  constructor(maximum: number) {
    this.maximum = maximum;
  }

  consume(count = 1): void {
    this.used += count;
    if (this.used > this.maximum) {
      throw new TerminfinderError(
        "SEARCH_BUDGET_EXCEEDED",
        "Der Suchauftrag ist technisch zu umfangreich. Bitte grenzen Sie den Zeitraum ein.",
        { maximum: this.maximum, used: this.used },
      );
    }
  }
}

function validateInput(input: SearchInput): string[] {
  validateFinderConfig(input.config);
  const request = input.request;
  if (
    !Array.isArray(request.participantIds) ||
    request.participantIds.some((id) => typeof id !== "string" || id.length === 0)
  ) {
    throw new TerminfinderError(
      "INVALID_PARTICIPANTS",
      "participantIds muss ein Array aus Mitarbeiter-IDs sein.",
    );
  }
  const participantIds = [...new Set(request.participantIds)];
  if (participantIds.length === 0) {
    throw new TerminfinderError("NO_PARTICIPANTS", "Mindestens ein Mitarbeiter muss gewählt werden.");
  }
  if (participantIds.length !== request.participantIds.length) {
    throw new TerminfinderError("DUPLICATE_PARTICIPANT", "Ein Mitarbeiter wurde mehrfach gewählt.");
  }
  if (
    !Number.isSafeInteger(request.durationMinutes) ||
    request.durationMinutes <= 0 ||
    !Number.isSafeInteger(request.durationMinutes * 60_000)
  ) {
    throw new TerminfinderError(
      "INVALID_DURATION",
      "Die Dauer muss eine positive ganze Anzahl von Minuten sein.",
    );
  }
  if (request.notBeforeMs !== undefined) {
    if (!Number.isSafeInteger(request.notBeforeMs) || request.notBeforeMs < 0) {
      throw new TerminfinderError(
        "INVALID_NOT_BEFORE",
        "notBeforeMs muss ein gültiger Zeitstempel in Millisekunden sein.",
      );
    }
  }
  if (request.nowMs !== undefined) {
    if (!Number.isSafeInteger(request.nowMs) || request.nowMs < 0) {
      throw new TerminfinderError(
        "INVALID_NOW",
        "nowMs muss ein gültiger Zeitstempel in Millisekunden sein.",
      );
    }
  }
  if (request.limit !== undefined && (!Number.isSafeInteger(request.limit) || request.limit <= 0)) {
    throw new TerminfinderError("INVALID_LIMIT", "limit muss eine positive ganze Zahl sein.");
  }
  if (typeof request.earliestDate !== "string" || typeof request.latestDate !== "string") {
    throw new TerminfinderError("INVALID_DATE", "Der Suchzeitraum muss gültige Datumswerte enthalten.");
  }
  if (request.preferredTime !== undefined) {
    if (
      request.preferredTime === null ||
      typeof request.preferredTime !== "object" ||
      Array.isArray(request.preferredTime)
    ) {
      throw new TerminfinderError(
        "INVALID_PREFERRED_TIME",
        "preferredTime muss ein Objekt mit Von- und/oder Bis-Zeit sein.",
      );
    }
    const unknownFields = Object.keys(request.preferredTime).filter(
      (field) => field !== "start" && field !== "end",
    );
    if (unknownFields.length > 0) {
      throw new TerminfinderError(
        "INVALID_PREFERRED_TIME",
        `preferredTime enthält unbekannte Felder: ${unknownFields.join(", ")}.`,
      );
    }
    const { start: rawStart, end: rawEnd } = request.preferredTime;
    if (
      (rawStart !== undefined && (typeof rawStart !== "string" || rawStart.length === 0)) ||
      (rawEnd !== undefined && (typeof rawEnd !== "string" || rawEnd.length === 0)) ||
      (rawStart === undefined && rawEnd === undefined)
    ) {
      throw new TerminfinderError(
        "INVALID_PREFERRED_TIME",
        "Mindestens eine bevorzugte Zeitgrenze muss angegeben werden.",
      );
    }
    const start = rawStart ? parseTimeParts(rawStart) : undefined;
    const end = rawEnd ? parseTimeParts(rawEnd) : undefined;
    if (
      start &&
      end &&
      start.hour * 60 + start.minute >= end.hour * 60 + end.minute
    ) {
      throw new TerminfinderError(
        "INVALID_PREFERRED_TIME",
        "Die bevorzugte Bis-Zeit muss nach der Von-Zeit liegen.",
      );
    }
  }
  const rangeDays = differenceInCalendarDays(request.earliestDate, request.latestDate);
  if (rangeDays < 0) {
    throw new TerminfinderError("INVALID_RANGE", "Das Enddatum liegt vor dem Startdatum.");
  }
  const known = new Set(input.employees.map((employee) => employee.id));
  const unknownWorkingHourIds = Object.keys(input.config.employeeWorkingHours ?? {}).filter(
    (employeeId) => !known.has(employeeId),
  );
  if (unknownWorkingHourIds.length > 0) {
    throw new TerminfinderError(
      "INVALID_CONFIG",
      `employeeWorkingHours enthält unbekannte Mitarbeiter-IDs: ${unknownWorkingHourIds.join(", ")}.`,
      unknownWorkingHourIds,
    );
  }
  const unknown = participantIds.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new TerminfinderError("UNKNOWN_EMPLOYEE", "Mindestens ein Mitarbeiter ist unbekannt.", unknown);
  }
  return participantIds;
}

export function mergeIntervals(intervals: BusyInterval[]): BusyInterval[] {
  const grouped = new Map<string, BusyInterval[]>();
  for (const interval of intervals) {
    assertFiniteNumber(interval.startMs, "interval.startMs");
    assertFiniteNumber(interval.endMs, "interval.endMs");
    if (!interval.employeeId || interval.endMs <= interval.startMs) {
      throw new TerminfinderError("INVALID_INTERVAL", "Ein Busy-Intervall ist ungültig.", interval);
    }
    const values = grouped.get(interval.employeeId) ?? [];
    values.push({ ...interval });
    grouped.set(interval.employeeId, values);
  }

  const result: BusyInterval[] = [];
  for (const [employeeId, values] of grouped) {
    values.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    for (const current of values) {
      const previous = result[result.length - 1];
      if (previous && previous.employeeId === employeeId && current.startMs <= previous.endMs) {
        previous.endMs = Math.max(previous.endMs, current.endMs);
      } else {
        result.push({ employeeId, startMs: current.startMs, endMs: current.endMs });
      }
    }
  }
  return result;
}

function intersectLists(
  left: SlotCandidate[],
  right: SlotCandidate[],
): SlotCandidate[] {
  const result: SlotCandidate[] = [];
  let leftIndex = 0;
  let rightIndex = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    const startMs = Math.max(left[leftIndex].startMs, right[rightIndex].startMs);
    const endMs = Math.min(left[leftIndex].endMs, right[rightIndex].endMs);
    if (startMs < endMs) result.push({ startMs, endMs });
    if (left[leftIndex].endMs < right[rightIndex].endMs) leftIndex += 1;
    else rightIndex += 1;
  }
  return result;
}

function workingWindowsForEmployee(
  employeeId: string,
  date: string,
  config: FinderConfig,
): SlotCandidate[] {
  const weekly = config.employeeWorkingHours?.[employeeId] ?? config.workingHours;
  const windows = weekly[dayName(date)] ?? [];
  const normalized = windows
    .map((window) => ({
      start: window.start,
      end: window.end,
      startMinute: configTimeMinutes(window.start, "workingHours.start"),
      endMinute: configTimeMinutes(window.end, "workingHours.end"),
    }))
    .sort((left, right) => left.startMinute - right.startMinute || left.endMinute - right.endMinute)
    .reduce<Array<{ start: string; end: string; startMinute: number; endMinute: number }>>(
      (result, current) => {
        const previous = result[result.length - 1];
        if (previous && current.startMinute <= previous.endMinute) {
          if (current.endMinute > previous.endMinute) {
            previous.end = current.end;
            previous.endMinute = current.endMinute;
          }
        } else {
          result.push({ ...current });
        }
        return result;
      },
      [],
    );
  return normalized.map((window) => {
    const startMs = zonedDateTimeToEpoch(
      date,
      window.start,
      config.timeZone,
      config.ambiguousTimePolicy,
    );
    const endMs = zonedDateTimeToEpoch(
      date,
      window.end,
      config.timeZone,
      config.ambiguousTimePolicy,
    );
    if (endMs <= startMs) {
      throw new TerminfinderError(
        "OVERNIGHT_WINDOW_UNSUPPORTED",
        `Arbeitsfenster über Mitternacht werden derzeit nicht unterstützt: ${window.start}-${window.end}`,
      );
    }
    const wallDurationMs = (window.endMinute - window.startMinute) * 60_000;
    if (endMs - startMs !== wallDurationMs) {
      throw new TerminfinderError(
        "DST_TRANSITION_WINDOW_UNSUPPORTED",
        `Das Arbeitsfenster ${date} ${window.start}-${window.end} überschneidet eine Zeitumstellung in ${config.timeZone}.`,
      );
    }
    return { startMs, endMs };
  });
}

function commonWorkingWindows(
  participantIds: string[],
  date: string,
  config: FinderConfig,
): SlotCandidate[] {
  let common = workingWindowsForEmployee(participantIds[0], date, config);
  for (const participantId of participantIds.slice(1)) {
    common = intersectLists(common, workingWindowsForEmployee(participantId, date, config));
  }
  return common;
}

function preferredWindowForDate(
  date: string,
  preferredTime: PreferredTimeWindow,
  config: FinderConfig,
): SlotCandidate {
  const nextDate = addCalendarDays(date, 1);
  return {
    startMs: preferredTime.start
      ? zonedDateTimeToEpoch(
          date,
          preferredTime.start,
          config.timeZone,
          config.ambiguousTimePolicy,
        )
      : zonedDateTimeToEpoch(date, "00:00", config.timeZone, config.ambiguousTimePolicy),
    endMs: preferredTime.end
      ? zonedDateTimeToEpoch(
          date,
          preferredTime.end,
          config.timeZone,
          config.ambiguousTimePolicy,
        )
      : zonedDateTimeToEpoch(nextDate, "00:00", config.timeZone, config.ambiguousTimePolicy),
  };
}

function effectiveWorkingWindows(
  participantIds: string[],
  date: string,
  request: SearchRequest,
  config: FinderConfig,
): SlotCandidate[] {
  const working = commonWorkingWindows(participantIds, date, config);
  if (!request.preferredTime) return working;
  return intersectLists(working, [preferredWindowForDate(date, request.preferredTime, config)]);
}

function unionBusyIntervals(
  intervals: BusyInterval[],
  participantIds: string[],
  config: FinderConfig,
): SlotCandidate[] {
  const selected = new Set(participantIds);
  const expanded = intervals
    .filter((interval) => selected.has(interval.employeeId))
    .map((interval) => ({
      employeeId: "all-participants",
      startMs: interval.startMs - config.bufferBeforeMinutes * 60_000,
      endMs: interval.endMs + config.bufferAfterMinutes * 60_000,
    }));
  return mergeIntervals(expanded).map(({ startMs, endMs }) => ({ startMs, endMs }));
}

function freeGaps(window: SlotCandidate, busy: SlotCandidate[]): SlotCandidate[] {
  const result: SlotCandidate[] = [];
  let cursor = window.startMs;
  for (const interval of busy) {
    if (interval.endMs <= window.startMs) continue;
    if (interval.startMs >= window.endMs) break;
    const clippedStart = Math.max(interval.startMs, window.startMs);
    const clippedEnd = Math.min(interval.endMs, window.endMs);
    if (clippedStart > cursor) result.push({ startMs: cursor, endMs: clippedStart });
    cursor = Math.max(cursor, clippedEnd);
    if (cursor >= window.endMs) break;
  }
  if (cursor < window.endMs) result.push({ startMs: cursor, endMs: window.endMs });
  return result;
}

function alignToStep(epochMs: number, anchorMs: number, stepMinutes: number): number {
  const stepMs = stepMinutes * 60_000;
  const delta = epochMs - anchorMs;
  return anchorMs + Math.ceil(delta / stepMs) * stepMs;
}

function alignDownToStep(epochMs: number, anchorMs: number, stepMinutes: number): number {
  const stepMs = stepMinutes * 60_000;
  const delta = epochMs - anchorMs;
  return anchorMs + Math.floor(delta / stepMs) * stepMs;
}

function lowerSearchBound(request: SearchRequest, config: FinderConfig): number {
  const startOfFirstDay = zonedDateTimeToEpoch(
    request.earliestDate,
    "00:00",
    config.timeZone,
    config.ambiguousTimePolicy,
  );
  let lowerBound = Math.max(startOfFirstDay, request.notBeforeMs ?? startOfFirstDay);
  if (config.respectCurrentTime) {
    const nowMs = request.nowMs ?? Date.now();
    lowerBound = Math.max(lowerBound, nowMs + config.minimumLeadMinutes * 60_000);
  }
  return lowerBound;
}

function earliestSlotInWindows(
  windows: SlotCandidate[],
  busy: SlotCandidate[],
  durationMs: number,
  lowerBound: number,
  dayAnchor: number,
  stepMinutes: number,
  budget: SearchOperationBudget,
): SlotCandidate | undefined {
  for (const window of windows) {
    budget.consume();
    const gaps = freeGaps(window, busy);
    budget.consume(gaps.length);
    for (const gap of gaps) {
      budget.consume();
      const startMs = alignToStep(Math.max(gap.startMs, lowerBound), dayAnchor, stepMinutes);
      if (startMs + durationMs <= gap.endMs) {
        return { startMs, endMs: startMs + durationMs };
      }
    }
  }
  return undefined;
}

function latestSlotInWindows(
  windows: SlotCandidate[],
  busy: SlotCandidate[],
  durationMs: number,
  lowerBound: number,
  dayAnchor: number,
  stepMinutes: number,
  budget: SearchOperationBudget,
): SlotCandidate | undefined {
  let latest: SlotCandidate | undefined;
  for (const window of windows) {
    budget.consume();
    const gaps = freeGaps(window, busy);
    budget.consume(gaps.length);
    for (const gap of gaps) {
      budget.consume();
      const startMs = alignDownToStep(gap.endMs - durationMs, dayAnchor, stepMinutes);
      if (startMs >= Math.max(gap.startMs, lowerBound) && startMs + durationMs <= gap.endMs) {
        if (!latest || startMs > latest.startMs) {
          latest = { startMs, endMs: startMs + durationMs };
        }
      }
    }
  }
  return latest;
}

export function findSlots(input: SearchInput): SlotCandidate[] {
  const participantIds = validateInput(input);
  const request = input.request;
  const config = input.config;
  const durationMs = request.durationMinutes * 60_000;
  const limit = Math.min(Math.max(request.limit ?? 1, 1), 20);
  const busy = unionBusyIntervals(input.busyIntervals, participantIds, config);
  const budget = new SearchOperationBudget(config.maxSearchOperations);

  const lowerBound = lowerSearchBound(request, config);

  const result: SlotCandidate[] = [];
  const dayCount = differenceInCalendarDays(request.earliestDate, request.latestDate) + 1;
  for (let dayOffset = 0; dayOffset < dayCount && result.length < limit; dayOffset += 1) {
    budget.consume();
    const date = addCalendarDays(request.earliestDate, dayOffset);
    const dayAnchor = zonedDateTimeToEpoch(
      date,
      "00:00",
      config.timeZone,
      config.ambiguousTimePolicy,
    );
    const workWindows = effectiveWorkingWindows(participantIds, date, request, config);
    budget.consume(workWindows.length);
    for (const workWindow of workWindows) {
      const gaps = freeGaps(workWindow, busy);
      budget.consume(gaps.length);
      for (const gap of gaps) {
        let candidateStart = alignToStep(
          Math.max(gap.startMs, lowerBound),
          dayAnchor,
          config.slotStepMinutes,
        );
        while (candidateStart + durationMs <= gap.endMs && result.length < limit) {
          budget.consume();
          const candidate = { startMs: candidateStart, endMs: candidateStart + durationMs };
          result.push(candidate);
          candidateStart = alignToStep(
            candidate.endMs,
            dayAnchor,
            config.slotStepMinutes,
          );
        }
      }
    }
  }
  return result;
}

export function findPreferredAlternatives(input: SearchInput): PreferredAlternatives {
  const participantIds = validateInput(input);
  const request = input.request;
  const config = input.config;
  if (!request.preferredTime) {
    throw new TerminfinderError(
      "MISSING_PREFERRED_TIME",
      "Für Alternativen muss eine bevorzugte Uhrzeit angegeben werden.",
    );
  }

  const busy = unionBusyIntervals(input.busyIntervals, participantIds, config);
  const durationMs = request.durationMinutes * 60_000;
  const lowerBound = lowerSearchBound(request, config);
  const alternatives: PreferredAlternatives = {};
  const budget = new SearchOperationBudget(config.maxSearchOperations);
  const dayCount = differenceInCalendarDays(request.earliestDate, request.latestDate) + 1;

  for (let dayOffset = 0; dayOffset < dayCount; dayOffset += 1) {
    budget.consume();
    const date = addCalendarDays(request.earliestDate, dayOffset);
    const dayAnchor = zonedDateTimeToEpoch(
      date,
      "00:00",
      config.timeZone,
      config.ambiguousTimePolicy,
    );
    const working = commonWorkingWindows(participantIds, date, config);
    budget.consume(working.length);
    const preferred = preferredWindowForDate(date, request.preferredTime, config);

    if (!alternatives.before) {
      const beforeWindows = working
        .map((window) => ({ startMs: window.startMs, endMs: Math.min(window.endMs, preferred.startMs) }))
        .filter((window) => window.startMs < window.endMs);
      budget.consume(beforeWindows.length);
      alternatives.before = latestSlotInWindows(
        beforeWindows,
        busy,
        durationMs,
        lowerBound,
        dayAnchor,
        config.slotStepMinutes,
        budget,
      );
    }

    if (!alternatives.after) {
      const afterWindows = working
        .map((window) => ({ startMs: Math.max(window.startMs, preferred.endMs), endMs: window.endMs }))
        .filter((window) => window.startMs < window.endMs);
      budget.consume(afterWindows.length);
      alternatives.after = earliestSlotInWindows(
        afterWindows,
        busy,
        durationMs,
        lowerBound,
        dayAnchor,
        config.slotStepMinutes,
        budget,
      );
    }

    if (alternatives.before && alternatives.after) break;
  }

  return alternatives;
}

export function isSlotAvailable(input: SearchInput, slot: SlotCandidate): boolean {
  const participantIds = validateInput(input);
  assertFiniteNumber(slot.startMs, "slot.startMs");
  assertFiniteNumber(slot.endMs, "slot.endMs");
  if (slot.endMs <= slot.startMs) return false;
  if (slot.endMs - slot.startMs !== input.request.durationMinutes * 60_000) return false;
  if (slot.startMs < lowerSearchBound(input.request, input.config)) return false;

  const date = localDateAt(slot.startMs, input.config.timeZone);
  if (date < input.request.earliestDate || date > input.request.latestDate) return false;
  const working = effectiveWorkingWindows(participantIds, date, input.request, input.config);
  if (!working.some((window) => slot.startMs >= window.startMs && slot.endMs <= window.endMs)) {
    return false;
  }
  const dayAnchor = zonedDateTimeToEpoch(
    date,
    "00:00",
    input.config.timeZone,
    input.config.ambiguousTimePolicy,
  );
  if (alignToStep(slot.startMs, dayAnchor, input.config.slotStepMinutes) !== slot.startMs) {
    return false;
  }
  const busy = unionBusyIntervals(input.busyIntervals, participantIds, input.config);
  return !busy.some((interval) => slot.startMs < interval.endMs && interval.startMs < slot.endMs);
}
