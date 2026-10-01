import { useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Link, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { useCreateTransportRequest, useExportTransportDashboard, useGetTransportDashboard, useUpdateTransportEmployerStatus, getGetTransportDashboardQueryKey, getExportTransportDashboardQueryKey } from '@workspace/api-client-react';
import type { TransportDashboard, TransportEmployerRow, TransportGroup, TransportRequestInput } from '@workspace/api-client-react';
import { AlertCircle, ArrowDownToLine, ArrowRight, Check, Clock3, FileSpreadsheet, FilterX, LoaderCircle, MapPin, Moon, Plus, RefreshCw, Search, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import './index.css';
import './app.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true } } });
const accounts: TransportRequestInput['account'][] = ['BEL', 'Inqube RM', 'Singer', 'Uniliver', 'Dialog'];
const routes: TransportRequestInput['route'][] = ['Colombo Road', 'Minuwangoda Road', 'Negombo Road', 'Gampaha Road'];

function timeLabel(t: string) {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
const timeOptions = Array.from({ length: (23 - 16) * 12 + 12 }, (_, i) => {
  const minutes = 16 * 60 + i * 5;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}).filter((t) => t <= '23:55');
function dateLabel(date: string) {
  const parsed = new Date(`${date}T12:00:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat('en-LK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Colombo' }).format(parsed);
}
function shortDateLabel(date: string) {
  const parsed = new Date(`${date}T12:00:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat('en-LK', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' }).format(parsed);
}
function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

function TopBar({ active }: { active: 'request' | 'dashboard' }) {
  return <header className="topbar">
    <Link href="/" className="brand-link" data-testid="link-brand-home">
      <span className="brand-mark"><Moon size={17} strokeWidth={2.2} /></span>
      <span className="brand-wordmark">NIGHT<span> / </span>TRANSPORT</span>
    </Link>
    <div className="header-right">
      <span className="service-label"><span className="live-dot" /> COLOMBO OPERATIONS</span>
      <nav aria-label="Main navigation" className="main-nav">
        <Link href="/" className={`nav-link ${active === 'request' ? 'selected' : ''}`} data-testid="link-request">Request a ride</Link>
        <Link href="/dashboard" className={`nav-link ${active === 'dashboard' ? 'selected' : ''}`} data-testid="link-dashboard">Planner dashboard</Link>
      </nav>
    </div>
  </header>;
}

function FieldLabel({ children, htmlFor, detail }: { children: string; htmlFor: string; detail?: string }) {
  return <div className="field-heading"><label htmlFor={htmlFor}>{children}</label>{detail && <span>{detail}</span>}</div>;
}
function RequestPage() {
  const [account, setAccount] = useState<TransportRequestInput['account'] | ''>('');
  const [route, setRoute] = useState<TransportRequestInput['route'] | ''>('');
  const [offTime, setOffTime] = useState('');
  const [employers, setEmployers] = useState(['']);
  const [success, setSuccess] = useState<{ count: number; applicationTime: string } | null>(null);
  const submissionKey = useRef<{ signature: string; key: string } | null>(null);
  const submittingRef = useRef(false);
  const create = useCreateTransportRequest();
  const dashboardQuery = useGetTransportDashboard({ query: { queryKey: getGetTransportDashboardQueryKey(), refetchInterval: 30000 } });
  const accepting = dashboardQuery.data?.acceptingRequests;
  const addEmployer = () => setEmployers((current) => [...current, '']);
  const updateEmployer = (index: number, value: string) => setEmployers((current) => current.map((name, i) => i === index ? value : name));
  const removeEmployer = (index: number) => setEmployers((current) => current.filter((_, i) => i !== index));
  const validEmployers = employers.map((name) => name.trim()).filter(Boolean);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || create.isPending || !account || !route || !offTime || employers.some((name) => !name.trim()) || !validEmployers.length || accepting === false) return;
    const requestDetails = { account, route, expectedOffTime: offTime, employers: validEmployers };
    const signature = JSON.stringify(requestDetails);
    if (!submissionKey.current || submissionKey.current.signature !== signature) {
      submissionKey.current = { signature, key: crypto.randomUUID() };
    }
    submittingRef.current = true;
    const payload: TransportRequestInput = { ...requestDetails, idempotencyKey: submissionKey.current.key };
    create.mutate({ data: payload }, {
      onSuccess: (response) => {
        submittingRef.current = false;
        submissionKey.current = null;
        setSuccess({ count: response.employerCount, applicationTime: response.applicationTime });
        setEmployers(['']); setAccount(''); setRoute(''); setOffTime('');
      },
      onError: () => { submittingRef.current = false; },
    });
  };
  return <div className="app-shell">
    <TopBar active="request" />
    <main className="request-main panel-enter">
      <section className="request-intro">
        <div className="eyebrow"><span className="eyebrow-line" /> AFTER-HOURS PICKME COORDINATION</div>
        <h1>Night Transport<br /><span>Request</span></h1>
        <p className="intro-subtitle">Submit your transport requirement before 8:30 PM.</p>
        <div className="intro-note"><ShieldCheck size={15} /><span>Requests are grouped by route to arrange shared rides.</span></div>
      </section>
      <section className="request-card" aria-labelledby="request-heading">
        <div className="card-head">
          <div><span className="section-kicker">EMPLOYEE REQUEST</span><h2 id="request-heading">Transport details</h2></div>
          <span className="deadline-badge"><Clock3 size={14} /> DAILY CUTOFF <b>8:30 PM</b></span>
        </div>
        {dashboardQuery.isLoading && <div className="inline-alert" role="status" data-testid="status-service-loading"><LoaderCircle className="spin" size={17} /> Checking request availability…</div>}
        {dashboardQuery.isError && <div className="inline-alert alert-warn" role="alert" data-testid="status-service-error"><AlertCircle size={17} /> Availability could not be confirmed. Try refreshing the page or check with your planner.</div>}
        {accepting === false && <div className="closed-notice" role="status" data-testid="status-requests-closed"><span className="closed-icon"><Clock3 size={18} /></span><span><strong>Requests are closed for today</strong><small>The daily submission window has ended. Please contact your transport planner for assistance.</small></span></div>}
        {success && <div className="success-notice" role="status" data-testid="status-request-success"><span className="success-icon"><Check size={19} /></span><div><strong>Transport request submitted successfully.</strong><p>{success.count} {success.count === 1 ? 'employee' : 'employees'} submitted at <b className="mono">{timeLabel(success.applicationTime)}</b> Colombo time.</p></div><button type="button" className="icon-button success-close" aria-label="Dismiss success message" data-testid="button-dismiss-success" onClick={() => setSuccess(null)}><X size={17} /></button></div>}
        {create.isError && <div className="inline-alert alert-error" role="alert" data-testid="status-request-error"><AlertCircle size={17} /> {errorText(create.error)} <button type="button" className="text-button" onClick={() => create.reset()} data-testid="button-dismiss-error">Dismiss</button></div>}
        <form onSubmit={submit}>
          <div className="form-grid">
            <div className="field"><FieldLabel htmlFor="account">Account</FieldLabel><select id="account" value={account} required onChange={(e) => setAccount(e.target.value as TransportRequestInput['account'])} data-testid="select-account"><option value="" disabled>Select account</option>{accounts.map((a) => <option key={a} value={a}>{a}</option>)}</select></div>
            <div className="field"><FieldLabel htmlFor="route">Travel Route &amp; Destination</FieldLabel><select id="route" value={route} required onChange={(e) => setRoute(e.target.value as TransportRequestInput['route'])} data-testid="select-route"><option value="" disabled>Select your route</option>{routes.map((r) => <option key={r} value={r}>{r}</option>)}</select></div>
          </div>
          <div className="field off-time-field"><FieldLabel htmlFor="off-time" detail="5-minute intervals">Expected off time</FieldLabel><div className="select-wrap"><Clock3 size={17} /><select id="off-time" value={offTime} required onChange={(e) => setOffTime(e.target.value)} data-testid="select-off-time"><option value="" disabled>Choose a time</option>{timeOptions.map((t) => <option key={t} value={t}>{timeLabel(t)}</option>)}</select></div><small className="field-hint">Your expected departure from the office</small></div>
          <div className="employer-section">
            <div className="employer-heading"><div><FieldLabel htmlFor="employer-0">Employer Name</FieldLabel><p>Each name becomes an individually managed ride request.</p></div><span className="people-count" data-testid="text-employer-count"><Users size={14} /> {validEmployers.length} {validEmployers.length === 1 ? 'person' : 'people'}</span></div>
            <div className="employer-list">{employers.map((name, index) => <div className="employer-input-row" key={index}><span className="row-index mono">{String(index + 1).padStart(2, '0')}</span><input id={`employer-${index}`} value={name} onChange={(e) => updateEmployer(index, e.target.value)} placeholder="Full name" autoComplete="name" aria-label={`Employer name ${index + 1}`} required data-testid={`input-employer-${index}`} /><button type="button" className="icon-button remove-employer" aria-label={`Remove employer ${index + 1}`} disabled={employers.length === 1} onClick={() => removeEmployer(index)} data-testid={`button-remove-employer-${index}`}><Trash2 size={16} /></button></div>)}</div>
            <button type="button" className="add-employer" onClick={addEmployer} disabled={accepting === false} data-testid="button-add-employer"><Plus size={16} /> + Add</button>
          </div>
          <div className="form-footer"><span className="secure-copy"><ShieldCheck size={15} /> Details shared with your transport planner only</span><button className="submit-button" type="submit" disabled={create.isPending || accepting === false || dashboardQuery.isLoading || dashboardQuery.isError} data-testid="button-submit-request">{create.isPending ? <><LoaderCircle className="spin" size={17} /> Submitting…</> : <>Submit request <ArrowRight size={17} /></>}</button></div>
        </form>
      </section>
      <footer className="request-footer"><span>AFTER-HOURS TRANSPORT DESK</span><span>Times shown in Sri Lanka Standard Time · UTC+5:30</span></footer>
    </main>
  </div>;
}

function Stat({ label, value, accent, testId }: { label: string; value: number; accent?: string; testId: string }) {
  return <div className="stat-cell" data-testid={testId}><span className="stat-label">{label}</span><strong className={accent ?? ''}>{value}</strong></div>;
}
function StatusEditor({ row }: { row: TransportEmployerRow }) {
  const client = useQueryClient();
  const mutation = useUpdateTransportEmployerStatus();
  const update = (status: 'pending' | 'complete') => {
    if (status === row.status || mutation.isPending) return;
    mutation.mutate({ employerId: row.employerId, data: { status } }, {
      onSuccess: () => client.invalidateQueries({ queryKey: getGetTransportDashboardQueryKey() }),
    });
  };
  return <div className="status-control" aria-label={`Status for ${row.employerName}`} data-testid={`status-control-${row.employerId}`}>
    <button type="button" onClick={() => update('pending')} disabled={mutation.isPending} aria-pressed={row.status === 'pending'} className={`status-option ${row.status === 'pending' ? 'is-pending' : ''}`} data-testid={`button-status-pending-${row.employerId}`}>Pending</button>
    <button type="button" onClick={() => update('complete')} disabled={mutation.isPending} aria-pressed={row.status === 'complete'} className={`status-option ${row.status === 'complete' ? 'is-complete' : ''}`} data-testid={`button-status-complete-${row.employerId}`}>{mutation.isPending ? <LoaderCircle size={12} className="spin" /> : <Check size={12} />} Complete</button>
  </div>;
}
function DashboardPage() {
  const dashboardQuery = useGetTransportDashboard({ query: { queryKey: getGetTransportDashboardQueryKey(), refetchInterval: 30000 } });
  const exportQuery = useExportTransportDashboard({ query: { queryKey: getExportTransportDashboardQueryKey(), enabled: false } });
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [exportError, setExportError] = useState('');
  const dashboard = dashboardQuery.data as TransportDashboard | undefined;
  const groups = dashboard?.groups ?? [];
  const visibleGroups = useMemo(() => {
    const term = search.trim().toLowerCase();
    return groups.map((group) => ({ ...group, rows: group.rows.filter((row) =>
      (!term || [row.employerName, row.account, row.route, row.applicationId].some((v) => v.toLowerCase().includes(term))) &&
      (!accountFilter || row.account === accountFilter) && (!routeFilter || row.route === routeFilter) && (!statusFilter || row.status === statusFilter)
    ) })).filter((g) => g.rows.length > 0);
  }, [groups, search, accountFilter, routeFilter, statusFilter]);
  const activeFilters = !!(search || accountFilter || routeFilter || statusFilter);
  const resetFilters = () => { setSearch(''); setAccountFilter(''); setRouteFilter(''); setStatusFilter(''); };
  const exportFile = async () => {
    setExportError('');
    try {
      const result = await exportQuery.refetch();
      if (!result.data) throw result.error ?? new Error('The workbook could not be created.');
      const url = URL.createObjectURL(result.data);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `Night_Transport_${dashboard?.localDate ?? 'schedule'}.xlsx`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    } catch (error) { setExportError(errorText(error)); }
  };
  const refresh = () => dashboardQuery.refetch();
  return <div className="app-shell">
    <TopBar active="dashboard" />
    <main className="dashboard-main panel-enter">
      <div className="dashboard-heading">
        <div><div className="eyebrow"><span className="eyebrow-line" /> NIGHT OPERATIONS</div><h1>Night Transport Dashboard</h1><p className="dashboard-subtitle">Active requests, arranged into route-ready groups.</p></div>
        <div className="dashboard-actions">
          <button type="button" className="outline-button" onClick={refresh} disabled={dashboardQuery.isFetching} data-testid="button-refresh-dashboard"><RefreshCw size={15} className={dashboardQuery.isFetching ? 'spin' : ''} /> Refresh</button>
          <button type="button" className="export-button" onClick={exportFile} disabled={exportQuery.isFetching} data-testid="button-export-excel">{exportQuery.isFetching ? <LoaderCircle size={16} className="spin" /> : <FileSpreadsheet size={16} />} Export Excel <ArrowDownToLine size={14} /></button>
        </div>
      </div>
      {dashboardQuery.isLoading && <DashboardLoading />}
      {dashboardQuery.isError && <div className="error-panel" role="alert" data-testid="status-dashboard-error"><span className="error-symbol"><AlertCircle size={21} /></span><div><strong>Schedule unavailable</strong><p>{errorText(dashboardQuery.error)}</p><button type="button" className="text-button" onClick={refresh} data-testid="button-retry-dashboard">Try again <ArrowRight size={14} /></button></div></div>}
      {exportError && <div className="inline-alert alert-error" role="alert" data-testid="status-export-error"><AlertCircle size={16} /> {exportError}<button type="button" className="text-button" onClick={() => setExportError('')} data-testid="button-dismiss-export-error">Dismiss</button></div>}
      {dashboard && <>
        <section className="schedule-strip" aria-label="Schedule time information" data-testid="panel-schedule-time">
          <div className="date-block"><span className="small-label">SCHEDULE FOR</span><strong data-testid="text-local-date">{dateLabel(dashboard.localDate)}</strong></div>
          <div className="local-time-block"><span className="small-label"><span className="live-dot" /> SRI LANKA LOCAL TIME</span><strong className="mono" data-testid="text-local-time">{dashboard.localTime.slice(0, 5)}<small>:{dashboard.localTime.slice(6, 8)}</small></strong></div>
          <div className="cutoff-block"><span className="small-label">REQUEST CUTOFF</span><strong className="mono" data-testid="text-cutoff-time">{timeLabel(dashboard.cutoffTime)}</strong></div>
          <div className={`accepting-state ${dashboard.acceptingRequests ? 'open' : 'closed'}`} data-testid="status-accepting-requests"><span />{dashboard.acceptingRequests ? 'Accepting requests' : 'Request window closed'}</div>
        </section>
        <section className="stats-strip" aria-label="Request totals">
          <Stat label="EMPLOYEES" value={dashboard.summary.totalEmployees} testId="stat-total-employees" />
          <Stat label="PENDING" value={dashboard.summary.pending} accent="stat-pending" testId="stat-pending" />
          <Stat label="COMPLETED" value={dashboard.summary.completed} accent="stat-completed" testId="stat-completed" />
          <Stat label="TRANSPORT GROUPS" value={dashboard.summary.transportGroups} accent="stat-groups" testId="stat-groups" />
        </section>
        <section className="schedule-section">
          <div className="schedule-title-row"><div><span className="section-kicker">LIVE SCHEDULE</span><h2>Route groups <span className="group-total mono" data-testid="text-group-count">{dashboard.summary.transportGroups}</span></h2></div><div className="updated-indicator" data-testid="text-latest-submission"><span className="update-dot" />{dashboard.latestSubmissionAt ? `Latest request ${new Date(dashboard.latestSubmissionAt).toLocaleTimeString('en-LK', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo' })}` : 'No submissions yet'}</div></div>
          <div className="filters-panel">
            <div className="search-control"><Search size={17} /><input type="search" placeholder="Search employee, account or ID" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search schedule" data-testid="input-search" /></div>
            <select aria-label="Filter by account" value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} data-testid="filter-account"><option value="">All accounts</option>{accounts.map((a) => <option key={a}>{a}</option>)}</select>
            <select aria-label="Filter by route" value={routeFilter} onChange={(e) => setRouteFilter(e.target.value)} data-testid="filter-route"><option value="">All routes</option>{routes.map((r) => <option key={r}>{r}</option>)}</select>
            <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} data-testid="filter-status"><option value="">All statuses</option><option value="pending">Pending</option><option value="complete">Complete</option></select>
            {activeFilters && <button type="button" className="reset-button" onClick={resetFilters} data-testid="button-reset-filters"><FilterX size={15} /> Reset</button>}
          </div>
          {visibleGroups.length > 0 ? <div className="groups-list">{visibleGroups.map((group) => <GroupCard key={group.groupId} group={group} />)}</div> :
            <div className="empty-state" data-testid="status-schedule-empty"><span className="empty-mark"><MapPin size={22} /></span><strong>{activeFilters ? 'No matching employees' : 'No transport requests yet'}</strong><p>{activeFilters ? 'Try a different search or clear the filters to see all route groups.' : 'Submitted employee requests will appear here, organised by route.'}</p>{activeFilters && <button type="button" className="outline-button" onClick={resetFilters} data-testid="button-empty-reset">Clear filters</button>}</div>}
        </section>
        <footer className="dashboard-footer"><span>Schedule refreshes automatically every 30 seconds.</span><span>{dashboard.cleanupAt ? `Daily cleanup ${new Date(dashboard.cleanupAt).toLocaleTimeString('en-LK', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo' })}` : 'Times are calculated in Asia/Colombo'}</span></footer>
      </>}
    </main>
  </div>;
}
function GroupCard({ group }: { group: TransportGroup & { rows: TransportEmployerRow[] } }) {
  return <article className={`group-card ${group.groupNumber % 2 === 0 ? 'group-even' : 'group-odd'}`} data-testid={`card-group-${group.groupId}`}>
    <div className="group-head">
      <div className="group-route"><span className="route-marker"><MapPin size={17} /></span><div><span className="group-overline">GROUP {String(group.groupNumber).padStart(2, '0')}</span><h3 data-testid={`text-group-route-${group.groupId}`}>{group.route}</h3></div></div>
      <div className="group-metrics">
        <div><span>EMPLOYEES</span><strong className="mono" data-testid={`text-group-size-${group.groupId}`}>{group.employeeCount}</strong></div>
        <div><span>OFF WINDOW</span><strong className="mono">{timeLabel(group.earliestOffTime)} <i>—</i> {timeLabel(group.latestOffTime)}</strong></div>
        <div className="booking-time"><span>BOOK PICKME</span><strong className="mono" data-testid={`text-booking-time-${group.groupId}`}>{timeLabel(group.bookingTime)}</strong></div>
      </div>
    </div>
    <div className="table-scroll">
      <table className="employee-table">
        <thead><tr><th>APPLICATION DATE</th><th>APPLICATION TIME</th><th>ACCOUNT</th><th>TRAVEL ROUTE &amp; DESTINATION</th><th>EXPECTED OFF TIME</th><th>EMPLOYER NAME</th><th>BOOKING TIME</th><th>STATUS</th></tr></thead>
        <tbody>{group.rows.map((row) => <tr key={row.employerId} data-testid={`row-employee-${row.employerId}`}>
          <td data-label="Application date"><span className="submitted-date">{shortDateLabel(row.applicationDate)}</span></td>
          <td data-label="Application time" className="mono">{timeLabel(row.applicationTime)}</td>
          <td data-label="Account"><span className="account-tag">{row.account}</span></td>
          <td data-label="Route"><span className="route-cell"><MapPin size={13} />{row.route}</span></td>
          <td data-label="Off time" className="mono cell-time">{timeLabel(row.expectedOffTime)}</td>
          <td data-label="Employer name"><span className="employee-name">{row.employerName}</span></td>
          <td data-label="Booking time" className="mono cell-booking">{timeLabel(row.bookingTime)}</td>
          <td data-label="Status"><StatusEditor row={row} /></td>
        </tr>)}</tbody>
      </table>
    </div>
  </article>;
}
function DashboardLoading() {
  return <div className="loading-dashboard" role="status" data-testid="status-dashboard-loading"><div className="skeleton schedule-skeleton" /><div className="skeleton stats-skeleton" /><div className="skeleton group-skeleton" /><div className="loading-caption"><LoaderCircle size={15} className="spin" /> Loading live transport schedule…</div></div>;
}
function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}
function Router() {
  return <RoutedErrorBoundary><Switch><Route path="/" component={RequestPage} /><Route path="/dashboard" component={DashboardPage} /><Route component={NotFound} /></Switch></RoutedErrorBoundary>;
}
function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><Router /></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}
export default App;