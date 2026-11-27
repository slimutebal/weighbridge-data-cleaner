export async function readWorkbook(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: true, sheetStubs: true });

  const sheets = workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    const range = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]) : null;
    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      raw: true,
      defval: "",
      blankrows: true,
    });
    // SheetJS's array conversion omits some error cells and uncached formulas.
    // Keep their presence and evidence without treating them as valid values.
    if (range) {
      for (const address of Object.keys(sheet)) {
        if (address.startsWith("!")) continue;
        const cell = sheet[address];
        if (cell.t !== "e" && !(cell.f && (cell.v == null || cell.t === "z"))) continue;
        const { r, c } = XLSX.utils.decode_cell(address);
        const row = rows[r - range.s.r];
        if (row && c >= range.s.c) row[c - range.s.c] = { error: cell.w, formula: cell.f };
      }
    }
    return { name, rows, firstExcelRow: (range?.s.r ?? 0) + 1 };
  });

  return { fileName: file.name, sheets };
}
