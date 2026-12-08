"use client";
import { useState } from "react";
import { FileSpreadsheet, FileText, FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exportCsv, exportPdf, exportXlsx, type ExportTable } from "@/lib/export";

/**
 * Saves exactly what is on screen after filters - not just the visible page.
 * Every table in the app uses this, so the files always behave the same.
 */
export function ExportButtons({ build, disabled, withCsv = false }: {
  build: () => ExportTable; disabled?: boolean; withCsv?: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "xlsx" | "csv" | "pdf") {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      const table = build();
      if (!table.rows.length) throw new Error("There is nothing to save with these filters.");
      if (kind === "xlsx") await exportXlsx(table);
      else if (kind === "csv") exportCsv(table);
      else await exportPdf(table);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The download failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {error ? <span className="max-w-72 text-[11px] text-danger">{error}</span> : null}
      <Button size="sm" variant="excel" disabled={disabled || !!busy} onClick={() => run("xlsx")}>
        <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
        {busy === "xlsx" ? "Saving…" : "Excel"}
      </Button>
      {withCsv ? (
        <Button size="sm" variant="outline" disabled={disabled || !!busy} onClick={() => run("csv")}>
          <FileDown className="h-4 w-4" strokeWidth={1.75} />
          {busy === "csv" ? "Saving…" : "CSV"}
        </Button>
      ) : null}
      <Button size="sm" variant="pdf" disabled={disabled || !!busy} onClick={() => run("pdf")}>
        <FileText className="h-4 w-4" strokeWidth={1.75} />
        {busy === "pdf" ? "Saving…" : "PDF"}
      </Button>
    </div>
  );
}
