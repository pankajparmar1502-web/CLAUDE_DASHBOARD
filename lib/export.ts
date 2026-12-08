"use client";

/** One Excel / CSV / PDF behaviour for every screen. */
export type ExportTable = {
  title: string;
  name: string;
  columns: string[];
  rows: (string | number)[][];
  summary?: (string | number)[][];
};

const PDF_ROW_LIMIT = 5000;

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Stop a spreadsheet treating a text cell that starts with = + - @ as a formula. */
export function safeCell(value: string | number): string | number {
  if (typeof value === "number") return value;
  return /^[=+\-@\t\r]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
}

export function exportCsv(table: ExportTable) {
  const esc = (v: string | number) => `"${String(safeCell(v)).replace(/"/g, '""')}"`;
  const lines: string[] = [];
  for (const row of table.summary ?? []) lines.push(row.map(esc).join(","));
  if (table.summary?.length) lines.push("");
  lines.push(table.columns.map(esc).join(","));
  for (const row of table.rows) lines.push(row.map(esc).join(","));
  download(new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" }), `${table.name}.csv`);
}

export async function exportXlsx(table: ExportTable) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const data = [table.columns, ...table.rows.map((r) => r.map(safeCell))];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), "Data");
  if (table.summary?.length) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(table.summary), "Report");
  }
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  download(
    new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${table.name}.xlsx`,
  );
}

export async function exportPdf(table: ExportTable) {
  if (table.rows.length > PDF_ROW_LIMIT) {
    throw new Error(`${table.rows.length.toLocaleString("en-IN")} rows is too many for a PDF. Take the Excel file, or narrow the filter.`);
  }
  const { jsPDF } = await import("jspdf");
  const autoTableModule = await import("jspdf-autotable");
  const autoTable = (autoTableModule.default ?? autoTableModule) as unknown as (
    doc: unknown, options: Record<string, unknown>,
  ) => void;

  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.setFontSize(13);
  doc.text(table.title, 40, 34);

  let startY = 48;
  if (table.summary?.length) {
    autoTable(doc, { startY, body: table.summary.map((r) => r.map(String)), styles: { fontSize: 8 }, theme: "plain" });
    const after = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    startY = (after ?? startY) + 12;
  }
  autoTable(doc, {
    startY,
    head: [table.columns],
    body: table.rows.map((r) => r.map((c) => String(c).slice(0, 70))),
    styles: { fontSize: 6.5, cellPadding: 2 },
    headStyles: { fillColor: [26, 84, 58] },
    theme: "grid",
  });
  doc.save(`${table.name}.pdf`);
}
