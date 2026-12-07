import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import FlexCarousel from '../reactbits/FlexCarousel';
import type { FlexCarouselItem } from '../reactbits/FlexCarousel';
import { useDb } from '../../lib/store';
import { projectSheet } from './planSheets';
import { PlanViewer } from './PlanViewer';
import { refreshPublicMarket } from '../../lib/studioSync';

export function Showcase() {
  const db = useDb();
  const [viewer, setViewer] = useState<FlexCarouselItem | null>(null);
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    void refreshPublicMarket();
  }, []);

  const items = useMemo(() => {
    return [...db.projects]
      .filter((project) => project.listing?.status === 'published')
      .sort((a, b) => (b.likes?.length ?? 0) - (a.likes?.length ?? 0))
      .slice(0, 5)
      .map((project) =>
        projectSheet(project.name, `${project.rooms} rooms · ${project.area.toFixed(1)} m²`),
      );
  }, [db.projects]);

  return (
    <section className="showcase" aria-labelledby="showcase-title">
      <div className="showcase__inner">
        <header className="showcase__head">
          <div>
            <p className="kicker">
              <span className="kicker__num">—</span>
              Showcase
            </p>
            <h2 id="showcase-title" className="feature__title blueprint-type">
              See how a plan becomes a room.
            </h2>
          </div>
          <div className="showcase__intro">
            <p className="showcase__note">
              Real plans from the studio, drawn to scale in 2D and walked through in 3D.
              Open any sheet to inspect the full drawing.
            </p>
            <Link to="/signup" className="btn btn--sm">
              Start a plan
            </Link>
          </div>
        </header>

        <div className="showcase__stage">
          {items.length ? (
            <FlexCarousel
              items={items}
              preset="ribbon"
              intro="none"
              cardHeight={narrow ? 0.56 : 0.62}
              gap={narrow ? 12 : 18}
              radius={14}
              fit="landscape"
              bend={narrow ? 0.12 : 0.34}
              reach={narrow ? 0.2 : 0.34}
              captions
              autoplay
              interval={6}
              captureWheel={false}
              focusOnClick={false}
              selectOnClick
              draggable={false}
              drift={0}
              className="showcase__carousel"
              style={{ height: narrow ? 330 : 440 }}
              onSelect={(_, item) => setViewer(item)}
            />
          ) : (
            <div className="showcase__empty">
              <h3>No approved plans yet.</h3>
              <p>Approved market sheets appear here, ordered by likes. No sample plans are shown.</p>
              <Link to="/studio" className="btn btn--sm">Start a plan</Link>
            </div>
          )}
        </div>

        {items.length ? <p className="mono showcase__hint">Click a sheet to open it</p> : null}
      </div>

      {viewer && <PlanViewer item={viewer} onClose={() => setViewer(null)} />}
    </section>
  );
}
