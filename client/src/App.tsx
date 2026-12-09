import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ChatbotProvider } from './contexts/ChatbotContext';
import ProtectedRoute from './routes/ProtectedRoute';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import ProjectSettingsPage from './pages/ProjectSettingsPage';
import UserManagementPage from './pages/UserManagementPage';
import AnalyticsPage from './pages/AnalyticsPage';
import PrDataPage from './pages/PrDataPage';
import AppShell from './components/layout/AppShell';

export default function App() {
  return (
    <BrowserRouter>
      <ChatbotProvider>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* All authenticated routes share AppShell */}
          <Route
            path="/*"
            element={
              <ProtectedRoute>
                <AppShell>
                  {(selectedProjectId, selectedProjectIds) => (
                    <Routes>
                      <Route
                        path="/"
                        element={<DashboardPage projectId={selectedProjectId} projectIds={selectedProjectIds} />}
                      />
                      <Route
                        path="/pr-data"
                        element={<PrDataPage projectId={selectedProjectId} />}
                      />
                      <Route
                        path="/projects"
                        element={
                          <ProtectedRoute roles={['superuser', 'admin']}>
                            <ProjectSettingsPage projectId={selectedProjectId} />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/settings/:projectId"
                        element={
                          <ProtectedRoute roles={['superuser', 'admin']}>
                            <ProjectSettingsPage projectId={selectedProjectId} />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/analytics"
                        element={
                          <ProtectedRoute roles={['superuser']}>
                            <AnalyticsPage projectId={selectedProjectId} />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/users"
                        element={
                          <ProtectedRoute roles={['superuser']}>
                            <UserManagementPage />
                          </ProtectedRoute>
                        }
                      />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  )}
                </AppShell>
              </ProtectedRoute>
            }
          />
        </Routes>
      </AuthProvider>
      </ChatbotProvider>
    </BrowserRouter>
  );
}
