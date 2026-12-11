import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import DecayCard from '../reactbits/DecayCard';
import type { FlexCarouselItem } from '../reactbits/FlexCarousel';
import { Reveal } from '../motion/Reveal';
import { useDb } from '../../lib/store';
import { PlanViewer } from './PlanViewer';
import { fetchBlueprintThumbnailSrc } from './BlueprintThumbnail';
import { refreshPublicMarket } from '../../lib/studioSync';

/**
 * Showcase is the live market, not a demo reel: only admin-approved, published
 * sheets appear here, ordered by likes. React Bits DecayCard gives each real
 * sheet a quiet dissolve under the pointer; opening the card hands the same
 * actual blueprint preview to PlanViewer for inspection.
 */
export function Showcase() {
  const db = useDb();
  const [viewer, setViewer] = useState<FlexCarouselItem | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  useEffect(() => {
    void refreshPublicMarket();
  }, []);

  const projects = useMemo(() => {
    return [...db.projects]
      .filter((project) => project.listing?.status === 'published')
      .sort((a, b) => (b.likes?.length ?? 0) - (a.likes?.length ?? 0))
      .slice(0, 5);
  }, [db.projects]);

  useEffect(() => {
    let alive = true;
    void Promise.all(
      projects.map(async (project) => {
        const src = await fetchBlueprintThumbnailSrc(project.id, project.name);
        return [project.id, src] as const;
      }),
    ).then((entries) => {
      if (!alive) return;
      setPreviews(
        Object.fromEntries(entries.filter(([, src]) => Boolean(src))) as Record<string, string>,
      );
    });
    return () => {
      alive = false;
    };
  }, [projects]);

  const plans = useMemo(() => {
    return projects.map((project) => {
      const src = previews[project.id];
      const meta = `${project.rooms} rooms · ${project.area.toFixed(1)} m²`;
      const sheet: FlexCarouselItem | null = src
        ? {
            src,
            alt: `Real blueprint preview of ${project.name}`,
            title: project.name,
            subtitle: `${project.owner} · ${meta}`,
          }
        : null;
      return { project, sheet };
    });
  }, [projects, previews]);

  return (
    <section id="showcase" className="showcase" aria-labelledby="showcase-title">
      <div className="showcase__inner">
        <header className="showcase__head">
          <div>
            <p className="kicker">
              <span className="kicker__num">04</span>
              Showcase
            </p>
            <h2 id="showcase-title" className="feature__title blueprint-type">
              See how a plan becomes a room.
            </h2>
          </div>
          <Reveal className="showcase__intro">
            <p className="showcase__note">
              Popular market sheets, ordered by likes. Move across a card to wake the drawing, then
              open it to inspect the full sheet.
            </p>
            <Link to="/signup" className="btn btn--sm">
              Start a plan
            </Link>
          </Reveal>
        </header>

        <div className="showcase__stage">
          {plans.length ? (
            <div className="showcase__grid">
              {plans.map(({ project, sheet }, index) => (
                <figure key={project.id} className="showcase__item">
                  <button
                    type="button"
                    className="showcase__card"
                    onClick={() => sheet && setViewer(sheet)}
                    aria-label={`Open ${project.name}, ${project.rooms} rooms, ${project.area.toFixed(1)} square metres`}
                    disabled={!sheet}
                  >
                    {sheet ? (
                      <DecayCard
                        className="showcase__decay"
                        image={sheet.src}
                        width="100%"
                        height="100%"
                        intensity={0.34}
                        sensitivity={0.55}
                        hoverDecay={0.06}
                        recovery={0.72}
                        grain={0.2}
                        detail={4}
                        pattern={index + 2}
                        idle={0.22}
                        flow={0}
                        chroma={0}
                        travel={14}
                        tilt={3.5}
                        scope="card"
                        radius={3}
                      />
                    ) : (
                      <span className="showcase__no-sheet mono" aria-hidden="true">
                        No sheet
                      </span>
                    )}
                    <span className="showcase__frame" aria-hidden="true" />
                  </button>
                  <figcaption className="showcase__caption">
                    <span className="showcase__title">{project.name}</span>
                    <span className="mono showcase__meta">
                      {project.owner} · {project.likes?.length ?? 0} like
                      {(project.likes?.length ?? 0) === 1 ? '' : 's'}
                    </span>
                    <span className="mono showcase__open">{sheet ? 'Open sheet' : 'No sheet'}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <div className="showcase__empty">
              <h3>No approved plans yet.</h3>
              <p>Approved market sheets appear here, ordered by likes. No sample plans are shown.</p>
              <Link to="/studio" className="btn btn--sm">
                Start a plan
              </Link>
            </div>
          )}
        </div>

        {plans.length ? (
          <p className="mono showcase__hint">
            Hover to wake the sheet · Click or press Enter to open the drawing
          </p>
        ) : null}
      </div>

      {viewer ? <PlanViewer item={viewer} onClose={() => setViewer(null)} /> : null}
    </section>
  );
}
