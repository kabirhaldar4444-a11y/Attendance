'use client';

import React from 'react';
import { Clock, Building2, PieChart as PieIcon } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';

export function DashboardCharts({
  trend,
  deptBreakdown,
  pieDistribution,
}: {
  trend: { date: string; present: number; late: number; leave: number }[];
  deptBreakdown: {
    id: string;
    name: string;
    code: string;
    totalEmployees: number;
    presentToday: number;
    rate: number;
  }[];
  pieDistribution: { name: string; value: number; color: string }[];
}) {
  const hasPieData = pieDistribution.some((item) => item.value > 0);
  const displayPie = hasPieData
    ? pieDistribution.filter((item) => item.value > 0)
    : [{ name: 'No Attendance Logged Yet', value: 1, color: 'rgba(148,163,184,0.35)' }];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="grid-2">
        <div className="glass-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>14-Day Attendance Trend</h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                Present vs Late Arrivals vs Leave
              </span>
            </div>
            <Clock size={18} color="var(--text-muted)" />
          </div>
          <div style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="date" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    background: 'rgba(255,255,255,0.95)',
                    border: '1px solid rgba(108,82,245,0.2)',
                    borderRadius: 12,
                    color: '#171923',
                  }}
                />
                <Area type="monotone" dataKey="present" stroke="#0d9466" fill="rgba(13,148,102,0.2)" />
                <Area type="monotone" dataKey="late" stroke="#c26d06" fill="rgba(245,158,11,0.18)" />
                <Area type="monotone" dataKey="leave" stroke="#6c52f5" fill="rgba(108,82,245,0.18)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Today&apos;s Workforce Pie Breakdown</h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                On-time, late, on leave & absent share
              </span>
            </div>
            <PieIcon size={18} color="var(--text-muted)" />
          </div>
          <div style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={displayPie}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={92}
                  paddingAngle={4}
                >
                  {displayPie.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    background: 'rgba(255,255,255,0.95)',
                    border: '1px solid rgba(108,82,245,0.2)',
                    borderRadius: 12,
                    color: '#171923',
                  }}
                />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="glass-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Department Attendance Today</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Headcount vs checked-in employees across departments
            </span>
          </div>
          <Building2 size={18} color="var(--text-muted)" />
        </div>
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={deptBreakdown}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
              <XAxis dataKey="code" stroke="var(--text-muted)" fontSize={11} />
              <YAxis stroke="var(--text-muted)" fontSize={11} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  background: 'rgba(255,255,255,0.95)',
                  border: '1px solid rgba(108,82,245,0.2)',
                  borderRadius: 12,
                  color: '#171923',
                }}
              />
              <Bar dataKey="presentToday" name="Present" fill="#6c52f5" radius={[8, 8, 0, 0]} />
              <Bar dataKey="totalEmployees" name="Total" fill="rgba(78,205,196,0.38)" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
