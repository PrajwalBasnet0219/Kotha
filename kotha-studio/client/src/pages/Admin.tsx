import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import {
  useDb,
  mutate,
  withActivity,
  roleLabel,
  initials,
  formatDate,
  profileImage,
  setListing,
  pushNotice,
  lifecycleOf,
  type ProjectRecord,
  type UserRecord,
} from '../lib/store';
import { sheetSummary } from '../blueprint/library';
import { AccountMenu } from '../components/layout/AccountMenu';
import { deleteAdminUser, deleteAdminActivity, fetchAdminUsers, adminPasswordRequest, adminPasswordVerify } from '../lib/adminUsers';
import { removeRemoteProject } from '../lib/studioSync';
import { CodeInput } from '../components/auth/CodeInput';
import { PublishFlow } from '../components/publish/PublishFlow';
import { adminPublishProject, reviewProject, submitForReview } from '../lib/publishing';
import { makeBadgeImage } from '../components/profile/badge';
import { fetchAdminUserPurchases, type AdminUserPurchase } from '../lib/adminUsers';
import Lanyard from '../components/reactbits/Lanyard';
import '../components/reactbits/Lanyard.css';

type Tab = 'overview' | 'library' | 'projects' | 'people' | 'market' | 'activity';

const TABS: Tab[] = ['overview', 'library', 'projects', 'people', 'market', 'activity'];

const TAB_LABEL: Record<Tab, string> = {
  overview: 'Overview',
  library: 'Library',
  projects: 'Projects',
  people: 'People',
  market: 'Market',
  activity: 'Activity',
};

/** lanyard badge stuff */
function UserLanyardBadge({ user }: { user: UserRecord }) {
  const profile = user.profile ?? {};
  const avatar = profileImage(profile);
  const [badge, setBadge] = useState({ front: '', back: '' });
  useEffect(() => {
    let alive = true;
    const meta = [profile.years ? `${profile.years} yrs` : '', profile.location].filter(Boolean).join(' · ');
    Promise.all([
      makeBadgeImage(user.name, profile.headline ?? roleLabel(user.role), profile.location ?? '', false, {
        avatarSrc: avatar,
        fullPhoto: true,
        meta,
      }),
      makeBadgeImage(user.name, profile.headline ?? roleLabel(user.role), profile.location ?? '', true, { meta }),
    ]).then(([front, back]) => {
      if (alive) setBadge({ front, back });
    });
    return () => {
      alive = false;
    };
  }, [avatar, profile.headline, profile.location, profile.years, user.name, user.role]);
  return (
    <div className="file-badge">
      {badge.front && badge.back ? (
        <Lanyard
          frontImage={badge.front}
          backImage={badge.back}
          cardColor="#efece4"
          orientation="portrait"
          finish="matte"
          strapColor="#1a1917"
          strapLength={0.35}
          metal="graphite"
          gravity={0.8}
          damping={0.72}
          elasticity={0.45}
          breeze={0}
          intro={false}
          size={0.78}
          className="file-lanyard"
        />
      ) : (
        <div className="file-badge__placeholder" aria-hidden="true" />
      )}
    </div>
  );
}

function relDayLabel(iso: string): string {
  const then = new Date(iso);
  const now = new Date();
  const day = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (day(then) === day(now)) return 'Today';
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (day(then) === day(yesterday)) return 'Yesterday';
  const diff = Math.floor((now.getTime() - then.getTime()) / 86_400_000);
  return diff > 1 && diff < 31 ? `${diff} days ago` : formatDate(iso);
}

const TAB_TITLE: Record<Tab, string> = {
  overview: 'The whole desk.',
  library: 'The design library.',
  projects: 'Review queue.',
  people: 'Accounts.',
  market: 'Listings.',
  activity: 'The ledger.',
};

export function Admin() {
  const { user } = useAuth();
  const db = useDb();

  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const requested = searchParams.get('tab');
    return requested && (TABS as string[]).includes(requested) ? (requested as Tab) : 'overview';
  });
  const goTab = (next: Tab) => {
    setTab(next);
    setSearchParams(next === 'overview' ? {} : { tab: next }, { replace: true });
  };
  const [peopleQuery, setPeopleQuery] = useState('');
  const [peopleRole, setPeopleRole] = useState<'all' | 'client' | 'designer' | 'admin'>('all');
  const [projectFilter, setProjectFilter] = useState<'all' | 'draft' | 'in-review' | 'ready'>('all');
  const [projectQuery, setProjectQuery] = useState('');
  const [marketFilter, setMarketFilter] = useState<'pending' | 'published' | 'rejected' | 'all'>('pending');
  const [marketQuery, setMarketQuery] = useState('');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [activityQuery, setActivityQuery] = useState('');
  const [selectedActivity, setSelectedActivity] = useState<string[]>([]);
  const [actFrom, setActFrom] = useState('');
  const [actTo, setActTo] = useState('');
  const [actBusy, setActBusy] = useState(false);
  const [reviewing, setReviewing] = useState<(typeof db.projects)[number] | null>(null);
  const [selectedUser, setSelectedUser] = useState<(typeof db.users)[number] | null>(null);
  const [ownedPlans, setOwnedPlans] = useState<AdminUserPurchase[]>([]);
  const [ownedState, setOwnedState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [passwordTarget, setPasswordTarget] = useState<(typeof db.users)[number] | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [passwordCode, setPasswordCode] = useState('');
  const [passwordStage, setPasswordStage] = useState<'idle' | 'code'>('idle');
  const [passwordNote, setPasswordNote] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [serverUsers, setServerUsers] = useState<Awaited<ReturnType<typeof fetchAdminUsers>>['users']>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [usersError, setUsersError] = useState('');
  const [usersLoading, setUsersLoading] = useState(true);

  const loadUsers = useCallback(async () => {
    const result = await fetchAdminUsers();
    setServerUsers(result.users);
    setUsersError(result.error);
    if (!result.error) setUsersLoaded(true);
    setUsersLoading(false);
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  // live people refresh
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadUsers();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [loadUsers]);

  const allUsers = useMemo(() => {
    // Keyed by email stuff.
    const merged = new Map<string, (typeof db.users)[number]>();
    for (const entry of serverUsers) merged.set(entry.email.toLowerCase(), entry);
    for (const entry of db.users) {
      if (entry.deletedAt) continue;
      const key = entry.email.toLowerCase();
      // server list wins
      if (usersLoaded && !merged.has(key)) continue;
      merged.set(key, { ...merged.get(key), ...entry });
    }
    return [...merged.values()];
  }, [serverUsers, db.users, usersLoaded]);

  if (!user || user.role !== 'admin') return null;

  const actor = user.name;

  const library = useMemo(
    () => db.projects.map((project) => ({ project, sheet: sheetSummary(project.id) })),
    [db.projects],
  );

  const stats = useMemo(() => {
    const active = allUsers;
    return {
      users: active.length,
      clients: active.filter((entry) => entry.role === 'client').length,
      designers: active.filter((entry) => entry.role === 'designer').length,
      admins: active.filter((entry) => entry.role === 'admin').length,
      projects: db.projects.length,
      ready: db.projects.filter((project) => project.status === 'ready').length,
      inReview: db.projects.filter((project) => project.status === 'in-review').length,
      listings: db.projects.filter((project) => project.listing).length,
      sheets: library.filter((entry) => entry.sheet).length,
      floors: library.reduce((total, entry) => total + (entry.sheet?.floors ?? 0), 0),
      rooms: library.reduce((total, entry) => total + (entry.sheet?.rooms ?? 0), 0),
      pieces: library.reduce((total, entry) => total + (entry.sheet?.furniture ?? 0), 0),
    };
  }, [allUsers, db.projects, library]);

  const filteredLibrary = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    if (!q) return library;
    return library.filter(
      ({ project }) =>
        project.name.toLowerCase().includes(q) || project.owner.toLowerCase().includes(q),
    );
  }, [library, libraryQuery]);

  const activity = useMemo(() => {
    const q = activityQuery.trim().toLowerCase();
    return db.activity.filter((entry) => {
      // date range filter
      const day = entry.at.slice(0, 10);
      if (actFrom && day < actFrom) return false;
      if (actTo && day > actTo) return false;
      if (!q) return true;
      return entry.action.toLowerCase().includes(q) || entry.actor.toLowerCase().includes(q);
    });
  }, [db.activity, activityQuery, actFrom, actTo]);

  const toggleActivity = (id: string) => {
    setSelectedActivity((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    );
  };

  const allShownSelected = activity.length > 0 && activity.every((entry) => selectedActivity.includes(entry.id));
  const toggleSelectShown = () => {
    setSelectedActivity((current) => {
      const shownIds = activity.map((entry) => entry.id);
      if (shownIds.every((id) => current.includes(id))) {
        return current.filter((id) => !shownIds.includes(id));
      }
      return [...new Set([...current, ...shownIds])];
    });
  };

  const deleteSelectedActivity = async () => {
    if (selectedActivity.length === 0 || actBusy) return;
    if (!window.confirm(`Delete ${selectedActivity.length} selected activit${selectedActivity.length === 1 ? 'y' : 'ies'}? This cannot be undone.`)) return;
    setActBusy(true);
    const result = await deleteAdminActivity({ ids: selectedActivity });
    setActBusy(false);
    if (!result.ok) {
      pushNotice(result.error ?? 'Selected activity could not be deleted.', 'error');
      return;
    }
    const removed = new Set(selectedActivity);
    mutate((current) =>
      withActivity(
        { ...current, activity: current.activity.filter((entry) => !removed.has(entry.id)) },
        actor,
        `removed ${result.deleted ?? removed.size} activity entr${(result.deleted ?? removed.size) === 1 ? 'y' : 'ies'}`,
      ),
    );
    setSelectedActivity([]);
    pushNotice(`Removed ${result.deleted ?? removed.size} activity entr${(result.deleted ?? removed.size) === 1 ? 'y' : 'ies'}.`, 'ok');
  };

  const deleteActivityInRange = async () => {
    if (actBusy || !actFrom || !actTo || actFrom > actTo) return;
    const localMatches = db.activity.filter((entry) => {
      const day = entry.at.slice(0, 10);
      return day >= actFrom && day <= actTo;
    });
    if (!window.confirm(`Delete all activity from ${actFrom} to ${actTo}? (${localMatches.length} shown here; the server removes every matching entry.)`)) return;
    setActBusy(true);
    const result = await deleteAdminActivity({ from: actFrom, to: actTo });
    setActBusy(false);
    if (!result.ok) {
      pushNotice(result.error ?? 'Activity in that range could not be deleted.', 'error');
      return;
    }
    const removedIds = new Set(localMatches.map((entry) => entry.id));
    mutate((current) =>
      withActivity(
        { ...current, activity: current.activity.filter((entry) => !removedIds.has(entry.id)) },
        actor,
        `removed activity from ${actFrom} to ${actTo}`,
      ),
    );
    setSelectedActivity((current) => current.filter((id) => !removedIds.has(id)));
    pushNotice(`Removed ${result.deleted ?? localMatches.length} activity entr${(result.deleted ?? localMatches.length) === 1 ? 'y' : 'ies'} in that range.`, 'ok');
  };

  const setProjectStatus = (id: string, status: 'draft' | 'in-review' | 'ready') => {
    const project = db.projects.find((entry) => entry.id === id);
    if (!project) return;

    // ready = publish
    if (status === 'ready') {
      const result = adminPublishProject(project, actor);
      if (!result.ok) pushNotice(result.error ?? 'That plan cannot be published yet.', 'error');
      return;
    }

    if (status === 'in-review') {
      void submitForReview(project, actor, db.projects).then((result) => {
        if (!result.ok) pushNotice(result.issues[0] ?? 'This plan cannot be submitted yet.', 'error');
      });
      return;
    }

    if (lifecycleOf(project) === 'published') {
      reviewProject(project, actor, 'unpublish');
      return;
    }

    // back-to-draft choice
    mutate((current) =>
      withActivity(
        {
          ...current,
          projects: current.projects.map((entry) =>
            entry.id === id
              ? { ...entry, status: 'draft', lifecycle: 'draft', updatedAt: new Date().toISOString() }
              : entry,
          ),
        },
        actor,
        `moved “${project.name}” back to draft`,
      ),
    );
  };

  /** publish listing stuff */
  const publishListing = (project: ProjectRecord) => {
    const result = adminPublishProject(project, actor);
    if (!result.ok) {
      pushNotice(result.error ?? 'That plan cannot be published yet.', 'error');
      return;
    }
    pushNotice(`Published “${project.name}” to the market.`, 'ok');
  };

  const rejectListing = (project: ProjectRecord) => {
    const result = reviewProject(project, actor, 'reject', 'Listing rejected from the market queue.');
    if (!result.ok) {
      pushNotice(result.error ?? 'That plan cannot be rejected yet.', 'error');
      return;
    }
    pushNotice(`Rejected “${project.name}” in the review log.`, 'ok');
  };

  const removeProject = (id: string) => {    const project = db.projects.find((entry) => entry.id === id);
    if (!project) return;
    if (!window.confirm(`Remove “${project.name}”?`)) return;
    void removeRemoteProject(id);
    mutate((current) =>
      withActivity({ ...current, projects: current.projects.filter((entry) => entry.id !== id) }, actor, `removed “${project.name}”`),
    );
    try {
      window.localStorage.removeItem(`kotha:blueprint:${id}`);
    } catch {
      /* cache already gone */
    }
    window.dispatchEvent(new CustomEvent('kotha:remote-blueprint-changed', { detail: { projectId: id, removed: true } }));
  };

  const sendAdminPassword = async () => {
    if (!passwordTarget) return;
    setPasswordError('');
    setPasswordNote('');
    const result = await adminPasswordRequest(passwordTarget.id, newPassword);
    if (!result.ok) {
      setPasswordError(result.error ?? 'We could not start that change.');
      return;
    }
    setPasswordStage('code');
    setPasswordNote(`A verification code was sent to ${result.sentTo ?? passwordTarget.email}.`);
  };

  const verifyAdminPassword = async () => {
    if (!passwordTarget) return;
    setPasswordError('');
    const result = await adminPasswordVerify(passwordTarget.id, passwordCode);
    if (!result.ok) {
      setPasswordError(result.error ?? 'That code did not match.');
      return;
    }
    setPasswordNote(`Password changed for ${passwordTarget.email}. All other sessions were signed out.`);
    setPasswordStage('idle');
    setPasswordCode('');
    setNewPassword('');
  };

  const setUserRole = (id: string, role: 'client' | 'designer' | 'admin') => {
    const person = allUsers.find((entry) => entry.id === id);
    if (!person || person.id === user.id) return;
    mutate((current) =>
      withActivity(
        {
          ...current,
          users: current.users.map((entry) => (entry.id === id ? { ...entry, role } : entry)),
        },
        actor,
        `changed ${person.name}’s role to ${role}`,
      ),
    );
  };

  const closeUser = async (id: string) => {
    const person = allUsers.find((entry) => entry.id === id);
    if (!person || person.id === user.id) return;
    if (!window.confirm(`Delete ${person.name}'s account? This removes it and frees the email.`)) return;
    const result = await deleteAdminUser(id);
    if (!result.ok) {
      pushNotice(result.error ?? 'Could not permanently delete that account.', 'error');
      return;
    }
    mutate((current) => {
      const email = person.email.toLowerCase();
      return withActivity(
        {
          ...current,
          users: current.users.filter((entry) => entry.id !== id),
          deletedAccounts: (current.deletedAccounts ?? []).filter((entry) => entry.email !== email),
        },
        actor,
        `deleted ${person.name}'s account`,
      );
    });
  };

  const waitingProjects = db.projects
    .filter((project) => project.status === 'in-review')
    .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
  const listingCounts = {
    pending: db.projects.filter((pr) => pr.listing?.status === 'pending').length,
    published: db.projects.filter((pr) => pr.listing?.status === 'published').length,
    rejected: db.projects.filter((pr) => pr.listing?.status === 'rejected').length,
  };
  const draftCount = Math.max(0, stats.projects - stats.ready - stats.inReview);
  // chart range stuff
  const [chartRange, setChartRange] = useState<'day' | 'month' | 'year'>('month');
  const rangeMs = chartRange === 'day' ? 86_400_000 : chartRange === 'month' ? 30 * 86_400_000 : 365 * 86_400_000;
  const rangeStart = Date.now() - rangeMs;
  const inRange = (at?: string) => {
    const time = at ? Date.parse(at) : NaN;
    return !Number.isNaN(time) && time >= rangeStart;
  };
  const rangeProjects = db.projects.filter((project) => inRange(project.updatedAt));
  const rangeReady = rangeProjects.filter((project) => project.status === 'ready').length;
  const rangeInReview = rangeProjects.filter((project) => project.status === 'in-review').length;
  const rangeDraft = Math.max(0, rangeProjects.length - rangeReady - rangeInReview);
  const rangeUsers = allUsers.filter((entry) => inRange(entry.createdAt));
  const rangeRoleCounts = {
    clients: rangeUsers.filter((entry) => entry.role === 'client').length,
    designers: rangeUsers.filter((entry) => entry.role === 'designer').length,
    admins: rangeUsers.filter((entry) => entry.role === 'admin').length,
  };
  const rangeListings = {
    pending: rangeProjects.filter((project) => project.listing?.status === 'pending').length,
    published: rangeProjects.filter((project) => project.listing?.status === 'published').length,
    rejected: rangeProjects.filter((project) => project.listing?.status === 'rejected').length,
  };
  const rangeListingTotal = rangeListings.pending + rangeListings.published + rangeListings.rejected;

  // market value stuff
  const marketEvents: Array<{ at: string; delta: number; price: number }> = [];
  for (const project of db.projects) {
    const price = project.listing?.price ?? 0;
    if (price <= 0) continue;
    // up/down stuff
    const reviews = [...(project.reviews ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    let live = false;
    for (const review of reviews) {
      const action = review.action ?? '';
      if (/unpublished/i.test(action)) {
        if (live) {
          marketEvents.push({ at: review.at, delta: -price, price });
          live = false;
        }
      } else if (/published/i.test(action)) {
        if (!live) {
          marketEvents.push({ at: review.at, delta: price, price });
          live = true;
        }
      }
    }
    const publishedNow = project.listing?.status === 'published';
    if (publishedNow && !live) {
      const at = project.publishedAt || project.updatedAt;
      if (at && !Number.isNaN(Date.parse(at))) marketEvents.push({ at, delta: price, price });
    } else if (!publishedNow && live) {
      const at = project.updatedAt;
      if (at && !Number.isNaN(Date.parse(at))) marketEvents.push({ at, delta: -price, price });
    }
  }
  marketEvents.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let marketCarry = 0;
  const marketWindowEvents: Array<{ at: string; delta: number; price: number }> = [];
  for (const event of marketEvents) {
    if (Date.parse(event.at) < rangeStart) marketCarry += event.delta;
    else marketWindowEvents.push(event);
  }
  const marketPoints: Array<{ at: string; delta: number; price: number; total: number }> = [];
  if (marketCarry !== 0 || marketWindowEvents.length) {
    marketPoints.push({ at: new Date(rangeStart).toISOString(), delta: 0, price: 0, total: marketCarry });
  }
  let marketRunning = marketCarry;
  for (const event of marketWindowEvents) {
    marketRunning += event.delta;
    marketPoints.push({ ...event, total: marketRunning });
  }
  const marketTotal = marketPoints[marketPoints.length - 1]?.total ?? 0;
  const marketDelta = marketPoints.length > 1 ? marketTotal - (marketPoints[0]?.total ?? 0) : 0;
  const rangeWord = chartRange === 'day' ? 'day' : chartRange === 'month' ? 'month' : 'year';
  const marketMaxPrice = Math.max(0, ...marketPoints.map((point) => point.price));
  const marketChartPoints = marketPoints.map((point, index) => ({
    ...point,
    x: marketPoints.length === 1 ? 160 : 14 + (index / (marketPoints.length - 1)) * 274,
    y: marketTotal > 0 ? 118 - (point.total / marketTotal) * 82 : 118,
    barH: marketMaxPrice > 0 ? (point.price / marketMaxPrice) * 82 : 0,
  }));
  const marketBarW =
    marketChartPoints.length > 1
      ? Math.max(3, Math.min(44, (274 / (marketChartPoints.length - 1)) * 0.55))
      : 44;
  const marketLinePath = marketChartPoints
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(' ');
  // arrow head stuff
  const marketHeadPoints = (() => {
    const last = marketChartPoints[marketChartPoints.length - 1];
    const prev = marketChartPoints[marketChartPoints.length - 2];
    if (!last || !prev) return '';
    const dx = last.x - prev.x;
    const dy = last.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const tipX = last.x + ux * 10;
    const tipY = last.y + uy * 10;
    const baseX = last.x - ux * 3;
    const baseY = last.y - uy * 3;
    const perpX = -uy;
    const perpY = ux;
    return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(baseX + perpX * 6.5).toFixed(1)},${(baseY + perpY * 6.5).toFixed(1)} ${(baseX - perpX * 6.5).toFixed(1)},${(baseY - perpY * 6.5).toFixed(1)}`;
  })();
  const todayEntries = db.activity.filter((entry) => relDayLabel(entry.at) === 'Today');
  const ledgerEntries = (todayEntries.length ? todayEntries : db.activity).slice(0, 6);
  const sheetById = new Map(library.map((entry) => [entry.project.id, entry.sheet]));
  const projectCounts = {
    all: db.projects.length,
    draft: draftCount,
    'in-review': stats.inReview,
    ready: stats.ready,
  };

  // admin chart stuff
  const nprText = (value: number) => `NPR ${Math.round(value).toLocaleString()}`;
  const shortDate = (at: string) =>
    new Date(at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

  const BarChart = ({ items, max }: { items: Array<{ label: string; value: number }>; max: number }) => (
    <div
      className="admin-chart"
      role="img"
      aria-label={items.map((item) => `${item.label}: ${item.value}`).join(', ')}
    >
      {items.map((item) => (
        <div className="admin-chart__col" key={item.label}>
          <span className="mono admin-chart__num">{item.value}</span>
          <span className="admin-chart__plot">
            <span
              className="admin-chart__bar"
              style={{ height: `${max > 0 ? Math.round((item.value / max) * 100) : 0}%` }}
            />
          </span>
          <span className="admin-chart__label">{item.label}</span>
        </div>
      ))}
    </div>
  );

  const selectedPlans = selectedUser
    ? db.projects.filter((p) => p.ownerId === selectedUser.id || p.owner === selectedUser.name)
    : [];

  useEffect(() => {
    if (!selectedUser) {
      setOwnedPlans([]);
      setOwnedState('idle');
      return;
    }
    let alive = true;
    setOwnedState('loading');
    void fetchAdminUserPurchases(selectedUser.id).then((rows) => {
      if (!alive) return;
      setOwnedPlans(rows);
      setOwnedState('ready');
    });
    return () => {
      alive = false;
    };
  }, [selectedUser]);

  return (
    <div className="shell-wrap">
    <div className="shell shell--admin">
      <aside className="shell__side">
        <Link to="/" className="shell__brand" aria-label="Kotha Studio, back to top">
          <span className="shell__brand-mark">KOTHA</span>
          <span className="shell__brand-sub">Admin · Control sheet</span>
        </Link>

        <nav className="shell__nav" aria-label="Admin">
          {TABS.map((item, index) => (
            <button
              key={item}
              type="button"
              className={`shell__nav-btn ${tab === item ? 'is-active' : ''}`}
              onClick={() => goTab(item)}
            >
              <span className="mono">{String(index + 1).padStart(2, '0')}</span>
              {TAB_LABEL[item]}
            </button>
          ))}
        </nav>

        <div className="shell__side-foot">
          <AccountMenu up />
        </div>
      </aside>

      <div className="shell__main">
        <header className="shell__head">
          <div>
            <p className="mono shell__kicker">Admin — {TAB_LABEL[tab]}</p>
            <h1 className="shell__title">
              {TAB_TITLE[tab]}
            </h1>
          </div>
        </header>

        {tab === 'overview' ? (
          <div className="admin-overview">
            <div className="stat-grid stat-grid--ref">
              <div className="stat stat--ref">
                <p className="mono stat__label">Accounts</p>
                <p className="stat__num">{stats.users}</p>
                <p className="stat__sub">
                  {stats.clients} clients · {stats.designers} designers · {stats.admins} admin{stats.admins === 1 ? '' : 's'}
                </p>
              </div>
              <div className="stat stat--ref">
                <p className="mono stat__label">Plans</p>
                <p className="stat__num">{stats.projects}</p>
                <p className="stat__sub">across all accounts</p>
              </div>
              <div className="stat stat--ref stat--hot">
                <p className="mono stat__label">Waiting for review</p>
                <p className="stat__num">{stats.inReview}</p>
                <p className="stat__sub">
                  {waitingProjects[0] ? `oldest ${relDayLabel(waitingProjects[0].updatedAt).toLowerCase()}` : 'nothing waiting'}
                </p>
              </div>
              <div className="stat stat--ref">
                <p className="mono stat__label">On the market</p>
                <p className="stat__num">{listingCounts.published}</p>
                <p className="stat__sub">{listingCounts.rejected} rejected</p>
              </div>
            </div>

            <div className="admin-range" role="group" aria-label="Chart range">
              {(['day', 'month', 'year'] as const).map((range) => (
                <button
                  key={range}
                  type="button"
                  className={chartRange === range ? 'is-active' : ''}
                  aria-pressed={chartRange === range}
                  onClick={() => setChartRange(range)}
                >
                  {range === 'day' ? 'Day' : range === 'month' ? 'Month' : 'Year'}
                </button>
              ))}
            </div>

            <div className="admin-overview-grid">
              <section className="admin-panel">
                <p className="mono admin-panel__title">Plans by status</p>
                <BarChart
                  max={rangeProjects.length}
                  items={[
                    { label: 'Draft', value: rangeDraft },
                    { label: 'In review', value: rangeInReview },
                    { label: 'Ready', value: rangeReady },
                  ]}
                />
              </section>

              <section className="admin-panel">
                <p className="mono admin-panel__title">Accounts by role</p>
                <BarChart
                  max={rangeUsers.length}
                  items={[
                    { label: 'Clients', value: rangeRoleCounts.clients },
                    { label: 'Designers', value: rangeRoleCounts.designers },
                    { label: 'Admins', value: rangeRoleCounts.admins },
                  ]}
                />
              </section>

              <section className="admin-panel">
                <p className="mono admin-panel__title">Market listings</p>
                <BarChart
                  max={Math.max(1, rangeListingTotal)}
                  items={[
                    { label: 'Pending', value: rangeListings.pending },
                    { label: 'Published', value: rangeListings.published },
                    { label: 'Rejected', value: rangeListings.rejected },
                  ]}
                />
              </section>

              <section className="admin-panel">
                <p className="mono admin-panel__title">Market value</p>
                {marketChartPoints.length ? (
                  <>
                    <p className="mono admin-market-delta">
                      {marketPoints.length > 1
                        ? marketDelta > 0
                          ? `\u25B2 +${nprText(marketDelta)} in the last ${rangeWord}`
                          : marketDelta < 0
                            ? `\u25BC -${nprText(Math.abs(marketDelta))} in the last ${rangeWord}`
                            : `No change in the last ${rangeWord}`
                        : marketPoints.length === 1
                          ? `${nprText(marketTotal)} \u00B7 no change in the last ${rangeWord}`
                          : `First listing \u00B7 ${shortDate(marketPoints[0].at)}`}
                    </p>
                    <svg
                      className="admin-market"
                      viewBox="0 0 320 150"
                      role="img"
                      aria-label={`Market value ${nprText(marketTotal)} from ${marketPoints.length} published listings`}
                    >
                      <defs>
                        <filter id="admin-market-glow" x="-20%" y="-60%" width="140%" height="220%">
                          <feGaussianBlur stdDeviation="1.3" result="blur" />
                          <feMerge>
                            <feMergeNode in="blur" />
                            <feMergeNode in="SourceGraphic" />
                          </feMerge>
                        </filter>
                      </defs>
                      <line className="admin-market__axis" x1="8" y1="118" x2="312" y2="118" />
                      {marketChartPoints.map((point, index) => (
                        <rect
                          key={`${point.at}-bar-${index}`}
                          className="admin-market__bar"
                          x={point.x - marketBarW / 2}
                          y={118 - point.barH}
                          width={marketBarW}
                          height={point.barH}
                        />
                      ))}
                      {marketChartPoints.length > 1 ? (
                        <g filter="url(#admin-market-glow)">
                          <path className="admin-market__arrowline" d={marketLinePath} />
                          <polygon className="admin-market__head" points={marketHeadPoints} />
                        </g>
                      ) : (
                        <circle className="admin-market__dot" cx={marketChartPoints[0].x} cy={marketChartPoints[0].y} r="4" />
                      )}
                      {marketChartPoints.length > 1 ? (
                        <text
                          x={Math.max(36, Math.min(284, marketChartPoints[0].x))}
                          y={134}
                          textAnchor="middle"
                        >
                          {shortDate(marketChartPoints[0].at)}
                        </text>
                      ) : null}
                      <text
                        x={marketChartPoints.length === 1 ? 160 : 288}
                        y={Math.max(16, marketChartPoints[marketChartPoints.length - 1].y - 20)}
                        textAnchor="middle"
                      >
                        {nprText(marketTotal)}
                      </text>
                      <text
                        x={Math.max(36, Math.min(284, marketChartPoints[marketChartPoints.length - 1].x))}
                        y={134}
                        textAnchor="middle"
                      >
                        {shortDate(marketChartPoints[marketChartPoints.length - 1].at)}
                      </text>
                    </svg>
                    <p className="mono admin-market-note">
                      Published guide prices over time — up when a plan goes live, down when it comes off.
                    </p>
                  </>
                ) : (
                  <p className="mono empty-inline">No published value yet.</p>
                )}
              </section>

            </div>

            <section className="studio-ledger admin-ledger" aria-label="Today ledger">
              <p className="mono studio-ledger__title">
                Ledger — {todayEntries.length ? 'Today' : 'Recent activity'}
              </p>
              {ledgerEntries.length === 0 ? (
                <p className="mono empty-inline">Nothing recorded yet.</p>
              ) : (
                <ul>
                  {ledgerEntries.map((entry) => (
                    <li key={entry.id}>
                      <span className="mono">
                        {new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <p>{entry.action}</p>
                      <span className="mono">by {entry.actor}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

          </div>
        ) : null}

        {tab === 'library' ? (
          <div className="admin-library">
            <div className="stat-grid">
              <div className="stat">
                <p className="stat__num">{stats.sheets}</p>
                <p className="mono">Sheets saved</p>
              </div>
              <div className="stat">
                <p className="stat__num">{stats.floors}</p>
                <p className="mono">Floors drawn</p>
              </div>
              <div className="stat">
                <p className="stat__num">{stats.rooms}</p>
                <p className="mono">Rooms drawn</p>
              </div>
              <div className="stat">
                <p className="stat__num">{stats.pieces}</p>
                <p className="mono">Reference pieces</p>
              </div>
            </div>

            <div className="admin-toolbar">
              <label className="field field--inline">
                <span className="mono">Search sheets</span>
                <input
                  value={libraryQuery}
                  onChange={(event) => setLibraryQuery(event.target.value)}
                  placeholder="Plan or owner…"
                />
              </label>
              <span className="mono admin-toolbar__count">
                {filteredLibrary.length} plan{filteredLibrary.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Owner</th>
                    <th>Floors</th>
                    <th>Rooms</th>
                    <th>Walls</th>
                    <th>Pieces</th>
                    <th>Saved</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLibrary.map(({ project, sheet }) => (
                    <tr key={project.id}>
                      <td>
                        <span className="admin-table__name">{project.name}</span>
                        <span className="mono admin-table__sub">
                          {sheet
                            ? `${sheet.openings} opening${sheet.openings === 1 ? '' : 's'} · ${sheet.humans} figure${sheet.humans === 1 ? '' : 's'}`
                            : 'No sheet on this device'}
                        </span>
                      </td>
                      <td>{project.owner}</td>
                      <td className="mono">{sheet ? sheet.floors : '—'}</td>
                      <td className="mono">{sheet ? sheet.rooms : project.rooms}</td>
                      <td className="mono">{sheet ? sheet.walls : '—'}</td>
                      <td className="mono">{sheet ? sheet.furniture : '—'}</td>
                      <td className="mono">{formatDate(sheet?.savedAt ?? project.updatedAt)}</td>
                      <td className="admin-table__actions">
                        <Link
                          className="link-btn"
                          to={`/blueprint/${project.id}`}
                          state={{ from: '/admin?tab=library', label: 'Library' }}
                        >
                          Open sheet
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredLibrary.length === 0 ? (
                <p className="mono empty-inline">No plans match that search.</p>
              ) : null}
            </div>
          </div>
        ) : null}


        {tab === 'activity' ? (
          <div className="admin-activity">
            <div className="admin-toolbar">
              <label className="field field--inline">
                <span className="mono">Search activity</span>
                <input
                  value={activityQuery}
                  onChange={(event) => setActivityQuery(event.target.value)}
                  placeholder="Actor or action…"
                />
              </label>
              <span className="mono admin-toolbar__count">
                {activity.length} entr{activity.length === 1 ? 'y' : 'ies'}
              </span>
            </div>

            <div className="admin-toolbar admin-activity-tools">
              <label className="field field--inline">
                <span className="mono">From</span>
                <input type="date" value={actFrom} onChange={(event) => setActFrom(event.target.value)} />
              </label>
              <label className="field field--inline">
                <span className="mono">To</span>
                <input type="date" value={actTo} onChange={(event) => setActTo(event.target.value)} />
              </label>
              <button
                type="button"
                className="link-btn"
                disabled={actBusy || !actFrom || !actTo || actFrom > actTo}
                onClick={() => void deleteActivityInRange()}
              >
                Remove in range
              </button>
              {actFrom || actTo ? (
                <button
                  type="button"
                  className="link-btn"
                  disabled={actBusy}
                  onClick={() => {
                    setActFrom('');
                    setActTo('');
                  }}
                >
                  Clear dates
                </button>
              ) : null}
              <button type="button" className="link-btn" disabled={actBusy || activity.length === 0} onClick={toggleSelectShown}>
                {allShownSelected ? 'Clear shown' : 'Select shown'}
              </button>
              <button
                type="button"
                className="link-btn admin-activity-delete"
                disabled={actBusy || selectedActivity.length === 0}
                onClick={() => void deleteSelectedActivity()}
              >
                Delete selected{selectedActivity.length ? ` (${selectedActivity.length})` : ''}
              </button>
            </div>

            <section className="admin-panel">
              {activity.length === 0 ? (
                <p className="mono empty-inline">Nothing recorded yet.</p>
              ) : (
                <ul className="activity-list activity-list--full">
                  {activity.map((entry) => (
                    <li key={entry.id} className="activity-list__row">
                      <input
                        type="checkbox"
                        className="activity-list__check"
                        checked={selectedActivity.includes(entry.id)}
                        onChange={() => toggleActivity(entry.id)}
                        aria-label={`Select activity: ${entry.action}`}
                      />
                      <span className="mono activity-list__when">
                        {relDayLabel(entry.at)}{' '}
                        {new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <p className="activity-list__action">{entry.action}</p>
                      <span className="mono activity-list__actor">by {entry.actor}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}

        {tab === 'projects' ? (
          <div>
            <div className="studio-ref__bar">
              <div className="studio-ref__filters" role="tablist" aria-label="Filter projects">
                {(
                  [
                    ['all', 'All', projectCounts.all],
                    ['in-review', 'In review', projectCounts['in-review']],
                    ['ready', 'Ready', projectCounts.ready],
                    ['draft', 'Draft', projectCounts.draft],
                  ] as const
                ).map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={projectFilter === id}
                    className={`studio-ref__filter ${projectFilter === id ? 'is-active' : ''}`}
                    onClick={() => setProjectFilter(id)}
                  >
                    {label} <span className="mono">{count}</span>
                  </button>
                ))}
              </div>
              <label className="studio-ref__search">
                <input
                  value={projectQuery}
                  onChange={(event) => setProjectQuery(event.target.value)}
                  placeholder="Search plans or owners"
                  aria-label="Search plans or owners"
                />
              </label>
            </div>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Owner</th>
                    <th>Floors</th>
                    <th>Status</th>
                    <th>Updated</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {db.projects
                    .filter((project) => {
                      const bucket =
                        project.listing?.status === 'published' || project.status === 'ready'
                          ? 'ready'
                          : project.status === 'in-review'
                            ? 'in-review'
                            : 'draft';
                      if (projectFilter !== 'all' && bucket !== projectFilter) return false;
                      const q = projectQuery.trim().toLowerCase();
                      return !q || project.name.toLowerCase().includes(q) || project.owner.toLowerCase().includes(q);
                    })
                    .map((project) => (
                      <tr key={project.id}>
                        <td>
                          <span className="admin-table__name">{project.name}</span>
                          <span className="mono admin-table__sub">
                            {project.rooms} room{project.rooms === 1 ? '' : 's'}
                            {project.area ? ` · ${project.area.toFixed(1)} m²` : ''}
                          </span>
                        </td>
                        <td className="admin-table__owner">
                          {allUsers.find((entry) => entry.id === project.ownerId)?.role === 'designer' ? (
                            <Link className="link-btn" to={`/designers/${project.ownerId}`}>
                              {project.owner}
                            </Link>
                          ) : (
                            project.owner
                          )}
                        </td>
                        <td className="mono">{sheetById.get(project.id)?.floors ?? '—'}</td>
                        <td>
                          <select
                            value={project.status}
                            onChange={(event) => setProjectStatus(project.id, event.target.value as 'draft' | 'in-review' | 'ready')}
                            className="inline-select admin-status-select"
                            aria-label={`Status of ${project.name}`}
                          >
                            <option value="draft">Draft</option>
                            <option value="in-review">In review</option>
                            <option value="ready">Ready</option>
                          </select>
                        </td>
                        <td className="mono">{relDayLabel(project.updatedAt)}</td>
                        <td className="admin-table__actions">
                          {project.status === 'in-review' ? (
                            <>
                              <button type="button" className="btn btn--solid btn--sm" onClick={() => setProjectStatus(project.id, 'ready')}>
                                Ready ✓
                              </button>
                              <button type="button" className="btn btn--sm" onClick={() => setReviewing(project)}>
                                Changes
                              </button>
                              <button type="button" className="btn btn--sm admin-act--danger" onClick={() => setReviewing(project)}>
                                Reject
                              </button>
                            </>
                          ) : (
                            <Link
                              className="btn btn--sm"
                              to={`/plan/${project.id}`}
                              state={{ from: '/admin?tab=projects', label: 'Admin' }}
                            >
                              Open →
                            </Link>
                          )}
                          <button type="button" className="link-btn admin-act--danger-text" onClick={() => removeProject(project.id)}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {db.projects.length === 0 ? <p className="mono empty-inline">No plans in the studio yet.</p> : null}
            </div>
          </div>
        ) : null}

        {tab === 'market' ? (
          <div>
            <div>
              <div className="studio-ref__bar">
                <div className="studio-ref__filters" role="tablist" aria-label="Filter listings">
                  {(
                    [
                      ['pending', 'Pending', listingCounts.pending],
                      ['published', 'Published', listingCounts.published],
                      ['rejected', 'Rejected', listingCounts.rejected],
                      ['all', 'All', stats.listings],
                    ] as const
                  ).map(([id, label, count]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={marketFilter === id}
                      className={`studio-ref__filter ${marketFilter === id ? 'is-active' : ''}`}
                      onClick={() => setMarketFilter(id)}
                    >
                      {label} <span className="mono">{count}</span>
                    </button>
                  ))}
                </div>
                <label className="studio-ref__search">
                  <input
                    value={marketQuery}
                    onChange={(event) => setMarketQuery(event.target.value)}
                    placeholder="Search listings"
                    aria-label="Search listings"
                  />
                </label>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Plan</th>
                      <th>Designer</th>
                      <th>Guide price</th>
                      <th>Status</th>
                      <th>Likes</th>
                      <th>Price &amp; guidance</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.projects
                      .filter((project) => project.listing)
                      .filter((project) => (marketFilter === 'all' ? true : project.listing?.status === marketFilter))
                      .filter((project) => {
                        const q = marketQuery.trim().toLowerCase();
                        return !q || project.name.toLowerCase().includes(q) || project.owner.toLowerCase().includes(q);
                      })
                      .map((project) => (
                        <tr key={project.id}>
                          <td className="admin-table__name">{project.name}</td>
                          <td>{project.owner}</td>
                          <td className="mono">NPR {project.listing?.price.toLocaleString()}</td>
                          <td>
                            <span className="admin-status-chip" data-status={project.listing?.status}>
                              {project.listing?.status}
                            </span>
                          </td>
                          <td className="mono">{project.likes?.length ?? 0}</td>
                          <td>
                            <PricingGuidance
                              project={project}
                              onSave={(patch) => {
                                if (!project.listing) return;
                                setListing(project.id, { ...project.listing, ...patch });
                              }}
                            />
                          </td>
                          <td className="admin-table__actions">
                            <Link
                              className="btn btn--sm"
                              to={`/plan/${project.id}`}
                              state={{ from: '/admin?tab=market', label: 'Admin' }}
                            >
                              Sheet
                            </Link>
                            <button
                              type="button"
                              className="btn btn--solid btn--sm"
                              onClick={() => publishListing(project)}
                              disabled={project.listing?.status === 'published'}
                            >
                              {project.listing?.status === 'published' ? 'Published' : 'Publish'}
                            </button>
                            <button type="button" className="btn btn--sm admin-act--danger" onClick={() => rejectListing(project)}>
                              Reject
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {db.projects.every((project) => !project.listing) ? (
                  <p className="mono empty-inline">No listings submitted yet.</p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {tab === 'people' ? (
          <div>
            <div className="studio-ref__bar">
              <div className="studio-ref__filters" role="tablist" aria-label="Filter people">
                {(
                  [
                    ['all', 'Everyone', stats.users],
                    ['client', 'Clients', stats.clients],
                    ['designer', 'Designers', stats.designers],
                    ['admin', 'Admins', stats.admins],
                  ] as const
                ).map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={peopleRole === id}
                    className={`studio-ref__filter ${peopleRole === id ? 'is-active' : ''}`}
                    onClick={() => setPeopleRole(id)}
                  >
                    {label} <span className="mono">{count}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="admin-toolbar">
              <label className="field field--inline">
                <span className="mono">Search people</span>
                <input
                  value={peopleQuery}
                  onChange={(event) => setPeopleQuery(event.target.value)}
                  placeholder="Name, email, role…"
                />
              </label>
              <span className="mono admin-toolbar__count">
                {allUsers.filter((person) => {
                  if (person.email.trim()) return true;
                  return !allUsers.some((other) => other !== person && other.name === person.name && other.email.trim());
                }).length}{' '}
                active
              </span>
            </div>
            {usersError ? (
              <p className="ax-error" role="alert">
                {usersError}{' '}
                <button type="button" className="ax-link" onClick={() => void loadUsers()} disabled={usersLoading}>
                  {usersLoading ? 'Retrying…' : 'Try again'}
                </button>
              </p>
            ) : null}
            <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Joined</th>
                  <th>Plans</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {allUsers
                  .filter((person) => {
                    if (person.email.trim()) return true;
                    return !allUsers.some((other) => other !== person && other.name === person.name && other.email.trim());
                  })
                  .filter((person) => {
                    if (peopleRole !== 'all' && person.role !== peopleRole) return false;
                    const q = peopleQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      person.name.toLowerCase().includes(q) ||
                      person.email.toLowerCase().includes(q) ||
                      person.role.includes(q)
                    );
                  })
                  .map((person) => (
                  <tr key={person.id}>
                    <td>
                      <div className="person-cell">
                        <span className="shell__avatar shell__avatar--sm" aria-hidden="true">
                          {initials(person.name)}
                        </span>
                        <span className="admin-table__name">
                          <Link to={`/people/${person.id}`}>{person.name} ↗</Link>
                        </span>
                      </div>
                    </td>
                    <td className="mono admin-table__email" title={person.email}>{person.email}</td>
                    <td>
                      <select
                        value={person.role}
                        onChange={(event) => setUserRole(person.id, event.target.value as 'client' | 'designer' | 'admin')}
                        disabled={person.id === user.id}
                        className="inline-select"
                      >
                        <option value="client">Client</option>
                        <option value="designer">Designer</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="mono">
                      {new Date(person.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                    </td>
                    <td className="mono">{db.projects.filter((pr) => pr.ownerId === person.id).length || '—'}</td>
                    <td className="admin-table__actions">
                      {person.id === user.id ? <span className="admin-table__you">This is you</span> : null}
                      <Link className="btn btn--sm" to={`/people/${person.id}`}>
                        Profile
                      </Link>
                      <button type="button" className="btn btn--sm" onClick={() => setSelectedUser(person)}>
                        Details
                      </button>
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          setPasswordTarget(person);
                          setNewPassword('');
                          setPasswordCode('');
                          setPasswordStage('idle');
                          setPasswordNote('');
                          setPasswordError('');
                        }}
                      >
                        Change password
                      </button>
                      <button
                        type="button"
                        className="btn btn--sm admin-act--danger"
                        onClick={() => void closeUser(person.id)}
                        disabled={person.id === user.id}
                      >
                        Close account
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        ) : null}
      </div>

      {selectedUser ? (
        <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="user-detail-title">
          <button type="button" className="dialog__scrim" aria-label="Close" onClick={() => setSelectedUser(null)} />
          <div className="dialog__card dialog__card--file">
            <header className="file-window__bar">
              <span className="mono file-window__tab">Account record</span>
              <span className="mono file-window__path">people / {selectedUser.id}</span>
              <button
                type="button"
                className="file-window__x"
                aria-label="Close"
                onClick={() => setSelectedUser(null)}
              >
                ✕
              </button>
            </header>

            <div className="file-window__body">
              <span className="file-window__corner file-window__corner--tl" aria-hidden="true" />
              <span className="file-window__corner file-window__corner--br" aria-hidden="true" />

              <div className="file-window__grid">
                <div className="file-window__badge">
                  <UserLanyardBadge user={selectedUser} />
                </div>

                <div className="file-window__sheet">
                  <div className="file-window__head">
                    <div>
                      <p className="mono file-window__kicker">Sheet 01 · account</p>
                      <h2 id="user-detail-title" className="file-window__name">
                        {selectedUser.name}
                      </h2>
                      <p className="file-window__email">{selectedUser.email}</p>
                    </div>
                    <span className={`file-stamp ${selectedUser.isVerified ? 'is-on' : ''}`}>
                      {selectedUser.isVerified ? 'Verified' : 'Unverified'}
                    </span>
                  </div>

                  <dl className="file-spec">
                    <div>
                      <dt>Role</dt>
                      <dd>{roleLabel(selectedUser.role)}</dd>
                    </div>
                    <div>
                      <dt>Source</dt>
                      <dd>{selectedUser.source}</dd>
                    </div>
                    <div>
                      <dt>Joined</dt>
                      <dd>{formatDate(selectedUser.createdAt)}</dd>
                    </div>
                    <div>
                      <dt>Plans</dt>
                      <dd>{selectedPlans.length}</dd>
                    </div>
                  </dl>

                  {selectedPlans.length === 0 ? (
                    <p className="file-window__empty">No plans filed under this account yet.</p>
                  ) : (
                    <ul className="file-list">
                      {selectedPlans.map((p) => (
                        <li key={p.id}>
                          <span>{p.name}</span>
                          <span className="mono">
                            {p.status} · {formatDate(p.updatedAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <p className="file-window__sub">Purchased plans</p>
                  {ownedState === 'loading' ? (
                    <p className="file-window__empty">Checking the purchase ledger…</p>
                  ) : ownedPlans.length === 0 ? (
                    <p className="file-window__empty">No purchases on record.</p>
                  ) : (
                    <ul className="file-list file-list--bought">
                      {ownedPlans.map((p) => (
                        <li key={p.id}>
                          <span>{p.name}</span>
                          <span className="mono">
                            {p.amountPaisa > 0 ? `NPR ${Math.round(p.amountPaisa / 100).toLocaleString('en-IN')}` : 'free'}
                            {p.paidAt ? ` · ${formatDate(String(p.paidAt))}` : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <footer className="file-window__foot">
                <span className="mono file-window__stamp">Drawn by Kotha admin desk</span>
                <div className="file-window__actions">
                  <Link className="btn btn--sm" to={`/people/${selectedUser.id}`} onClick={() => setSelectedUser(null)}>
                    Open profile
                  </Link>
                  <button type="button" className="btn btn--sm" onClick={() => setSelectedUser(null)}>
                    Close
                  </button>
                </div>
              </footer>
            </div>
          </div>
        </div>
      ) : null}

      {reviewing ? (
        <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="admin-review-title">
          <button type="button" className="dialog__scrim" aria-label="Close" onClick={() => setReviewing(null)} />
          <div className="dialog__card dialog__card--review">
            <h2 id="admin-review-title" className="dialog__title dialog__title--small">
              {(db.projects.find((p) => p.id === reviewing.id) ?? reviewing).name}
            </h2>
            <PublishFlow project={db.projects.find((p) => p.id === reviewing.id) ?? reviewing} />
            <button type="button" className="btn" onClick={() => setReviewing(null)}>
              Close
            </button>
          </div>
        </div>
      ) : null}

      {passwordTarget ? (
        <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="admin-pw-title">
          <button type="button" className="dialog__scrim" aria-label="Close" onClick={() => setPasswordTarget(null)} />
          <div className="dialog__card">
            <h2 id="admin-pw-title" className="dialog__title dialog__title--small">
              Change password
            </h2>
            <p className="dialog__lede">
              Set a new password for {passwordTarget.name}. A verification code will be sent to{' '}
              {passwordTarget.email} before it takes effect.
            </p>

            {passwordStage === 'idle' ? (
              <label className="field">
                <span className="mono">New password</span>
                <input
                  type="password"
                  value={newPassword}
                  autoComplete="new-password"
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="10+ characters, a number"
                />
              </label>
            ) : (
              <CodeInput
                value={passwordCode}
                onChange={(next) => {
                  setPasswordCode(next);
                  setPasswordError('');
                }}
                label="Verification code"
              />
            )}

            {passwordNote ? <p className="mono">{passwordNote}</p> : null}
            {passwordError ? <p className="form__error">{passwordError}</p> : null}

            <div className="dialog__done">
              {passwordStage === 'idle' ? (
                <button type="button" className="btn btn--solid" onClick={sendAdminPassword} disabled={!newPassword.trim()}>
                  Send verification code
                </button>
              ) : (
                <button type="button" className="btn btn--solid" onClick={verifyAdminPassword} disabled={passwordCode.length !== 6}>
                  Confirm code
                </button>
              )}
              <button type="button" className="btn" onClick={() => setPasswordTarget(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
    </div>
  );
}

/** pricing guidance stuff */
function PricingGuidance({
  project,
  onSave,
}: {
  project: ProjectRecord;
  onSave: (patch: { price?: number; pricingNote?: string; suggestedPrice?: number }) => void;
}) {
  const [price, setPrice] = useState(project.listing?.price ? String(project.listing.price) : '');
  const [note, setNote] = useState(project.listing?.pricingNote ?? '');
  const [suggested, setSuggested] = useState(
    project.listing?.suggestedPrice ? String(project.listing.suggestedPrice) : '',
  );
  return (
    <details className="admin-pricing">
      <summary className="mono">
        {project.listing?.pricingNote || project.listing?.suggestedPrice ? 'Edit note' : 'Add note'}
      </summary>
      <div className="admin-pricing__body">
        <label className="field">
          <span className="mono">Live price · NPR</span>
          <input
            type="number"
            min={1}
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder="25000"
          />
        </label>
        <label className="field">
          <span className="mono">Suggested NPR</span>
          <input
            type="number"
            min={0}
            value={suggested}
            onChange={(event) => setSuggested(event.target.value)}
            placeholder="25000"
          />
        </label>
        <label className="field">
          <span className="mono">Note to owner</span>
          <textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => {
            const nextPrice = Number(price);
            const suggestion = Number(suggested);
            onSave({
              ...(Number.isFinite(nextPrice) && nextPrice > 0 ? { price: nextPrice } : {}),
              pricingNote: note.trim(),
              suggestedPrice: Number.isFinite(suggestion) && suggestion > 0 ? suggestion : undefined,
            });
          }}
        >
          Save guidance
        </button>
      </div>
    </details>
  );
}
