'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { format, subDays } from 'date-fns';
import { Download, Printer, FileSpreadsheet, FileText, Search } from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, Pagination, Skeleton } from '@/components/ui/EmptyState';
import { useDebounce } from '@/hooks/useDebounce';
import { TaskAssignedHoverCell } from '@/components/attendance/TaskAssignedHoverCell';
import {
  buildAttendanceTemplateRows,
  exportAttendanceTemplateFile,
  formatLoginHourDisplay,
  formatSheetDate,
  getTaskAssignedText,
} from '@/lib/attendance-export';
import type { AttendanceRecord, Department } from '@/types/database';

export function ReportsManager() {
  const [reportType, setReportType] = useState('monthly');
  const [startDate, setStartDate] = useState(format(subDays(new Date(), 30), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [departmentId, setDepartmentId] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 400);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/departments')
      .then((r) => r.json())
      .then((d) => setDepartments(d.departments ?? []))
      .catch(() => {});
  }, []);

  const loadReport = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          type: reportType,
          startDate,
          endDate,
          page: String(page),
          pageSize: '25',
        });
        if (departmentId) qs.set('departmentId', departmentId);
        if (debouncedSearch.trim()) qs.set('q', debouncedSearch.trim());

        const repRes = await fetch(`/api/reports?${qs.toString()}`, {
          cache: 'no-store',
          signal,
        });
        const repJson = await repRes.json();
        setRecords(repJson.records ?? []);
        setTotalPages(repJson.totalPages ?? 1);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      } finally {
        setLoading(false);
      }
    },
    [reportType, startDate, endDate, departmentId, debouncedSearch, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadReport(controller.signal);
    return () => controller.abort();
  }, [loadReport]);

  const fetchAllRawRowsForExport = async (): Promise<AttendanceRecord[]> => {
    const qs = new URLSearchParams({
      type: reportType,
      startDate,
      endDate,
      all: 'true',
    });
    if (departmentId) qs.set('departmentId', departmentId);
    if (debouncedSearch.trim()) qs.set('q', debouncedSearch.trim());

    const res = await fetch(`/api/reports?${qs.toString()}`);
    const json = await res.json();
    return (json.records ?? records) as AttendanceRecord[];
  };

  const exportCsvOrExcel = async (type: 'csv' | 'xlsx') => {
    const rawList = await fetchAllRawRowsForExport();
    await exportAttendanceTemplateFile(rawList, `attendance_${reportType}_${startDate}`, type);
  };

  const exportPdf = async () => {
    const [{ default: jsPDF }, { default: autoTable }, rawList] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
      fetchAllRawRowsForExport(),
    ]);
    const templateRows = buildAttendanceTemplateRows(rawList);
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.text(`PulseAttend Report (${reportType.toUpperCase()})`, 14, 15);
    doc.setFontSize(9);
    doc.text(`Period: ${startDate} to ${endDate}`, 14, 21);

    const rows = templateRows.map((r) => [
      String(r['S/No']),
      r.Date,
      r.Team,
      r.Name,
      r['Login Hour'],
      r.Attendence,
      r['Task Assigned'],
    ]);

    autoTable(doc, {
      startY: 26,
      head: [['S/No', 'Date', 'Team', 'Name', 'Login Hour', 'Attendence', 'Task Assigned']],
      body: rows,
      styles: { fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' },
      columnStyles: {
        0: { cellWidth: 14 },
        1: { cellWidth: 22 },
        2: { cellWidth: 38 },
        3: { cellWidth: 34 },
        4: { cellWidth: 24 },
        5: { cellWidth: 24 },
        6: { cellWidth: 'auto' },
      },
    });
    doc.save(`attendance_${reportType}_${startDate}.pdf`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>Reports & Analytics</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Export enterprise attendance reports to CSV, Excel, PDF, or Print
          </p>
        </div>

        <div className="no-print" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => exportCsvOrExcel('csv')}>
            <Download size={14} /> CSV
          </button>
          <button type="button" className="btn btn-aqua btn-sm" onClick={() => exportCsvOrExcel('xlsx')}>
            <FileSpreadsheet size={14} /> Excel
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={exportPdf}>
            <FileText size={14} /> PDF
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
            <Printer size={14} /> Print
          </button>
        </div>
      </div>

      <div className="glass-card no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: 280 }}>
          <Search size={15} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            className="form-input"
            style={{ paddingLeft: 38 }}
            placeholder="Search employee..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>

        <select
          className="form-select"
          style={{ width: 'auto' }}
          value={reportType}
          onChange={(e) => {
            setPage(1);
            setReportType(e.target.value);
          }}
        >
          <option value="daily">Daily Report</option>
          <option value="weekly">Weekly Report</option>
          <option value="monthly">Monthly Report</option>
          <option value="late">Late Arrival Report</option>
          <option value="early">Early Departure Report</option>
          <option value="overtime">Overtime Report</option>
          <option value="absent">Absenteeism Report</option>
        </select>

        <input
          type="date"
          className="form-input"
          style={{ width: 'auto' }}
          value={startDate}
          onChange={(e) => {
            setPage(1);
            setStartDate(e.target.value);
          }}
        />
        <input
          type="date"
          className="form-input"
          style={{ width: 'auto' }}
          value={endDate}
          onChange={(e) => {
            setPage(1);
            setEndDate(e.target.value);
          }}
        />

        <select
          className="form-select"
          style={{ width: 'auto' }}
          value={departmentId}
          onChange={(e) => {
            setPage(1);
            setDepartmentId(e.target.value);
          }}
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>

      <div className="glass-card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} height={40} />
            ))}
          </div>
        ) : records.length === 0 ? (
          <EmptyState title="No report records" description="Try widening your date range or selecting a different report type." />
        ) : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>S/No</th>
                  <th>Date</th>
                  <th>Team</th>
                  <th>Name</th>
                  <th>Login Hour</th>
                  <th>Attendence</th>
                  <th>Task Assigned</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r, index) => {
                  const emp = r.employees;
                  const prof = emp && (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles);
                  const serialNo = (page - 1) * 25 + index + 1;
                  return (
                    <tr key={r.id}>
                      <td>{serialNo}</td>
                      <td>{formatSheetDate(r.work_date)}</td>
                      <td>{r.departments?.name || 'Unassigned'}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{prof?.full_name || '—'}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{emp?.employee_code}</div>
                      </td>
                      <td>{formatLoginHourDisplay(r) || '—'}</td>
                      <td><StatusBadge value={r.status} /></td>
                      <td>
                        <TaskAssignedHoverCell
                          taskText={getTaskAssignedText(r)}
                          title={`${prof?.full_name || 'Employee'} · ${formatSheetDate(r.work_date)}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
    </div>
  );
}
