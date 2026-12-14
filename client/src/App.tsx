import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router';
import { Landing } from './landing/Landing';

// Lazy, so a landing page visitor does not download the app.
const Session = lazy(() => import('./app/Session'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const Shell = lazy(() => import('./app/Shell'));
const Home = lazy(() => import('./pages/Home'));
const WorkspacePage = lazy(() => import('./pages/WorkspacePage'));
const DocumentPage = lazy(() => import('./pages/DocumentPage'));
const JoinPage = lazy(() => import('./pages/JoinPage'));
// Lazy too: the landing page has no toasts, so it should not download the library.
const Toasts = lazy(() => import('./design-system/Toast').then((m) => ({ default: m.Toasts })));
const NotFound = lazy(() => import('./pages/NotFound'));

export function App() {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route element={<Session need="out" />}>
          <Route path="/login" element={<AuthPage key="login" mode="login" />} />
          <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
        </Route>
        <Route element={<Session need="in" />}>
          <Route path="/s/:token" element={<JoinPage />} />
          <Route path="/app" element={<Shell />}>
            <Route index element={<Home />} />
            <Route path="w/:workspaceId" element={<WorkspacePage />} />
            <Route path="d/:documentId" element={<DocumentPage />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Toasts />
    </Suspense>
  );
}
