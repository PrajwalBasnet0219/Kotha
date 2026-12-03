import { useEffect, useMemo, useState } from 'react';
import FlexCarousel from '../reactbits/FlexCarousel';
import type { FlexCarouselItem } from '../reactbits/FlexCarousel';
import { useDb } from '../../lib/store';
import { SHOWCASE_PLANS, projectSheet } from './planSheets';
import { PlanViewer } from './PlanViewer';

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

  const items = useMemo(() => {
    const saved = [...db.projects]
      .filter((project) => project.status === 'ready')
      .sort((a, b) => (b.likes?.length ?? 0) - (a.likes?.length ?? 0))
      .slice(0, 2)
      .map((project) =>
        projectSheet(project.name, `${project.rooms} rooms · ${project.area.toFixed(1)} m²`),
      );
    return [...SHOWCASE_PLANS, ...saved];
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
              Off the sheet, into the room.
            </h2>
          </div>
          <p className="showcase__note">
            Four plans drawn in the studio. The row drifts on its own, holds while your cursor is
            over it, and any sheet unfolds into the full drawing.
          </p>
        </header>

        <div className="showcase__stage">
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
            captureWheel={false}
            focusOnClick={false}
            selectOnClick
            draggable={false}
            drift={26}
            className="showcase__carousel"
            style={{ height: narrow ? 330 : 440 }}
            onSelect={(_, item) => setViewer(item)}
          />
        </div>

        <p className="mono showcase__hint">
          The row drifts on its own · hold it with the cursor or a finger · open any sheet
        </p>
      </div>

      {viewer && <PlanViewer item={viewer} onClose={() => setViewer(null)} />}
    </section>
  );
}
