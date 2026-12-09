import { Fragment, useEffect, useRef, useState } from 'react';
import * as api from '../../api';
import type { ReleaseBurndown } from '../../types';
import { bounceCommentNote, bounceCommentEmpty, downloadBouncedRateHtml } from '../../utils/bouncedRateExport';
import BounceTicketAnalysis from './BounceTicketAnalysis';

interface Props { projectId: number; initialRelease?: ReleaseBurndown; onClose: () => void }
type Selection = { releaseId: string; from: string; to: string };
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const timestamp = (value: string) => new Date(value).toLocaleString('en-GB', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' });
const message = (error: unknown) => (error as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Could not load the release report. Please try again.';

export default function BouncedRateModal({ projectId, initialRelease, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [releases, setReleases] = useState<api.ReleaseOption[]>([]);
  const [releaseId, setReleaseId] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [applied, setApplied] = useState<Selection | null>(null);
  const [report, setReport] = useState<api.ReleaseBounceReport | null>(null);
  const [loadingReleases, setLoadingReleases] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => { dialog.current?.showModal(); return () => dialog.current?.close(); }, []);
  useEffect(() => {
    let active = true;
    setLoadingReleases(true);
    setError('');
    api.getProjectReleases(projectId).then(res => {
      if (!active) return;
      setReleases(res.data);
      const preferred = initialRelease?.id.split(':').pop();
      const release = res.data.find(option => option.id === preferred) || res.data[0];
      if (!release) return;
      const end = today();
      const start = (release.id === preferred ? initialRelease?.startDate : null) || release.startDate || `${end.slice(0, 7)}-01`;
      const selection = { releaseId: release.id, from: start <= end ? start : end, to: end };
      setReleaseId(selection.releaseId); setFrom(selection.from); setTo(selection.to); setApplied(selection);
    }).catch(err => { if (active) setError(message(err)); })
      .finally(() => { if (active) setLoadingReleases(false); });
    return () => { active = false; };
  }, [projectId, retry]);

  useEffect(() => {
    if (!applied) return;
    let active = true;
    setLoadingReport(true); setError(''); setReport(null);
    api.getReleaseBounceRate(projectId, applied.releaseId, applied.from, applied.to)
      .then(res => { if (active) setReport(res.data); })
      .catch(err => { if (active) setError(message(err)); })
      .finally(() => { if (active) setLoadingReport(false); });
    return () => { active = false; };
  }, [projectId, applied]);

  const loading = loadingReleases || loadingReport;
  const valid = !!releaseId && !!from && !!to && from <= to;
  const pending = applied && (releaseId !== applied.releaseId || from !== applied.from || to !== applied.to);
  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="bounced-rate-title" className="p-0 max-h-[90vh] w-[min(960px,94vw)] backdrop:bg-black/40" style={{ border: '1px solid #e0e0e0', color: '#161616' }}>
      <div className="px-6 py-4 flex items-center justify-between border-b border-gray-200">
        <h2 id="bounced-rate-title" className="text-lg font-semibold">Bounced Rate</h2>
        <div className="flex gap-2">
          <button type="button" disabled={loading || !report} onClick={() => report && downloadBouncedRateHtml(report)} className="px-3 py-2 text-sm text-white disabled:opacity-50" style={{ background: 'var(--interactive)' }}>Export HTML</button>
          <button type="button" autoFocus onClick={onClose} className="px-3 py-2 text-sm" style={{ border: '1px solid #c6c6c6' }}>Close</button>
        </div>
      </div>
      <div className="p-6 space-y-5">
        <form className="flex flex-wrap gap-4 items-end" onSubmit={event => { event.preventDefault(); if (valid && !loading) setApplied({ releaseId, from, to }); }}>
          <label className="flex-1 min-w-[220px] text-xs font-semibold">Release
            <select aria-label="Release" value={releaseId} disabled={loadingReleases} onChange={e => setReleaseId(e.target.value)} className="block mt-2 px-3 py-2 w-full text-sm border border-gray-300">
              {!releases.length && <option value="">{loadingReleases ? 'Loading releases…' : 'No releases available'}</option>}
              {releases.map(release => <option key={release.id} value={release.id}>{release.name} ({release.projectKey})</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold">From (UTC)<input aria-label="Bounced rate from date" required type="date" value={from} onChange={e => setFrom(e.target.value)} className="block mt-2 px-3 py-2 text-sm border border-gray-300" /></label>
          <label className="text-xs font-semibold">To (UTC)<input aria-label="Bounced rate to date" required type="date" value={to} onChange={e => setTo(e.target.value)} className="block mt-2 px-3 py-2 text-sm border border-gray-300" /></label>
          <button type="submit" disabled={!valid || loading} className="px-4 py-2 text-sm text-white disabled:opacity-50" style={{ background: 'var(--interactive)' }}>GO</button>
        </form>
        {!valid && releases.length > 0 && <p className="text-sm text-red-700">Select a release and valid dates, with From on or before To.</p>}
        {pending && <p className="text-xs text-gray-500">Selection changed. Click GO to update the report. Export HTML uses the report currently displayed.</p>}
        <p className="text-xs text-gray-600">Each ticket is counted once. Bounced tickets must first enter Acceptance Testing and then Bounced within the selected dates. Dates include the full UTC day; current release tickets are used, excluding epics.</p>
        {loading && <p role="status" className="py-8 text-center text-sm text-gray-500">{loadingReleases ? 'Loading releases…' : 'Reading release history, requirements and bounce feedback…'}</p>}
        {error && <div role="alert" className="p-4 text-sm bg-red-50 text-red-800">{error}{!releases.length && <button className="ml-3 underline" onClick={() => setRetry(value => value + 1)}>Retry releases</button>}</div>}
        {!loading && !error && !releases.length && <p className="text-sm text-gray-500">No Jira releases were found for this project.</p>}
        {!loading && report && (
          <>
            <p className="text-sm font-semibold">{report.release.name} · {report.from} to {report.to}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4" aria-label="Bounced rate summary">
              <div className="p-4 bg-gray-50 border border-gray-200"><p className="text-xs text-gray-600">Sent to Acceptance Testing</p><strong className="block text-3xl mt-2">{report.totalAcceptanceTickets}</strong></div>
              <div className="p-4 bg-gray-50 border border-gray-200"><p className="text-xs text-gray-600">Tickets Bounced Back</p><strong className="block text-3xl mt-2" style={{ color: '#da1e28' }}>{report.bouncedTickets}</strong></div>
              <div className="p-4 bg-gray-50 border border-gray-200"><p className="text-xs text-gray-600">Bounced Rate</p><strong className="block text-3xl mt-2" style={{ color: '#0f62fe' }}>{report.bounceRate === null ? '—' : `${report.bounceRate}%`}</strong></div>
            </div>
            <p className="text-xs text-gray-500">{report.totalAcceptanceTickets ? `${report.bouncedTickets} ÷ ${report.totalAcceptanceTickets} × 100. Refreshed ${timestamp(report.asOf)} UTC.` : 'No tickets entered Acceptance Testing in this range, so a bounced rate cannot be calculated.'}</p>
            {report.bouncedTickets > 0 && <p className="text-xs text-gray-600">{bounceCommentNote}</p>}
            {report.tickets.length > 0 && <div className="overflow-auto max-h-[50vh] border border-gray-200"><table className="w-full text-left text-xs">
              <thead className="bg-gray-100 sticky top-0"><tr><th className="p-3">Ticket</th><th className="p-3">Acceptance Testing (UTC)</th><th className="p-3">Bounced (UTC)</th><th className="p-3">Current Status</th></tr></thead>
              <tbody>{report.tickets.map(ticket => <Fragment key={ticket.key}><tr className="border-t border-gray-200" style={{ background: ticket.bouncedAt ? '#fff1f1' : undefined }}>
                <td className="p-3"><strong>{ticket.key}</strong><p className="mt-1">{ticket.summary}</p></td><td className="p-3 whitespace-nowrap">{timestamp(ticket.acceptedAt)}</td><td className="p-3 whitespace-nowrap">{ticket.bouncedAt ? timestamp(ticket.bouncedAt) : 'Not bounced in range'}</td><td className="p-3">{ticket.status}</td>
              </tr>{ticket.bouncedAt && <tr><td colSpan={4} className="p-3 bg-gray-50 border-t border-gray-200">
                <BounceTicketAnalysis ticket={ticket} />
                <details open>
                  <summary className="cursor-pointer font-semibold">Comments before bounce — {ticket.key}{ticket.comments ? ` (${ticket.comments.length})` : ''}</summary>
                  {ticket.commentsError || !ticket.comments ? <p className="mt-3 text-red-700" role="status">{ticket.commentsError || 'Comments unavailable. Click GO to reload.'}</p> : ticket.comments.length ? <div className="mt-3 space-y-3">{ticket.comments.map(comment => <article key={comment.id} className="p-3 bg-white border-l-2 border-gray-300">
                    <p className="text-gray-600"><strong>{comment.author}</strong> · {timestamp(comment.createdAt)} UTC{comment.updatedAt && <> · Edited {timestamp(comment.updatedAt)} UTC</>}</p>
                    <p className="mt-2 whitespace-pre-wrap break-words" style={{ overflowWrap: 'anywhere' }}>{comment.body}</p>
                  </article>)}</div> : <p className="mt-3 text-gray-600">{bounceCommentEmpty}</p>}
                </details>
              </td></tr>}</Fragment>)}</tbody>
            </table></div>}
          </>
        )}
      </div>
    </dialog>
  );
}
