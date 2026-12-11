import { useEffect, useRef } from 'react';
import { Nav } from '../components/layout/Nav';
import { Footer } from '../components/layout/Footer';
import { Hero } from '../components/hero/Hero';
import { BlueprintFold } from '../components/landing/BlueprintFold';
import { RoomBuild } from '../components/landing/RoomBuild';
import { Showcase } from '../components/landing/Showcase';
import { Workspace } from '../components/landing/Workspace';
import { Studio } from '../components/landing/Studio';
import { Account } from '../components/landing/Account';
import { Handover } from '../components/landing/Handover';
import { Faq } from '../components/landing/Faq';
import { Trust } from '../components/landing/Trust';
import { Closing } from '../components/landing/Closing';
import { ScrollTrigger, reducedMotion } from '../lib/motion';

const REGISTER = [
  'Blueprint editor · 100 mm grid',
  'Scale 1:50 @ A4',
  'Walls 120 mm',
  'Doors and windows on the wall line',
  'Furniture at real footprints',
  'Print / PDF · SVG · CSV · JSON',
  'Live cursors and notes',
  'Read-only links expire',
  'Admin review before market',
  'Published plans ordered by likes',
  'Drawn in Kathmandu',
  'All dimensions in millimetres',
];

function RegisterStrip() {
  const line = REGISTER.join('  ·  ');
  return (
    <div className="register" aria-hidden="true">
      <div className="register__track">
        <span>{line}</span>
        <span>{line}</span>
      </div>
      <p className="register__tag mono">Sheet register</p>
    </div>
  );
}

export function Landing() {
  const barRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;

    if (reducedMotion()) {
      bar.style.transform = 'scaleY(1)';
      return;
    }

    const trigger = ScrollTrigger.create({
      trigger: document.documentElement,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => {
        bar.style.transform = `scaleY(${self.progress.toFixed(4)})`;
      },
    });

    return () => trigger.kill();
  }, []);

  return (
    <>
      <div className="grain" aria-hidden="true" />
      <div className="lens" aria-hidden="true" />
      <div className="rail" aria-hidden="true">
        <span ref={barRef} />
      </div>

      <Nav />

      <main>
        <Hero />
        <RegisterStrip />
        <BlueprintFold />
        <RoomBuild />
        <Workspace />
        <Showcase />
        <Studio />
        <Account />
        <Handover />
        <Trust />
        <Faq />
        <Closing />
      </main>

      <Footer />
    </>
  );
}
