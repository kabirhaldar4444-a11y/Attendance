import { format } from 'date-fns';
import type { AttendanceRecord } from '@/types/database';

export interface AttendanceTemplateRow {
  'S/No': number;
  Date: string;
  Team: string;
  Name: string;
  'Login Hour': string;
  Attendence: string;
  'Task Assigned': string;
}

export function formatSheetDate(workDate: string): string {
  if (!workDate) return '';
  const dt = new Date(`${workDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return workDate;
  return format(dt, 'd/M/yyyy');
}

export function formatLoginHourDisplay(
  record: Pick<AttendanceRecord, 'working_minutes' | 'check_in_at' | 'check_out_at'>
): string {
  const mins = Math.max(0, Number(record.working_minutes) || 0);
  if (mins > 0) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${m}m`;
  }
  if (record.check_in_at && !record.check_out_at) {
    const startMs = new Date(record.check_in_at).getTime();
    if (!Number.isNaN(startMs)) {
      const elapsed = Math.max(0, Math.floor((Date.now() - startMs) / 60000));
      const h = Math.floor(elapsed / 60);
      const m = elapsed % 60;
      return `${h}h ${m}m (Live)`;
    }
  }
  return '';
}

export function formatAttendanceUpper(status: string): string {
  return String(status || 'absent').replace(/_/g, ' ').toUpperCase();
}

export function getTaskAssignedText(record: Pick<AttendanceRecord, 'task_assigned' | 'notes'>): string {
  return (record.task_assigned || record.notes || '').replace(/\r\n/g, '\n').trim();
}

export function buildAttendanceTemplateRows(records: AttendanceRecord[]): AttendanceTemplateRow[] {
  return records.map((r, idx) => {
    const emp = r.employees;
    const prof = emp && (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles);
    return {
      'S/No': idx + 1,
      Date: formatSheetDate(r.work_date),
      Team: r.departments?.name || 'Unassigned',
      Name: prof?.full_name || '—',
      'Login Hour': formatLoginHourDisplay(r),
      Attendence: formatAttendanceUpper(r.status),
      'Task Assigned': getTaskAssignedText(r),
    };
  });
}

export async function exportAttendanceTemplateFile(
  records: AttendanceRecord[],
  filenameBase: string,
  fileType: 'csv' | 'xlsx' = 'xlsx'
) {
  const rows = buildAttendanceTemplateRows(records);

  if (fileType === 'csv') {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'AttendanceReport');
    XLSX.writeFile(wb, `${filenameBase}.csv`);
    return;
  }

  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('AttendanceReport');

  sheet.columns = [
    { header: 'S/No', key: 'S/No', width: 8 },
    { header: 'Date', key: 'Date', width: 13 },
    { header: 'Team', key: 'Team', width: 26 },
    { header: 'Name', key: 'Name', width: 24 },
    { header: 'Login Hour', key: 'Login Hour', width: 18 },
    { header: 'Attendence', key: 'Attendence', width: 15 },
    { header: 'Task Assigned', key: 'Task Assigned', width: 86 },
  ];

  const thinBorder = {
    top: { style: 'thin' as const, color: { argb: 'FF94A3B8' } },
    left: { style: 'thin' as const, color: { argb: 'FF94A3B8' } },
    bottom: { style: 'thin' as const, color: { argb: 'FF94A3B8' } },
    right: { style: 'thin' as const, color: { argb: 'FF94A3B8' } },
  };

  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10, name: 'Calibri' };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE2E8F0' },
    };
  });

  rows.forEach((rowObj) => {
    // Normalize newlines so Excel wraps line-by-line (bullets / numbered steps stay one below another)
    const normalizedTask = (rowObj['Task Assigned'] || '').replace(/\r?\n/g, '\n');
    const addedRow = sheet.addRow({
      ...rowObj,
      'Task Assigned': normalizedTask,
    });

    const lines = normalizedTask
      ? normalizedTask
          .split('\n')
          .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 80)), 0)
      : 1;
    addedRow.height = Math.min(409, Math.max(22, lines * 14.5 + 8));

    addedRow.eachCell((cell) => {
      cell.font = { size: 10, name: 'Calibri' };
      cell.border = thinBorder;
      cell.alignment = {
        wrapText: true,
        vertical: 'middle',
        horizontal: 'left',
      };
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenameBase}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
