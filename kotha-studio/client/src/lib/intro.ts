import { reducedMotion } from './motion';

/** intro event stuff */
export const INTRO_EVENT = 'kotha:intro-done';

/** intro play stuff */
export const introWillPlay = (): boolean =>
  !reducedMotion() && typeof window !== 'undefined' && window.location.pathname === '/';
