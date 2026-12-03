import { useEffect, useState, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import api, { readApiError } from '../../services/api';
import type { SubmissionSummary } from '../../types';
import { SkeletonTable } from '../Skeleton';
import { Badge } from '../StatusBadge';
import InlineReviewPanel from './InlineReviewPanel';
import { useAuth } from '../../context/AuthContext';

export type TaskBucket = 'all' | 'fresh' | 'resubmission' | 'waiting' | 'approved';
export type SortOption = 'oldest' | 'newest';
export type OriginFilter = 'all' | 'student' | 'employer' | 'faculty';

export interface DepartmentTaskCenterProps {
  onSwitchToOverview?: () => void;
}

const shortDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
};

const daysSince = (iso: string) => {
  try {
    return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  } catch {
    return 0;
  }
};

interface UndoState {
  submission: SubmissionSummary;
  previousQueue: SubmissionSummary[];
  previousReviewed: SubmissionSummary[];
  timeoutId: any;
}

const getOrigin = (s: SubmissionSummary): { origin: 'student' | 'employer' | 'faculty'; label: string } => {
  const k = (s.formKey || '').toUpperCase();
  if (k === 'CS420' || (s.employerReview != null && s.employerReview.signedAt != null)) {
    return { origin: 'employer', label: 'Employer / Business' };
  }
  if (s.approvals?.some((a) => a.roleName === 'Faculty' && a.status === 'Approved')) {
    return { origin: 'faculty', label: 'Faculty Reviewed' };
  }
  return { origin: 'student', label: 'Student Submission' };
};

export default function DepartmentTaskCenter({ onSwitchToOverview }: DepartmentTaskCenterProps) {
  const { user } = useAuth();
  const [queue, setQueue] = useState<SubmissionSummary[]>([]);
  const [reviewed, setReviewed] = useState<SubmissionSummary[]>([]);
  const [withEmployer, setWithEmployer] = useState<SubmissionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeBucket, setActiveBucket] = useState<TaskBucket>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('oldest');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [undoState, setUndoState] = useState<UndoState | null>(null);
  const [justApprovedId, setJustApprovedId] = useState<number | null>(null);

  // Viewport scroll tracking for Floating Jump-to-Active button
  const activeCardRef = useRef<HTMLDivElement | null>(null);
  const [isOutOfView, setIsOutOfView] = useState(false);
  const [scrollDir, setScrollDir] = useState<'above' | 'below'>('above');

  useEffect(() => {
    Promise.all([
      api.get<SubmissionSummary[]>('/submissions'),
      api.get<SubmissionSummary[]>('/submissions/reviewed'),
      api.get<SubmissionSummary[]>('/submissions/awaiting-employer'),
    ])
      .then(([q, r, e]) => {
        setQueue(q.data || []);
        setReviewed(r.data || []);
        setWithEmployer(e.data || []);
      })
      .catch((err) => setError(readApiError(err, "Couldn't load review queue.").message))
      .finally(() => setLoading(false));
  }, []);

  // Monitor if the expanded card is scrolled out of viewport
  useEffect(() => {
    if (!expandedId) return;

    const checkVisibility = () => {
      if (!activeCardRef.current) return;
      const rect = activeCardRef.current.getBoundingClientRect();
      const topBoundary = 90;
      const bottomBoundary = window.innerHeight - 90;

      if (rect.bottom < topBoundary) {
        setIsOutOfView(true);
        setScrollDir('above');
      } else if (rect.top > bottomBoundary) {
        setIsOutOfView(true);
        setScrollDir('below');
      } else {
        setIsOutOfView(false);
      }
    };

    window.addEventListener('scroll', checkVisibility, { passive: true });
    window.addEventListener('resize', checkVisibility, { passive: true });
    checkVisibility();

    return () => {
      window.removeEventListener('scroll', checkVisibility);
      window.removeEventListener('resize', checkVisibility);
    };
  }, [expandedId]);

  // Smooth Auto-Scroll that follows the user when cycling (Next/Prev), approving, or undoing
  useEffect(() => {
    if (!expandedId) return;

    // Small delay to allow previous card to collapse/unmount and new card to expand in the DOM
    const timer = setTimeout(() => {
      if (activeCardRef.current) {
        activeCardRef.current.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }
    }, 60);

    return () => clearTimeout(timer);
  }, [expandedId]);

  const handleJumpToActive = () => {
    if (activeCardRef.current) {
      activeCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // 1. Fresh Submissions
  const freshList = useMemo(
    () => queue.filter((s) => (s.status === 'Pending' || !s.status) && !s.isResubmission),
    [queue]
  );

  // 2. Resubmissions
  const resubmissionList = useMemo(
    () => queue.filter((s) => s.isResubmission && s.status !== 'Completed' && s.status !== 'Approved'),
    [queue]
  );

  // 3. Waiting on Others
  const waitingList = useMemo(() => {
    const fromEmployer = withEmployer;
    const waitingInQueue = queue.filter(
      (s) => s.status === 'Awaiting Employer' || s.status === 'Rejected' || s.status === 'Changes Requested'
    );
    const map = new Map<number, SubmissionSummary>();
    fromEmployer.forEach((item) => map.set(item.id, item));
    waitingInQueue.forEach((item) => map.set(item.id, item));
    return Array.from(map.values());
  }, [withEmployer, queue]);

  // 4. Approved Archive
  const approvedList = useMemo(() => {
    const list = [...reviewed, ...queue.filter((s) => s.status === 'Approved' || s.status === 'Completed')];
    const map = new Map<number, SubmissionSummary>();
    list.forEach((item) => map.set(item.id, item));
    return Array.from(map.values());
  }, [reviewed, queue]);

  // Select list based on active bucket
  const baseList = useMemo(() => {
    switch (activeBucket) {
      case 'fresh':
        return freshList;
      case 'resubmission':
        return resubmissionList;
      case 'waiting':
        return waitingList;
      case 'approved':
        return approvedList;
      case 'all':
      default:
        return [...freshList, ...resubmissionList];
    }
  }, [activeBucket, freshList, resubmissionList, waitingList, approvedList]);

  // Omni-search, Submitter Origin filter, and Sorting pipeline
  const filteredList = useMemo(() => {
    let list = [...baseList];

    // 1. Submitter Origin Filter
    if (originFilter !== 'all') {
      list = list.filter((s) => getOrigin(s).origin === originFilter);
    }

    // 2. Omni-search filter
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((s) => {
        const name = (s.studentName || '').toLowerCase();
        const wNum = (s.wNumber || '').toLowerCase();
        const title = (s.formTitle || '').toLowerCase();
        const employerEmail = (s.employerReview?.employerEmail || '').toLowerCase();
        return name.includes(q) || wNum.includes(q) || title.includes(q) || employerEmail.includes(q);
      });
    }

    // 3. Sorting: Oldest first (waiting longest) vs Newest first
    list.sort((a, b) => {
      const timeA = new Date(a.updatedAt).getTime();
      const timeB = new Date(b.updatedAt).getTime();
      if (sortBy === 'oldest') {
        return timeA - timeB;
      } else {
        return timeB - timeA;
      }
    });

    return list;
  }, [baseList, originFilter, searchQuery, sortBy]);

  const commitApproval = (targetId: number, previousQueue: SubmissionSummary[], previousReviewed: SubmissionSummary[]) => {
    api
      .approveSubmission(
        targetId,
        'Approved (Department Head Authorization)',
        user?.email,
        user?.roles
      )
      .catch((err) => {
        setQueue(previousQueue);
        setReviewed(previousReviewed);
        setError(readApiError(err, 'Failed to persist approval to backend.').message);
      });
  };

  // Handle Approve & Next Transition Engine
  const handleApproveNext = (id: number) => {
    const sub = queue.find((s) => s.id === id) || baseList.find((s) => s.id === id);
    if (!sub) return;

    if (undoState?.timeoutId) {
      clearTimeout(undoState.timeoutId);
      commitApproval(undoState.submission.id, undoState.previousQueue, undoState.previousReviewed);
    }

    const previousQueue = [...queue];
    const previousReviewed = [...reviewed];
    const reviewerLabel = user?.fullName || 'Department Head';

    const now = new Date().toISOString();
    const updatedSub: SubmissionSummary = {
      ...sub,
      status: 'Approved',
      reviewedAction: 'Approved',
      reviewedAt: now,
      approvals: [
        ...(sub.approvals || []),
        {
          stepOrder: (sub.approvals?.length || 0) + 1,
          stepName: 'Department Head Authorization',
          roleName: 'Department Head',
          reviewerName: reviewerLabel,
          status: 'Approved',
          approvedBy: reviewerLabel,
          actionDate: now,
          comments: `Prerequisites verified and cleared by ${reviewerLabel}.`,
        },
      ],
    };

    setError('');
    setQueue((prev) => prev.filter((s) => s.id !== id));
    setReviewed((prev) => [updatedSub, ...prev.filter((s) => s.id !== id)]);

    setJustApprovedId(id);
    setTimeout(() => {
      setJustApprovedId((prev) => (prev === id ? null : prev));
    }, 1500);

    const remainingPending = filteredList.filter(
      (s) =>
        s.id !== id &&
        (s.status === 'Pending' || s.isResubmission || !s.status) &&
        s.status !== 'Approved' &&
        s.status !== 'Completed' &&
        s.status !== 'Awaiting Employer'
    );

    if (remainingPending.length === 0) {
      setExpandedId(null);
    } else {
      const currentIndex = filteredList.findIndex((s) => s.id === id);
      const nextSub =
        filteredList.slice(currentIndex + 1).find((s) => remainingPending.some((rp) => rp.id === s.id)) ||
        remainingPending[0];
      setExpandedId(nextSub ? nextSub.id : null);
    }

    const timeoutId = setTimeout(() => {
      commitApproval(id, previousQueue, previousReviewed);
      setUndoState(null);
    }, 5000);

    setUndoState({
      submission: updatedSub,
      previousQueue,
      previousReviewed,
      timeoutId,
    });
  };

  const handleUndo = () => {
    if (!undoState) return;
    clearTimeout(undoState.timeoutId);

    setQueue(undoState.previousQueue);
    setReviewed(undoState.previousReviewed);
    setExpandedId(undoState.submission.id);
    setUndoState(null);
  };

  const handleRevoke = (id: number) => {
    const sub = reviewed.find((s) => s.id === id) || queue.find((s) => s.id === id);
    if (!sub) return;

    const previousQueue = [...queue];
    const previousReviewed = [...reviewed];
    const reviewerLabel = user?.fullName || 'Department Head';

    const reverted: SubmissionSummary = {
      ...sub,
      status: 'Pending',
      reviewedAction: null,
      reviewedAt: null,
      approvals: (sub.approvals || []).filter((a) => a.approvedBy !== reviewerLabel),
    };

    setError('');
    setReviewed((prev) => prev.filter((s) => s.id !== id));
    setQueue((prev) => [reverted, ...prev.filter((s) => s.id !== id)]);
    setExpandedId(id);

    api
      .revokeApproval(id, user?.email, user?.roles)
      .catch((err) => {
        setQueue(previousQueue);
        setReviewed(previousReviewed);
        setError(readApiError(err, 'Failed to revoke approval on backend.').message);
      });
  };

  const handleSendRevision = (id: number, feedback: string) => {
    const sub = queue.find((s) => s.id === id) || baseList.find((s) => s.id === id);
    if (!sub) return;

    const previousQueue = [...queue];
    const updatedSub: SubmissionSummary = {
      ...sub,
      status: 'Changes Requested',
      latestComment: feedback,
      isResubmission: false,
    };

    setError('');
    setQueue((prev) => prev.map((s) => (s.id === id ? updatedSub : s)));

    api
      .rejectSubmission(id, feedback, user?.email, user?.roles)
      .catch((err) => {
        setQueue(previousQueue);
        setError(readApiError(err, 'Failed to send revision request to backend.').message);
      });

    const remainingPending = filteredList.filter(
      (s) =>
        s.id !== id &&
        (s.status === 'Pending' || s.isResubmission || !s.status) &&
        s.status !== 'Approved' &&
        s.status !== 'Completed' &&
        s.status !== 'Awaiting Employer'
    );

    if (remainingPending.length === 0) {
      setExpandedId(null);
    } else {
      const currentIndex = filteredList.findIndex((s) => s.id === id);
      const nextSub =
        filteredList.slice(currentIndex + 1).find((s) => remainingPending.some((rp) => rp.id === s.id)) ||
        remainingPending[0];
      setExpandedId(nextSub ? nextSub.id : null);
    }
  };

  const handleBucketClick = (bucket: TaskBucket) => {
    if (activeBucket === bucket) {
      setActiveBucket('all');
    } else {
      setActiveBucket(bucket);
    }
  };

  const activeStudent = filteredList.find((s) => s.id === expandedId);
  const activeStudentName = activeStudent ? activeStudent.studentName : 'Active Form';

  // Dynamic description of what is currently filtered and displayed
  const showingDescription = useMemo(() => {
    const bucketName =
      activeBucket === 'all'
        ? 'All Action Items'
        : activeBucket === 'fresh'
        ? 'Fresh Submissions'
        : activeBucket === 'resubmission'
        ? 'Resubmissions'
        : activeBucket === 'waiting'
        ? 'Waiting on Others'
        : 'Approved Archive';

    const originName =
      originFilter === 'student'
        ? 'Students'
        : originFilter === 'employer'
        ? 'Employers / Business'
        : originFilter === 'faculty'
        ? 'Faculty'
        : null;

    let text = bucketName;
    if (originName) {
      text += ` · ${originName}`;
    }
    if (searchQuery.trim()) {
      text += ` matching "${searchQuery.trim()}"`;
    }

    return `${text} (${filteredList.length})`;
  }, [activeBucket, originFilter, searchQuery, filteredList.length]);

  return (
    <div className="dept-task-center">
      {/* Header Row */}
      <div className="dept-task-header">
        <div>
          <span className="dept-simple-kicker">Department of Computer Science · Office of the Department Head</span>
          <h1 className="dept-simple-title">Department Task Center</h1>
          <p className="dept-simple-sub">
            Review and clear internship applications for CMPS 4000 enrollment.
          </p>
        </div>

        <div className="dept-task-header-actions">
          {onSwitchToOverview && (
            <button
              type="button"
              className="btn btn-secondary btn-small"
              onClick={onSwitchToOverview}
            >
              ← Program Outcomes
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      {/* 4 Metric Buckets */}
      <section className="dept-metric-grid" aria-label="Task Summary & Filters">
        <button
          type="button"
          className={`dept-metric-card ${activeBucket === 'fresh' ? 'is-active' : ''}`}
          onClick={() => handleBucketClick('fresh')}
        >
          <div className="dept-metric-top">
            <span className="dept-metric-label">Fresh Submissions</span>
            <span className="dept-metric-badge tone-fresh">{freshList.length}</span>
          </div>
          <div className="dept-metric-count">{freshList.length}</div>
          <span className="dept-metric-hint">Awaiting initial review</span>
        </button>

        <button
          type="button"
          className={`dept-metric-card ${activeBucket === 'resubmission' ? 'is-active' : ''}`}
          onClick={() => handleBucketClick('resubmission')}
        >
          <div className="dept-metric-top">
            <span className="dept-metric-label">Resubmissions</span>
            <span className="dept-metric-badge tone-revised">{resubmissionList.length}</span>
          </div>
          <div className="dept-metric-count">{resubmissionList.length}</div>
          <span className="dept-metric-hint">Revised after feedback</span>
        </button>

        <button
          type="button"
          className={`dept-metric-card ${activeBucket === 'waiting' ? 'is-active' : ''}`}
          onClick={() => handleBucketClick('waiting')}
        >
          <div className="dept-metric-top">
            <span className="dept-metric-label">Waiting on Others</span>
            <span className="dept-metric-badge tone-waiting">{waitingList.length}</span>
          </div>
          <div className="dept-metric-count">{waitingList.length}</div>
          <span className="dept-metric-hint">Supervisor or student action</span>
        </button>

        <button
          type="button"
          className={`dept-metric-card ${activeBucket === 'approved' ? 'is-active' : ''}`}
          onClick={() => handleBucketClick('approved')}
        >
          <div className="dept-metric-top">
            <span className="dept-metric-label">Approved Archive</span>
            <span className="dept-metric-badge tone-approved">{approvedList.length}</span>
          </div>
          <div className="dept-metric-count">{approvedList.length}</div>
          <span className="dept-metric-hint">Cleared for Workday override</span>
        </button>
      </section>

      {/* Queue Toolbar: Description, Filters, Omni-Search */}
      <div className="dept-task-controls">
        <div className="dept-task-active-desc">
          <span>{showingDescription}</span>
          {(activeBucket !== 'all' || originFilter !== 'all' || searchQuery.trim()) && (
            <button
              type="button"
              onClick={() => {
                setActiveBucket('all');
                setOriginFilter('all');
                setSearchQuery('');
              }}
              className="btn btn-link dept-clear-filter"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="dept-task-filters-group">
          {/* Submitter Origin Filter */}
          <div className="dept-filter-select-wrap">
            <label htmlFor="dept-origin-select" className="visually-hidden">
              Filter by Submitter Origin
            </label>
            <select
              id="dept-origin-select"
              className="input dept-filter-select"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value as OriginFilter)}
            >
              <option value="all">All Submitters</option>
              <option value="student">Students Only</option>
              <option value="employer">Employers Only</option>
              <option value="faculty">Faculty Only</option>
            </select>
          </div>

          {/* Sort Order Selector */}
          <div className="dept-filter-select-wrap">
            <label htmlFor="dept-sort-select" className="visually-hidden">
              Sort Order
            </label>
            <select
              id="dept-sort-select"
              className="input dept-filter-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
            >
              <option value="oldest">Oldest First (Longest Waiting)</option>
              <option value="newest">Newest First</option>
            </select>
          </div>

          {/* Omni Search */}
          <div className="dept-task-search-wrap">
            <label className="visually-hidden" htmlFor="dept-omni-search">
              Search queue
            </label>
            <input
              id="dept-omni-search"
              type="search"
              className="input input-search dept-task-search"
              placeholder="Search student, W#, employer..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Main Review Queue */}
      <section className="dept-queue-container">
        {loading ? (
          <SkeletonTable rows={5} />
        ) : filteredList.length === 0 ? (
          <div className="card dept-task-empty">
            <h3 className="dept-task-empty-title">All caught up</h3>
            <p className="dept-task-empty-desc">
              {searchQuery
                ? 'No review requests match your search criteria.'
                : activeBucket === 'waiting'
                ? 'No submissions currently waiting on external supervisor sign-off.'
                : activeBucket === 'approved'
                ? 'No approved records archived in this view.'
                : 'There are no student internship submissions waiting for review in this queue.'}
            </p>
            {activeBucket !== 'all' && (
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => setActiveBucket('all')}
              >
                View All Submissions
              </button>
            )}
          </div>
        ) : (
          <div className="dept-queue-list">
            {filteredList.map((s, idx) => {
              const { origin, label: originLabel } = getOrigin(s);
              const isExpanded = expandedId === s.id;
              const waitingDays = daysSince(s.updatedAt);
              const isApproved = s.status === 'Approved' || s.status === 'Completed';
              const wasJustApproved = justApprovedId === s.id;

              return (
                <div
                  key={s.id}
                  ref={isExpanded ? activeCardRef : null}
                  className={`dept-queue-card origin-${origin} ${isExpanded ? 'is-expanded' : ''} ${
                    wasJustApproved ? 'flash-approved' : ''
                  }`}
                >
                  {/* Summary Card Row */}
                  <div
                    className="dept-queue-row"
                    onClick={() => setExpandedId(isExpanded ? null : s.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setExpandedId(isExpanded ? null : s.id);
                      }
                    }}
                    aria-expanded={isExpanded}
                  >
                    {/* Col 1: Form & Type */}
                    <div className="dept-col-form">
                      <div className="dept-row-badges">
                        <span className={`dept-origin-badge origin-badge-${origin}`}>
                          {originLabel}
                        </span>
                        {s.isResubmission && !isApproved && (
                          <span className="dept-pill pill-revised">Revised</span>
                        )}
                      </div>
                      <div className="dept-row-title">{s.formTitle}</div>
                    </div>

                    {/* Col 2: Student */}
                    <div className="dept-col-student">
                      <span className="dept-student-name">{s.studentName}</span>
                      {s.wNumber ? <code className="dept-wnum">{s.wNumber}</code> : null}
                    </div>

                    {/* Col 3: Date & Waiting */}
                    <div className="dept-col-date">
                      <span className="dept-date-val">{shortDate(s.updatedAt)}</span>
                      {!isApproved && waitingDays >= 3 && (
                        <span className="dept-waiting-tag">Waiting {waitingDays}d</span>
                      )}
                    </div>

                    {/* Column 4: Status */}
                    <div className="dept-col-status">
                      {isApproved ? (
                        <Badge tone="success">Cleared</Badge>
                      ) : s.status === 'Awaiting Employer' ? (
                        <Badge tone="warning">Waiting on Employer</Badge>
                      ) : s.isResubmission ? (
                        <Badge tone="info">Resubmitted</Badge>
                      ) : (
                        <Badge tone="neutral">Ready for Review</Badge>
                      )}
                    </div>

                    {/* Col 5: Actions */}
                    <div className="dept-col-actions" onClick={(e) => e.stopPropagation()}>
                      <Link
                        to={`/submissions/${s.id}`}
                        className="btn btn-secondary btn-small dept-link-full"
                        title="Open comprehensive standalone review page"
                      >
                        Full Page ↗
                      </Link>

                      <button
                        type="button"
                        className={`btn btn-small ${isExpanded ? 'btn-secondary' : 'btn-primary'}`}
                        onClick={() => setExpandedId(isExpanded ? null : s.id)}
                      >
                        {isExpanded ? 'Collapse ▴' : isApproved ? 'View Clearance ▾' : 'Quick Review ▾'}
                      </button>
                    </div>
                  </div>

                  {/* Inline Expanded Tray */}
                  {isExpanded && (
                    <InlineReviewPanel
                      submissionId={s.id}
                      currentIndex={idx}
                      totalCount={filteredList.length}
                      hasPrev={idx > 0}
                      hasNext={idx < filteredList.length - 1}
                      onPrev={() => setExpandedId(filteredList[idx - 1].id)}
                      onNext={() => setExpandedId(filteredList[idx + 1].id)}
                      onCollapse={() => setExpandedId(null)}
                      onApproveNext={handleApproveNext}
                      onSendRevision={handleSendRevision}
                      onRevoke={handleRevoke}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Floating Jump-to-Active Button (when scrolled away from open review) */}
      {isOutOfView && expandedId && (
        <button
          type="button"
          className={`dept-jump-pill jump-${scrollDir}`}
          onClick={handleJumpToActive}
          title="Return to the active review form"
        >
          <span className="dept-jump-arrow">{scrollDir === 'above' ? '↑' : '↓'}</span>
          <span>Jump to Active Review ({activeStudentName})</span>
        </button>
      )}

      {/* 5-Second Undo Safety Toast */}
      {undoState && (
        <div className="dept-undo-toast" role="status" aria-live="polite">
          <span className="dept-undo-text">
            Approved <strong>{undoState.submission.studentName}</strong>.
          </span>
          <button type="button" className="dept-undo-btn" onClick={handleUndo}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
