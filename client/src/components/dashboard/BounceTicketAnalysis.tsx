import type { ReleaseBounceReport } from '../../api';

export default function BounceTicketAnalysis({ ticket }: { ticket: ReleaseBounceReport['tickets'][number] }) {
  const analysis = ticket.analysis;
  return <section aria-label={`Feedback analysis for ${ticket.key}`} className="mb-4 p-4 bg-white border border-gray-200 space-y-3" style={{ overflowWrap: 'anywhere' }}>
    <h3 className="font-semibold text-sm">Feedback analysis</h3>
    {!analysis ? <p>Analysis unavailable. Click GO to reload the report.</p> : <>
      <p className="text-gray-600">{analysis.method} · Review before drawing conclusions</p>
      <p><strong>Possible reason:</strong> {analysis.reason}</p>
      <p><strong>Could it have been avoided?</strong> {analysis.avoidability}</p>
      <p>{analysis.summary}</p>
      {analysis.findings.length > 0 && <details>
        <summary className="cursor-pointer font-semibold">What was missing and how to prevent it ({analysis.findings.length})</summary>
        <ol className="mt-3 space-y-4 list-decimal pl-5">{analysis.findings.map((finding, index) => <li key={`${finding.commentId}-${index}`} className="space-y-2">
          <p className="font-semibold">{finding.cause}</p>
          <p><strong>Reported gap / requested change:</strong> {finding.missing}</p>
          <p><strong>Requirement comparison:</strong> {finding.requirement ? <>{finding.requirement.field}: “{finding.requirement.excerpt}”</> : 'No sufficiently close wording was found in the loaded requirements. This does not prove the behavior was out of scope.'}</p>
          <p><strong>Prevention:</strong> {finding.prevention}</p>
          <p className="text-gray-600">Evidence: comment {finding.commentId}{ticket.comments?.find(comment => comment.id === finding.commentId)?.author ? ` by ${ticket.comments.find(comment => comment.id === finding.commentId)!.author}` : ''}, shown below.</p>
        </li>)}</ol>
      </details>}
      <details><summary className="cursor-pointer font-semibold">Requirements and assessment limits</summary>
        <ul className="list-disc pl-5 mt-3 space-y-1 text-gray-600">{analysis.limitations.map(limit => <li key={limit}>{limit}</li>)}</ul>
        {ticket.requirements?.sources.map(source => <div key={source.field} className="mt-3"><h4 className="font-semibold">{source.field} (current)</h4><p className="mt-1 whitespace-pre-wrap">{source.text}</p></div>)}
      </details>
    </>}
  </section>;
}
