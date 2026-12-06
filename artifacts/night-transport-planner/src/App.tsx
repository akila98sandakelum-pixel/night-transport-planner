import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Check,
  FileSpreadsheet,
  FilterX,
  LayoutGrid,
  LoaderCircle,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Table2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import './index.css';
import './app.css';

const GAS_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbxQcD2OwOM3tV01kfR7998OVByrQvLfSv2RksjU7u_je4GeIbXkSF_gIRsvLPRCtHdj/exec';

type AccountName = 'BEL' | 'Inqube RM' | 'Singer' | 'Uniliver' | 'Dialog';
type RouteName = 'Colombo Road' | 'Minuwangoda Road' | 'Negombo Road' | 'Gampaha Road';

interface TransportRequestInput {
  account: AccountName;
  route: RouteName;
  expectedOffTime: string;
  employers: string[];
  idempotencyKey?: string;
}

interface TransportEmployerRow {
  employerId: string;
  applicationId: string;
  applicationDate: string;
  applicationTime: string;
  account: string;
  route: string;
  expectedOffTime: string;
  employerName: string;
  bookingTime: string;
  status: 'pending' | 'complete';
  submittedAt: string;
}

interface TransportGroup {
  groupId: string;
  groupNumber: number;
  route: string;
  earliestOffTime: string;
  latestOffTime: string;
  bookingTime: string;
  employeeCount: number;
  rows: TransportEmployerRow[];
}

interface TransportDashboard {
  localDate: string;
  localTime: string;
  cleanupTime: string;
  latestSubmissionAt: string | null;
  summary: {
    totalEmployees: number;
    pending: number;
    completed: number;
    transportGroups: number;
  };
  groups: TransportGroup[];
}

const accounts: AccountName[] = ['BEL', 'Inqube RM', 'Singer', 'Uniliver', 'Dialog'];
const routes: RouteName[] = ['Colombo Road', 'Minuwangoda Road', 'Negombo Road', 'Gampaha Road'];

function extract24hTime(raw: string): string {
  if (!raw) return '';
  const cleaned = String(raw)
    .replace(/\([^)]*\)/g, '')
    .replace(/ඉන්දියානු වේලාව|ශ්‍රී ලංකා වේලාව|India Standard Time|Sri Lanka Standard Time|GMT[^\s]*/gi, '')
    .trim();
  if (!cleaned) return '';

  const ampmMatch = cleaned.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)\b/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = ampmMatch[2];
    const period = ampmMatch[3].toUpperCase();
    if (period === 'PM' && h < 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }

  const timeMatch = cleaned.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b/);
  if (timeMatch) {
    return `${String(parseInt(timeMatch[1], 10)).padStart(2, '0')}:${timeMatch[2]}`;
  }

  return '';
}

function extractIsoDate(raw: string): string {
  if (!raw) return '';
  const cleaned = String(raw)
    .replace(/\([^)]*\)/g, '')
    .replace(/ඉන්දියානු වේලාව|ශ්‍රී ලංකා වේලාව|India Standard Time|Sri Lanka Standard Time|GMT[^\s]*/gi, '')
    .trim();
  if (!cleaned) return '';

  const isoMatch = cleaned.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    return isoMatch[1].startsWith('1899-') ? '' : isoMatch[1];
  }

  const parsed = new Date(cleaned);
  if (!Number.isNaN(parsed.getTime())) {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Colombo',
    }).format(parsed);
    return formatted.startsWith('1899-') ? '' : formatted;
  }

  return '';
}

function timeLabel(t: string) {
  if (!t) return '—';
  const hhmm = extract24hTime(t);
  if (!hhmm) return String(t).trim();
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

function dateLabel(date: string) {
  const iso = extractIsoDate(date);
  if (!iso) return '—';
  const parsed = new Date(`${iso}T12:00:00+05:30`);
  return Number.isNaN(parsed.getTime())
    ? iso
    : new Intl.DateTimeFormat('en-LK', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Colombo',
      }).format(parsed);
}

function shortDateLabel(date: string) {
  const iso = extractIsoDate(date);
  if (!iso) return '—';
  const parsed = new Date(`${iso}T12:00:00+05:30`);
  return Number.isNaN(parsed.getTime())
    ? iso
    : new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Colombo',
      }).format(parsed);
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

async function fetchDashboardApi(): Promise<TransportDashboard> {
  const res = await fetch(`${GAS_WEB_APP_URL}?t=${Date.now()}`);
  if (!res.ok) throw new Error(`Dashboard load failed (HTTP ${res.status})`);
  const data = await res.json();
  if (data && data.error) throw new Error(String(data.error));
  return data as TransportDashboard;
}

async function submitRequestApi(
  payload: TransportRequestInput
): Promise<{ employerCount: number; applicationTime: string }> {
  const res = await fetch(GAS_WEB_APP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Submit failed (HTTP ${res.status})`);
  const data = await res.json();
  if (data && data.error) throw new Error(String(data.error));
  return {
    employerCount: Number(data?.employerCount ?? payload.employers.length),
    applicationTime: extract24hTime(String(data?.applicationTime ?? '')) || new Date().toTimeString().slice(0, 5),
  };
}

async function updateStatusApi(employerId: string, status: 'pending' | 'complete'): Promise<void> {
  const res = await fetch(GAS_WEB_APP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'updateStatus', employerId, status }),
  });
  if (!res.ok) throw new Error(`Status update failed (HTTP ${res.status})`);
  const data = await res.json();
  if (data && data.ok === false) throw new Error(String(data.error || 'Failed to update status'));
}

function TopBar({ active }: { active: 'request' | 'dashboard' }) {
  return (
    <header className="site-header">
      <div className="topbar">
        <Link href="/" className="brand-link" data-testid="link-brand-home">
          <span className="brand-mark">
            <Moon size={17} strokeWidth={2.2} />
          </span>
          <span className="brand-wordmark">
            NIGHT<span> / </span>TRANSPORT
          </span>
        </Link>
        <div className="header-right">
          <span className="service-label">
            <span className="live-dot" /> COLOMBO OPERATIONS
          </span>
          <nav aria-label="Main navigation" className="main-nav">
            <Link href="/" className={`nav-link ${active === 'request' ? 'selected' : ''}`} data-testid="link-request">
              Request a ride
            </Link>
            <Link
              href="/dashboard"
              className={`nav-link ${active === 'dashboard' ? 'selected' : ''}`}
              data-testid="link-dashboard"
            >
              Planner dashboard
            </Link>
          </nav>
        </div>
      </div>
      <div className="header-credit">Powered by Akila Sandakelum</div>
    </header>
  );
}

function FieldLabel({ children, htmlFor, detail }: { children: string; htmlFor: string; detail?: string }) {
  return (
    <div className="field-heading">
      <label htmlFor={htmlFor}>{children}</label>
      {detail && <span>{detail}</span>}
    </div>
  );
}

function RequestPage() {
  const [account, setAccount] = useState<AccountName | ''>('');
  const [route, setRoute] = useState<RouteName | ''>('');
  const [offTime, setOffTime] = useState('');
  const [employers, setEmployers] = useState(['']);
  const [success, setSuccess] = useState<{ count: number; applicationTime: string } | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const submissionKey = useRef<{ signature: string; key: string } | null>(null);
  const submittingRef = useRef(false);

  const addEmployer = () => setEmployers((current) => [...current, '']);
  const updateEmployer = (index: number, value: string) =>
    setEmployers((current) => current.map((name, i) => (i === index ? value : name)));
  const removeEmployer = (index: number) =>
    setEmployers((current) => current.filter((_, i) => i !== index));
  const validEmployers = employers.map((name) => name.trim()).filter(Boolean);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      submittingRef.current ||
      isPending ||
      !account ||
      !route ||
      !offTime ||
      employers.some((name) => !name.trim()) ||
      !validEmployers.length
    ) {
      return;
    }
    const requestDetails = { account, route, expectedOffTime: offTime, employers: validEmployers };
    const signature = JSON.stringify(requestDetails);
    if (!submissionKey.current || submissionKey.current.signature !== signature) {
      submissionKey.current = { signature, key: crypto.randomUUID() };
    }
    submittingRef.current = true;
    setIsPending(true);
    setIsError(false);
    setErrorMessage('');

    const payload: TransportRequestInput = { ...requestDetails, idempotencyKey: submissionKey.current.key };
    try {
      const response = await submitRequestApi(payload);
      submittingRef.current = false;
      submissionKey.current = null;
      setIsPending(false);
      setSuccess({ count: response.employerCount, applicationTime: response.applicationTime });
      setEmployers(['']);
      setAccount('');
      setRoute('');
      setOffTime('');
    } catch (err) {
      submittingRef.current = false;
      setIsPending(false);
      setIsError(true);
      setErrorMessage(errorText(err));
    }
  };

  return (
    <div className="app-shell">
      <TopBar active="request" />
      <main className="request-main panel-enter">
        <section className="request-intro">
          <div className="eyebrow">
            <span className="eyebrow-line" /> AFTER-HOURS PICKME COORDINATION
          </div>
          <h1>
            Night Transport
            <br />
            <span>Request</span>
          </h1>
          <p className="intro-subtitle">Share your route and expected off time to arrange a shared ride.</p>
          <div className="intro-note">
            <ShieldCheck size={15} />
            <span>Requests are grouped by route to arrange shared rides.</span>
          </div>
        </section>
        <section className="request-card" aria-labelledby="request-heading">
          <div className="card-head">
            <div>
              <span className="section-kicker">EMPLOYEE REQUEST</span>
              <h2 id="request-heading">Transport details</h2>
            </div>
          </div>
          {success && (
            <div className="success-notice" role="status" data-testid="status-request-success">
              <span className="success-icon">
                <Check size={19} />
              </span>
              <div>
                <strong>Transport request submitted successfully.</strong>
                <p>
                  {success.count} {success.count === 1 ? 'employee' : 'employees'} submitted at{' '}
                  <b className="mono">{timeLabel(success.applicationTime)}</b>.
                </p>
              </div>
              <button
                type="button"
                className="icon-button success-close"
                aria-label="Dismiss success message"
                data-testid="button-dismiss-success"
                onClick={() => setSuccess(null)}
              >
                <X size={17} />
              </button>
            </div>
          )}
          {isError && (
            <div className="inline-alert alert-error" role="alert" data-testid="status-request-error">
              <AlertCircle size={17} /> {errorMessage}{' '}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setIsError(false);
                  setErrorMessage('');
                }}
                data-testid="button-dismiss-error"
              >
                Dismiss
              </button>
            </div>
          )}
          <form onSubmit={submit}>
            <div className="form-grid">
              <div className="field">
                <FieldLabel htmlFor="account">Account</FieldLabel>
                <select
                  id="account"
                  value={account}
                  required
                  onChange={(e) => setAccount(e.target.value as AccountName)}
                  data-testid="select-account"
                >
                  <option value="" disabled>
                    Select account
                  </option>
                  {accounts.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <FieldLabel htmlFor="route">Travel Route &amp; Destination</FieldLabel>
                <select
                  id="route"
                  value={route}
                  required
                  onChange={(e) => setRoute(e.target.value as RouteName)}
                  data-testid="select-route"
                >
                  <option value="" disabled>
                    Select your route
                  </option>
                  {routes.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field off-time-field">
              <FieldLabel htmlFor="off-time">Expected Off Time:</FieldLabel>
              <input
                id="off-time"
                className="time-input"
                type="time"
                lang="en-US"
                step={300}
                value={offTime}
                required
                onChange={(e) => setOffTime(e.target.value)}
                data-testid="select-off-time"
              />
            </div>
            <div className="employer-section">
              <div className="employer-heading">
                <div>
                  <FieldLabel htmlFor="employer-0">Employer Name</FieldLabel>
                  <p>Each name becomes an individually managed ride request.</p>
                </div>
                <span className="people-count" data-testid="text-employer-count">
                  <Users size={14} /> {validEmployers.length} {validEmployers.length === 1 ? 'person' : 'people'}
                </span>
              </div>
              <div className="employer-list">
                {employers.map((name, index) => (
                  <div className="employer-input-row" key={index}>
                    <span className="row-index mono">{String(index + 1).padStart(2, '0')}</span>
                    <input
                      id={`employer-${index}`}
                      value={name}
                      onChange={(e) => updateEmployer(index, e.target.value)}
                      placeholder="Full name"
                      autoComplete="name"
                      aria-label={`Employer name ${index + 1}`}
                      required
                      data-testid={`input-employer-${index}`}
                    />
                    <button
                      type="button"
                      className="icon-button remove-employer"
                      aria-label={`Remove employer ${index + 1}`}
                      disabled={employers.length === 1}
                      onClick={() => removeEmployer(index)}
                      data-testid={`button-remove-employer-${index}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="add-employer" onClick={addEmployer} data-testid="button-add-employer">
                <Plus size={16} /> + Add
              </button>
            </div>
            <div className="form-footer">
              <span className="secure-copy">
                <ShieldCheck size={15} /> Details shared with your transport planner only
              </span>
              <button className="submit-button" type="submit" disabled={isPending} data-testid="button-submit-request">
                {isPending ? (
                  <>
                    <LoaderCircle className="spin" size={17} /> Submitting…
                  </>
                ) : (
                  <>
                    Submit request <ArrowRight size={17} />
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
        <footer className="request-footer">
          <span>AFTER-HOURS TRANSPORT DESK</span>
        </footer>
      </main>
    </div>
  );
}

function Stat({ label, value, accent, testId }: { label: string; value: number; accent?: string; testId: string }) {
  return (
    <div className="stat-cell" data-testid={testId}>
      <span className="stat-label">{label}</span>
      <strong className={accent ?? ''}>{value}</strong>
    </div>
  );
}

function StatusEditor({ row, onUpdated }: { row: TransportEmployerRow; onUpdated: () => Promise<void> }) {
  const [isPending, setIsPending] = useState(false);
  const update = async (status: 'pending' | 'complete') => {
    if (status === row.status || isPending) return;
    setIsPending(true);
    try {
      await updateStatusApi(row.employerId, status);
      await onUpdated();
    } finally {
      setIsPending(false);
    }
  };
  return (
    <select
      value={row.status}
      onChange={(event) => update(event.target.value as 'pending' | 'complete')}
      disabled={isPending}
      aria-label={`Booking status for ${row.employerName}`}
      title={`Change booking status for ${row.employerName}`}
      className={`status-select ${row.status === 'pending' ? 'is-pending' : 'is-complete'}`}
      data-testid={`status-control-${row.employerId}`}
    >
      <option value="pending">Pending</option>
      <option value="complete">Complete</option>
    </select>
  );
}

function CardStatusEditor({ row, onUpdated }: { row: TransportEmployerRow; onUpdated: () => Promise<void> }) {
  const [isPending, setIsPending] = useState(false);
  const update = async (status: 'pending' | 'complete') => {
    if (status === row.status || isPending) return;
    setIsPending(true);
    try {
      await updateStatusApi(row.employerId, status);
      await onUpdated();
    } finally {
      setIsPending(false);
    }
  };
  return (
    <div
      className="card-status-toggle"
      role="group"
      aria-label={`Booking status for ${row.employerName}`}
      data-testid={`card-status-control-${row.employerId}`}
    >
      <button
        type="button"
        className={`card-status-option pending-option ${row.status === 'pending' ? 'selected' : ''}`}
        aria-pressed={row.status === 'pending'}
        disabled={isPending}
        onClick={() => update('pending')}
      >
        Pending
      </button>
      <button
        type="button"
        className={`card-status-option complete-option ${row.status === 'complete' ? 'selected' : ''}`}
        aria-pressed={row.status === 'complete'}
        disabled={isPending}
        onClick={() => update('complete')}
      >
        {row.status === 'complete' && <Check size={13} />} Complete
      </button>
    </div>
  );
}

function EmployeeDetail({
  label,
  children,
  fullWidth = false,
}: {
  label: string;
  children: ReactNode;
  fullWidth?: boolean;
}) {
  return (
    <div className={`employee-detail-item ${fullWidth ? 'employee-detail-full' : ''}`}>
      <span className="employee-detail-label">{label}</span>
      <div className="employee-detail-value">{children}</div>
    </div>
  );
}

function EmployeeRequestCard({ row, onUpdated }: { row: TransportEmployerRow; onUpdated: () => Promise<void> }) {
  return (
    <article className="employee-request-card" data-testid={`card-employee-${row.employerId}`}>
      <div className="employee-card-grid">
        <EmployeeDetail label="Application date" fullWidth>
          <span className="employee-card-date">{shortDateLabel(row.applicationDate)}</span>
        </EmployeeDetail>
        <EmployeeDetail label="Application time">
          <span className="mono">{timeLabel(row.applicationTime)}</span>
        </EmployeeDetail>
        <EmployeeDetail label="Account">
          <span className="employee-card-account">{row.account}</span>
        </EmployeeDetail>
        <EmployeeDetail label="Route">
          <span className="employee-card-route">
            <MapPin size={14} />
            {row.route}
          </span>
        </EmployeeDetail>
        <EmployeeDetail label="Off time">
          <strong className="mono">{timeLabel(row.expectedOffTime)}</strong>
        </EmployeeDetail>
        <EmployeeDetail label="Employer name">
          <strong className="employee-card-name">{row.employerName}</strong>
        </EmployeeDetail>
        <EmployeeDetail label="Booking time">
          <strong className="mono employee-card-booking">{timeLabel(row.bookingTime)}</strong>
        </EmployeeDetail>
        <div className="employee-card-status">
          <span className="employee-detail-label">Status</span>
          <CardStatusEditor row={row} onUpdated={onUpdated} />
        </div>
      </div>
    </article>
  );
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function DashboardPage() {
  const [dashboard, setDashboard] = useState<TransportDashboard | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [isError, setIsError] = useState(false);
  const [errorObj, setErrorObj] = useState<unknown>(null);
  const [isExporting, setIsExporting] = useState(false);

  const loadDashboard = useCallback(async (background = false) => {
    if (background) setIsFetching(true);
    else setIsLoading(true);
    try {
      const data = await fetchDashboardApi();
      setDashboard(data);
      setIsError(false);
      setErrorObj(null);
    } catch (err) {
      setIsError(true);
      setErrorObj(err);
    } finally {
      setIsLoading(false);
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(false);
    const interval = setInterval(() => loadDashboard(true), 30000);
    return () => clearInterval(interval);
  }, [loadDashboard]);

  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [displayMode, setDisplayMode] = useState<'table' | 'cards'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches ? 'cards' : 'table'
  );
  const [exportError, setExportError] = useState('');
  const groups = dashboard?.groups ?? [];
  const visibleGroups = useMemo(() => {
    const term = search.trim().toLowerCase();
    return groups
      .map((group) => ({
        ...group,
        rows: group.rows.filter(
          (row) =>
            (!term ||
              [row.employerName, row.account, row.route, row.applicationId].some((v) =>
                v.toLowerCase().includes(term)
              )) &&
            (!accountFilter || row.account === accountFilter) &&
            (!routeFilter || row.route === routeFilter) &&
            (!statusFilter || row.status === statusFilter)
        ),
      }))
      .filter((g) => g.rows.length > 0);
  }, [groups, search, accountFilter, routeFilter, statusFilter]);
  const visibleRows = useMemo(() => visibleGroups.flatMap((group) => group.rows), [visibleGroups]);
  const activeFilters = !!(search || accountFilter || routeFilter || statusFilter);
  const resetFilters = () => {
    setSearch('');
    setAccountFilter('');
    setRouteFilter('');
    setStatusFilter('');
  };

  const exportFile = async () => {
    setExportError('');
    setIsExporting(true);
    try {
      const rowsToExport = visibleRows.length > 0 ? visibleRows : groups.flatMap((g) => g.rows);
      const headers = [
        'Application Date',
        'Application Time',
        'Account',
        'Route',
        'Expected Off Time',
        'Employer Name',
        'Booking Time',
        'Status',
        'Application ID',
      ];
      const lines = [
        headers.map(escapeCsvCell).join(','),
        ...rowsToExport.map((r) =>
          [
            extractIsoDate(r.applicationDate) || r.applicationDate,
            extract24hTime(r.applicationTime) || r.applicationTime,
            r.account,
            r.route,
            extract24hTime(r.expectedOffTime) || r.expectedOffTime,
            r.employerName,
            extract24hTime(r.bookingTime) || r.bookingTime,
            r.status,
            r.applicationId,
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `Night_Transport_${extractIsoDate(dashboard?.localDate ?? '') || 'schedule'}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(errorText(error));
    } finally {
      setIsExporting(false);
    }
  };

  const refresh = () => loadDashboard(true);
  const refreshAfterMutation = () => loadDashboard(true);

  const cleanLocalTime = extract24hTime(dashboard?.localTime ?? '') || '00:00';
  const latestTimeFormatted = dashboard?.latestSubmissionAt ? timeLabel(dashboard.latestSubmissionAt) : null;

  return (
    <div className="app-shell">
      <TopBar active="dashboard" />
      <main className="dashboard-main panel-enter">
        <div className="dashboard-heading">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" /> NIGHT OPERATIONS
            </div>
            <h1>Night Transport</h1>
            <p className="dashboard-subtitle">Employee requests, expected off times, and booking status.</p>
          </div>
          <div className="dashboard-actions">
            <button
              type="button"
              className="outline-button view-toggle-button"
              onClick={() => setDisplayMode((current) => (current === 'table' ? 'cards' : 'table'))}
              aria-label={`Switch to ${displayMode === 'table' ? 'card' : 'spreadsheet'} view`}
              aria-pressed={displayMode === 'cards'}
              data-testid="button-toggle-dashboard-view"
            >
              {displayMode === 'table' ? <LayoutGrid size={15} /> : <Table2 size={15} />}
              {displayMode === 'table' ? 'Card view' : 'Table view'}
            </button>
            <button
              type="button"
              className="outline-button"
              onClick={refresh}
              disabled={isFetching}
              data-testid="button-refresh-dashboard"
            >
              <RefreshCw size={15} className={isFetching ? 'spin' : ''} /> Refresh
            </button>
            <button
              type="button"
              className="export-button"
              onClick={exportFile}
              disabled={isExporting}
              data-testid="button-export-excel"
            >
              {isExporting ? <LoaderCircle size={16} className="spin" /> : <FileSpreadsheet size={16} />} Export Excel{' '}
              <ArrowDownToLine size={14} />
            </button>
          </div>
        </div>
        {isLoading && <DashboardLoading />}
        {isError && (
          <div className="error-panel" role="alert" data-testid="status-dashboard-error">
            <span className="error-symbol">
              <AlertCircle size={21} />
            </span>
            <div>
              <strong>Schedule unavailable</strong>
              <p>{errorText(errorObj)}</p>
              <button type="button" className="text-button" onClick={refresh} data-testid="button-retry-dashboard">
                Try again <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}
        {exportError && (
          <div className="inline-alert alert-error" role="alert" data-testid="status-export-error">
            <AlertCircle size={16} /> {exportError}
            <button
              type="button"
              className="text-button"
              onClick={() => setExportError('')}
              data-testid="button-dismiss-export-error"
            >
              Dismiss
            </button>
          </div>
        )}
        {dashboard && (
          <>
            <section className="schedule-strip" aria-label="Schedule time information" data-testid="panel-schedule-time">
              <div className="date-block">
                <span className="small-label">SCHEDULE FOR</span>
                <strong data-testid="text-local-date">{dateLabel(dashboard.localDate)}</strong>
              </div>
              <div className="local-time-block">
                <span className="small-label">
                  <span className="live-dot" /> LOCAL TIME
                </span>
                <strong className="mono" data-testid="text-local-time">
                  {cleanLocalTime}
                </strong>
              </div>
              <div className="cleanup-block">
                <span className="small-label">DAILY DATA CLEANUP</span>
                <strong className="mono" data-testid="text-cleanup-time">
                  {timeLabel(dashboard.cleanupTime)}
                </strong>
              </div>
            </section>
            <section className="stats-strip" aria-label="Request totals">
              <Stat label="EMPLOYEES" value={dashboard.summary.totalEmployees} testId="stat-total-employees" />
              <Stat label="PENDING" value={dashboard.summary.pending} accent="stat-pending" testId="stat-pending" />
              <Stat
                label="COMPLETED"
                value={dashboard.summary.completed}
                accent="stat-completed"
                testId="stat-completed"
              />
              <Stat
                label="TRANSPORT GROUPS"
                value={dashboard.summary.transportGroups}
                accent="stat-groups"
                testId="stat-groups"
              />
            </section>
            <section className="schedule-section">
              <div className="schedule-title-row">
                <div>
                  <span className="section-kicker">LIVE SCHEDULE</span>
                  <h2>
                    Employee requests{' '}
                    <span className="group-total mono" data-testid="text-request-count">
                      {visibleRows.length}
                    </span>
                  </h2>
                </div>
                <div className="updated-indicator" data-testid="text-latest-submission">
                  <span className="update-dot" />
                  {latestTimeFormatted ? `Latest request ${latestTimeFormatted}` : 'No submissions yet'}
                </div>
              </div>
              <div className="filters-panel">
                <div className="search-control">
                  <Search size={17} />
                  <input
                    type="search"
                    placeholder="Search employee, account or ID"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    aria-label="Search schedule"
                    data-testid="input-search"
                  />
                </div>
                <select
                  aria-label="Filter by account"
                  value={accountFilter}
                  onChange={(e) => setAccountFilter(e.target.value)}
                  data-testid="filter-account"
                >
                  <option value="">All accounts</option>
                  {accounts.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter by route"
                  value={routeFilter}
                  onChange={(e) => setRouteFilter(e.target.value)}
                  data-testid="filter-route"
                >
                  <option value="">All routes</option>
                  {routes.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  data-testid="filter-status"
                >
                  <option value="">All statuses</option>
                  <option value="pending">Pending</option>
                  <option value="complete">Complete</option>
                </select>
                {activeFilters && (
                  <button
                    type="button"
                    className="reset-button"
                    onClick={resetFilters}
                    data-testid="button-reset-filters"
                  >
                    <FilterX size={15} /> Reset
                  </button>
                )}
              </div>
              {visibleRows.length > 0 ? (
                displayMode === 'table' ? (
                  <div
                    className="table-scroll spreadsheet-table-wrap"
                    role="region"
                    aria-label="Transport request table"
                    tabIndex={0}
                  >
                    <table className="employee-table spreadsheet-table" data-testid="table-transport-requests">
                      <thead>
                        <tr>
                          <th scope="col">Application Date</th>
                          <th scope="col">Application Time</th>
                          <th scope="col">Account</th>
                          <th scope="col">Travel Route &amp; Destination</th>
                          <th scope="col">Expected Off Time</th>
                          <th scope="col">Employer Name</th>
                          <th scope="col">Booking Time</th>
                          <th scope="col">Status</th>
                        </tr>
                      </thead>
                      {visibleGroups.map((group) => (
                        <tbody
                          key={group.groupId}
                          className={`group-band-color-${((group.groupNumber - 1) % 2) + 1}`}
                          data-testid={`group-${group.groupId}`}
                        >
                          <tr className="group-band-row" data-testid={`row-group-${group.groupId}`}>
                            <th scope="rowgroup" colSpan={8}>
                              <div className="group-band-content">
                                <span className="group-band-number">
                                  GROUP {String(group.groupNumber).padStart(2, '0')}
                                </span>
                                <span className="group-band-route">{group.route}</span>
                                <span className="group-band-members">
                                  {group.rows.length === group.employeeCount
                                    ? `${group.employeeCount} employees`
                                    : `${group.rows.length} of ${group.employeeCount} shown`}
                                </span>
                                <span className="group-band-time">
                                  Expected off {timeLabel(group.earliestOffTime)} – {timeLabel(group.latestOffTime)}
                                </span>
                                <span className="group-band-booking">Booking {timeLabel(group.bookingTime)}</span>
                              </div>
                            </th>
                          </tr>
                          {group.rows.map((row) => (
                            <tr key={row.employerId} data-testid={`row-employee-${row.employerId}`}>
                              <td data-label="Application date">
                                <span className="submitted-date">{shortDateLabel(row.applicationDate)}</span>
                              </td>
                              <td data-label="Application time" className="mono">
                                {timeLabel(row.applicationTime)}
                              </td>
                              <td data-label="Account">
                                <span className="account-tag">{row.account}</span>
                              </td>
                              <td data-label="Travel route and destination">
                                <span className="route-cell">{row.route}</span>
                              </td>
                              <td data-label="Expected off time" className="mono cell-time">
                                {timeLabel(row.expectedOffTime)}
                              </td>
                              <td data-label="Employer name">
                                <span className="employee-name">{row.employerName}</span>
                              </td>
                              <td data-label="Booking time" className="mono cell-booking">
                                {timeLabel(row.bookingTime)}
                              </td>
                              <td data-label="Status">
                                <StatusEditor row={row} onUpdated={refreshAfterMutation} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      ))}
                    </table>
                  </div>
                ) : (
                  <div className="group-cards-list" aria-label="Transport requests by group" data-testid="group-cards-view">
                    {visibleGroups.map((group) => {
                      const colorClass = `group-band-color-${((group.groupNumber - 1) % 2) + 1}`;
                      return (
                        <section
                          className={`ride-group-card ${colorClass}`}
                          key={group.groupId}
                          data-testid={`group-card-${group.groupId}`}
                        >
                          <header className="ride-group-header">
                            <div className="ride-group-heading">
                              <span className="ride-group-pin">
                                <MapPin size={20} />
                              </span>
                              <div>
                                <span className="group-band-number">
                                  GROUP {String(group.groupNumber).padStart(2, '0')}
                                </span>
                                <h3>{group.route}</h3>
                              </div>
                            </div>
                            <div className="ride-group-summary">
                              <div>
                                <span>EMPLOYEES</span>
                                <strong>
                                  {group.rows.length === group.employeeCount
                                    ? group.employeeCount
                                    : `${group.rows.length} / ${group.employeeCount}`}
                                </strong>
                              </div>
                              <div>
                                <span>OFF WINDOW</span>
                                <strong>
                                  {timeLabel(group.earliestOffTime)} – {timeLabel(group.latestOffTime)}
                                </strong>
                              </div>
                              <div>
                                <span>BOOK PICKME</span>
                                <strong>{timeLabel(group.bookingTime)}</strong>
                              </div>
                            </div>
                          </header>
                          <div className="ride-employee-list">
                            {group.rows.map((row) => (
                              <EmployeeRequestCard key={row.employerId} row={row} onUpdated={refreshAfterMutation} />
                            ))}
                          </div>
                        </section>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="empty-state" data-testid="status-schedule-empty">
                  <span className="empty-mark">
                    <MapPin size={22} />
                  </span>
                  <strong>{activeFilters ? 'No matching employees' : 'No transport requests yet'}</strong>
                  <p>
                    {activeFilters
                      ? 'Try a different search or clear the filters to see all requests.'
                      : 'Submitted employee requests will appear here, organised by expected off time.'}
                  </p>
                  {activeFilters && (
                    <button
                      type="button"
                      className="outline-button"
                      onClick={resetFilters}
                      data-testid="button-empty-reset"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              )}
            </section>
            <footer className="dashboard-footer">
              <span>Schedule refreshes automatically every 30 seconds.</span>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}

function DashboardLoading() {
  return (
    <div className="loading-dashboard" role="status" data-testid="status-dashboard-loading">
      <div className="skeleton schedule-skeleton" />
      <div className="skeleton stats-skeleton" />
      <div className="skeleton group-skeleton" />
      <div className="loading-caption">
        <LoaderCircle size={15} className="spin" /> Loading live transport schedule…
      </div>
    </div>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function Router() {
  return (
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/" component={RequestPage} />
        <Route path="/dashboard" component={DashboardPage} />
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function App() {
  return (
    <TooltipProvider>
      <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <Router />
      </WouterRouter>
      <Toaster />
    </TooltipProvider>
  );
}

export default App;
