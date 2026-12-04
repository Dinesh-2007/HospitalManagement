import type { ResourceReportResponseDto } from "@/lib/api";
import { formatDateOnly, formatDateTime } from "@/lib/date-format";

type TableExportSpec = {
  title: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  totalsRow?: Array<string | number>;
  landscape?: boolean;
};

function buildReportTableSpec(report: ResourceReportResponseDto): TableExportSpec {
  switch (report.reportType) {
    case "daily-duty": {
      const headers = [
        "Duty Date",
        "Department",
        "Shift",
        "Timings",
        "Staff ID",
        "Staff Name",
        "Category",
        "Roster Status",
        "Scheduled Hrs",
      ];
      const rows = report.dailyDutyRows.map((r) => [
        formatDateOnly(r.dutyDate),
        r.departmentName,
        r.entryType === "WEEKLY_OFF" ? "OFF (Weekly Off)" : `${r.shiftCode ?? ""} - ${r.shiftName ?? ""}`,
        r.entryType === "SHIFT" ? `${r.startTime ?? ""}–${r.endTime ?? ""}${r.isOvernight ? " (+1d)" : ""}` : "—",
        r.staffCode,
        r.staffName,
        r.categoryName,
        r.conflictFlag ? `${r.rosterStatus} (Conflict)` : r.rosterStatus,
        Number((r.durationMinutes / 60).toFixed(2)),
      ]);
      const totalHrs = rows.reduce((s, r) => s + Number(r[8] || 0), 0);
      return {
        title: "Daily Duty Report",
        headers,
        rows,
        totalsRow: ["Total", `${rows.length} duties`, "", "", "", "", "", "", Number(totalHrs.toFixed(2))],
        landscape: true,
      };
    }

    case "weekly-roster": {
      const headers = [
        "Staff ID",
        "Staff Name",
        "Category",
        "Department",
        ...report.dates.map((d) => formatDateOnly(d)),
        "Scheduled Hrs",
      ];
      const rows = report.weeklyRosterRows.map((r) => [
        r.staffCode,
        r.staffName,
        r.categoryName,
        r.departmentName,
        ...report.dates.map((d) => r.cells[d]?.label ?? "—"),
        r.totalScheduledHoursLabel,
      ]);
      const totalMin = report.weeklyRosterRows.reduce((s, r) => s + r.totalMinutes, 0);
      return {
        title: "Weekly Duty Roster Report",
        headers,
        rows,
        totalsRow: [
          "Total",
          `${rows.length} staff`,
          "",
          "",
          ...report.dates.map(() => ""),
          `${(totalMin / 60).toFixed(1)}h`,
        ],
        landscape: true,
      };
    }

    case "monthly-roster": {
      const shiftCodes = report.shiftLegend.map((s) => s.code);
      const headers = [
        "Staff ID",
        "Staff Name",
        "Category",
        "Dept",
        ...report.dates.map((d) => d.slice(8, 10)),
        ...shiftCodes,
        "Duties",
        "OFF",
        "Leave",
        "Sched Hrs",
      ];
      const rows = report.monthlyRosterRows.map((r) => [
        r.staffCode,
        r.staffName,
        r.categoryName,
        r.departmentName,
        ...report.dates.map((d) => r.days[d] ?? "—"),
        ...shiftCodes.map((c) => r.shiftCounts[c] ?? 0),
        r.totalDuties,
        r.weeklyOffCount,
        r.leaveCount,
        r.totalScheduledHours,
      ]);
      const sumDuties = report.monthlyRosterRows.reduce((s, r) => s + r.totalDuties, 0);
      const sumOff = report.monthlyRosterRows.reduce((s, r) => s + r.weeklyOffCount, 0);
      const sumLeave = report.monthlyRosterRows.reduce((s, r) => s + r.leaveCount, 0);
      const sumHrs = report.monthlyRosterRows.reduce((s, r) => s + r.totalScheduledHours, 0);
      return {
        title: "Monthly Duty Roster Report",
        headers,
        rows,
        totalsRow: [
          "Total",
          `${rows.length} staff`,
          "",
          "",
          ...report.dates.map(() => ""),
          ...shiftCodes.map((c) =>
            report.monthlyRosterRows.reduce((s, r) => s + (r.shiftCounts[c] ?? 0), 0),
          ),
          sumDuties,
          sumOff,
          sumLeave,
          Number(sumHrs.toFixed(2)),
        ],
        landscape: true,
      };
    }

    case "department-coverage": {
      const headers = [
        "Department",
        "Staff Category",
        "Shift",
        "Required",
        "Allocated",
        "Shortage",
        "Excess",
        "Coverage %",
        "Status",
      ];
      const rows = report.coverageRows.map((r) => [
        r.departmentName,
        r.categoryName,
        `${r.shiftCode} - ${r.shiftName}`,
        r.requiredPositions,
        r.allocatedPositions,
        r.shortage,
        r.excess,
        r.coveragePercent === null ? "N/A" : `${r.coveragePercent}%`,
        r.status.toUpperCase(),
      ]);
      const reqSum = report.coverageRows.reduce((s, r) => s + r.requiredPositions, 0);
      const allocSum = report.coverageRows.reduce((s, r) => s + r.allocatedPositions, 0);
      const shortSum = report.coverageRows.reduce((s, r) => s + r.shortage, 0);
      const excSum = report.coverageRows.reduce((s, r) => s + r.excess, 0);
      return {
        title: "Department Staffing Coverage Report",
        headers,
        rows,
        totalsRow: ["Total", "", "", reqSum, allocSum, shortSum, excSum, "", ""],
        landscape: false,
      };
    }

    case "staff-availability": {
      const headers = [
        "Staff ID",
        "Staff Name",
        "Category",
        "Primary Dept",
        "Status",
        "Assigned Shift",
        "Assigned Dept",
        "Leave",
      ];
      const rows = report.availabilitySummary.staffRecords.map((s) => [
        s.staffCode,
        s.staffName,
        s.categoryName,
        s.primaryDepartmentName,
        s.statusTag,
        s.assignedShiftLabel ?? "—",
        s.assignedDepartmentName ?? "—",
        s.leaveLabel ?? "—",
      ]);
      return {
        title: "Staff Availability Report",
        headers,
        rows,
        totalsRow: [
          "Summary",
          `Active: ${report.availabilitySummary.totalActiveStaff}`,
          `Avail: ${report.availabilitySummary.availableStaff}`,
          `Alloc: ${report.availabilitySummary.allocatedStaff}`,
          `Unalloc: ${report.availabilitySummary.unallocatedStaff}`,
          `Leave: ${report.availabilitySummary.staffOnLeave}`,
          `Off: ${report.availabilitySummary.staffOnWeeklyOff}`,
          "",
        ],
        landscape: true,
      };
    }

    case "leave": {
      const headers = [
        "Staff ID",
        "Staff Name",
        "Category",
        "Department",
        "Leave Type",
        "From",
        "To",
        "Days",
        "Affected Duties",
        "Replacement",
        "Status",
      ];
      const rows = report.leaveRows.map((l) => [
        l.staffCode,
        l.staffName,
        l.categoryName,
        l.departmentName,
        l.leaveTypeName,
        formatDateOnly(l.fromDate),
        formatDateOnly(l.toDate),
        l.durationDays,
        l.conflictingAssignments.length,
        l.replacementStatus,
        l.status,
      ]);
      return {
        title: "Staff Leave & Conflict Report",
        headers,
        rows,
        totalsRow: [
          "Total",
          `${rows.length} entries`,
          "",
          "",
          "",
          "",
          "",
          report.leaveRows.reduce((s, l) => s + l.durationDays, 0),
          report.leaveRows.reduce((s, l) => s + l.conflictingAssignments.length, 0),
          "",
          "",
        ],
        landscape: true,
      };
    }

    case "duty-hours": {
      const headers = [
        "Staff ID",
        "Staff Name",
        "Category",
        "Department",
        "Shift Count",
        "Scheduled Duty Hrs",
        "Scheduled Break Hrs",
        "Weekly Off",
        "Leave Days",
      ];
      const rows = report.dutyHoursRows.map((r) => [
        r.staffCode,
        r.staffName,
        r.categoryName,
        r.departmentName,
        r.assignedShiftCount,
        r.scheduledDutyHours,
        r.scheduledBreakHours,
        r.weeklyOffCount,
        r.leaveCount,
      ]);
      return {
        title: "Scheduled Duty Hours Report",
        headers,
        rows,
        totalsRow: [
          "Total",
          `${rows.length} staff`,
          "",
          "",
          report.dutyHoursRows.reduce((s, r) => s + r.assignedShiftCount, 0),
          Number(report.dutyHoursRows.reduce((s, r) => s + r.scheduledDutyHours, 0).toFixed(2)),
          Number(report.dutyHoursRows.reduce((s, r) => s + r.scheduledBreakHours, 0).toFixed(2)),
          report.dutyHoursRows.reduce((s, r) => s + r.weeklyOffCount, 0),
          report.dutyHoursRows.reduce((s, r) => s + r.leaveCount, 0),
        ],
        landscape: false,
      };
    }
  }
}

export async function exportResourceReportToPdf(
  report: ResourceReportResponseDto,
  appliedFiltersSummary: string,
): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const autoTableModule = await import("jspdf-autotable");
  const autoTable = autoTableModule.default;

  const spec = buildReportTableSpec(report);
  const doc = new jsPDF({
    orientation: spec.landscape ? "landscape" : "portrait",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 36;

  // Optional Logo (only if data URI or accessible same-origin image)
  if (report.hospital.logoUrl && report.hospital.logoUrl.startsWith("data:image")) {
    try {
      doc.addImage(report.hospital.logoUrl, "PNG", 36, y - 6, 36, 36);
    } catch {
      // Ignore invalid logo image
    }
  }

  const textX = report.hospital.logoUrl?.startsWith("data:image") ? 82 : 36;
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text(report.hospital.name, textX, y + 6);

  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  const contactLine = [report.hospital.address, report.hospital.phone, report.hospital.email]
    .filter(Boolean)
    .join(" · ");
  if (contactLine) {
    doc.text(contactLine, textX, y + 20);
  }

  y += 38;
  doc.setDrawColor(210, 214, 220);
  doc.line(36, y, pageWidth - 36, y);
  y += 18;

  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.text(
    `${spec.title}${report.includesDrafts ? " (Includes Draft Assignments)" : ""}`,
    36,
    y,
  );
  y += 14;

  doc.setFontSize(8.5);
  doc.setFont("helvetica", "normal");
  doc.text(
    `Period: ${formatDateOnly(report.fromDate)} to ${formatDateOnly(report.toDate)} (${report.timezone})`,
    36,
    y,
  );
  doc.text(
    `Generated By: ${report.generatedBy} · ${formatDateTime(report.generatedAt, report.timezone)}`,
    pageWidth - 36,
    y,
    { align: "right" },
  );
  y += 12;

  if (appliedFiltersSummary) {
    doc.text(`Filters: ${appliedFiltersSummary}`, 36, y);
    y += 12;
  }

  if (report.shiftLegend.length > 0) {
    const legendStr = `Shift Legend: ${report.shiftLegend.map((s) => `${s.code}=${s.name} (${s.timings})`).join(" | ")} | OFF=Weekly Off | L=Leave`;
    const wrappedLegend = doc.splitTextToSize(legendStr, pageWidth - 72);
    doc.text(wrappedLegend, 36, y);
    y += wrappedLegend.length * 10 + 4;
  }

  const bodyRows = spec.rows.map((row) => row.map((cell) => String(cell)));
  if (spec.totalsRow) {
    bodyRows.push(spec.totalsRow.map((c) => String(c)));
  }

  autoTable(doc, {
    startY: y,
    head: [spec.headers],
    body: bodyRows,
    margin: { left: 28, right: 28, top: 32, bottom: 32 },
    styles: {
      fontSize: report.reportType === "monthly-roster" ? 6 : 7.5,
      cellPadding: report.reportType === "monthly-roster" ? 2.5 : 4,
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: 255,
      fontStyle: "bold",
    },
    didParseCell: (data) => {
      if (spec.totalsRow && data.section === "body" && data.row.index === bodyRows.length - 1) {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = [241, 245, 249];
      }
    },
    didDrawPage: (data) => {
      const pageNum = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.text(
        `Page ${data.pageNumber} of ${pageNum}`,
        pageWidth - 28,
        doc.internal.pageSize.getHeight() - 14,
        { align: "right" },
      );
    },
  });

  doc.save(`${report.reportType}-${report.fromDate}-to-${report.toDate}.pdf`);
}

export async function exportResourceReportToExcel(
  report: ResourceReportResponseDto,
  appliedFiltersSummary: string,
): Promise<void> {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = report.generatedBy;
  workbook.created = new Date();

  const spec = buildReportTableSpec(report);
  const sheet = workbook.addWorksheet(spec.title.slice(0, 31));

  sheet.addRow([report.hospital.name]);
  sheet.getRow(1).font = { bold: true, size: 14 };
  if (report.hospital.address || report.hospital.phone) {
    sheet.addRow([
      [report.hospital.address, report.hospital.phone, report.hospital.email]
        .filter(Boolean)
        .join(" · "),
    ]);
  }
  sheet.addRow([
    `${spec.title}${report.includesDrafts ? " (Includes Drafts)" : ""}`,
  ]);
  sheet.addRow([
    `Period: ${report.fromDate} to ${report.toDate} (${report.timezone})`,
    `Generated By: ${report.generatedBy}`,
    `Generated At: ${formatDateTime(report.generatedAt, report.timezone)}`,
  ]);
  if (appliedFiltersSummary) {
    sheet.addRow([`Filters: ${appliedFiltersSummary}`]);
  }
  sheet.addRow([]);

  const headerRow = sheet.addRow(spec.headers);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF2563EB" },
    };
  });

  for (const row of spec.rows) {
    sheet.addRow(row);
  }
  if (spec.totalsRow) {
    const tRow = sheet.addRow(spec.totalsRow);
    tRow.font = { bold: true };
  }

  if (report.shiftLegend.length > 0) {
    sheet.addRow([]);
    sheet.addRow([
      "Shift Legend",
      ...report.shiftLegend.map((s) => `${s.code}: ${s.name} (${s.timings})`),
      "OFF: Weekly Off",
      "L: Leave",
    ]);
  }

  sheet.columns.forEach((col) => {
    col.width = 16;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${report.reportType}-${report.fromDate}-to-${report.toDate}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
