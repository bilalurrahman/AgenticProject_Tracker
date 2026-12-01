import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles.css';
import { StoreProvider } from './lib/store';
import { TipProvider } from './components/Tip';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/Dashboard';
import { ProjectsPage } from './pages/Projects';
import { ProjectDetailPage } from './pages/ProjectDetail';
import { TasksPage } from './pages/Tasks';
import { KanbanPage } from './pages/KanbanPage';
import { RoadmapsPage } from './pages/Roadmaps';
import { HealthPage } from './pages/Health';
import { ActivityPage } from './pages/ActivityPage';
import { UsagePage } from './pages/Usage';
import { SettingsPage } from './pages/SettingsPage';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <StoreProvider>
        <TipProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="projects" element={<ProjectsPage />} />
              <Route path="projects/:id" element={<ProjectDetailPage />} />
              <Route path="tasks" element={<TasksPage />} />
              <Route path="kanban" element={<KanbanPage />} />
              <Route path="roadmaps" element={<RoadmapsPage />} />
              <Route path="health" element={<HealthPage />} />
              <Route path="activity" element={<ActivityPage />} />
              <Route path="usage" element={<UsagePage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<DashboardPage />} />
            </Route>
          </Routes>
        </TipProvider>
      </StoreProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
