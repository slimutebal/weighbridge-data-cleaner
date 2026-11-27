// Source units are whole kg for HYNC/SLNC and hundredths of a tonne for ESG.
// Clean values are already in tonnes. This boundary is independent of D010.
export function tonnagePrecision(profile) {
  return profile === "ESG" ? 2 : 3;
}

export function parseWeight(value, decimalPlaces) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match) return null;
  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > decimalPlaces) return null;
  const units = BigInt(whole + fraction.padEnd(decimalPlaces, "0"));
  return sign === "-" ? -units : units;
}

export function cleanNet(value, profile) {
  const precision = tonnagePrecision(profile);
  const units = parseWeight(value, profile === "ESG" ? 2 : 0);
  if (units === null) return null;
  const tonnes = Number(units) / 10 ** precision;
  // If Excel text contains more digits than a numeric output can retain,
  // report an unquantifiable emission instead of publishing a rounded Net.
  return parseWeight(tonnes, precision) === units ? tonnes : null;
}

export function formatUnits(units, precision, separator = ".", signed = false) {
  const absolute = (units < 0n ? -units : units).toString().padStart(precision + 1, "0");
  const sign = units < 0n ? "-" : signed && units > 0n ? "+" : "";
  return sign + absolute.slice(0, -precision) + separator + absolute.slice(-precision);
}
