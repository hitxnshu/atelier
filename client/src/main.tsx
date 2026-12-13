import './styles/index.css';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { spring } from './lib/motion';

// After a deploy, an open tab still runs the old build and asks for code chunks that no longer
// exist. Reload once to pick up the new build. The timestamp guard stops a reload loop if the
// chunk is missing for some other reason.
addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('atelier-reloaded-at') ?? 0);
  if (Date.now() - last < 30_000) return; // already tried; let the error surface
  event.preventDefault();
  sessionStorage.setItem('atelier-reloaded-at', String(Date.now()));
  location.reload();
});

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(
  <StrictMode>
    <MotionConfig reducedMotion="user" transition={spring}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </MotionConfig>
  </StrictMode>,
);
