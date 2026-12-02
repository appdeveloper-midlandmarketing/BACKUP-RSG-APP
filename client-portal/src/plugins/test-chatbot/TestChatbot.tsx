import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUp, ArrowUpRight, Maximize2, MessageSquareText, Minimize2, Plus, RotateCw, Trash2, X } from 'lucide-react';
import Chart from 'chart.js/auto';
import type { ChartType } from 'chart.js';
import { apiFetch } from '../../api/client';
import './chatbot.css';

type ChartData = { type: 'bar' | 'line' | 'pie' | 'doughnut' | 'stacked' | 'kpi'; labels: string[];
  series: { label: string; values: number[] }[] };
type Result = { text: string; chart?: ChartData; period?: string; path?: string; filters?: Record<string, string>;
  columns?: string[]; rows?: (string | number | null)[][]; total?: number; page?: number };
type Action = { kind: 'message'; text: string } | { kind: 'remove' };
type Snapshot = { history: string[]; result?: Result };
type Conversation = { id: string; title: string };
type Capabilities = { items: Conversation[] };
type Entry = { text: string; fromUser?: boolean; result?: Result };
const endpoint = '/test-chatbot/client';
const pagePaths = new Set(["/dashboard","/attendance","/patrols","/branches","/reports","/incidents","/requests"]);

function BusinessChart({ data, title }: { data: ChartData; title: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current || !data.labels.length || data.type === 'kpi') return;
    const theme = getComputedStyle(canvas.current);
    const text = theme.color;
    const primary = theme.getPropertyValue('--chat-red').trim();
    const border = theme.borderTopColor;
    const type: ChartType = data.type === 'stacked' ? 'bar' : data.type;
    const circular = type === 'pie' || type === 'doughnut';
    const palette = (index: number) => {
      if (index === 0) return primary;
      if (index === 1) return text;
      return 'hsl(' + ((index * 137.5) % 360) + ' 62% 54%)';
    };
    const chart = new Chart(canvas.current, {
      type, data: { labels: data.labels, datasets: data.series.map((series, i) => ({
        label: series.label, data: series.values, borderColor: circular ? border : palette(i),
        backgroundColor: circular ? data.labels.map((_, j) => palette(j)) : palette(i),
      })) },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, color: text,
        scales: circular ? undefined : {
          x: { stacked: data.type === 'stacked', ticks: { color: text }, grid: { color: border } },
          y: { stacked: data.type === 'stacked', beginAtZero: true, ticks: { color: text, precision: 0 }, grid: { color: border } },
        },
        plugins: { title: { display: true, text: title, color: text }, legend: { labels: { color: text } } },
      },
    });
    return () => chart.destroy();
  }, [data, title]);
  if (!data.labels.length) return <p>No chart data for this selection.</p>;
  if (data.type === 'kpi') return <dl>{data.labels.map((label, i) =>
    <div key={i}><dt>{label}</dt><dd>{data.series[0]?.values[i] ?? 0}</dd></div>)}</dl>;
  return <>
    <div className="test-chatbot-chart"><canvas ref={canvas} aria-label={title} role="img" /></div>
    <details><summary>Chart values</summary><div className="test-chatbot-table"><table>
      <thead><tr><th>Group</th>{data.series.map(series => <th key={series.label}>{series.label}</th>)}</tr></thead>
      <tbody>{data.labels.map((label, i) => <tr key={i}><th scope="row">{label}</th>{data.series.map(series =>
        <td key={series.label}>{series.values[i]}</td>)}</tr>)}</tbody>
    </table></div></details>
  </>;
}

export function TestChatbot() {
  const navigate = useNavigate();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [id, setId] = useState<string>(() => crypto.randomUUID());
  const [input, setInput] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<{ action: Action; id?: string }>();
  const body = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const status = (signal?: AbortSignal) => apiFetch<Capabilities>(endpoint + '/conversations', { signal });
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const loadCapabilities = () => {
      void status(controller.signal).then(value => {
        if (!controller.signal.aborted) { setCapabilities(value); setEnabled(true); }
      }).catch((failure: { status?: number }) => {
        if (!controller.signal.aborted && ++attempts <= 3) {
          const code = failure?.status ?? 0;
          if (code === 0 || code === 429 || code >= 500) {
            timer = setTimeout(loadCapabilities, code === 429 ? 30000 : 2000 * attempts);
          }
        }
      });
    };
    loadCapabilities();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [entries, busy, open]);
  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus());
  }

  function fresh() {
    setId(crypto.randomUUID());
    setEntries([]); setRetry(undefined); setError(''); setInput('');
  }

  async function load(conversationId: string) {
    if (!conversationId) { fresh(); return; }
    setBusy(true); setError(''); setRetry(undefined); setInput('');
    try {
      const info = await apiFetch<Snapshot>(endpoint + '/conversations/' + conversationId);
      setId(conversationId);
      setEntries([...info.history.map(text => ({ text })), ...(info.result ? [{ text: info.result.text, result: info.result }] : [])]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load the conversation.');
    } finally { setBusy(false); }
  }

  async function send(action: Action, previousId?: string) {
    if (busy) return;
    const requestId = previousId ?? crypto.randomUUID();
    setBusy(true); setError(''); setRetry(undefined);
    if (action.kind === 'message' && !previousId) {
      setInput('');
      if (!/\b(password|email|phone|bearer|secret|credentials)\b|\S+@\S+|\+?\d[\d ()-]{6,}\d/i.test(action.text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ''))) {
        setEntries(values => [...values.slice(-22), { text: action.text, fromUser: true }]);
      }
    }
    try {
      const payload = await apiFetch<Snapshot>(endpoint + '/commands', {
        method: 'POST', body: JSON.stringify({
          request_id: requestId, conversation_id: id, action,
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      if (action.kind === 'remove') {
        setCapabilities(value => value && { ...value, items: value.items.filter(item => item.id !== id) });
        fresh();
      }
      else {
        if (payload.result) {
          const result = payload.result;
          setEntries(values => [...values.slice(-22), { text: result.text, result }]);
        }
        if (payload.history.length) {
          setCapabilities(value => value && { ...value, items: [
            { id, title: payload.history[0] }, ...value.items.filter(item => item.id !== id),
          ].slice(0, 20) });
        }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not complete the request.');
      const problem = failure as { status?: number; code?: string };
      if (action.kind === 'message' && problem.code !== 'SENSITIVE_INPUT' && (!problem.status || problem.status >= 500 || problem.status === 429)) setRetry({ action });
      if (action.kind === 'remove' && !problem.status) setRetry({ action, id: requestId });
    } finally { setBusy(false); }
  }

  if (!enabled) return null;
  if (!open) return (
    <button ref={launcher} className="test-chatbot-launcher" type="button" onClick={() => setOpen(true)}>
      <span className="test-chatbot-launcher-logo"><img src="/RSG%20logo.png" alt="RSG" /></span>
      RSG AI Assistant
    </button>
  );
  const sizeLabel = wide ? 'Reduce panel width' : 'Expand panel';
  return <section className={'test-chatbot-panel' + (wide ? ' test-chatbot-wide' : '')} aria-labelledby="rsg-chatbot-title"
    onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.stopPropagation();
        close();
      }
    }}>
    <header className="test-chatbot-header">
      <span className="test-chatbot-brand"><img src="/RSG%20logo.png" alt="RSG" /></span>
      <div className="test-chatbot-title-group">
        <h2 id="rsg-chatbot-title">RSG AI Assistant</h2>
        <span className="test-chatbot-online"><span className="test-chatbot-dot" aria-hidden="true" />Online Now</span>
      </div>
      <button className="test-chatbot-icon-button test-chatbot-expand" type="button" aria-label={sizeLabel} title={sizeLabel}
        onClick={() => setWide(!wide)}>
        {wide ? <Minimize2 aria-hidden="true" size={17} /> : <Maximize2 aria-hidden="true" size={17} />}
      </button>
      <button ref={closeButton} className="test-chatbot-icon-button" type="button" aria-label="Close chatbot" title="Close chatbot" onClick={close}>
        <X aria-hidden="true" size={20} />
      </button>
    </header>
    <div className="test-chatbot-controls">
      <select aria-label="Conversation" value={capabilities?.items.some(item => item.id === id) ? id : ''} disabled={busy}
        onChange={event => void load(event.target.value)}>
        <option value="">New conversation</option>
        {capabilities?.items.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
      <button className="test-chatbot-icon-button" type="button" aria-label="New conversation" title="New conversation" disabled={busy} onClick={fresh}>
        <Plus aria-hidden="true" size={18} />
      </button>
      {capabilities?.items.some(item => item.id === id) && <>
        <button className="test-chatbot-icon-button" type="button" aria-label="Reload conversation" title="Reload conversation" disabled={busy}
          onClick={() => void load(id)}><RotateCw aria-hidden="true" size={16} /></button>
        <button className="test-chatbot-icon-button" type="button" aria-label="Remove conversation" title="Remove conversation" disabled={busy}
          onClick={() => void send({ kind: 'remove' })}><Trash2 aria-hidden="true" size={16} /></button>
      </>}
    </div>
    <div className="test-chatbot-body" ref={body}>
      {entries.length === 0 && <div className="test-chatbot-empty">
        <div className="test-chatbot-row">
          <span className="test-chatbot-avatar"><img src="/RSG%20logo.png" alt="RSG" /></span>
          <div className="test-chatbot-msg-col">
            <span className="test-chatbot-sender">RSG AI Assistant</span>
            <article className="test-chatbot-bubble"><p>Hello! How can I help you with RSG operations today?</p></article>
          </div>
        </div>
        <div className="test-chatbot-suggestions">
          {['Today’s attendance', 'Patrol scans this week', 'Show approved incidents'].map(command =>
            <button type="button" key={command} disabled={busy} onClick={() => void send({ kind: 'message', text: command })}>
              {command}
            </button>)}
        </div>
      </div>}
      {entries.map((entry, i) => {
        const result = entry.result;
        if (entry.fromUser) {
          return <article key={i} className="test-chatbot-bubble test-chatbot-user"><p>{entry.text}</p></article>;
        }
        return <div key={i} className="test-chatbot-row">
          <span className="test-chatbot-avatar"><img src="/RSG%20logo.png" alt="RSG" /></span>
          <div className="test-chatbot-msg-col">
            <span className="test-chatbot-sender">RSG AI Assistant</span>
            <article className="test-chatbot-bubble">
              <p>{entry.text}</p>
              {result?.period && <p className="test-chatbot-period">{result.period}</p>}
              {result?.chart && <BusinessChart data={result.chart} title={entry.text} />}
              {!!result?.rows?.length && <div className="test-chatbot-table"><table>
                <thead><tr>{result.columns?.map(column => <th key={column}>{column}</th>)}</tr></thead>
                <tbody>{result.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, col) =>
                  <td key={col}>{cell ?? '—'}</td>)}</tr>)}</tbody>
              </table></div>}
              {result?.path && pagePaths.has(result.path) && <button type="button" onClick={() => {
                navigate(result.path! + (result.filters ? '?' + new URLSearchParams(result.filters).toString() : ''));
                close();
              }}>Open page</button>}
              {i === entries.length - 1 && !!result?.page && (result.total ?? 0) > 20 && <div className="test-chatbot-actions">
                <button type="button" disabled={busy || result.page === 1} onClick={() => void send({ kind: 'message', text: 'Previous page' })}>Previous</button>
                <span>Page {result.page}</span>
                <button type="button" disabled={busy || result.page * 20 >= (result.total ?? 0)}
                  onClick={() => void send({ kind: 'message', text: 'Next page' })}>Next</button>
              </div>}
            </article>
          </div>
        </div>;
      })}
      {busy && <p className="test-chatbot-status" role="status">Processing…</p>}
      {error && <p className="test-chatbot-error" role="alert">{error}</p>}
      {retry && <button type="button" disabled={busy} onClick={() => void send(retry.action, retry.id)}>Retry</button>}
    </div>
    <form className="test-chatbot-input" onSubmit={event => { event.preventDefault(); if (input.trim()) void send({ kind: 'message', text: input }); }}>
      <input maxLength={500} aria-label="Business command" placeholder="Reply to RSG AI Assistant..." value={input} onChange={event => setInput(event.target.value)} />
      <button type="submit" className="test-chatbot-primary test-chatbot-icon-button" aria-label="Send message" title="Send message"
        disabled={busy || !input.trim()}><ArrowUp aria-hidden="true" size={21} /></button>
    </form>
  </section>;
}
