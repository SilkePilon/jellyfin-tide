import { mountHome } from '../home/home';
import { ROUTES, SELECTORS, WEB_VERIFIED_VERSION } from './selectors';
import { onLocationChange } from './location';
import type { ClientConfig } from '../types';
import { hold, release } from '../boot/cloak';

export function shouldTakeOver(cfg: ClientConfig, loc: Location = location): boolean {
  return cfg.enableHome && ROUTES.isHome(loc);
}

/** One-time (per browser) toast, shown only to administrators. */
export async function adminToast(message: string): Promise<void> {
  const key = `tide-toast:${message}`;
  try {
    if (localStorage.getItem(key)) return;
  } catch { /* storage blocked */ }
  const c = (window as unknown as { ApiClient?: { getCurrentUser?(): Promise<{ Policy?: { IsAdministrator?: boolean } }> } }).ApiClient;
  const user = await c?.getCurrentUser?.().catch(() => null);
  if (!user?.Policy?.IsAdministrator) return;
  const t = document.createElement('div');
  t.className = 'tide-toast';
  t.textContent = message;
  t.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:3000;background:#141416;color:#f5f5f7;border:1px solid #2c2c2e;border-radius:14px;padding:14px 18px;font:500 14px var(--tide-font);max-width:90vw';
  t.onclick = () => t.remove();
  document.body.append(t);
  setTimeout(() => t.remove(), 12000);
  try {
    localStorage.setItem(key, '1');
  } catch { /* storage blocked */ }
}

/** How long a takeover waits for jellyfin-web to create its page host before giving up (stock page stays). */
export const HOST_WAIT_MS = 5000;

const nextFrame = (cb: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(cb);
  else setTimeout(cb, 16);
};

export interface Takeover {
  id: string;
  /** Class of the root element mount() adds as a direct child of the host. */
  rootClass: string;
  /** Hide the stock page (boot/cloak.ts) while this takeover mounts. */
  cloak?: boolean;
  matches(cfg: ClientConfig, loc: Location): boolean;
  /** Identity of what is shown (home: constant; details: item id). A change remounts even on the same host. */
  key(loc: Location): string;
  findHost(): HTMLElement | null;
  /** Start loading what mount() needs: jellyfin-web can take a few hundred ms to create the host. */
  warm?(loc: Location): void;
  /** Resolve an unmount function, or null to decline (leave stock) for this host + key. */
  mount(host: HTMLElement, cfg: ClientConfig, loc: Location): Promise<(() => void) | null>;
}

export const HOME_TAKEOVER: Takeover = {
  id: 'home',
  rootClass: 'tide-home',
  cloak: true,
  matches: (cfg, loc) => shouldTakeOver(cfg, loc),
  key: () => 'home',
  findHost: () => document.querySelector<HTMLElement>(SELECTORS.homeHost),
  mount: (host, cfg) => mountHome(host, cfg),
};

const extra: Takeover[] = [];
export function registerTakeover(t: Takeover): void {
  if (!extra.some((x) => x.id === t.id)) extra.push(t);
}

const TIDE_OWN = '.tide-home, .tide-details, .tide-player, .tide-ld, .tide-tabbar, .tide-sd-wrap, .tide-pop, .tide-edit-overlay, .tide-sw, .tide-lg';

/** Single shared body observer across all takeovers, ignoring mutations inside Tide's own UI and body class toggles. */
const domListeners = new Set<() => void>();
let sharedObs: MutationObserver | null = null;

function isRelevantMutation(m: MutationRecord): boolean {
  if (document.documentElement.classList.contains('tide-stock-hidden')) return false;
  const t = m.target;
  if (!(t instanceof Element)) return false;
  if (t.closest('.dialogContainer, .dialogBackdrop')) return false;
  if (m.type === 'attributes') {
    // Only care about `.hide` / view-visibility class changes on stock page hosts, never body/html or Tide elements.
    if (t === document.body || t === document.documentElement || t.closest(TIDE_OWN)) return false;
    return t.classList.contains('page') || t.id === 'indexPage' || t.id === 'itemDetailPage' || t.id === 'videoOsdPage' || t.matches('#host');
  }
  if (t.closest(TIDE_OWN)) return false;
  return true;
}

function subscribeDom(cb: () => void): () => void {
  domListeners.add(cb);
  if (!sharedObs) {
    sharedObs = new MutationObserver((muts) => {
      if (!muts.some(isRelevantMutation)) return;
      domListeners.forEach((fn) => fn());
    });
    sharedObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  return () => {
    domListeners.delete(cb);
    if (!domListeners.size && sharedObs) {
      sharedObs.disconnect();
      sharedObs = null;
    }
  };
}

/**
 * Mounts a takeover whenever its route is active. jellyfin-web 12.4 removes / recreates / caches page hosts, so the
 * host is re-queried on every visit and a shared MutationObserver remounts when our root is detached. A host whose
 * mount threw is never retried (a recreated host is a new element and gets a fresh attempt); a declined host + key
 * is skipped until the key or host changes.
 */
export function initTakeover(t: Takeover, cfg: ClientConfig): () => void {
  let unmount: (() => void) | null = null;
  let mountedHost: HTMLElement | null = null;
  let mountedKey = '';
  let mounting = false;
  let warned = false;
  let scheduled = false;
  let disposed = false;
  const failedHosts = new WeakSet<HTMLElement>();
  const declined = new WeakMap<HTMLElement, string>();
  const active = () => t.matches(cfg, location);

  const mountedOk = () => !!(unmount && mountedHost?.isConnected && mountedKey === t.key(location)
    && mountedHost.matches(':not(.hide)') && mountedHost.querySelector(`:scope > .${t.rootClass}`));
  const canTry = (host: HTMLElement | null) => !!host && !failedHosts.has(host) && declined.get(host) !== t.key(location);

  function teardown(): void {
    const u = unmount;
    unmount = null;
    mountedHost = null;
    mountedKey = '';
    u?.();
  }

  const cloakId = `takeover:${t.id}`;
  const unCloak = () => { if (t.cloak) release(cloakId); };

  async function sync(): Promise<void> {
    if (disposed) return;
    if (!active()) { unCloak(); teardown(); return; }
    if (mounting) return;
    if (unmount) {
      if (mountedOk()) { unCloak(); return; }
      teardown();
    }
    // A host that already failed / declined for this key stays stock: don't cloak it.
    const known = t.findHost();
    if (t.cloak && (!known || canTry(known))) hold(cloakId);
    mounting = true;
    try {
      // The host usually appears a few frames after the route change: look every frame (a cheap querySelector)
      // rather than sleeping 250 ms between looks, which delayed every details page by up to a quarter second.
      let host = t.findHost();
      if (!host) t.warm?.(location);
      const until = Date.now() + HOST_WAIT_MS;
      while (!host && Date.now() < until && active() && !disposed) {
        await new Promise<void>((r) => nextFrame(r));
        host = t.findHost();
      }
      if (!active() || disposed) return;
      if (!host) {
        if (!warned) {
          console.warn(`[Tide] ${t.id} host not found; Tide verified for web ${WEB_VERIFIED_VERSION}. Keeping stock page.`);
          void adminToast(`Tide ${t.id} is off: this Jellyfin web version is not verified (Tide supports ${WEB_VERIFIED_VERSION}). Theme stays on.`);
        }
        warned = true;
        return;
      }
      if (!canTry(host)) return;
      const key = t.key(location);
      let u: (() => void) | null;
      try {
        u = await t.mount(host, cfg, location);
      } catch (e) {
        failedHosts.add(host);
        console.error(`[Tide] ${t.id} mount failed, keeping stock page`, e);
        return;
      }
      if (!u) { declined.set(host, key); return; }
      if (disposed || !active() || !host.isConnected || t.key(location) !== key) {
        u(); // route changed or host replaced while loading
      } else {
        unmount = u;
        mountedHost = host;
        mountedKey = key;
      }
    } finally {
      mounting = false;
      unCloak();
    }
    schedule();
  }

  function schedule(): void {
    if (scheduled || disposed) return;
    scheduled = true;
    nextFrame(() => {
      scheduled = false;
      if (mounting || disposed) return;
      const on = active();
      if (unmount ? !on || !mountedOk() : on && canTry(t.findHost())) void sync();
    });
  }

  const unsubscribe = onLocationChange(() => {
    if (document.documentElement.classList.contains('tide-stock-hidden')) return;
    void sync();
  });
  const stopDom = subscribeDom(schedule);
  void sync();

  return () => {
    disposed = true;
    unCloak();
    stopDom();
    unsubscribe();
    teardown();
  };
}

export function initRouter(cfg: ClientConfig): () => void {
  const stops = [HOME_TAKEOVER, ...extra].map((t) => initTakeover(t, cfg));
  return () => stops.forEach((s) => s());
}
