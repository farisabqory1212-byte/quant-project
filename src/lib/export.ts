/** CSV + PDF export helpers. jspdf loads lazily (~100 KB chunk) only when
 *  the user actually exports a PDF; CSV is dependency-free. */

export function downloadCsv(filename: string, header: string[], rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    if (v == null) return "";
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))];
  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export interface PdfTable {
  title?: string;
  header: string[];
  rows: (string | number | null)[][];
}

/** Structured PDF report: heading, meta line, one table per section. */
export async function exportPdf(
  filename: string,
  meta: { title: string; subtitle?: string; generatedAt?: string },
  sections: PdfTable[],
) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  let y = M;

  const ensure = (need: number) => {
    if (y + need > H - M) {
      doc.addPage();
      y = M;
    }
  };

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(meta.title, M, y + 12);
  y += 26;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110);
  if (meta.subtitle) {
    doc.text(meta.subtitle, M, y);
    y += 12;
  }
  doc.text(meta.generatedAt ?? new Date().toISOString().slice(0, 16).replace("T", " "), M, y);
  doc.setTextColor(0);
  y += 18;

  for (const section of sections) {
    ensure(30);
    if (section.title) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(section.title, M, y);
      y += 16;
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    const cols = section.header.length;
    const colW = (W - 2 * M) / Math.max(cols, 1);
    // header row
    doc.setTextColor(70);
    section.header.forEach((h, i) => doc.text(String(h).slice(0, 20), M + i * colW, y));
    doc.setDrawColor(200);
    doc.line(M, y + 4, W - M, y + 4);
    y += 14;
    doc.setTextColor(0);
    for (const row of section.rows) {
      ensure(12);
      row.forEach((cell, i) => {
        const s = cell == null ? "-" : String(cell).slice(0, 22);
        doc.text(s, M + i * colW, y);
      });
      y += 12;
    }
    y += 12;
  }

  doc.save(filename);
}
