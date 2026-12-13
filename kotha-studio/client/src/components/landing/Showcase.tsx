import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import DecayCard from '../reactbits/DecayCard';
import FlexCarousel, { type FlexCarouselItem } from '../reactbits/FlexCarousel';
import { Reveal } from '../motion/Reveal';
import { formatDate, formatNpr, useDb } from '../../lib/store';
import { useTheme } from '../../lib/theme';
import { fetchBlueprintThumbnailSrc } from './BlueprintThumbnail';
import { refreshPublicMarket } from '../../lib/studioSync';

/**
 * Showcase is the live market, not a demo reel: only admin-approved, published
 * sheets appear here (at most seven), ordered by likes. The React Bits
 * FlexCarousel is the primary surface — drag or arrow through the real sheets,
 * click (or press Enter) and the chosen sheet expands into a large DecayCard
 * with a quiet dissolve under the pointer. Moving the cursor out of the
 * showcase (or Back / Escape) blends smoothly back to the carousel.
 */
export function Showcase() {
  const db = useDb();
  const theme = useTheme();
  const [focused, setFocused] = useState(0);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [closing, setClosing] = useState(false);
  const backRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef(0);

  // Blend back to the carousel: brief fade/scale out, then un-expand (the
  // carousel replays its fade-in as it becomes visible again).
  const closeExpanded = () => {
    if (expanded === null || closing) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setExpanded(null);
      return;
    }
    setClosing(true);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      setExpanded(null);
      setClosing(false);
      // Return keyboard focus to the carousel it came from.
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('.flex-carousel')?.focus({ preventScroll: true });
      });
    }, 300);
  };

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  // Re-sync from the live market on mount and whenever the tab is refocused,
  // so the order always reflects current likes (most-liked first below).
  useEffect(() => {
    void refreshPublicMarket();
    const onFocus = () => void refreshPublicMarket();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const projects = useMemo(() => {
    return [...db.projects]
      .filter((project) => project.listing?.status === 'published')
      .sort((a, b) => (b.likes?.length ?? 0) - (a.likes?.length ?? 0))
      .slice(0, 7);
  }, [db.projects]);

  // Fetch each sheet once per set of plans. Fetching from inside the effect
  // merges the remote project back into the local store, which re-renders
  // `projects`; depending on the array identity caused an endless refetch and
  // left every card on "No sheet". The id/name key is stable across those
  // re-renders.
  const previewKey = useMemo(
    () => `${theme}|${projects.map((project) => `${project.id}:${project.name}`).join('|')}`,
    [projects, theme],
  );

  useEffect(() => {
    let alive = true;
    void Promise.all(
      projects.map(async (project) => {
        const src = await fetchBlueprintThumbnailSrc(project.id, project.name, 10 / 7, theme);
        return [project.id, src] as const;
      }),
    ).then((entries) => {
      if (!alive) return;
      setPreviews((current) => ({
        ...current,
        ...(Object.fromEntries(entries.filter(([, src]) => Boolean(src))) as Record<string, string>),
      }));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);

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

  // Only sheets with a real preview enter the carousel; the featured card and
  // the strip always share this order, so an index means the same plan in both.
  const sheets = useMemo(
    () => plans.filter((plan): plan is { project: (typeof plans)[number]['project']; sheet: FlexCarouselItem } => Boolean(plan.sheet)),
    [plans],
  );
  const featuredIndex = Math.min(expanded ?? focused, Math.max(0, sheets.length - 1));
  const featured = sheets[featuredIndex] ?? null;
  const carouselItems = useMemo(() => sheets.map((plan) => plan.sheet), [sheets]);

  // Leaving the expanded sheet: Escape goes back to the carousel, and focus
  // lands on the back button when the sheet opens.
  useEffect(() => {
    if (expanded === null) return;
    backRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeExpanded();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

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
              Popular market sheets, ordered by likes. Drag through them, click one to open it
              full width.
            </p>
            <Link to="/signup" className="btn btn--sm">
              Start a plan
            </Link>
          </Reveal>
        </header>

        <div className="showcase__stage">
          {plans.length ? (
            featured ? (
              <div
                className="showcase__combo"
                onMouseLeave={() => {
                  if (expanded !== null) closeExpanded();
                }}
              >
                {expanded !== null ? (
                <div className={`showcase__featured${closing ? ' is-closing' : ''}`}>
                  <div
                    className="showcase__card"
                    role="img"
                    aria-label={`Blueprint preview of ${featured.project.name}, ${featured.project.rooms} rooms, ${featured.project.area.toFixed(1)} square metres`}
                  >
                    <DecayCard
                      key={featured.project.id}
                      className="showcase__decay"
                      image={featured.sheet.src}
                      width="100%"
                      height="100%"
                      intensity={0.16}
                      sensitivity={0.5}
                      hoverDecay={0.08}
                      recovery={0.34}
                      grain={0.06}
                      detail={3}
                      pattern={featuredIndex + 2}
                      idle={0.04}
                      flow={0}
                      chroma={0}
                      travel={6}
                      tilt={1.2}
                      scope="card"
                      radius={3}
                    />
                    <span className="showcase__frame" aria-hidden="true" />
                  </div>

                  <div className="showcase__details" ref={backRef} tabIndex={-1}>
                    <p className="mono showcase__count">
                      {String(featuredIndex + 1).padStart(2, '0')} / {String(sheets.length).padStart(2, '0')}
                    </p>
                    <h3 className="showcase__title">{featured.project.name}</h3>
                    <p className="mono showcase__meta">
                      {featured.project.owner} · {featured.project.likes?.length ?? 0} like
                      {(featured.project.likes?.length ?? 0) === 1 ? '' : 's'}
                    </p>
                    <p className="mono showcase__meta">
                      {featured.project.rooms} room{featured.project.rooms === 1 ? '' : 's'} ·{' '}
                      {featured.project.area.toFixed(1)} m²
                    </p>
                    {featured.project.listing?.price ? (
                      <p className="mono showcase__meta">
                        Guide price · NPR {formatNpr(featured.project.listing.price)}
                      </p>
                    ) : null}
                    <p className="mono showcase__meta">Updated · {formatDate(featured.project.updatedAt)}</p>
                  </div>
                </div>
                ) : null}

                <div
                  className={`showcase__carousel${expanded !== null ? ' is-hidden' : ''}`}
                  aria-hidden={expanded !== null || undefined}
                >
                  <FlexCarousel
                    items={carouselItems}
                    preset="arch"
                    bend={0.15}
                    tilt={0}
                    dispersion={0.15}
                    liquid={0}
                    followCursor={false}
                    intro="none"
                    fit="natural"
                    cardHeight={0.58}
                    gap={16}
                    radius={6}
                    captions
                    captureWheel={false}
                    focusOnClick={false}
                    autoplay={false}
                    // Keeps drifting left on its own; the engine pauses the
                    // row while the pointer hovers or focuses it (and stays
                    // still under prefers-reduced-motion).
                    drift={26}
                    onChange={(index) => setFocused(index)}
                    onSelect={(index) => {
                      setFocused(index);
                      setExpanded(index);
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="showcase__empty">
                <h3>No sheet drawn yet.</h3>
                <p>These plans are published, but their owners have not saved a drawing to preview.</p>
              </div>
            )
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
      </div>
    </section>
  );
}
