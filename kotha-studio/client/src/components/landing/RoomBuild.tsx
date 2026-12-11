import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { CraftText } from '../motion/CraftText';
import { LoadingScreen } from '../layout/LoadingScreen';
import { ScrollTrigger, gsap, reducedMotion } from '../../lib/motion';

const KothaRoom = lazy(() =>
  import('../three/KothaRoom').then((module) => ({ default: module.KothaRoom })),
);

const STEPS = [
  { label: 'Floor', range: 0.18 },
  { label: 'Walls', range: 0.45 },
  { label: 'Openings', range: 0.6 },
  { label: 'Furniture', range: 0.86 },
];

export function RoomBuild() {
  const sectionRef = useRef<HTMLElement>(null);
  const progress = useRef(0);
  const percentRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const stepRefs = useRef<Array<HTMLLIElement | null>>([]);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true);
      },
      { rootMargin: '700px 0px' },
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const paint = (value: number) => {
      progress.current = value;
      if (barRef.current) barRef.current.style.transform = `scaleX(${value.toFixed(4)})`;
      if (percentRef.current) {
        percentRef.current.textContent = String(Math.round(value * 100)).padStart(2, '0');
      }
      let active = 0;
      STEPS.forEach((step, index) => {
        if (value >= step.range) active = index + 1;
      });
      stepRefs.current.forEach((item, index) => {
        if (!item) return;
        item.dataset.state = index < active ? 'done' : index === active ? 'active' : 'idle';
      });
    };

    if (reducedMotion()) {
      paint(1);
      return;
    }

    const mm = gsap.matchMedia();

    const attach = () => {
      const trigger = ScrollTrigger.create({
        trigger: section,
        start: 'top top',
        end: 'bottom bottom',
        pin: false,
        scrub: true,
        
        invalidateOnRefresh: true,
        onUpdate: (self) => paint(self.progress),
        onRefresh: (self) => paint(self.progress),
      });
      return () => trigger.kill();
    };

    mm.add('(min-width: 900px)', () => attach());
    mm.add('(max-width: 899px)', () => attach());

    return () => mm.revert();
  }, []);

  return (
    <section id="room" ref={sectionRef} className="feature feature--room">
      <div className="feature__inner feature__inner--room">
        <div className="feature__copy">
          <p className="kicker">
            <span className="kicker__num">02</span>
            The room
          </p>

          <CraftText as="h2" text="The plan stands up." className="feature__title blueprint-type" />

          <p className="feature__lede">
            Walls extrude at the thickness you drew. Doors and windows cut where you drew them, and
            furniture sits at its real footprint.
          </p>

          <ol className="build-steps">
            {STEPS.map((step, index) => (
              <li
                key={step.label}
                ref={(node) => {
                  stepRefs.current[index] = node;
                }}
                data-state="idle"
              >
                <span className="build-steps__num mono">{String(index + 1).padStart(2, '0')}</span>
                <span className="build-steps__label">{step.label}</span>
                <span className="build-steps__rule" />
              </li>
            ))}
          </ol>

          <p className="feature__note">
            Drag to orbit, or free-roam with W/S/A/D and Q/E. The model uses the same millimetres as
            the sheet.
          </p>
        </div>

        <div className="feature__stage build">
          <div className="build__canvas">
            {near ? (
              <Suspense fallback={<LoadingScreen variant="panel" mode="loop" duration={1.1} label="Setting the model" />}>
                <KothaRoom progress={progress} />
              </Suspense>
            ) : null}
          </div>

          <p className="hud hud--tl mono">Model / living + kitchen</p>
          <p className="hud hud--tr mono">
            <span ref={percentRef}>00</span>% built
          </p>

          <div className="build__readout hud hud--bl mono">
            <span>4.20 × 3.60 m</span>
            <span>15.12 m²</span>
            <span>2800 mm</span>
          </div>

          <div className="build__bar" aria-hidden="true">
            <span ref={barRef} />
          </div>

          <p className="hud hud--br mono">Scroll builds · orbit or WASD to look</p>
        </div>
      </div>
    </section>
  );
}
