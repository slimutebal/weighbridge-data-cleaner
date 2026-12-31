export function parseCellDateTime(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return value;
  }

  if (typeof value === "number") {
    const utcDays = Math.floor(value - 25569);
    const utcMilliseconds = utcDays * 86400 * 1000;
    const dateInfo = new Date(utcMilliseconds);

    const fractionalDay = value - Math.floor(value);
    let totalSeconds = Math.round(fractionalDay * 86400);
    const seconds = totalSeconds % 60;
    totalSeconds -= seconds;
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor(totalSeconds / 60) % 60;

    return new Date(
      dateInfo.getUTCFullYear(),
      dateInfo.getUTCMonth(),
      dateInfo.getUTCDate(),
      hours,
      minutes,
      seconds
    );
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;

    const fullYearMatch = trimmed.match(
      /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T]?(\d{1,2})?:?(\d{1,2})?:?(\d{1,2})?$/
    );
    if (fullYearMatch) {
      const [, y, mo, d, h = "0", mi = "0", s = "0"] = fullYearMatch;
      return new Date(
        Number(y),
        Number(mo) - 1,
        Number(d),
        Number(h),
        Number(mi),
        Number(s)
      );
    }

    // Two-digit year, e.g. ESG's "26-05-16 07:54" (YY-MM-DD HH:mm).
    const shortYearMatch = trimmed.match(
      /^(\d{2})[-/](\d{1,2})[-/](\d{1,2})[ T]?(\d{1,2})?:?(\d{1,2})?:?(\d{1,2})?$/
    );
    if (shortYearMatch) {
      const [, yy, mo, d, h = "0", mi = "0", s = "0"] = shortYearMatch;
      return new Date(
        2000 + Number(yy),
        Number(mo) - 1,
        Number(d),
        Number(h),
        Number(mi),
        Number(s)
      );
    }

    const timeOnlyMatch = trimmed.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
    if (timeOnlyMatch) {
      const [, h, mi, s = "0"] = timeOnlyMatch;
      return new Date(1899, 11, 30, Number(h), Number(mi), Number(s));
    }

    const direct = new Date(trimmed.replace(" ", "T"));
    if (!isNaN(direct.getTime())) return direct;

    return null;
  }

  return null;
}

export function combineDateAndTime(dateRaw, timeRaw) {
  const timeParsed = parseCellDateTime(timeRaw);
  if (!timeParsed) return null;

  const looksTimeOnly = timeParsed.getFullYear() <= 1899;
  if (!looksTimeOnly) return timeParsed;

  const dateParsed = parseCellDateTime(dateRaw);
  if (!dateParsed) return null;

  return new Date(
    dateParsed.getFullYear(),
    dateParsed.getMonth(),
    dateParsed.getDate(),
    timeParsed.getHours(),
    timeParsed.getMinutes(),
    timeParsed.getSeconds()
  );
}

export function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isReportDate(value) {
  return value instanceof Date && Number.isFinite(value.getTime()) && value.getFullYear() > 1899;
}

function plausibleSourceDateTime(value) {
  if (typeof value !== "string") return true;
  const raw = value.trim();
  const time = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(raw);
  if (time) return Number(time[1]) < 24 && Number(time[2]) < 60 && Number(time[3] ?? 0) < 60;
  const date = /^(\d{2}|\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[ T])/.exec(raw);
  if (date) {
    const [, year, month, day] = date;
    const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
    const local = new Date(fullYear, Number(month) - 1, Number(day));
    const clock = /[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/.exec(raw);
    return local.getMonth() === Number(month) - 1 && local.getDate() === Number(day) &&
      (!clock || (Number(clock[1]) < 24 && Number(clock[2]) < 60 && Number(clock[3] ?? 0) < 60));
  }
  return !/^\d+$/.test(raw);
}

export function getSourceTimestamp(dateRaw, timestampRaw) {
  if (!plausibleSourceDateTime(timestampRaw)) return null;
  // The operational date parser also accepts time-only cells. A time-only
  // cell cannot supply the missing date for another time-only cell.
  const validDateRaw = plausibleSourceDateTime(dateRaw) ? dateRaw : undefined;
  const timestamp = combineDateAndTime(validDateRaw, timestampRaw);
  return isReportDate(timestamp) ? timestamp : null;
}

// Strict source datetime for the pass-through Empty Datetime output column
// (v2.0.0). The cell must carry its OWN calendar date and time: it is never
// completed with the report date, so a midnight-crossing weighing keeps its
// real date. Time-only, missing, or unparseable cells return null (blank
// output) — nothing is fabricated and no row is ever rejected because of it.
export function getSourceOwnDateTime(raw) {
  if (!plausibleSourceDateTime(raw)) return null;
  const parsed = parseCellDateTime(raw);
  return isReportDate(parsed) ? parsed : null;
}

export function getReportDate(dateRaw, timestamp) {
  const declaredDate = plausibleSourceDateTime(dateRaw) ? parseCellDateTime(dateRaw) : null;
  return isReportDate(declaredDate) ? declaredDate : timestamp;
}
