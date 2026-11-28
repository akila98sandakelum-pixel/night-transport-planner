import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, Route, Router as WouterRouter, Switch, useLocation } from 'wouter';
import { AlertCircle, ArrowDownToLine, ArrowRight, Check, FileSpreadsheet, FilterX, LayoutGrid, LoaderCircle, MapPin, Moon, Plus, RefreshCw, Search, ShieldCheck, Table2, Trash2, Users, X } from 'lucide-react';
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

function timeLabel(t: string) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return t;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
function dateLabel(date: string) {
  const parsed = new Date(`${date}T12:00:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat('en-LK', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Colombo' }).format(parsed);
}
function shortDateLabel(date: string) {
  const parsed = new Date(`${date}T12:00:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' }).format(parsed);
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

async function submitRequestApi(payload: TransportRequestInput): Promise<{ employerCount: number; applicationTime: string }> {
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
    applicationTime: String(data?.applicationTime ?? new Date().toTimeString().slice(0, 5)),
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
  return <header className="site-header">
    <div className="topbar">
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
    </div>
    <div className="header-credit">Powered by Akila Sandakelum</div>
  </header>;
}

function FieldLabel({ children, htmlFor, detail }: { children: string; htmlFor: string; detail?: string }) {
  return <div className="field-heading"><label htmlFor={htmlFor}>{children}</label>{detail && <span>{detail}</span>}</div>;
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
  const updateEmployer = (index: number, value: string) => setEmployers((current) => current.map((name, i) => i === index ? value : name));
  const removeEmployer = (index: number) => setEmployers((current) => current.filter((_, i) => i !== index));
  const validEmployers = employers.map((name) => name.trim()).filter(Boolean);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || isPending || !account || !route || !offTime || employers.some((name) => !name.trim()) || !validEmployers.length) return;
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
      setEmployers(['']); setAccount(''); setRoute(''); setOffTime('');
    } catch (err) {
      submittingRef.current = false;
      setIsPending(false);
      setIsError(true);
      setErrorMessage(errorText(err));
    }
  };

  return <div className="app-shell">
    <TopBar active="request" />
    <main className="request-main panel-enter">
      <section className="request-intro">
        <div className="eyebrow"><span className="eyebrow-line" /> AFTER-HOURS PICKME COORDINATION</div>
        <h1>Night Transport<br /><span>Request</span></h1>
        <p className="intro-subtitle">Share your route and expected off time to arrange a shared ride.</p>
        <div className="intro-note"><ShieldCheck size={15} /><span>Requests are grouped by route to arrange shared rides.</span></div>
      </section>
      <section className="request-card" aria-labelledby="request-heading">
        <div className="card-head">
          <div><span className="section-kicker">EMPLOYEE REQUEST</span><h2 id="request-heading">Transport details</h2></div>
        </div>
        {success && <div className="success-notice" role="status" data-testid="status-request-success"><span className="success-icon"><Check size={19} /></span><div><strong>Transport request submitted successfully.</strong><p>{success.count} {success.count === 1 ? 'employee' : 'employees'} submitted at <b className="mono">{timeLabel(success.applicationTime)}</b> Colombo time.</p></div><button type="button" className="icon-button success-close" aria-label="Dismiss success message" data-testid="button-dismiss-success" onClick={() => setSuccess(null)}><X size={17} /></button></div>}
        {isError && <div className="inline-alert alert-error" role="alert" data-testid="status-request-error"><AlertCircle size={17} /> {errorMessage} <button type="button" className="text-button" onClick={() => { setIsError(false); setErrorMessage(''); }} data-testid="button-dismiss-error">Dismiss</button></div>}
        <form onSubmit={submit}>
          <div className="form-grid">
            <div className="field"><FieldLabel htmlFor="account">Account</FieldLabel><select id="account" value={account} required onChange={(e) => setAccount(e.target.value as AccountName)} data-testid="select-account"><option value="" disabled>Select account</option>{accounts.map((a) => <option key={a} value={a}>{a}</option>)}</select></div>
            <div className="field"><FieldLabel htmlFor="route">Travel Route &amp; Destination</FieldLabel><select id="route" value={route} required onChange={(e) => setRoute(e.target.value as RouteName)} data-testid="select-route"><option value="" disabled>Select your route</option>{routes.map((r) => <option key={r} value={r}>{r}</option>)}</select></div>
          </div>
          <div className="field off-time-field"><FieldLabel htmlFor="off-time">Expected Off Time:</FieldLabel><input id="off-time" className="time-input" type="time" lang="en-US" min="20:00" max="07:00" step={300} value={offTime} required onChange={(e) => setOffTime(e.target.value)} data-testid="select-off-time" /></div>
          <div className="employer-section">
            <div className="employer-
