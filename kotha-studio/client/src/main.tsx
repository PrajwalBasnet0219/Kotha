import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { Intro } from './components/layout/Intro';
import { initSmoothScroll } from './lib/smooth';
import { ScrollTrigger } from './lib/motion';
import { initTheme } from './lib/theme';
import './styles/base.css';
import './styles/intro.css';
import './styles/loading.css';
import './styles/music.css';
import './styles/hero.css';
import './styles/landing.css';
import './styles/blueprint-type.css';
import './styles/app.css';
import './styles/auth.css';
import './styles/access.css';
import './styles/select.css';
import './styles/scrollbars.css'; // keep last so scrollbars stay hidden site-wide

initTheme();
initSmoothScroll();

document.fonts?.ready.then(() => ScrollTrigger.refresh()).catch(() => undefined);
window.addEventListener('load', () => ScrollTrigger.refresh());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Intro compact={window.location.pathname !== '/'} />
    <App />
  </StrictMode>,
);
