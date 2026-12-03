import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api, { readApiError } from '../services/api';
import type { Answers, FormQuestion, FormSchema } from '../forms/types';
import { questionsFor } from '../forms/types';
import { SkeletonForm } from '../components/Skeleton';

interface ResultsResponse {
  title: string;
  schema: FormSchema | null;
  assigned: number;
  responses: { submittedOn: string; responses: Answers }[];
}

interface FormSummary {
  id: number;
  googleFormId?: string;
  title: string;
  anonymous?: boolean;
}

const SLICE_COLORS = [
  '#215732', // Southeastern Green
  '#FFC72C', // Southeastern Gold
  '#2563EB', // Cobalt Blue
  '#D97706', // Amber
  '#0D9488', // Teal
  '#DC2626', // Crimson
  '#7C3AED', // Violet
  '#059669', // Emerald
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

/**
 * Results for an anonymous survey. Answers are grouped by question rather than by
 * person, which also makes it harder to piece one student's answers back together.
 */
export default function SurveyResults() {
  const { formId } = useParams();
  const [data, setData] = useState<ResultsResponse | null>(null);
  const [error, setError] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [viewMode, setViewMode] = useState<'questions' | 'summary'>('questions');
  const [printingAll, setPrintingAll] = useState(false);

  useEffect(() => {
    const handleAfterPrint = () => setPrintingAll(false);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  useEffect(() => {
    let active = true;

    async function loadResults() {
      try {
        let targetId = formId;

        if (!targetId) {
          const formsRes = await api.get<FormSummary[]>('/forms');
          const exitForm = formsRes.data.find(
            (f) =>
              f.anonymous ||
              f.googleFormId?.toLowerCase().includes('exit') ||
              f.title.toLowerCase().includes('exit survey')
          );

          if (!exitForm) {
            if (active) setError('Exit Survey could not be located.');
            return;
          }
          targetId = exitForm.googleFormId || String(exitForm.id);
        }

        const res = await api.get<ResultsResponse>(`/forms/${targetId}/anonymous-responses`);
        if (active) setData(res.data);
      } catch (err) {
        if (active) setError(readApiError(err, "Couldn't load the results.").message);
      }
    }

    loadResults();
    return () => {
      active = false;
    };
  }, [formId]);

  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!data) return <div className="results-page"><SkeletonForm /></div>;

  const questions = data.schema ? questionsFor(data.schema, 'student') : [];
  const count = data.responses.length;
  const safeIdx = questions.length > 0 ? Math.min(selectedIdx, questions.length - 1) : 0;
  const activeQuestion = questions[safeIdx];
  const answerMaps = data.responses.map((r) => r.responses);
  const responseRate = data.assigned > 0 ? Math.round((count / data.assigned) * 100) : 0;

  const handlePrintAllPdf = () => {
    setPrintingAll(true);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.print();
      });
    });
  };

  return (
    <div className="results-page">
      <div className="dept-print-only results-print-header">
        <div className="dept-print-title-block">
          <h2>SOUTHEASTERN LOUISIANA UNIVERSITY</h2>
          <h3>Department of Computer Science · {data.title}</h3>
          <p>
            {count} response{count === 1 ? '' : 's'} from {data.assigned} student{data.assigned === 1 ? '' : 's'} assigned ({responseRate}% response rate)
          </p>
        </div>
        <hr />
      </div>

      <div className="page-head results-page-head">
        <div>
          <h1>{data.title}</h1>
          <p className="page-lede">
            {count} response{count === 1 ? '' : 's'} from {data.assigned} student{data.assigned === 1 ? '' : 's'} assigned. Responses are anonymous: no names, W#s or submission times are stored with them.
          </p>
        </div>
        {count > 0 && (
          <div className="results-header-actions">
            <button
              type="button"
              className={`btn btn-small ${viewMode === 'summary' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setViewMode((m) => (m === 'summary' ? 'questions' : 'summary'))}
            >
              {viewMode === 'summary' ? 'Back to Questions' : 'Summary Page'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={handlePrintAllPdf}
            >
              Download All Results (PDF)
            </button>
          </div>
        )}
      </div>

      {count === 0 ? (
        <div className="card empty-card">
          <p>No responses yet.</p>
        </div>
      ) : printingAll ? (
        <div className="results-cards">
          {questions.map((q) => (
            <QuestionResults key={q.id} question={q} responses={answerMaps} />
          ))}
        </div>
      ) : viewMode === 'summary' ? (
        <SurveySummaryView
          questions={questions}
          responses={answerMaps}
          responseCount={count}
          assignedCount={data.assigned}
          responseRate={responseRate}
          onSelectQuestion={(idx) => {
            setSelectedIdx(idx);
            setShowAll(false);
            setViewMode('questions');
          }}
        />
      ) : (
        <>
          {questions.length > 1 && (
            <div className="card results-nav-bar" role="region" aria-label="Question navigator">
              <div className="results-nav-select-wrap">
                <label className="results-nav-label" htmlFor="survey-question-select">
                  Viewing question {showAll ? `all (${questions.length})` : `${safeIdx + 1} of ${questions.length}`}
                </label>
                <select
                  id="survey-question-select"
                  className="input results-nav-select"
                  value={showAll ? 'all' : String(safeIdx)}
                  onChange={(e) => {
                    if (e.target.value === 'all') {
                      setShowAll(true);
                    } else {
                      setShowAll(false);
                      setSelectedIdx(Number(e.target.value));
                    }
                  }}
                >
                  {questions.map((q, idx) => (
                    <option key={q.id} value={String(idx)}>
                      Q{idx + 1}: {q.label}
                    </option>
                  ))}
                  <option value="all">Show all questions ({questions.length})</option>
                </select>
              </div>
              {!showAll && (
                <div className="results-nav-buttons">
                  <button
                    type="button"
                    className="btn btn-secondary btn-small"
                    disabled={safeIdx <= 0}
                    onClick={() => setSelectedIdx((i) => Math.max(0, i - 1))}
                  >
                    ← Prev
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-small"
                    disabled={safeIdx >= questions.length - 1}
                    onClick={() => setSelectedIdx((i) => Math.min(questions.length - 1, i + 1))}
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="results-cards">
            {showAll
              ? questions.map((q) => (
                  <QuestionResults key={q.id} question={q} responses={answerMaps} />
                ))
              : activeQuestion && (
                  <QuestionResults
                    key={activeQuestion.id}
                    question={activeQuestion}
                    responses={answerMaps}
                  />
                )}
          </div>
        </>
      )}
    </div>
  );
}

function SurveySummaryView({
  questions,
  responses,
  responseCount,
  assignedCount,
  responseRate,
  onSelectQuestion,
}: {
  questions: FormQuestion[];
  responses: Answers[];
  responseCount: number;
  assignedCount: number;
  responseRate: number;
  onSelectQuestion: (idx: number) => void;
}) {
  const choiceCount = questions.filter((q) => q.type === 'choice' || q.type === 'multiChoice').length;
  const openCount = questions.length - choiceCount;

  return (
    <div className="survey-summary-view">
      <div className="survey-summary-kpis">
        <div className="card survey-kpi-card">
          <span className="survey-kpi-label">Total Responses</span>
          <strong className="survey-kpi-value">{responseCount}</strong>
        </div>
        <div className="card survey-kpi-card">
          <span className="survey-kpi-label">Students Assigned</span>
          <strong className="survey-kpi-value">{assignedCount}</strong>
        </div>
        <div className="card survey-kpi-card">
          <span className="survey-kpi-label">Response Rate</span>
          <strong className="survey-kpi-value">{responseRate}%</strong>
        </div>
        <div className="card survey-kpi-card">
          <span className="survey-kpi-label">Questions</span>
          <strong className="survey-kpi-value">{questions.length}</strong>
          <span className="survey-kpi-sub">{choiceCount} chart · {openCount} open</span>
        </div>
      </div>

      <div className="card survey-summary-list-card">
        <h2 className="card-title">All Questions Overview</h2>
        <div className="survey-summary-items">
          {questions.map((q, idx) => {
            if (q.type === 'choice' || q.type === 'multiChoice') {
              const totalRespondents =
                responses.filter((r) => r[q.id] !== undefined && r[q.id] !== '').length || 1;
              const counts = (q.options ?? []).map((opt) => ({
                opt,
                n: responses.filter((r) => {
                  const v = r[q.id];
                  return Array.isArray(v) ? v.includes(opt) : v === opt;
                }).length,
              }));
              const top = [...counts].sort((a, b) => b.n - a.n)[0];
              const topPct = top ? Math.round((top.n / totalRespondents) * 100) : 0;

              return (
                <div key={q.id} className="survey-summary-row">
                  <div className="survey-summary-row-main">
                    <span className="survey-summary-qnum">Q{idx + 1}</span>
                    <div>
                      <div className="survey-summary-qtitle">{q.label}</div>
                      <div className="survey-summary-qmeta">
                        Top response: <strong>{top ? `${top.opt} (${topPct}% · ${top.n}/${totalRespondents})` : 'None'}</strong>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-small"
                    onClick={() => onSelectQuestion(idx)}
                  >
                    View Chart →
                  </button>
                </div>
              );
            }

            const texts = responses
              .map((r) => r[q.id])
              .filter((v): v is string => typeof v === 'string' && v.trim() !== '');

            return (
              <div key={q.id} className="survey-summary-row">
                <div className="survey-summary-row-main">
                  <span className="survey-summary-qnum">Q{idx + 1}</span>
                  <div>
                    <div className="survey-summary-qtitle">{q.label}</div>
                    <div className="survey-summary-qmeta">
                      Open-ended responses: <strong>{texts.length}</strong>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={() => onSelectQuestion(idx)}
                >
                  Read Responses →
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function QuestionResults({ question: q, responses }: { question: FormQuestion; responses: Answers[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  if (q.type === 'choice' || q.type === 'multiChoice') {
    const picked = (r: Answers, opt: string) => {
      const v = r[q.id];
      return Array.isArray(v) ? v.includes(opt) : v === opt;
    };
    const counts = (q.options ?? []).map((opt, idx) => ({
      opt,
      n: responses.filter((r) => picked(r, opt)).length,
      color: SLICE_COLORS[idx % SLICE_COLORS.length],
    }));
    // Percentages are of people who answered, so multi-select bars can add up to more than 100%.
    const totalRespondents = responses.filter((r) => r[q.id] !== undefined && r[q.id] !== '').length || 1;
    const sliceSum = counts.reduce((sum, c) => sum + c.n, 0);
    const activeIdx = pinnedIdx ?? hoveredIdx;
    const activeItem = activeIdx !== null ? counts[activeIdx] : null;

    const slices = counts.map((c, idx) => {
      const share = sliceSum > 0 ? c.n / sliceSum : 0;
      const sweep = share * 360;
      const startAngle =
        sliceSum > 0
          ? (counts.slice(0, idx).reduce((acc, prev) => acc + prev.n, 0) / sliceSum) * 360
          : 0;
      const endAngle = startAngle + sweep;
      const midAngle = startAngle + sweep / 2;
      return {
        ...c,
        idx,
        pctOfRespondents: Math.round((c.n / totalRespondents) * 1000) / 10,
        pctOfSelections: sliceSum > 0 ? Math.round(share * 1000) / 10 : 0,
        startAngle,
        endAngle,
        midAngle,
        sweep,
      };
    });

    const handleSliceClick = (idx: number, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setPinnedIdx((prev) => (prev === idx ? null : idx));
    };

    return (
      <section className="card result-card">
        <h2 className="card-title">{q.label}</h2>

        {sliceSum > 0 && (
          <div className="pie-wheel-layout">
            <div className="pie-wheel-wrap">
              <svg
                className="pie-wheel-svg"
                viewBox="0 0 220 220"
                role="img"
                aria-label={`Pie chart for ${q.label}`}
              >
                {slices.map((s) => {
                  if (s.n === 0) return null;
                  const isActive = activeIdx === s.idx;
                  const labelPos = polarToCartesian(110, 110, 62, s.midAngle);
                  if (s.sweep >= 359.9) {
                    return (
                      <g
                        key={s.opt}
                        className={`pie-slice ${isActive ? 'is-active' : ''}`}
                        onMouseEnter={() => setHoveredIdx(s.idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onClick={(e) => handleSliceClick(s.idx, e)}
                        role="button"
                        tabIndex={0}
                        aria-label={`${s.opt}: ${s.n} (${s.pctOfRespondents}%)`}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setPinnedIdx((prev) => (prev === s.idx ? null : s.idx));
                          } else if (e.key === 'Escape') {
                            setPinnedIdx(null);
                          }
                        }}
                      >
                        <circle cx="110" cy="110" r="95" fill={s.color} />
                        <text x="110" y="114" textAnchor="middle" className="pie-slice-pct">
                          {Math.round(s.pctOfSelections)}%
                        </text>
                      </g>
                    );
                  }
                  return (
                    <g
                      key={s.opt}
                      className={`pie-slice ${isActive ? 'is-active' : ''}`}
                      onMouseEnter={() => setHoveredIdx(s.idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={(e) => handleSliceClick(s.idx, e)}
                      role="button"
                      tabIndex={0}
                      aria-label={`${s.opt}: ${s.n} (${s.pctOfRespondents}%)`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setPinnedIdx((prev) => (prev === s.idx ? null : s.idx));
                        } else if (e.key === 'Escape') {
                          setPinnedIdx(null);
                        }
                      }}
                    >
                      <path
                        d={describeArc(110, 110, 95, s.startAngle, s.endAngle)}
                        fill={s.color}
                        stroke="var(--surface)"
                        strokeWidth="2"
                      />
                      {s.pctOfSelections >= 8 && (
                        <text
                          x={labelPos.x}
                          y={labelPos.y + 4}
                          textAnchor="middle"
                          className="pie-slice-pct"
                        >
                          {Math.round(s.pctOfSelections)}%
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
              <p className="pie-hint">Hover or click a slice for details</p>
            </div>

            <div className="pie-detail-col">
              {activeItem && activeIdx !== null && (
                <div className="pie-submenu" role="status" aria-live="polite">
                  <div className="pie-submenu-head">
                    <span className="pie-swatch" style={{ background: activeItem.color }} aria-hidden="true" />
                    <strong>{activeItem.opt}</strong>
                    {pinnedIdx !== null && (
                      <button
                        type="button"
                        className="pie-submenu-close"
                        aria-label="Close slice details"
                        onClick={() => setPinnedIdx(null)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                  <div className="pie-submenu-metrics">
                    <span className="pie-submenu-pct">
                      {slices[activeIdx].pctOfRespondents}%
                    </span>
                    <span className="pie-submenu-count">
                      {activeItem.n} of {totalRespondents} respondent{totalRespondents === 1 ? '' : 's'}
                      {q.type === 'multiChoice' && sliceSum > 0
                        ? ` (${slices[activeIdx].pctOfSelections}% of selections)`
                        : ''}
                    </span>
                  </div>
                </div>
              )}

              <ul className="result-bars">
                {counts.map(({ opt, n, color }, idx) => (
                  <li
                    key={opt}
                    className={`result-bar ${activeIdx === idx ? 'is-highlighted' : ''}`}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onClick={() => setPinnedIdx((prev) => (prev === idx ? null : idx))}
                  >
                    <span className="result-bar-label">
                      <span className="pie-swatch" style={{ background: color }} aria-hidden="true" />
                      <span>{opt}</span>
                    </span>
                    <span className="result-bar-track" aria-hidden="true">
                      <span
                        className="result-bar-fill"
                        style={{ width: `${(n / totalRespondents) * 100}%`, background: color }}
                      />
                    </span>
                    <span className="result-bar-count">
                      {n} <span className="help-inline">({Math.round((n / totalRespondents) * 100)}%)</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>
    );
  }

  const texts = responses.map((r) => r[q.id]).filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  return (
    <section className="card result-card">
      <h2 className="card-title">{q.label}</h2>
      {texts.length === 0 ? (
        <p className="empty-state">No answers.</p>
      ) : (
        <ul className="result-quotes">
          {texts.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
