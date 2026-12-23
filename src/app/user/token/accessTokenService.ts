import { Injectable } from "@angular/core";
import { BehaviorSubject } from "rxjs";
import { TokenService } from "./tokenService";
import { RefreshTokenService } from "./refreshTokenService";
import { appRelativeUrl, basePath } from '../../utilities/return-url';
import { DraftStore } from "../../drafts/draft-store";

type TabSessionMessage = {
  kind: 'hello' | 'present';
  userId: number;
  sessionId: string;
  instanceId: string;
  startedAt: number;
  targetId?: string;
};

@Injectable({ providedIn: "root" })
export class AccessTokenService extends TokenService {

  private readonly userIdKey = "accessToken.userId";
  private readonly usernameKey = "accessToken.username";
  private readonly knownAsKey = "accessToken.knownAs";
  private readonly sessionIdKey = "accessToken.sessionId";
  // 0086-FEAT: the role from the sign-in reply, to show or hide menu items (the Responder still checks).
  private readonly roleKey = "accessToken.role";

  private userIdSubject = new BehaviorSubject<number | null>(null);
  private usernameSubject = new BehaviorSubject<string | null>(null);
  private knownAsSubject = new BehaviorSubject<string | null>(null);
  private sessionIdSubject = new BehaviorSubject<string | null>(null);
  private roleSubject = new BehaviorSubject<string | null>(sessionStorage.getItem("accessToken.role") || null);

  // sessionStorage is normally tab-scoped, but a browser's "Duplicate tab"
  // copies its contents, including BOTH the JWT and the lock session id.
  // Detect that collision with other live tabs before allowing two editors
  // to claim the same lock. A normal refresh keeps its original session.
  private channel?: BroadcastChannel;
  private instanceId = crypto.randomUUID();
  private startedAt = Date.now();
  private duplicateSessionDetected = false;
  private generation = 0;

  private signOutProtection?: { failed: boolean; generation: number };

  /** Preserve mounted editing buffers during coordinated sign-out only. */
  protectSignOut(): { assertHealthy: () => void; release: () => void } {
    const protection = { failed: false, generation: this.generation };
    this.signOutProtection = protection;
    return {
      assertHealthy: () => {
        if (protection.failed || protection.generation !== this.generation) {
          throw new Error('Authentication recovery failed during sign out');
        }
      },
      release: () => {
        if (this.signOutProtection === protection) this.signOutProtection = undefined;
      }
    };
  }

  deferSignOutAuthenticationFailure(): boolean {
    const protection = this.signOutProtection;
    if (!protection || protection.generation !== this.generation) return false;
    protection.failed = true;
    return true;
  }

  /** Changes on authentication boundaries, not on ordinary token refresh. */
  get authenticationGeneration(): number { return this.generation; }

  beginAuthentication(): number {
    return ++this.generation;
  }

  /** Local, tab-scoped teardown. Call only after explicit sign-out edit cleanup. */
  clearSession(): void {
    this.clearToken();
    this.refreshTokenService.clearToken();
    sessionStorage.removeItem('diaries.sessionId');
  }

  /**
   * 0070-FEAT E3: the session ended involuntarily. Clear the tokens and identity but keep
   * this tab's session id, so that signing in again resumes it (and its fragment locks).
   * Returns who was signed in, for the in-place sign-in dialog; null if nobody was.
   */
  endSessionForReauthentication(): { userId: number; username: string; knownAs: string | null } | null {
    const userId = this.userId;
    const username = this.username;
    const knownAs = this.knownAs;
    this.clearToken();
    this.refreshTokenService.clearToken();
    return userId != null && username ? { userId, username, knownAs: knownAs ?? null } : null;
  }

  // 0070: optional so directly constructed test fixtures need not supply it.
  constructor(private refreshTokenService: RefreshTokenService, private drafts?: DraftStore) {
    super("accessToken");

    // Restore identity from sessionStorage (if available)
    const savedUserId = sessionStorage.getItem(this.userIdKey);
    const savedUsername = sessionStorage.getItem(this.usernameKey);
    const savedKnownAs = sessionStorage.getItem(this.knownAsKey);
    const savedSessionId = sessionStorage.getItem(this.sessionIdKey);

    if (savedUserId != null && savedUserId !== "") {
      const n = Number(savedUserId);
      this.userIdSubject.next(Number.isFinite(n) ? n : null);
    }

    if (savedUsername != null) {
      this.usernameSubject.next(savedUsername);
    }

    if (savedKnownAs != null) {
      this.knownAsSubject.next(savedKnownAs);
    }

    if (savedSessionId != null) {
      this.sessionIdSubject.next(savedSessionId);
    }
    this.startTabSessionCheck();
  }

  private startTabSessionCheck(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    this.channel = new BroadcastChannel('diaries-lock-session-v1');
    this.channel.onmessage = event => this.onTabSessionMessage(event.data as TabSessionMessage);
    window.addEventListener('pagehide', () => this.channel?.close(), { once: true });
    this.announceSession();
  }

  private announceSession(): void {
    if (!this.channel || !this.getCurrentToken() || this.userId == null || !this.sessionId) return;
    this.channel.postMessage({
      kind: 'hello', userId: this.userId, sessionId: this.sessionId,
      instanceId: this.instanceId, startedAt: this.startedAt
    } satisfies TabSessionMessage);
  }

  private onTabSessionMessage(message: TabSessionMessage): void {
    if (!message || this.duplicateSessionDetected || !this.getCurrentToken()
        || this.userId == null || !this.sessionId
        || message.userId !== this.userId || message.sessionId !== this.sessionId
        || message.instanceId === this.instanceId) return;

    if (message.kind === 'hello') {
      // In a simultaneous start, only the older tab answers. The tie-break
      // prevents both tabs logging one another out.
      if (this.startedAt < message.startedAt
          || (this.startedAt === message.startedAt && this.instanceId < message.instanceId)) {
        this.channel?.postMessage({
          kind: 'present', userId: this.userId, sessionId: this.sessionId,
          instanceId: this.instanceId, startedAt: this.startedAt,
          targetId: message.instanceId
        } satisfies TabSessionMessage);
      }
    } else if (message.kind === 'present' && message.targetId === this.instanceId) {
      this.duplicateSessionDetected = true;
      console.warn('Editor tab inherited another active editor session; separate sign-in required');
      // 0070: "Duplicate tab" copies sessionStorage, drafts included; the copy must not keep them.
      this.drafts?.clear();
      this.clearSession();
      // A new sign-in creates a new session id inside the signed JWT. Changing
      // only the local session id would NOT be sufficient for responder locks.
      const destination = new URL('signin', document.baseURI);
      // 0083-DEF: relative to the app base, as router.url is (not /diaries-editor/...).
      destination.searchParams.set('returnUrl', appRelativeUrl(window.location.pathname, window.location.search, basePath()));
      window.location.replace(destination.toString());
    }
  }

  // ----- Observables -----

  get userId$() {
    return this.userIdSubject.asObservable();
  }

  get username$() {
    return this.usernameSubject.asObservable();
  }

  get knownAs$() {
    return this.knownAsSubject.asObservable();
  }

  get mySessionId$() {
    return this.sessionIdSubject.asObservable();
  }

  get role$() {
    return this.roleSubject.asObservable();
  }

  // ----- Synchronous getters -----

  get userId(): number | null {
    return this.userIdSubject.value;
  }

  get username(): string | null {
    return this.usernameSubject.value;
  }

  get knownAs(): string | null {
    return this.knownAsSubject.value;
  }

  get sessionId(): string | null {
    return this.sessionIdSubject.value;
  }

  get role(): string | null {
    return this.roleSubject.value;
  }

  get isAdmin(): boolean {
    return this.roleSubject.value === 'ADMIN';
  }

  /**
   * Call this after successful sign-in (or token refresh if it returns identity).
   */
  setUserInfo(userId: number, username: string, knownAs: string, sessionId: string, role?: string | null): void {

    console.log('AccessTokenService.setUserInfo', {
      userId,
      username,
      knownAs,
      hasSessionId: !!sessionId
    });

    this.userIdSubject.next(userId);
    this.usernameSubject.next(username);
    this.knownAsSubject.next(knownAs);
    this.sessionIdSubject.next(sessionId);
    this.roleSubject.next(role ?? null);
    // 0070: drafts belong to one user; another user's drafts are never shown in this tab.
    this.drafts?.retainOnly(userId);

    sessionStorage.setItem(this.userIdKey, String(userId));
    sessionStorage.setItem(this.usernameKey, username ?? "");
    sessionStorage.setItem(this.knownAsKey, knownAs ?? "");
    sessionStorage.setItem(this.sessionIdKey, sessionId ?? "");
    sessionStorage.setItem(this.roleKey, role ?? "");
    this.announceSession();
  }

  clearUserInfo(): void {
    this.userIdSubject.next(null);
    this.usernameSubject.next(null);
    this.knownAsSubject.next(null);
    this.sessionIdSubject.next(null);
    this.roleSubject.next(null);

    sessionStorage.removeItem(this.userIdKey);
    sessionStorage.removeItem(this.usernameKey);
    sessionStorage.removeItem(this.knownAsKey);
    sessionStorage.removeItem(this.sessionIdKey);
    sessionStorage.removeItem(this.roleKey);
  }

  override clearToken(): void {
    ++this.generation;
    super.clearToken();
    this.clearUserInfo();
  }
}