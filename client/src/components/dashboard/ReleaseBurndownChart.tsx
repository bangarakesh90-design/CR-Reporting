import {
  CartesianGrid, Legend, Line, LineChart, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useEffect, useState } from 'react';
import * as api from '../../api';
import type { ReleaseBurndown } from '../../types';

const formatDate = (date: string, year = false) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', ...(year ? { year: 'numeric' as const } : {}), timeZone: 'UTC',
});

// Shown when the dashboard has no default release, so the release picker is still available.
const PLACEHOLDER_RELEASE: ReleaseBurndown = {
  id: '', name: 'No release selected', startDate: null, endDate: new Date().toISOString().slice(0, 10),
  firstTicketKey: null, totalTickets: 0, completedTickets: 0, remainingTickets: 0,
  asOf: new Date().toISOString(), points: [],
};

export default function ReleaseBurndownChart({ release: releaseProp, projectIds = [] }: { release?: ReleaseBurndown; projectIds?: number[] }) {
  const defaultRelease = releaseProp ?? PLACEHOLDER_RELEASE;
  const isPlaceholder = !releaseProp ;
  const idOf = (id: string) => id.slice(id.lastIndexOf(':') + 1);
  const defaultReleaseId = idOf(defaultRelease.id);
  // `loaded` replaces the dashboard's default series when another release or date range is chosen,
  // until Reset or until the dashboard refreshes.
  const [loaded, setLoaded] = useState<ReleaseBurndown | null>(null);
  const release = loaded ?? defaultRelease;
  const [releaseId, setReleaseId] = useState(defaultReleaseId);
  const [releases, setReleases] = useState<api.ReleaseOption[]>([]);
  const [start, setStart] = useState(defaultRelease.startDate || '');
  const [end, setEnd] = useState(defaultRelease.endDate);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const today = release.asOf.slice(0, 10);

  useEffect(() => {
    setLoaded(null);
    setReleaseId(defaultReleaseId);
    setStart(defaultRelease.startDate || '');
    setEnd(defaultRelease.endDate);
    setError('');
  }, [defaultRelease, defaultReleaseId]);

  // Every release of the selected project(s), so any of them can be charted.
  const projectKey = projectIds.join(',');
  useEffect(() => {
    let active = true;
    Promise.allSettled(projectIds.map(id => api.getProjectReleases(id).then(res => res.data)))
      .then(results => {
        if (!active) return;
        const seen = new Set<string>();
        const merged: api.ReleaseOption[] = [];
        for (const result of results) {
          if (result.status !== 'fulfilled') continue;
          for (const option of result.value) {
            if (seen.has(option.id)) continue;
            seen.add(option.id);
            merged.push(option);
          }
        }
        setReleases(merged);
      });
    return () => { active = false; };
  }, [projectKey]);

  const validRange = !!start && !!end && start <= end;
  const dirty = start !== (release.startDate || '') || end !== release.endDate;

  // Loads a release's burndown. Without dates the server picks the release's own start/end.
  async function load(id: string, from?: string, to?: string) {
    if (loading || projectIds.length === 0) return;
    setLoading(true);
    setError('');
    try {
      // The release can belong to any of the selected projects; use the first that knows it.
      let lastError = 'Could not load the burndown for this release.';
      for (const projectId of projectIds) {
        try {
          const res = await api.getReleaseBurndown(projectId, id, from, to);
          setLoaded(res.data);
          setReleaseId(id);
          setStart(res.data.startDate || '');
          setEnd(res.data.endDate);
          return;
        } catch (err: unknown) {
          const response = (err as { response?: { status?: number; data?: { error?: string } } })?.response;
          lastError = response?.data?.error || lastError;
          if (response?.status !== 404) break;
        }
      }
      setError(lastError);
    } finally {
      setLoading(false);
    }
  }

  function applyRange() {
    if (validRange) load(releaseId, start, end);
  }

  function resetAll() {
    setLoaded(null);
    setReleaseId(defaultReleaseId);
    setStart(defaultRelease.startDate || '');
    setEnd(defaultRelease.endDate);
    setError('');
  }

  const releaseOptions = releases.length > 0 ? releases : (isPlaceholder ? [] : [{ id: defaultReleaseId, name: defaultRelease.name, released: false } as api.ReleaseOption]);
  const showEmptyPrompt = isPlaceholder && !loaded;
  const isDefaultView = !loaded && releaseId === defaultReleaseId;

  return (
    <div>
      <form
        onSubmit={event => { event.preventDefault(); applyRange(); }}
        className="flex flex-wrap items-end gap-3 mb-3 p-3"
        style={{ background: '#f4f4f4', border: '1px solid #e0e0e0' }}
        aria-label="Burndown date range"
      >
        <label className="text-xs" style={{ color: '#525252' }}>
          <span className="block font-semibold uppercase tracking-wider mb-1">Release</span>
          <select
            value={releaseId}
            onChange={e => load(e.target.value)}
            disabled={loading || projectIds.length === 0}
            className="px-2 py-1.5 text-sm"
            style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616', minWidth: 190, maxWidth: 260 }}
          >
            {releaseId === '' && <option value="" disabled>Select a release…</option>}
            {[{ label: 'Unreleased', list: releaseOptions.filter(option => !option.released) }, { label: 'Released', list: releaseOptions.filter(option => option.released) }]
              .filter(group => group.list.length > 0)
              .map(group => (
                <optgroup key={group.label} label={group.label}>
                  {group.list.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                </optgroup>
              ))}
          </select>
        </label>
        <label className="text-xs" style={{ color: '#525252' }}>
          <span className="block font-semibold uppercase tracking-wider mb-1">Start date</span>
          <input type="date" value={start} onChange={e => setStart(e.target.value)} required className="px-2 py-1.5 text-sm" style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }} />
        </label>
        <label className="text-xs" style={{ color: '#525252' }}>
          <span className="block font-semibold uppercase tracking-wider mb-1">End date</span>
          <input type="date" value={end} onChange={e => setEnd(e.target.value)} required className="px-2 py-1.5 text-sm" style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }} />
        </label>
        <button
          type="submit"
          disabled={!validRange || loading || projectIds.length === 0}
          className="px-3 py-1.5 text-sm font-medium disabled:opacity-50"
          style={{ border: '1px solid var(--interactive)', background: 'var(--interactive)', color: '#ffffff' }}
        >
          {loading ? 'Loading…' : 'Apply'}
        </button>
        <button
          type="button"
          onClick={resetAll}
          disabled={loading || (isDefaultView && !dirty)}
          className="px-3 py-1.5 text-sm font-medium disabled:opacity-50"
          style={{ border: '1px solid #c6c6c6', background: '#ffffff', color: '#161616' }}
        >
          Reset
        </button>
        {loaded?.custom && <span className="text-xs font-semibold px-2 py-1" style={{ background: 'rgba(15,98,254,0.1)', color: '#0043ce' }}>Custom range</span>}
        {!validRange && (start || end) && <span role="alert" className="text-xs" style={{ color: '#a2191f' }}>Start must be on or before End.</span>}
        {error && <span role="alert" className="text-xs" style={{ color: '#a2191f' }}>{error}</span>}
      </form>
      {showEmptyPrompt ? (
        <p className="text-sm py-6" style={{ color: '#6f6f6f' }}>Select a release above to see its burndown.</p>
      ) : (<>
      <p className="text-sm font-semibold mb-1" style={{ color: '#161616' }}>{release.name}</p>
      <p className="text-xs mb-3" style={{ color: '#525252' }}>
        {release.startDate ? `${formatDate(release.startDate, true)} – ${formatDate(release.endDate, true)}` : `Target: ${formatDate(release.endDate, true)}`}
        {release.firstTicketKey && <span className="block mt-1">Development started with {release.firstTicketKey}</span>}
      </p>
      <div className="grid grid-cols-3 gap-3 mb-3 text-xs" style={{ color: '#525252' }}>
        <div><strong className="block text-lg font-semibold" style={{ color: '#161616' }}>{release.totalTickets}</strong>Total tickets</div>
        <div><strong className="block text-lg font-semibold" style={{ color: '#198038' }}>{release.completedTickets}</strong>Completed</div>
        <div><strong className="block text-lg font-semibold" style={{ color: '#0f62fe' }}>{release.remainingTickets}</strong>Remaining</div>
      </div>
      {release.points.length > 0 ? (
        <div role="img" aria-label={`${release.name} ticket burndown from ${release.startDate} to ${release.endDate}. ${release.remainingTickets} of ${release.totalTickets} tickets remain as of ${today}.`}>
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={release.points} margin={{ top: 20, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e0e0e0" />
              <XAxis dataKey="date" tickFormatter={date => formatDate(date)} minTickGap={35} interval="preserveStartEnd" tick={{ fontSize: 11, fill: '#6f6f6f' }} />
              <YAxis allowDecimals={false} domain={[0, release.totalTickets]} width={40} tick={{ fontSize: 11, fill: '#6f6f6f' }} />
              <Tooltip labelFormatter={label => formatDate(String(label), true)} formatter={(value: number, name: string) => [`${value} tickets`, name]} contentStyle={{ fontSize: 12, borderRadius: 0 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {release.startDate && today >= release.startDate && today <= release.endDate && (
                <ReferenceLine x={today} stroke="#8d8d8d" strokeDasharray="4 4" label={{ value: 'As of', position: 'top', fontSize: 10, fill: '#6f6f6f' }} />
              )}
              <Line dataKey="ideal" name="Ideal remaining" type="linear" stroke="#8d8d8d" strokeDasharray="6 3" dot={false} strokeWidth={2} isAnimationActive={false} />
              <Line dataKey="actual" name="Actual remaining" type="stepAfter" stroke="#0f62fe" dot={false} activeDot={{ r: 4 }} strokeWidth={2.5} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-sm py-6" style={{ color: '#6f6f6f' }}>
          {release.totalTickets === 0 ? 'No tickets are assigned to this release.' : !release.startDate
            ? 'No development start was found in the ticket histories yet.'
            : 'Development began after the release deadline.'}
        </p>
      )}
      <p className="text-xs mt-2" style={{ color: '#6f6f6f' }}>
        Remaining tickets (current release scope, excluding epics). Daily status history in UTC; reopened tickets return to remaining work. Jira Done statuses include Won’t fix. Ideal reaches zero on {formatDate(release.endDate, true)}{release.custom ? ' (custom range; the ideal line starts from the tickets remaining on the start date)' : ''}.
      </p>
      </>)}
    </div>
  );
}
