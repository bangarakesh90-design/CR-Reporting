import { useState, useEffect, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '../api';
import type { Project } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { useChatbot } from '../contexts/ChatbotContext';

interface Props {
  projectId: number | null;
}

export default function ProjectSettingsPage({ projectId }: Props) {
  const { isRole } = useAuth();
  const navigate = useNavigate();
  const { ollamaUrl, setOllamaUrl, ollamaModel, setOllamaModel } = useChatbot();

  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const [modelsFetched, setModelsFetched] = useState(false);

  async function handleFetchOllamaModels() {
    setFetchingModels(true);
    setModelsError('');
    try {
      const res = await api.getOllamaModels(ollamaUrl);
      setOllamaModels(res.data.models);
      setModelsFetched(true);
      if (res.data.models.length > 0 && !ollamaModel) {
        setOllamaModel(res.data.models[0]);
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
        || (err as { message?: string }).message
        || 'Failed to connect to Ollama';
      setModelsError(msg);
    } finally {
      setFetchingModels(false);
    }
  }

  const [project, setProject] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [jiraUrl, setJiraUrl] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [jiraEmail, setJiraEmail] = useState('');
  const [jiraToken, setJiraToken] = useState('');
  const [tokenMasked, setTokenMasked] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [githubOwner, setGithubOwner] = useState('');
  const [githubPat, setGithubPat] = useState('');
  const [githubPatMasked, setGithubPatMasked] = useState('');
  const [hasGithubPat, setHasGithubPat] = useState(false);
  const [showGithubPat, setShowGithubPat] = useState(false);
  const [revealedGithubPat, setRevealedGithubPat] = useState('');
  const [revealingGithubPat, setRevealingGithubPat] = useState(false);
  const [githubPatCopied, setGithubPatCopied] = useState(false);
  const [githubRepos, setGithubRepos] = useState<api.GithubRepo[]>([]);
  const [selectedGithubRepos, setSelectedGithubRepos] = useState<string[]>([]);
  const [fetchingGithubRepos, setFetchingGithubRepos] = useState(false);
  const [githubReposError, setGithubReposError] = useState('');
  const [githubPeople, setGithubPeople] = useState<api.GithubPerson[]>([]);
  const [selectedGithubPeople, setSelectedGithubPeople] = useState<string[]>([]);
  const [fetchingGithubPeople, setFetchingGithubPeople] = useState(false);
  const [githubPeopleError, setGithubPeopleError] = useState('');
  const [jiraGithubMappings, setJiraGithubMappings] = useState<Record<string, { githubLogin: string; role: string }>>({});

  // Jira project picker � multi-select
  const [jiraProjects, setJiraProjects] = useState<api.JiraProject[]>([]);
  const [selectedProjectKeys, setSelectedProjectKeys] = useState<string[]>([]);
  const [fetchingJiraProjects, setFetchingJiraProjects] = useState(false);
  const [jiraProjectsError, setJiraProjectsError] = useState('');

  // Jira assignee picker
  const [jiraAssignees, setJiraAssignees] = useState<api.JiraAssignee[]>([]);
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [fetchingAssignees, setFetchingAssignees] = useState(false);
  const [assigneesError, setAssigneesError] = useState('');
  const [jiraStatuses, setJiraStatuses] = useState<string[]>([]);
  const [selectedReportStatuses, setSelectedReportStatuses] = useState<string[]>([]);
  const [fetchingStatuses, setFetchingStatuses] = useState(false);
  const [statusesError, setStatusesError] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [githubTesting, setGithubTesting] = useState(false);
  const [githubTestResult, setGithubTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // Project type
  const [projectType, setProjectType] = useState<'scrum' | 'kanban'>('scrum');

  // New project mode
  const [newMode, setNewMode] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  function parseJiraGithubMappings(raw: string | undefined): Record<string, { githubLogin: string; role: string }> {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const result: Record<string, { githubLogin: string; role: string }> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (!key.trim()) continue;
        if (typeof value === 'string') {
          const githubLogin = value.trim();
          if (githubLogin) result[key.trim()] = { githubLogin, role: '' };
          continue;
        }
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const githubLogin = typeof (value as { githubLogin?: unknown }).githubLogin === 'string'
          ? ((value as { githubLogin: string }).githubLogin || '').trim()
          : '';
        const role = typeof (value as { role?: unknown }).role === 'string'
          ? ((value as { role: string }).role || '').trim()
          : '';
        if (githubLogin || role) result[key.trim()] = { githubLogin, role };
      }
      return result;
    } catch {
      return {};
    }
  }

  function getJiraAssigneeLabel(accountId: string): string {
    const match = jiraAssignees.find(assignee => assignee.accountId === accountId);
    return match?.displayName || accountId;
  }

  function getGithubPersonLabel(login: string): string {
    const match = githubPeople.find(person => person.login === login);
    return match?.name && match.name !== login ? `${match.name} (@${login})` : `@${login}`;
  }

  const mappedGithubLogins = Object.values(jiraGithubMappings).map(mapping => mapping.githubLogin).filter(Boolean);
  const githubPeopleOptions = githubPeople.filter(person =>
    selectedGithubPeople.includes(person.login) || mappedGithubLogins.includes(person.login),
  );

  useEffect(() => {
    if (!projectId) return;

    // Reset form fields
    setName('');
    setJiraUrl('');
    setProjectKey('');
    setJiraEmail('');
    setJiraToken('');
    setTokenMasked('');
    setHasToken(false);
    setGithubOwner('');
    setGithubPat('');
    setGithubPatMasked('');
    setHasGithubPat(false);
    setShowGithubPat(false);
    setRevealedGithubPat('');
    setGithubRepos([]);
    setSelectedGithubRepos([]);
    setFetchingGithubRepos(false);
    setGithubReposError('');
    setGithubPeople([]);
    setSelectedGithubPeople([]);
    setFetchingGithubPeople(false);
    setGithubPeopleError('');
    setJiraGithubMappings({});
    setProjectType('scrum');
    setJiraProjects([]);
    setSelectedProjectKeys([]);
    setJiraAssignees([]);
    setSelectedAssignees([]);
    setJiraStatuses([]);
    setSelectedReportStatuses([]);
    setJiraProjectsError('');
    setAssigneesError('');
    setStatusesError('');
    setTestResult(null);
    setSaveMsg('');

    api.getProject(projectId).then(res => {
      const p = res.data;
      setProject(p);
      setName(p.name);
      setJiraUrl(p.jira_base_url || '');
      setProjectKey(p.jira_project_key || '');
      setSelectedProjectKeys((p.jira_project_key || '').split(',').map((k: string) => k.trim()).filter(Boolean));
      setJiraEmail(p.jira_email || '');
      setProjectType((p.project_type as 'scrum' | 'kanban') || 'scrum');
      setGithubOwner(p.github_owner || '');
      const savedGithubRepos = (p.github_repos || '').split(',').map((repo: string) => repo.trim()).filter(Boolean);
      const savedGithubPeople = (p.github_people || '').split(',').map((person: string) => person.trim()).filter(Boolean);
      setSelectedGithubRepos(savedGithubRepos);
      setSelectedGithubPeople(savedGithubPeople);
      setJiraGithubMappings(parseJiraGithubMappings(p.jira_github_mappings));
      if (savedGithubRepos.length > 0) {
        setGithubRepos(savedGithubRepos.map((fullName, index) => {
          const parts = fullName.split('/');
          return {
            id: index + 1,
            fullName,
            name: parts[1] || fullName,
            owner: parts[0] || '',
            isPrivate: false,
          };
        }));
      }
      if (savedGithubPeople.length > 0) {
        setGithubPeople(savedGithubPeople.map(login => ({
          login,
          name: login,
          avatarUrl: '',
          source: 'collaborator' as const,
        })));
      }
      const saved = (p.jira_assignees || '').split(',').map(a => a.trim()).filter(Boolean);
      setSelectedAssignees(saved);
      const savedStatuses = (p.report_statuses || '').split(',').map(s => s.trim()).filter(Boolean);
      setSelectedReportStatuses(savedStatuses);
      if (savedStatuses.length > 0) setJiraStatuses(savedStatuses);
      if (saved.length > 0) {
        // Pre-populate list so saved selections are visible without re-fetching
        setJiraAssignees(saved.map(a => ({ accountId: a, displayName: a, emailAddress: '' })));
      }
    }).catch(() => {});

    if (isRole('superuser', 'admin')) {
      api.getTokenHint(projectId).then(res => {
        setHasToken(res.data.hasToken);
        setTokenMasked(res.data.masked);
        setHasGithubPat(res.data.hasGithubPat);
        setGithubPatMasked(res.data.githubMasked);
      }).catch(() => {});
    }
  }, [projectId, isRole]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!projectId) return;
    // Saving sends the whole form. If the saved settings have not loaded yet (or failed to load) the form is
    // empty, and saving would overwrite the stored settings with blanks.
    if (!project || project.id !== projectId) {
      setSaveMsg('Settings have not finished loading. Wait a moment, or reload the page, before saving.');
      return;
    }
    setSaving(true);
    setSaveMsg('');
    try {
      await api.updateProject(projectId, {
        name,
        jiraBaseUrl: jiraUrl,
        jiraProjectKey: selectedProjectKeys.join(','),
        jiraEmail,
        jiraToken: jiraToken || '***',
        jiraAssignees: selectedAssignees.join(','),
        projectType,
        reportStatuses: selectedReportStatuses.join(','),
        githubOwner,
        githubPat: githubPat || '***',
        githubRepos: selectedGithubRepos.join(','),
        githubPeople: selectedGithubPeople.join(','),
        jiraGithubMappings: JSON.stringify(
          Object.fromEntries(
            Object.entries(jiraGithubMappings).filter(([accountId, mapping]) =>
              selectedAssignees.includes(accountId) && Boolean(mapping.githubLogin?.trim() || mapping.role?.trim()),
            ),
          ),
        ),
      });
      setSaveMsg('Settings saved successfully');
      if (jiraToken) {
        setHasToken(true);
        setTokenMasked('***' + jiraToken.slice(-4));
        setJiraToken('');
      }
      if (githubPat) {
        setHasGithubPat(true);
        setGithubPatMasked('***' + githubPat.slice(-4));
        setGithubPat('');
        setShowGithubPat(false);
        setRevealedGithubPat('');
      }
    } catch {
      setSaveMsg('Failed to save settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    if (!projectId) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testConnection(projectId, {
        jiraBaseUrl: jiraUrl,
        jiraEmail,
        jiraToken: jiraToken || undefined
      });
      setTestResult(res.data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data?.error
        || (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setTestResult({ success: false, message: msg || 'Connection failed' });
    } finally {
      setTesting(false);
    }
  }

  async function handleTestGithubConnection() {
    if (!projectId) return;
    setGithubTesting(true);
    setGithubTestResult(null);
    try {
      const res = await api.getGithubRepos(projectId, {
        githubOwner: githubOwner || undefined,
        githubPat: githubPat || undefined,
      });
      const repoCount = res.data.repos.length;
      setGithubTestResult({
        success: true,
        message: repoCount > 0
          ? 'Connection successful. Found ' + repoCount + ' accessible repos.'
          : 'Connection successful, but no repositories were returned for the current owner/filter.',
      });
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message || 'GitHub connection failed';
      setGithubTestResult({ success: false, message: msg });
    } finally {
      setGithubTesting(false);
    }
  }

  async function handleFetchJiraProjects() {
    if (!projectId) return;
    setFetchingJiraProjects(true);
    setJiraProjectsError('');
    try {
      const res = await api.getJiraProjects(projectId, {
        jiraBaseUrl: jiraUrl,
        jiraEmail,
        jiraToken: jiraToken || undefined,
      });
      setJiraProjects(res.data.projects);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setJiraProjectsError(msg || 'Failed to fetch Jira projects');
    } finally {
      setFetchingJiraProjects(false);
    }
  }


  async function handleFetchGithubRepos() {
    if (!projectId) return;
    setFetchingGithubRepos(true);
    setGithubReposError('');
    try {
      const res = await api.getGithubRepos(projectId, {
        githubOwner: githubOwner || undefined,
        githubPat: githubPat || undefined,
      });
      const fetched = res.data.repos;
      setGithubRepos(fetched);
      setSelectedGithubRepos(prev => {
        const preserved = prev.filter(fullName => fetched.some(repo => repo.fullName === fullName));
        return preserved.length > 0 ? preserved : fetched.map(repo => repo.fullName);
      });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data?.error
        || (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setGithubReposError(msg || 'Failed to fetch GitHub repositories');
    } finally {
      setFetchingGithubRepos(false);
    }
  }

  async function handleFetchGithubPeople() {
    if (!projectId) return;
    setFetchingGithubPeople(true);
    setGithubPeopleError('');
    try {
      const res = await api.getGithubPeople(projectId, {
        githubPat: githubPat || undefined,
        githubRepos: selectedGithubRepos.length > 0 ? selectedGithubRepos.join(',') : undefined,
      });
      const fetched = res.data.people;
      setGithubPeople(fetched);
      setSelectedGithubPeople(prev => {
        const preserved = prev.filter(login => fetched.some(person => person.login === login));
        return preserved.length > 0 ? preserved : fetched.map(person => person.login);
      });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data?.error
        || (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setGithubPeopleError(msg || 'Failed to fetch GitHub people');
    } finally {
      setFetchingGithubPeople(false);
    }
  }

  async function handleFetchAssignees() {
    if (!projectId) return;
    setFetchingAssignees(true);
    setAssigneesError('');
    try {
      const res = await api.getJiraAssignees(projectId, {
        jiraBaseUrl: jiraUrl,
        jiraEmail,
        jiraToken: jiraToken || undefined,
        jiraProjectKey: (selectedProjectKeys.length > 0 ? selectedProjectKeys.join(',') : projectKey) || undefined,
      });
      const fetched = res.data.assignees;
      setJiraAssignees(fetched);
      setSelectedAssignees(prev => {
        const preserved = prev.filter(id => fetched.some(a => a.accountId === id));
        return preserved.length > 0 ? preserved : fetched.map(a => a.accountId);
      });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setAssigneesError(msg || 'Failed to fetch assignees');
    } finally {
      setFetchingAssignees(false);
    }
  }

  async function handleFetchStatuses() {
    if (!projectId) return;
    setFetchingStatuses(true);
    setStatusesError('');
    try {
      const res = await api.getJiraStatuses(projectId, {
        jiraBaseUrl: jiraUrl,
        jiraEmail,
        jiraToken: jiraToken || undefined,
        jiraProjectKey: (selectedProjectKeys.length > 0 ? selectedProjectKeys.join(',') : projectKey) || undefined,
      });
      const fetched = res.data.statuses;
      setJiraStatuses(fetched);
      setSelectedReportStatuses(prev => prev.filter(status => fetched.some(s => s.toLowerCase() === status.toLowerCase())));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setStatusesError(msg || 'Failed to fetch statuses');
    } finally {
      setFetchingStatuses(false);
    }
  }

  async function handleDelete() {
    if (!projectId || !project) return;
    if (!confirm(`Delete "${project.name}"? This cannot be undone.`)) return;
    try {
      await api.deleteProject(projectId);
      window.location.href = '/';
    } catch {
      alert('Failed to delete project');
    }
  }

  async function handleCreateProject(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      await api.createProject({ name: newName, jiraBaseUrl: '', jiraProjectKey: '', jiraToken: '', jiraEmail: '' });
      setNewMode(false);
      setNewName('');
      window.location.reload();
    } catch {
      alert('Failed to create project');
    } finally {
      setCreating(false);
    }
  }

  // The saved PAT is only stored encrypted; a superuser can fetch it on demand to reveal or copy it.
  async function loadSavedGithubPat(): Promise<string> {
    if (revealedGithubPat) return revealedGithubPat;
    if (!projectId || !hasGithubPat) return '';
    setRevealingGithubPat(true);
    try {
      const res = await api.getGithubPat(projectId);
      setRevealedGithubPat(res.data.githubPat);
      return res.data.githubPat;
    } catch {
      return '';
    } finally {
      setRevealingGithubPat(false);
    }
  }

  async function toggleGithubPatVisibility() {
    if (!showGithubPat && !githubPat) await loadSavedGithubPat();
    setShowGithubPat(value => !value);
  }

  async function copyGithubPat() {
    const value = githubPat || await loadSavedGithubPat();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setGithubPatCopied(true);
      window.setTimeout(() => setGithubPatCopied(false), 1500);
    } catch {
      // Clipboard can be blocked (e.g. non-HTTPS); revealing the token lets the user copy it manually.
      if (!showGithubPat) await toggleGithubPatVisibility();
    }
  }

  if (!isRole('superuser', 'admin')) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-gray-400">
        <span className="material-symbols-outlined text-5xl mb-3">lock</span>
        <p className="font-semibold">Access Restricted</p>
        <p className="text-sm mt-1">Project settings are only accessible to Admins and SuperUsers.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-headline-md font-semibold text-on-surface">Project Settings</h1>
          <p className="text-sm text-gray-500 mt-1">Configure Jira integration and project details</p>
        </div>
        {isRole('superuser') && (
          <button
            onClick={() => setNewMode(!newMode)}
            className="flex items-center gap-2 px-4 text-white text-sm font-normal" style={{ minHeight: "40px", background: "var(--interactive)", border: "none", borderRadius: "0" }}
          >
            <span className="material-symbols-outlined text-base">add</span>
            New Project
          </button>
        )}
      </div>

      {/* New Project Form */}
      {newMode && isRole('superuser') && (
        <div className="p-6" style={{ background: "#ffffff", border: "1px solid #e0e0e0", borderRadius: "0", boxShadow: "0 1px 2px rgba(0,0,0,0.08)" }}>
          <h2 className="text-sm font-semibold text-on-surface mb-4">Create New Project</h2>
          <form onSubmit={handleCreateProject} className="flex gap-3">
            <input
              type="text"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="Project name"
              required
              className="flex-1 border border-outline-variant rounded-lg px-3 py-2 text-body-base focus:ring-2 focus:ring-primary focus:border-primary bg-white"
            />
            <button
              type="submit"
              disabled={creating}
              className="px-5 text-white text-sm font-normal" style={{ minHeight: "40px", background: "var(--interactive)", border: "none", borderRadius: "0" }}
            >
              {creating ? 'Creating…' : 'Create'}
            </button>
            <button
              type="button"
              onClick={() => setNewMode(false)}
              className="px-4 py-2 border border-outline-variant rounded-lg text-sm text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
          </form>
        </div>
      )}

      {!projectId ? (
        <div className="flex flex-col items-center justify-center min-h-[40vh] text-gray-400">
          <span className="material-symbols-outlined text-5xl mb-3">folder_open</span>
          <p className="text-sm">Select a project from the top bar</p>
        </div>
      ) : (
        <div className="grid grid-cols-12 gap-6">
          {/* Left: Project Details + Sync Info */}
          <div className="col-span-12 lg:col-span-4 space-y-4">
            {/* Sync Status Card */}
            <div className="p-5" style={{ background: "#ffffff", border: "1px solid #e0e0e0", borderRadius: "0", boxShadow: "0 1px 2px rgba(0,0,0,0.08)" }}>
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Sync Status</h3>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${project?.last_sync_at ? 'bg-green-500' : 'bg-gray-300'}`} />
                  <span className="text-xs text-on-surface font-medium">
                    {project?.last_sync_at ? 'Synced' : 'Not synced yet'}
                  </span>
                </div>
                {project?.last_sync_at && (
                  <p className="text-xs text-gray-500">
                    {new Date(project.last_sync_at).toLocaleString()}
                  </p>
                )}
              </div>

              <button
                onClick={() => navigate('/')}
                className="mt-4 w-full flex items-center justify-center gap-2 px-4 text-sm transition-colors" style={{ minHeight: "40px", background: "transparent", border: "1px solid #e0e0e0", color: "#161616", borderRadius: "0" }}
              >
                <span className="material-symbols-outlined text-base">open_in_new</span>
                View Dashboard
              </button>
            </div>

            {/* Token status */}
            <div className="p-5" style={{ background: "#ffffff", border: "1px solid #e0e0e0", borderRadius: "0", boxShadow: "0 1px 2px rgba(0,0,0,0.08)" }}>
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">Jira API Token</h3>
              {hasToken ? (
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-green-600 text-base">check_circle</span>
                  <span className="text-xs text-green-700 font-medium">Token configured</span>
                  <code className="text-xs text-gray-400 ml-auto">{tokenMasked}</code>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-gray-400 text-base">warning</span>
                  <span className="text-xs text-gray-500">No token set</span>
                </div>
              )}
            </div>
          </div>

          {/* Right: Settings Form */}
          <div className="col-span-12 lg:col-span-8 space-y-4">
            <form onSubmit={handleSave} className="p-6 space-y-5" style={{ background: "#ffffff", border: "1px solid #e0e0e0", borderRadius: "0", boxShadow: "0 1px 2px rgba(0,0,0,0.08)" }}>
              <h2 className="text-sm font-semibold pb-3" style={{ color: "#161616", borderBottom: "1px solid #e0e0e0" }}>Project Details</h2>

              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">
                  Project Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 text-sm" style={{ border: "none", borderBottom: "1px solid #8d8d8d", background: "#f4f4f4", color: "#161616", borderRadius: "0", outline: "none" }}
                />
              </div>

              <h2 className="text-sm font-semibold pb-3 pt-2" style={{ color: "#161616", borderBottom: "1px solid #e0e0e0" }}>Jira Connection</h2>

              {/* Project type toggle */}
              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-2 text-xs">
                  Project Methodology
                </label>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setProjectType('scrum')}
                    className="flex-1 flex flex-col items-center gap-1 py-3 px-4 transition-colors"
                    style={projectType === 'scrum'
                      ? { border: '2px solid var(--interactive)', background: 'rgba(15,98,254,0.05)', color: 'var(--interactive)', borderRadius: 0 }
                      : { border: '2px solid #e0e0e0', background: '#ffffff', color: '#525252', borderRadius: 0 }}
                  >
                    <span className="material-symbols-outlined text-2xl">sprint</span>
                    <span className="text-sm font-semibold">Scrum</span>
                    <span className="text-xs" style={{ color: '#6f6f6f' }}>Sprint-based reporting</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProjectType('kanban')}
                    className="flex-1 flex flex-col items-center gap-1 py-3 px-4 transition-colors"
                    style={projectType === 'kanban'
                      ? { border: '2px solid var(--interactive)', background: 'rgba(15,98,254,0.05)', color: 'var(--interactive)', borderRadius: 0 }
                      : { border: '2px solid #e0e0e0', background: '#ffffff', color: '#525252', borderRadius: 0 }}
                  >
                    <span className="material-symbols-outlined text-2xl">view_kanban</span>
                    <span className="text-sm font-semibold">Kanban</span>
                    <span className="text-xs" style={{ color: '#6f6f6f' }}>Active ticket board</span>
                  </button>
                </div>
              </div>


              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">
                  Jira Account Email
                  <span className="ml-2 normal-case font-normal text-gray-400">(Jira Cloud only — leave blank for Jira Server PAT)</span>
                </label>
                <input
                  type="email"
                  value={jiraEmail}
                  onChange={e => setJiraEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full px-3 py-2.5 text-sm" style={{ border: "none", borderBottom: "1px solid #8d8d8d", background: "#f4f4f4", color: "#161616", borderRadius: "0", outline: "none" }}
                />
              </div>

              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">
                  Jira Base URL
                </label>
                <input
                  type="url"
                  value={jiraUrl}
                  onChange={e => setJiraUrl(e.target.value)}
                  placeholder="https://yourcompany.atlassian.net"
                  className="w-full px-3 py-2.5 text-sm" style={{ border: "none", borderBottom: "1px solid #8d8d8d", background: "#f4f4f4", color: "#161616", borderRadius: "0", outline: "none" }}
                />
              </div>

              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">
                  Project Key
                </label>
                <input
                  type="text"
                  value={projectKey}
                  onChange={e => setProjectKey(e.target.value)}
                  placeholder="e.g. PROJ"
                  className="w-full px-3 py-2.5 text-sm" style={{ border: "none", borderBottom: "1px solid #8d8d8d", background: "#f4f4f4", color: "#161616", borderRadius: "0", outline: "none" }}
                />
              </div>

              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">
                  API Token <span className="normal-case font-normal">(leave blank to keep existing)</span>
                </label>
                <input
                  type="password"
                  value={jiraToken}
                  onChange={e => setJiraToken(e.target.value)}
                  placeholder={hasToken ? '(token already saved)' : 'Enter Jira API token'}
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 text-sm" style={{ border: "none", borderBottom: "1px solid #8d8d8d", background: "#f4f4f4", color: "#161616", borderRadius: "0", outline: "none" }}
                />
              </div>

              {/* Test Connection Result */}
              {testResult && (
                <div className={`flex items-start gap-2 px-4 py-3 rounded-lg text-sm ${testResult.success ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-error border border-red-200'}`}>
                  <span className="material-symbols-outlined text-base mt-0.5">
                    {testResult.success ? 'check_circle' : 'error'}
                  </span>
                  {testResult.message}
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testing}
                  className="flex items-center gap-2 px-4 text-sm font-normal transition-colors" style={{ minHeight: "40px", background: "transparent", border: "1px solid #e0e0e0", color: "#161616", borderRadius: "0" }}
                >
                  <span className={`material-symbols-outlined text-base ${testing ? 'animate-spin' : ''}`}>
                    {testing ? 'refresh' : 'cable'}
                  </span>
                  {testing ? 'Testing…' : 'Test Connection'}
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-2 px-5 text-white text-sm font-normal transition-colors" style={{ minHeight: "40px", background: "var(--interactive)", border: "none", borderRadius: "0" }}
                >
                  <span className="material-symbols-outlined text-base">save</span>
                  {saving ? 'Saving…' : 'Save Settings'}
                </button>
              </div>

              {/* ── Jira Project Picker ─────────────────────────────── */}
              <h2 className="text-sm font-semibold pb-3 pt-2" style={{ color: "#161616", borderBottom: "1px solid #e0e0e0" }}>Jira Project Selection</h2>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest text-xs">
                    Available Projects
                    <span className="ml-2 normal-case font-normal text-gray-400">(fetched from your Jira token)</span>
                    {selectedProjectKeys.length > 0 && (
                      <span className="ml-2 normal-case font-semibold" style={{ color: 'var(--interactive)' }}>
                        � {selectedProjectKeys.length} selected: {selectedProjectKeys.join(', ')}
                      </span>
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={handleFetchJiraProjects}
                    disabled={fetchingJiraProjects}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-outline-variant rounded-lg text-xs font-medium text-on-surface hover:bg-gray-50 transition-colors disabled:opacity-50"
                  >
                    <span className={`material-symbols-outlined ${fetchingJiraProjects ? 'animate-spin' : ''}`} style={{ fontSize: '14px' }}>
                      {fetchingJiraProjects ? 'refresh' : 'folder_open'}
                    </span>
                    {fetchingJiraProjects ? 'Fetching…' : 'Fetch Projects'}
                  </button>
                </div>

                {jiraProjectsError && (
                  <p className="text-xs text-red-600 mb-2 flex items-center gap-1">
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>error</span>
                    {jiraProjectsError}
                  </p>
                )}

                {jiraProjects.length > 0 ? (
                  <div className="border border-outline-variant rounded-lg overflow-hidden max-h-48 overflow-y-auto divide-y divide-gray-100">
                    {jiraProjects.map(p => {
                      const checked = selectedProjectKeys.includes(p.key);
                      return (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => setSelectedProjectKeys(prev =>
                            prev.includes(p.key) ? prev.filter(k => k !== p.key) : [...prev, p.key]
                          )}
                          className={`w-full text-left flex items-center gap-3 px-3 py-2 hover:bg-primary/5 transition-colors ${checked ? 'bg-primary/10' : ''}`}
                        >
                          {/* Carbon-style checkbox */}
                          <span style={{
                            width: 16, height: 16, flexShrink: 0,
                            border: checked ? '2px solid var(--interactive)' : '2px solid #6f6f6f',
                            background: checked ? 'var(--interactive)' : 'transparent',
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            borderRadius: 0,
                          }}>
                            {checked && <span className="material-symbols-outlined" style={{ fontSize: 12, color: '#fff', lineHeight: 1 }}>check</span>}
                          </span>
                          <span className="text-sm font-medium text-on-surface">{p.name}</span>
                          <code className="ml-auto text-xs text-gray-400">{p.key}</code>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">
                    Click "Fetch Projects" to load available Jira projects from your token.
                  </p>
                )}
              </div>

              {/* ── Jira Assignee Picker ─────────────────────────────── */}
              <h2 className="text-sm font-semibold pb-3 pt-2" style={{ color: "#161616", borderBottom: "1px solid #e0e0e0" }}>Team Members / Assignees</h2>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest text-xs">
                    Assignees
                    <span className="ml-2 normal-case font-normal text-gray-400">(select who to include in reports)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleFetchAssignees}
                    disabled={fetchingAssignees}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-outline-variant rounded-lg text-xs font-medium text-on-surface hover:bg-gray-50 transition-colors disabled:opacity-50"
                  >
                    <span className={`material-symbols-outlined ${fetchingAssignees ? 'animate-spin' : ''}`} style={{ fontSize: '14px' }}>
                      {fetchingAssignees ? 'refresh' : 'group'}
                    </span>
                    {fetchingAssignees ? 'Fetching…' : 'Fetch Assignees'}
                  </button>
                </div>

                {assigneesError && (
                  <p className="text-xs text-red-600 mb-2 flex items-center gap-1">
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>error</span>
                    {assigneesError}
                  </p>
                )}

                {jiraAssignees.length > 0 ? (
                  <div className="border border-outline-variant rounded-lg overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-gray-50">
                      <span className="text-xs text-gray-600 font-medium">
                        {selectedAssignees.length} of {jiraAssignees.length} selected
                      </span>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setSelectedAssignees(jiraAssignees.map(a => a.accountId))} className="text-xs text-primary hover:underline font-medium">Select All</button>
                        <span className="text-gray-300">|</span>
                        <button type="button" onClick={() => setSelectedAssignees([])} className="text-xs text-primary hover:underline font-medium">Clear</button>
                      </div>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
                      {jiraAssignees.map(a => (
                        <label key={a.accountId} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedAssignees.includes(a.accountId)}
                            onChange={e => {
                              if (e.target.checked) {
                                setSelectedAssignees(prev => [...prev, a.accountId]);
                              } else {
                                setSelectedAssignees(prev => prev.filter(id => id !== a.accountId));
                              }
                            }}
                            className="w-4 h-4 rounded text-primary border-gray-300 focus:ring-primary"
                          />
                          <span className="text-sm text-gray-700">{a.displayName}</span>
                          {a.emailAddress && <span className="ml-auto text-xs text-gray-400">{a.emailAddress}</span>}
                        </label>
                      ))}
                    </div>
                    {selectedAssignees.length === 0 && (
                      <p className="px-3 py-2 text-xs text-amber-600 bg-amber-50 border-t border-amber-200">
                        No assignees selected — reports will include work items from <strong>everyone</strong>.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">
                    Click "Fetch Assignees" to load team members from your Jira project.
                  </p>
                )}
              </div>


              <h2 className="text-sm font-semibold pb-3 pt-2" style={{ color: "#161616", borderBottom: "1px solid #e0e0e0" }}>GitHub Settings</h2>

              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">GitHub Owner or Organization</label>
                <input
                  type="text"
                  value={githubOwner}
                  onChange={e => setGithubOwner(e.target.value)}
                  placeholder="e.g. your-org or your-user"
                  className="w-full px-3 py-2.5 text-sm" style={{ border: "none", borderBottom: "1px solid #8d8d8d", background: "#f4f4f4", color: "#161616", borderRadius: "0", outline: "none" }}
                />
              </div>

              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">GitHub PAT <span className="normal-case font-normal">(leave blank to keep existing)</span></label>
                <div className="flex items-center" style={{ background: "#f4f4f4", borderBottom: "1px solid #8d8d8d" }}>
                  <input
                    type={showGithubPat ? 'text' : 'password'}
                    value={githubPat || (showGithubPat ? revealedGithubPat : '')}
                    onChange={e => setGithubPat(e.target.value)}
                    // Clicking into the field while the saved token is revealed clears the view, so a pasted new token
                    // replaces it instead of being appended to the old one.
                    onFocus={() => { if (!githubPat && showGithubPat) setShowGithubPat(false); }}
                    placeholder={hasGithubPat ? `(PAT already saved ${githubPatMasked})` : 'Enter GitHub PAT'}
                    autoComplete="new-password"
                    spellCheck={false}
                    className="flex-1 min-w-0 px-3 py-2.5 text-sm" style={{ border: "none", background: "transparent", color: "#161616", borderRadius: "0", outline: "none" }}
                  />
                  {(githubPat || (hasGithubPat && isRole('superuser'))) && (
                    <>
                      <button
                        type="button"
                        onClick={toggleGithubPatVisibility}
                        disabled={revealingGithubPat}
                        title={showGithubPat ? 'Hide token' : 'Show token'}
                        aria-label={showGithubPat ? 'Hide GitHub token' : 'Show GitHub token'}
                        aria-pressed={showGithubPat}
                        className="px-2 py-1 flex items-center disabled:opacity-50"
                        style={{ color: '#525252' }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>
                          {revealingGithubPat ? 'hourglass_top' : showGithubPat ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={copyGithubPat}
                        disabled={revealingGithubPat}
                        title={githubPatCopied ? 'Copied' : 'Copy token'}
                        aria-label="Copy GitHub token"
                        className="px-2 py-1 flex items-center disabled:opacity-50"
                        style={{ color: githubPatCopied ? '#0e6027' : '#525252' }}
                      >
                        <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{githubPatCopied ? 'check' : 'content_copy'}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest text-xs">
                    Repositories to Check
                    <span className="ml-2 normal-case font-normal text-gray-400">(fetch and select the repositories to include)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleFetchGithubRepos}
                    disabled={fetchingGithubRepos}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-outline-variant rounded-lg text-xs font-medium text-on-surface hover:bg-gray-50 transition-colors disabled:opacity-50"
                  >
                    <span className={`material-symbols-outlined ${fetchingGithubRepos ? 'animate-spin' : ''}`} style={{ fontSize: '14px' }}>
                      {fetchingGithubRepos ? 'refresh' : 'source_environment'}
                    </span>
                    {fetchingGithubRepos ? 'Fetching...' : 'Fetch Repositories'}
                  </button>
                </div>

                {githubReposError && (
                  <p className="text-xs text-red-600 mb-2 flex items-center gap-1">
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>error</span>
                    {githubReposError}
                  </p>
                )}

                {githubRepos.length > 0 ? (
                  <div className="border border-outline-variant rounded-lg overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-gray-50">
                      <span className="text-xs text-gray-600 font-medium">
                        {selectedGithubRepos.length} of {githubRepos.length} selected
                      </span>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setSelectedGithubRepos(githubRepos.map(repo => repo.fullName))} className="text-xs text-primary hover:underline font-medium">Select All</button>
                        <span className="text-gray-300">|</span>
                        <button type="button" onClick={() => setSelectedGithubRepos([])} className="text-xs text-primary hover:underline font-medium">Clear</button>
                      </div>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
                      {githubRepos.map(repo => (
                        <label key={repo.fullName} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedGithubRepos.includes(repo.fullName)}
                            onChange={e => {
                              if (e.target.checked) {
                                setSelectedGithubRepos(prev => [...prev, repo.fullName]);
                              } else {
                                setSelectedGithubRepos(prev => prev.filter(value => value !== repo.fullName));
                              }
                            }}
                            className="w-4 h-4 rounded text-primary border-gray-300 focus:ring-primary"
                          />
                          <span className="text-sm text-gray-700">{repo.fullName}</span>
                          <span className="ml-auto text-xs text-gray-400">{repo.isPrivate ? 'Private' : 'Public'}</span>
                        </label>
                      ))}
                    </div>
                    {selectedGithubRepos.length === 0 && (
                      <p className="px-3 py-2 text-xs text-amber-600 bg-amber-50 border-t border-amber-200">
                        No repositories selected - GitHub reports will not include repository data until you choose at least one repo.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">
                    Click "Fetch Repositories" to load repositories from the configured owner and PAT.
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest text-xs">
                    People to Check
                    <span className="ml-2 normal-case font-normal text-gray-400">(fetch contributors and collaborators from the selected repositories)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleFetchGithubPeople}
                    disabled={fetchingGithubPeople || selectedGithubRepos.length === 0}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-outline-variant rounded-lg text-xs font-medium text-on-surface hover:bg-gray-50 transition-colors disabled:opacity-50"
                  >
                    <span className={`material-symbols-outlined ${fetchingGithubPeople ? 'animate-spin' : ''}`} style={{ fontSize: '14px' }}>
                      {fetchingGithubPeople ? 'refresh' : 'group'}
                    </span>
                    {fetchingGithubPeople ? 'Fetching...' : 'Fetch People'}
                  </button>
                </div>

                {githubPeopleError && (
                  <p className="text-xs text-red-600 mb-2 flex items-center gap-1">
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>error</span>
                    {githubPeopleError}
                  </p>
                )}

                {githubPeople.length > 0 ? (
                  <div className="border border-outline-variant rounded-lg overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-gray-50">
                      <span className="text-xs text-gray-600 font-medium">
                        {selectedGithubPeople.length} of {githubPeople.length} selected
                      </span>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setSelectedGithubPeople(githubPeople.map(person => person.login))} className="text-xs text-primary hover:underline font-medium">Select All</button>
                        <span className="text-gray-300">|</span>
                        <button type="button" onClick={() => setSelectedGithubPeople([])} className="text-xs text-primary hover:underline font-medium">Clear</button>
                      </div>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
                      {githubPeople.map(person => (
                        <label key={person.login} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedGithubPeople.includes(person.login)}
                            onChange={e => {
                              if (e.target.checked) {
                                setSelectedGithubPeople(prev => [...prev, person.login]);
                              } else {
                                setSelectedGithubPeople(prev => prev.filter(value => value !== person.login));
                              }
                            }}
                            className="w-4 h-4 rounded text-primary border-gray-300 focus:ring-primary"
                          />
                          {person.avatarUrl ? (
                            <img src={person.avatarUrl} alt={person.login} className="w-6 h-6 rounded-full object-cover" />
                          ) : (
                            <span className="w-6 h-6 rounded-full bg-gray-200 text-gray-500 flex items-center justify-center text-[10px] font-semibold">
                              {person.login.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                          <div className="flex flex-col">
                            <span className="text-sm text-gray-700">{person.name || person.login}</span>
                            <span className="text-xs text-gray-400">@{person.login}</span>
                          </div>
                          <span className="ml-auto text-xs text-gray-400 capitalize">{person.source}</span>
                        </label>
                      ))}
                    </div>
                    {selectedGithubPeople.length === 0 && (
                      <p className="px-3 py-2 text-xs text-amber-600 bg-amber-50 border-t border-amber-200">
                        No people selected - GitHub checks will not include any user-level data until you choose team members.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">
                    Select at least one repository, then click "Fetch People" to load contributors and collaborators.
                  </p>
                )}
              </div>

              <h2 className="text-sm font-semibold pb-3 pt-2" style={{ color: "#161616", borderBottom: "1px solid #e0e0e0" }}>Jira to GitHub Mapping</h2>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest text-xs">
                    Person Mapping
                    <span className="ml-2 normal-case font-normal text-gray-400">(match each Jira assignee to the GitHub person used in reports)</span>
                  </label>
                  <span className="text-xs text-gray-400">
                    {Object.values(jiraGithubMappings).filter(mapping => mapping.githubLogin || mapping.role).length} configured
                  </span>
                </div>

                {selectedAssignees.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">
                    Select Jira assignees first, then map them to GitHub people here.
                  </p>
                ) : (
                  <div className="border border-outline-variant rounded-lg overflow-hidden divide-y divide-gray-100">
                    {selectedAssignees.map(accountId => (
                      <div key={accountId} className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(220px,1fr)_minmax(180px,220px)] gap-3 items-center px-3 py-3">
                        <div>
                          <p className="text-sm font-medium text-gray-800">{getJiraAssigneeLabel(accountId)}</p>
                          <p className="text-xs text-gray-400">Jira</p>
                        </div>
                        <div className="text-gray-300 text-center text-sm">matches to</div>
                        <div>
                          <select
                            value={jiraGithubMappings[accountId]?.githubLogin || ''}
                            onChange={e => {
                              const value = e.target.value;
                              setJiraGithubMappings(prev => {
                                const current = prev[accountId] || { githubLogin: '', role: '' };
                                const nextValue = { ...current, githubLogin: value };
                                if (!nextValue.githubLogin && !nextValue.role) {
                                  const next = { ...prev };
                                  delete next[accountId];
                                  return next;
                                }
                                return { ...prev, [accountId]: nextValue };
                              });
                            }}
                            className="w-full px-3 py-2.5 text-sm border border-outline-variant rounded-lg bg-white text-gray-800"
                          >
                            <option value="">{githubPeopleOptions.length > 0 ? 'No GitHub match selected' : 'Fetch/select GitHub people first'}</option>
                            {githubPeopleOptions.map(person => (
                              <option key={person.login} value={person.login}>{getGithubPersonLabel(person.login)}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <input
                            type="text"
                            value={jiraGithubMappings[accountId]?.role || ''}
                            onChange={e => {
                              const value = e.target.value;
                              setJiraGithubMappings(prev => {
                                const current = prev[accountId] || { githubLogin: '', role: '' };
                                const nextValue = { ...current, role: value };
                                if (!nextValue.githubLogin && !nextValue.role.trim()) {
                                  const next = { ...prev };
                                  delete next[accountId];
                                  return next;
                                }
                                return { ...prev, [accountId]: nextValue };
                              });
                            }}
                            placeholder="Role"
                            className="w-full px-3 py-2.5 text-sm border border-outline-variant rounded-lg bg-white text-gray-800"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {githubTestResult && (
                <div className={`flex items-start gap-2 px-4 py-3 rounded-lg text-sm ${githubTestResult.success ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-error border border-red-200'}`}>
                  <span className="material-symbols-outlined text-base mt-0.5">
                    {githubTestResult.success ? 'check_circle' : 'error'}
                  </span>
                  {githubTestResult.message}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleTestGithubConnection}
                  disabled={githubTesting}
                  className="flex items-center gap-2 px-4 text-sm font-normal transition-colors" style={{ minHeight: "40px", background: "transparent", border: "1px solid #e0e0e0", color: "#161616", borderRadius: "0" }}
                >
                  <span className={`material-symbols-outlined text-base ${githubTesting ? 'animate-spin' : ''}`}>
                    {githubTesting ? 'refresh' : 'hub'}
                  </span>
                  {githubTesting ? 'Testing?' : 'Test GitHub Connection'}
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-2 px-5 text-white text-sm font-normal transition-colors" style={{ minHeight: "40px", background: "var(--interactive)", border: "none", borderRadius: "0" }}
                >
                  <span className="material-symbols-outlined text-base">save</span>
                  {saving ? 'Saving?' : 'Save GitHub Settings'}
                </button>
              </div>

              <h2 className="text-sm font-semibold pb-3 pt-2" style={{ color: "#161616", borderBottom: "1px solid #e0e0e0" }}>Daily Report Statuses</h2>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest text-xs">
                    Statuses to show by default
                    <span className="ml-2 normal-case font-normal text-gray-400">(used by Daily Status Report and Dashboard default view)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleFetchStatuses}
                    disabled={fetchingStatuses}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-outline-variant rounded-lg text-xs font-medium text-on-surface hover:bg-gray-50 transition-colors disabled:opacity-50"
                  >
                    <span className={`material-symbols-outlined ${fetchingStatuses ? 'animate-spin' : ''}`} style={{ fontSize: '14px' }}>
                      {fetchingStatuses ? 'refresh' : 'rule'}
                    </span>
                    {fetchingStatuses ? 'Fetching�' : 'Fetch Statuses'}
                  </button>
                </div>

                {statusesError && (
                  <p className="text-xs text-red-600 mb-2 flex items-center gap-1">
                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>error</span>
                    {statusesError}
                  </p>
                )}

                {jiraStatuses.length > 0 ? (
                  <div className="border border-outline-variant rounded-lg overflow-hidden">
                    <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-gray-50">
                      <span className="text-xs text-gray-600 font-medium">
                        {selectedReportStatuses.length} of {jiraStatuses.length} selected
                      </span>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setSelectedReportStatuses(jiraStatuses)} className="text-xs text-primary hover:underline font-medium">Select All</button>
                        <span className="text-gray-300">|</span>
                        <button type="button" onClick={() => setSelectedReportStatuses([])} className="text-xs text-primary hover:underline font-medium">Clear</button>
                      </div>
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-gray-100">
                      {jiraStatuses.map(status => (
                        <label key={status} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedReportStatuses.includes(status)}
                            onChange={e => {
                              if (e.target.checked) {
                                setSelectedReportStatuses(prev => [...prev, status]);
                              } else {
                                setSelectedReportStatuses(prev => prev.filter(value => value !== status));
                              }
                            }}
                            className="w-4 h-4 rounded text-primary border-gray-300 focus:ring-primary"
                          />
                          <span className="text-sm text-gray-700">{status}</span>
                        </label>
                      ))}
                    </div>
                    {selectedReportStatuses.length === 0 && (
                      <p className="px-3 py-2 text-xs text-amber-600 bg-amber-50 border-t border-amber-200">
                        No statuses selected - Daily Status Report will include all current open statuses, and Dashboard will default to complete data.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">
                    Click "Fetch Statuses" to load available Jira statuses from the selected Jira project(s).
                  </p>
                )}
              </div>

              <div className="flex gap-3 pt-1">
                {isRole('superuser') && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="ml-auto flex items-center gap-2 px-4 py-2.5 border border-red-200 text-error rounded-lg text-sm font-medium hover:bg-red-50 transition-colors"
                  >
                    <span className="material-symbols-outlined text-base">delete</span>
                    Delete Project
                  </button>
                )}
              </div>

              {saveMsg && (
                <p className={`text-sm ${saveMsg.includes('success') ? 'text-green-600' : 'text-error'}`}>
                  {saveMsg}
                </p>
              )}
            </form>

            {/* Ollama AI Assistant Settings */}
            <div className="p-6 space-y-5" style={{ background: "#ffffff", border: "1px solid #e0e0e0", borderRadius: "0", boxShadow: "0 1px 2px rgba(0,0,0,0.08)" }}>
              <div>
                <h2 className="text-sm font-semibold pb-1" style={{ color: "#161616" }}>AI Assistant (Ollama)</h2>
                <p className="text-xs text-gray-500 mt-0.5">Connect the floating chat assistant to a local Ollama instance. Settings are saved in your browser.</p>
              </div>

              <div>
                <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">
                  Ollama Base URL
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={ollamaUrl}
                    onChange={e => setOllamaUrl(e.target.value)}
                    placeholder="http://localhost:11434"
                    className="flex-1 px-3 py-2.5 text-sm"
                    style={{ border: "none", borderBottom: "1px solid #8d8d8d", background: "#f4f4f4", color: "#161616", borderRadius: "0", outline: "none" }}
                  />
                  <button
                    type="button"
                    onClick={handleFetchOllamaModels}
                    disabled={fetchingModels}
                    className="flex items-center gap-1.5 px-4 text-sm font-normal"
                    style={{ minHeight: "40px", background: "transparent", border: "1px solid #e0e0e0", color: "#161616", borderRadius: "0", whiteSpace: "nowrap", flexShrink: 0 }}
                  >
                    <span className={`material-symbols-outlined text-base ${fetchingModels ? 'animate-spin' : ''}`}>
                      {fetchingModels ? 'refresh' : 'wifi_tethering'}
                    </span>
                    {fetchingModels ? 'Connecting…' : 'Fetch Models'}
                  </button>
                </div>
              </div>

              {modelsError && (
                <div className="flex items-start gap-2 px-4 py-3 text-sm bg-red-50 text-error border border-red-200">
                  <span className="material-symbols-outlined text-base mt-0.5">error</span>
                  {modelsError}
                </div>
              )}

              {(modelsFetched || ollamaModel) && (
                <div>
                  <label className="block text-label-caps font-bold text-gray-500 uppercase tracking-widest mb-1.5 text-xs">
                    Model
                    {ollamaModel && (
                      <span className="ml-2 normal-case font-semibold" style={{ color: 'var(--interactive)' }}>
                        Active: {ollamaModel}
                      </span>
                    )}
                  </label>

                  {ollamaModels.length > 0 ? (
                    <div className="border border-outline-variant rounded-lg overflow-hidden max-h-48 overflow-y-auto divide-y divide-gray-100">
                      {ollamaModels.map(m => {
                        const selected = ollamaModel === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setOllamaModel(m)}
                            className={`w-full text-left flex items-center gap-3 px-3 py-2.5 hover:bg-primary/5 transition-colors ${selected ? 'bg-primary/10' : ''}`}
                          >
                            <span style={{
                              width: 16, height: 16, flexShrink: 0, borderRadius: '50%',
                              border: selected ? '5px solid var(--interactive)' : '2px solid #6f6f6f',
                              background: 'transparent',
                              display: 'inline-block',
                            }} />
                            <span className="text-sm font-medium text-on-surface">{m}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : ollamaModel ? (
                    <p className="text-xs text-gray-500 italic">
                      Using saved model <strong>{ollamaModel}</strong>. Click "Fetch Models" to refresh the list.
                    </p>
                  ) : null}
                </div>
              )}

              {!modelsFetched && !ollamaModel && (
                <p className="text-xs text-gray-400 italic">
                  Enter the Ollama URL and click "Fetch Models" to see available models.
                </p>
              )}

              {ollamaModel && (
                <div className="flex items-center gap-2 px-3 py-2.5 text-sm" style={{ background: "rgba(36,161,72,0.08)", border: "1px solid rgba(36,161,72,0.3)" }}>
                  <span className="material-symbols-outlined text-base text-green-600">check_circle</span>
                  <span className="text-green-700 font-medium text-xs">AI Assistant is configured. The chat button is active on every page.</span>
                  <button
                    type="button"
                    onClick={() => { setOllamaModel(''); navigate('/'); }}
                    className="ml-auto text-xs text-gray-500 hover:text-error"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}




