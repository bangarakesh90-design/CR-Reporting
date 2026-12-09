import { useState } from 'react';
import { buildHtml, buildDonutPng } from './ExportMenu';
import type { DashboardData, JiraEpic } from '../../types';

interface Props {
  projectName: string;
  data: DashboardData;
  sortedEpics: JiraEpic[];
  onClose: () => void;
}

type Step = 'ready' | 'copied' | 'error';

async function copyHtmlToClipboard(html: string): Promise<void> {
  const htmlBlob = new Blob([html], { type: 'text/html' });
  const textBlob = new Blob([html.replace(/<[^>]*>/g, '')], { type: 'text/plain' });
  await navigator.clipboard.write([
    new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': textBlob }),
  ]);
}

export default function EmailModal({ projectName, data, sortedEpics, onClose }: Props) {
  const [step, setStep] = useState<Step>('ready');

  async function handleOpen() {
    try {
      const donutPng = await buildDonutPng(sortedEpics);
      const html = buildHtml(data, sortedEpics, donutPng);
      await copyHtmlToClipboard(html);
      setStep('copied');

      // Open Outlook compose with subject pre-filled
      const subject = encodeURIComponent(
        `${data.projectName} — Dashboard Report ${new Date().toLocaleDateString(undefined, {
          month: 'short', day: 'numeric', year: 'numeric',
        })}`
      );
      window.location.href = `mailto:?subject=${subject}`;
    } catch {
      setStep('error');
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-xl">mail</span>
            <h2 className="font-semibold text-on-surface text-sm">Email Dashboard Report</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          {step === 'ready' && (
            <>
              <p className="text-sm text-gray-500">
                Opens a new Outlook email with the{' '}
                <span className="font-medium text-on-surface">{projectName}</span> report ready to paste.
                Includes Epic Progress, Active Sprint, and Next Sprint Backlog.
              </p>
              <div className="bg-orange-50 border border-orange-100 rounded-lg p-3 flex items-start gap-2">
                <span className="material-symbols-outlined text-primary text-base mt-0.5">info</span>
                <p className="text-xs text-orange-700">
                  Outlook will open with the subject pre-filled. Click in the email body and press{' '}
                  <strong>Ctrl + V</strong> to paste the formatted report.
                </p>
              </div>
            </>
          )}

          {step === 'copied' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 p-3 rounded-lg bg-green-50 text-green-700 text-sm">
                <span className="material-symbols-outlined text-base mt-0.5">check_circle</span>
                <span>
                  Report copied to clipboard &amp; Outlook is opening.
                </span>
              </div>
              <div className="flex items-start gap-2 p-3 rounded-lg bg-blue-50 text-blue-700 text-sm">
                <span className="material-symbols-outlined text-base mt-0.5">keyboard</span>
                <span>
                  In Outlook, click inside the email body then press{' '}
                  <kbd className="bg-blue-100 border border-blue-200 px-1.5 py-0.5 rounded text-xs font-mono">Ctrl</kbd>{' '}
                  +{' '}
                  <kbd className="bg-blue-100 border border-blue-200 px-1.5 py-0.5 rounded text-xs font-mono">V</kbd>{' '}
                  to paste the full formatted report.
                </span>
              </div>
            </div>
          )}

          {step === 'error' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 text-red-700 text-sm">
                <span className="material-symbols-outlined text-base mt-0.5">error_outline</span>
                <span>
                  Clipboard access was denied. Please allow clipboard permissions in your browser and try again.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 px-6 py-4 border-t border-gray-100">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 rounded-lg transition-colors"
          >
            {step === 'copied' ? 'Done' : 'Cancel'}
          </button>
          {step !== 'copied' && (
            <button
              onClick={handleOpen}
              className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
            >
              <span className="material-symbols-outlined text-base">open_in_new</span>
              Open in Outlook
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
