import type { JiraReleaseTicket } from '../../types';

interface Props {
  releaseName: string;
  tickets: JiraReleaseTicket[];
}

function statusTone(status: string): { background: string; color: string; border: string } {
  const value = status.toLowerCase();
  if (['done', 'closed', 'resolved', 'complete', 'completed'].includes(value)) {
    return { background: 'rgba(36,161,72,0.12)', color: '#1f7a3a', border: '1px solid rgba(36,161,72,0.3)' };
  }
  if (value.includes('progress') || value.includes('review') || value.includes('qa') || value.includes('test')) {
    return { background: 'rgba(15,98,254,0.1)', color: '#0043ce', border: '1px solid rgba(15,98,254,0.25)' };
  }
  return { background: '#f4f4f4', color: '#525252', border: '1px solid #e0e0e0' };
}

export default function ReleaseTicketList({ releaseName, tickets }: Props) {
  if (tickets.length === 0) {
    return <p className="text-sm text-gray-400 italic">No tickets found for release "{releaseName}"</p>;
  }

  return (
    <div className="space-y-3">
      {tickets.map(ticket => {
        const tone = statusTone(ticket.status);
        return (
          <div key={ticket.id} className="flex items-start justify-between gap-3 pb-3" style={{ borderBottom: '1px solid #f0f0f0' }}>
            <div className="min-w-0">
              <span className="text-xs font-semibold" style={{ color: 'var(--interactive)', fontFamily: 'IBM Plex Mono, Consolas, monospace' }}>
                {ticket.key}
              </span>
              <p className="text-xs mt-1" style={{ color: '#161616' }}>
                {ticket.summary}
              </p>
            </div>
            <span
              className="text-xs font-medium shrink-0 px-2 py-1"
              style={{ background: tone.background, color: tone.color, border: tone.border, borderRadius: 0 }}
            >
              {ticket.status}
            </span>
          </div>
        );
      })}
    </div>
  );
}
