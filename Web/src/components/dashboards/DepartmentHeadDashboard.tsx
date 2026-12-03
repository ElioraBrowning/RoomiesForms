import { useState, useMemo, useEffect, useCallback } from 'react';
import type { StudentPlacement, SubmissionSummary } from '../../types';
import { INITIAL_PLACEMENTS } from '../../services/mockPlacements';
import DepartmentTaskCenter from './DepartmentTaskCenter';
import api, { readApiError } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useAccessibleModal } from '../../hooks/useAccessibleModal';
import { isDepartmentHeadUser } from '../../utils/roles';

const STORAGE_KEY = 'selu_dept_head_placements_v1';
const DEFAULT_VIEW_KEY = 'selu_dept_head_default_view';

export interface DepartmentHeadDashboardProps {
  standalone?: boolean;
}

export default function DepartmentHeadDashboard({ standalone = false }: DepartmentHeadDashboardProps = {}) {
  const { user } = useAuth();
  const canManageSync = isDepartmentHeadUser(user);
  const [placements, setPlacements] = useState<StudentPlacement[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('selu_cs_dept_placements_v1');
      return saved ? JSON.parse(saved) : INITIAL_PLACEMENTS;
    } catch {
      return INITIAL_PLACEMENTS;
    }
  });

  // Workspace View: 'overview' (Executive outcomes) or 'tasks' (Task Center)
  const [viewMode, setViewMode] = useState<'overview' | 'tasks'>(() => {
    try {
      const saved = localStorage.getItem(DEFAULT_VIEW_KEY);
      return saved === 'tasks' ? 'tasks' : 'overview';
    } catch {
      return 'overview';
    }
  });

  // Controls
  const [showRoster, setShowRoster] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<StudentPlacement | null>(null);

  // Sync & live queue state
  const [sheetInput, setSheetInput] = useState('');
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState<number>(0);

  const loadLiveQueueCount = useCallback(async () => {
    try {
      const res = await api.get<SubmissionSummary[]>('/submissions');
      const items = Array.isArray(res.data) ? res.data : [];
      const pending = items.filter(
        (s) => s.status !== 'Approved' && s.status !== 'Completed' && s.status !== 'Awaiting Employer'
      );
      setPendingCount(pending.length);
    } catch {
      setPendingCount(0);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get<SubmissionSummary[]>('/submissions')
      .then((res) => {
        if (!active) return;
        const items = Array.isArray(res.data) ? res.data : [];
        const pending = items.filter(
          (s) => s.status !== 'Approved' && s.status !== 'Completed' && s.status !== 'Awaiting Employer'
        );
        setPendingCount(pending.length);
      })
      .catch(() => {
        if (active) setPendingCount(0);
      });
    return () => {
      active = false;
    };
  }, []);

  const closeStudentModal = useCallback(() => setSelectedStudent(null), []);
  const closeSyncModal = useCallback(() => setShowSyncModal(false), []);
  const studentModalRef = useAccessibleModal(Boolean(selectedStudent), closeStudentModal);
  const syncModalRef = useAccessibleModal(showSyncModal, closeSyncModal);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(placements));
    } catch (e) {
      console.error(e);
    }
  }, [placements]);

  // High-level aggregates
  const summary = useMemo(() => {
    const total = placements.length;
    if (total === 0) {
      return { total: 0, avgPay: 0, avgGpa: 0, topEmployer: 'None', topEmployerCount: 0 };
    }

    const avgPay = placements.reduce((acc, p) => acc + p.hourlyPay, 0) / total;
    const avgGpa = placements.reduce((acc, p) => acc + p.gpa, 0) / total;

    const counts: Record<string, number> = {};
    placements.forEach((p) => {
      counts[p.companyName] = (counts[p.companyName] || 0) + 1;
    });

    let topEmployer = '';
    let topEmployerCount = 0;
    Object.entries(counts).forEach(([company, count]) => {
      if (count > topEmployerCount) {
        topEmployer = company;
        topEmployerCount = count;
      }
    });

    return { total, avgPay, avgGpa, topEmployer, topEmployerCount };
  }, [placements]);

  // Top 5 Employers
  const topEmployers = useMemo(() => {
    const counts: Record<string, { count: number; avgPay: number; totalPay: number }> = {};
    placements.forEach((p) => {
      if (!counts[p.companyName]) {
        counts[p.companyName] = { count: 0, avgPay: 0, totalPay: 0 };
      }
      counts[p.companyName].count += 1;
      counts[p.companyName].totalPay += p.hourlyPay;
    });

    return Object.entries(counts)
      .map(([company, data]) => ({
        company,
        count: data.count,
        avgPay: data.totalPay / data.count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [placements]);

  // Average pay by class rank
  const payByClass = useMemo(() => {
    const ranks = ['Graduate', 'Senior', 'Junior', 'Sophomore'] as const;
    return ranks
      .map((rank) => {
        const matches = placements.filter((p) => p.classification === rank);
        if (matches.length === 0) return null;
        const avg = matches.reduce((acc, p) => acc + p.hourlyPay, 0) / matches.length;
        return { rank, count: matches.length, avgPay: avg };
      })
      .filter(Boolean) as { rank: string; count: number; avgPay: number }[];
  }, [placements]);

  // Search filtered roster (only computed when roster is open)
  const filteredRoster = useMemo(() => {
    if (!searchQuery.trim()) return placements;
    const q = searchQuery.toLowerCase();
    return placements.filter(
      (p) =>
        p.studentName.toLowerCase().includes(q) ||
        p.companyName.toLowerCase().includes(q) ||
        p.wNumber.toLowerCase().includes(q) ||
        p.roleTitle.toLowerCase().includes(q)
    );
  }, [placements, searchQuery]);

  const handlePrint = () => {
    window.print();
  };

  const handleSyncSubmit = async () => {
    const trimmed = sheetInput.trim();

    // If it's a CSV or text block with header + rows
    const lines = trimmed ? trimmed.split('\n') : [];
    if (lines.length > 1) {
      try {
        const parsed: StudentPlacement[] = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
          if (cols.length >= 4) {
            parsed.push({
              id: `sync-${i}-${Date.now()}`,
              studentName: cols[0] || `Student ${i}`,
              wNumber: cols[1] || `W000000${i}`,
              email: `${(cols[0] || 'student').toLowerCase().replace(/\s+/g, '.')}@southeastern.edu`,
              classification: (cols[2] as any) || 'Senior',
              gpa: parseFloat(cols[3]) || 0,
              companyName: cols[4] || 'Partner Company',
              companyLocation: 'Hammond / Baton Rouge, LA',
              industrySector: 'Technology',
              roleTitle: cols[5] || 'Intern',
              roleDuties: 'Student internship duties recorded.',
              hourlyPay: parseFloat(cols[6]) || 0,
              semester: cols[7] || 'Current Term',
              supervisorName: cols[8] || '—',
              supervisorEmail: cols[9] || '',
              status: 'Approved',
            });
          }
        }
        if (parsed.length > 0) {
          setPlacements(parsed);
          setSyncStatus(`Updated with ${parsed.length} student records from CSV.`);
          return;
        }
      } catch {
        setSyncStatus('Could not parse CSV rows. Please check the format and try again.');
        return;
      }
    }

    setSyncing(true);
    setSyncStatus('Refreshing from live Google Sheet backend...');
    try {
      const [subsRes] = await Promise.all([
        api.get<SubmissionSummary[]>('/submissions/reviewed'),
        loadLiveQueueCount(),
      ]);
      const reviewed = Array.isArray(subsRes.data) ? subsRes.data : [];
      setSyncStatus(`Synced with live Google Sheet (${reviewed.length} reviewed submissions, ${pendingCount} pending).`);
    } catch (err) {
      setSyncStatus(readApiError(err, 'Could not reach the live Google Sheet backend.').message);
    } finally {
      setSyncing(false);
    }
  };

  const handleReset = () => {
    setPlacements(INITIAL_PLACEMENTS);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('selu_cs_dept_placements_v1');
    setShowSyncModal(false);
  };

  // If Department Head is in Task Center mode
  if (viewMode === 'tasks' && !standalone) {
    return (
      <div className="dept-simple-page">
        {/* Workspace Mode Tabs */}
        <div className="dept-workspace-nav" role="tablist" aria-label="Department Head workspaces">
          <button
            type="button"
            role="tab"
            aria-selected={false}
            className="dept-workspace-tab"
            onClick={() => setViewMode('overview')}
          >
            Executive Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={true}
            className="dept-workspace-tab is-active"
            onClick={() => setViewMode('tasks')}
          >
            Task Center &amp; Approvals
          </button>
        </div>

        <DepartmentTaskCenter
          onSwitchToOverview={() => setViewMode('overview')}
        />
      </div>
    );
  }

  return (
    <div className="dept-simple-page">
      {/* Workspace Mode Tabs */}
      {!standalone && (
        <div className="dept-workspace-nav" role="tablist" aria-label="Department Head workspaces">
          <button
            type="button"
            role="tab"
            aria-selected={true}
            className="dept-workspace-tab is-active"
            onClick={() => setViewMode('overview')}
          >
            Executive Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={false}
            className="dept-workspace-tab"
            onClick={() => setViewMode('tasks')}
          >
            Task Center &amp; Approvals
          </button>
        </div>
      )}

      {/* =========================================================================
          PRINT LETTERHEAD (Only visible when printing / Save as PDF)
          ========================================================================= */}
      <div className="dept-print-only">
        <div className="dept-print-title-block">
          <h2>SOUTHEASTERN LOUISIANA UNIVERSITY</h2>
          <h3>
            {standalone
              ? 'Department of Computer Science · Program Outcomes'
              : 'Department of Computer Science · Office of the Department Head'}
          </h3>
          <p>Internship &amp; Industry Placement Brief — Academic Year 2026-2027</p>
        </div>
        <hr />
      </div>

      {/* =========================================================================
          CLEAN, CALM HEADER (Minimal & dignified)
          ========================================================================= */}
      <header className="dept-simple-header">
        <div>
          <span className="dept-simple-kicker">
            {standalone
              ? 'Department of Computer Science · Program Outcomes'
              : 'Department of Computer Science · Office of the Department Head'}
          </span>
          <h1 className="dept-simple-title">
            {standalone ? 'Computer Science Placement & Program Outcomes' : 'Department Head Review & Analytics Console'}
          </h1>
          <p className="dept-simple-sub">
            {standalone
              ? 'Program outcomes, employer hiring metrics, and internship compensation brief.'
              : <>Executive summary for <strong>{user?.fullName || 'Department Head'}, {user?.roles?.includes('Admin') ? 'CS Department Admin' : 'Department Head'}</strong></>}
          </p>
        </div>

        <div className="dept-simple-actions">
          {canManageSync && (
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={() => setShowSyncModal(true)}
            >
              Sync Google Sheet
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-small"
            onClick={handlePrint}
          >
            Print 1-Page Summary
          </button>
        </div>
      </header>

      {/* =========================================================================
          QUIET ACTION ITEM (Links to Task Center)
          ========================================================================= */}
      {!standalone && pendingCount > 0 && (
        <div className="dept-quiet-bar">
          <span>
            You have {pendingCount} student internship {pendingCount === 1 ? 'form' : 'forms'} ready for review and CMPS 4000 approval.
          </span>
          <button
            type="button"
            className="btn btn-link dept-quiet-link"
            onClick={() => setViewMode('tasks')}
          >
            Open Task Center →
          </button>
        </div>
      )}

      {/* =========================================================================
          THE 4 CORE NUMBERS (Clear, large, zero clutter)
          ========================================================================= */}
      <section className="dept-stat-row">
        <div className="dept-stat-box">
          <span className="dept-stat-label">Students Placed</span>
          <span className="dept-stat-num">{summary.total}</span>
          <span className="dept-stat-hint">Active internships</span>
        </div>

        <div className="dept-stat-box">
          <span className="dept-stat-label">Average Pay</span>
          <span className="dept-stat-num">${summary.avgPay.toFixed(2)}<span className="dept-stat-unit">/hr</span></span>
          <span className="dept-stat-hint">Hourly compensation</span>
        </div>

        <div className="dept-stat-box">
          <span className="dept-stat-label">Top Hiring Partner</span>
          <span className="dept-stat-num text-truncate">{summary.topEmployer}</span>
          <span className="dept-stat-hint">{summary.topEmployerCount} students hired</span>
        </div>

        <div className="dept-stat-box">
          <span className="dept-stat-label">Average GPA</span>
          <span className="dept-stat-num">{summary.avgGpa.toFixed(2)}</span>
          <span className="dept-stat-hint">Cohort academic standing</span>
        </div>
      </section>

      {/* =========================================================================
          TWO SIMPLE EXECUTIVE SUMMARY CARDS
          ========================================================================= */}
      <section className="dept-two-col">
        {/* Top Employers */}
        <div className="dept-clean-card">
          <h2 className="dept-card-heading">Top Employer Partners</h2>
          <p className="dept-card-subtext">Companies employing the highest number of Southeastern interns.</p>

          <ul className="dept-simple-list">
            {topEmployers.map((emp) => (
              <li key={emp.company} className="dept-list-row">
                <span className="dept-row-name">{emp.company}</span>
                <span className="dept-row-meta">
                  <strong>{emp.count} {emp.count === 1 ? 'student' : 'students'}</strong>
                  <span className="dept-dot">·</span>
                  avg ${emp.avgPay.toFixed(2)}/hr
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Wage by Classification */}
        <div className="dept-clean-card">
          <h2 className="dept-card-heading">Compensation by Class Rank</h2>
          <p className="dept-card-subtext">Average hourly earnings as students progress toward graduation.</p>

          <ul className="dept-simple-list">
            {payByClass.map((c) => (
              <li key={c.rank} className="dept-list-row">
                <span className="dept-row-name">{c.rank} ({c.count})</span>
                <span className="dept-row-meta">
                  <strong>${c.avgPay.toFixed(2)}/hr</strong>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* =========================================================================
          STUDENT DIRECTORY / ROSTER (Hidden by default to avoid cognitive overload)
          ========================================================================= */}
      <section className="dept-roster-section">
        <div className="dept-roster-trigger-card">
          <div className="dept-trigger-text">
            <h3>Student Placement Directory</h3>
            <p>
              Looking for a specific student, GPA, or employer record? The full directory is kept tucked away so your overview stays clean.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowRoster((prev) => !prev)}
          >
            {showRoster ? 'Hide Student List' : `Browse Student Directory (${placements.length})`}
          </button>
        </div>

        {/* EXPANDED ROSTER (Only visible when clicked) */}
        {showRoster && (
          <div className="dept-roster-expanded">
            <div className="dept-roster-search-bar">
              <input
                type="search"
                className="input"
                placeholder="Search by student name, W#, company, or role..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
              <span className="dept-roster-count">{filteredRoster.length} students found</span>
            </div>

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Class &amp; GPA</th>
                    <th scope="col">Employer</th>
                    <th scope="col">Role</th>
                    <th scope="col">Hourly Wage</th>
                    <th scope="col"><span className="visually-hidden">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map((item) => (
                    <tr key={item.id}>
                      <td className="table-strong">
                        {item.studentName}
                        <div className="text-muted" style={{ fontSize: '0.8rem' }}>{item.wNumber}</div>
                      </td>
                      <td>
                        {item.classification}
                        <div className="text-muted" style={{ fontSize: '0.8rem' }}>GPA {item.gpa.toFixed(2)}</div>
                      </td>
                      <td>{item.companyName}</td>
                      <td>{item.roleTitle}</td>
                      <td><strong>${item.hourlyPay.toFixed(2)}/hr</strong></td>
                      <td className="table-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          onClick={() => setSelectedStudent(item)}
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* =========================================================================
          STUDENT DETAIL POPUP (Calm & straightforward)
          ========================================================================= */}
      {selectedStudent && (
        <div className="dept-modal-overlay" onClick={closeStudentModal}>
          <div
            ref={studentModalRef}
            tabIndex={-1}
            className="dept-modal-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-modal-title"
          >
            <div className="dept-modal-header">
              <div>
                <h2 id="student-modal-title">{selectedStudent.studentName}</h2>
                <p>{selectedStudent.wNumber} · {selectedStudent.email}</p>
              </div>
              <button
                type="button"
                className="btn-link"
                aria-label="Close student details"
                onClick={() => setSelectedStudent(null)}
                style={{ fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
            <div className="dept-modal-body">
              <p><strong>Classification:</strong> {selectedStudent.classification} (GPA {selectedStudent.gpa.toFixed(2)})</p>
              <p><strong>Employer:</strong> {selectedStudent.companyName} ({selectedStudent.companyLocation})</p>
              <p><strong>Role:</strong> {selectedStudent.roleTitle}</p>
              <p><strong>Hourly Compensation:</strong> ${selectedStudent.hourlyPay.toFixed(2)}/hr</p>
              <p><strong>Supervisor:</strong> {selectedStudent.supervisorName} ({selectedStudent.supervisorEmail})</p>
              <p><strong>Internship Duties:</strong> {selectedStudent.roleDuties}</p>
              {selectedStudent.notes && (
                <p><strong>Notes:</strong> {selectedStudent.notes}</p>
              )}
            </div>
            <div className="dept-modal-footer">
              <button
                type="button"
                className="btn btn-primary btn-small"
                onClick={() => setSelectedStudent(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          SYNC MODAL (Simple input, no fluff)
          ========================================================================= */}
      {showSyncModal && (
        <div className="dept-modal-overlay" onClick={closeSyncModal}>
          <div
            ref={syncModalRef}
            tabIndex={-1}
            className="dept-modal-card"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="sync-modal-title"
          >
            <div className="dept-modal-header">
              <div>
                <h2 id="sync-modal-title">Sync University Google Sheet</h2>
                <p>Update placement figures from the live backend or pasted CSV rows.</p>
              </div>
              <button
                type="button"
                className="btn-link"
                aria-label="Close sync modal"
                onClick={() => setShowSyncModal(false)}
                style={{ fontSize: '1.2rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div className="dept-modal-body">
              <div className="form-group">
                <label htmlFor="sheet-input">Google Sheet Link or Paste Rows:</label>
                <textarea
                  id="sheet-input"
                  className="input"
                  rows={4}
                  placeholder="https://docs.google.com/spreadsheets/d/... or paste CSV rows"
                  value={sheetInput}
                  onChange={(e) => setSheetInput(e.target.value)}
                />
              </div>

              {syncStatus && (
                <p className="text-muted" style={{ fontWeight: 600 }}>{syncStatus}</p>
              )}
            </div>

            <div className="dept-modal-footer" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn btn-link"
                onClick={handleReset}
              >
                Reset to Standard Baseline
              </button>
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={() => setShowSyncModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-small"
                  disabled={syncing}
                  onClick={() => void handleSyncSubmit()}
                >
                  {syncing ? 'Syncing...' : 'Sync & Update'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          PRINT SIGNATURE FOOTER
          ========================================================================= */}
      <div className="dept-print-only dept-print-footer">
        <div>
          <p>____________________________________</p>
          <p><strong>Dr. Bonnie Achée</strong></p>
          <p>Department Head, Department of Computer Science</p>
        </div>
        <div>
          <p>Date: ________________________</p>
        </div>
      </div>
    </div>
  );
}

export { DepartmentHeadDashboard as PlacementAnalyticsView };
