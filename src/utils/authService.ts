/**
 * Client-side authentication and user role service for Driftcad.
 * Structured with clean async-compatible repository boundaries so it can be
 * swapped for Firebase Auth / REST API / SQL later without rewriting UI layers.
 */

export type StudioRole =
  | 'Student'
  | 'Architect'
  | 'Urban Planner'
  | 'Interior Designer'
  | 'Instructor';

export type SystemRole = 'admin' | 'user';
export type AccountStatus = 'active' | 'suspended';

export interface User {
  id: string;
  fullName: string;
  email: string;
  studioOrUniversity: string;
  role: StudioRole;
  systemRole: SystemRole;
  status: AccountStatus;
  joinedAt: string;
  lastActiveAt: string;
  /** Stored strictly as `salt:hash` (never plaintext). */
  passwordHash: string;
  isDemo?: boolean;
}

/** Public-safe user projection with passwordHash stripped. */
export type PublicUser = Omit<User, 'passwordHash'>;

export type AuthResult<T = PublicUser> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export const USERS_STORAGE_KEY = 'draftgrid.auth.users.v1';
export const SESSION_STORAGE_KEY = 'draftgrid.auth.session.v1';
export const DEMO_ADMIN_EMAIL = 'admin@archstudio.com';

const DEMO_USERS_SEED: Array<{
  id: string;
  fullName: string;
  email: string;
  studioOrUniversity: string;
  role: StudioRole;
  systemRole: SystemRole;
  status: AccountStatus;
  daysAgoJoined: number;
  hoursAgoActive: number;
  demoPassSeed: string;
}> = [
  {
    id: 'user-admin-demo',
    fullName: 'Elena Vance',
    email: DEMO_ADMIN_EMAIL,
    studioOrUniversity: 'Driftcad Studio HQ',
    role: 'Architect',
    systemRole: 'admin',
    status: 'active',
    daysAgoJoined: 42,
    hoursAgoActive: 0.2,
    demoPassSeed: 'admin123',
  },
  {
    id: 'user-maya-lin',
    fullName: 'Maya Lin',
    email: 'maya.lin@eth-studio.edu',
    studioOrUniversity: 'ETH Zurich Architecture',
    role: 'Student',
    systemRole: 'user',
    status: 'active',
    daysAgoJoined: 19,
    hoursAgoActive: 2,
    demoPassSeed: 'student2027',
  },
  {
    id: 'user-daniel-kalu',
    fullName: 'Daniel Kalu',
    email: 'd.kalu@kaluurban.com',
    studioOrUniversity: 'Kalu Urban Collective',
    role: 'Urban Planner',
    systemRole: 'user',
    status: 'active',
    daysAgoJoined: 12,
    hoursAgoActive: 6,
    demoPassSeed: 'planner2027',
  },
  {
    id: 'user-sora-takahashi',
    fullName: 'Sora Takahashi',
    email: 'sora@atelier-north.jp',
    studioOrUniversity: 'Atelier North Architects',
    role: 'Architect',
    systemRole: 'user',
    status: 'active',
    daysAgoJoined: 8,
    hoursAgoActive: 14,
    demoPassSeed: 'atelier2027',
  },
  {
    id: 'user-liam-brooks',
    fullName: 'Liam Brooks',
    email: 'l.brooks@metrodesign.edu',
    studioOrUniversity: 'Metro School of Design',
    role: 'Student',
    systemRole: 'user',
    status: 'suspended',
    daysAgoJoined: 27,
    hoursAgoActive: 120,
    demoPassSeed: 'metro2027',
  },
];

/**
 * Pure TypeScript deterministic salted hash (FNV-1a 64-bit style mixed rounds)
 * so passwords are never stored in plaintext and hashing runs synchronously in
 * both browsers and Node.js test environments.
 */
function mixHash(input: string, seedA: number, seedB: number): string {
  let h1 = seedA >>> 0;
  let h2 = seedB >>> 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x85ebca6b) >>> 0;
    h2 = Math.imul(h2 ^ ((ch << 5) | (ch >>> 3)), 0xc2b2ae35) >>> 0;
    h1 = ((h1 << 13) | (h1 >>> 19)) >>> 0;
    h2 = ((h2 << 17) | (h2 >>> 15)) >>> 0;
  }
  h1 = (h1 ^ (h1 >>> 16)) >>> 0;
  h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function generateSalt(): string {
  if (typeof globalThis.crypto !== 'undefined' && 'getRandomValues' in globalThis.crypto) {
    const bytes = new Uint8Array(12);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return (
    Date.now().toString(16) +
    Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0')
  );
}

export function hashPassword(password: string, existingSalt?: string): string {
  const salt = existingSalt ?? generateSalt();
  let digest = `${salt}:${password}`;
  for (let round = 0; round < 64; round++) {
    digest =
      mixHash(`${round}:${digest}`, 0x811c9dc5 + round, 0x9e3779b9 ^ round) +
      mixHash(`${digest}:${salt}:${round}`, 0x27d4eb2d, 0x165667b1 + round);
  }
  return `${salt}:${digest}`;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const colonIdx = storedHash.indexOf(':');
  if (colonIdx <= 0) return false;
  const salt = storedHash.slice(0, colonIdx);
  const candidate = hashPassword(password, salt);
  return constantTimeEqual(candidate, storedHash);
}

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _ignored, ...safe } = user;
  void _ignored;
  return safe;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function readUsersRaw(): User[] {
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (u): u is User =>
        Boolean(
          u &&
            typeof u === 'object' &&
            typeof (u as User).id === 'string' &&
            typeof (u as User).email === 'string' &&
            typeof (u as User).passwordHash === 'string'
        )
    );
  } catch {
    return [];
  }
}

function writeUsersRaw(users: User[]): void {
  try {
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage quota issues in demo mode
  }
}

function ensureUsersSeeded(): User[] {
  const existing = readUsersRaw();
  if (existing.length > 0) return existing;
  const now = Date.now();
  const seeded: User[] = DEMO_USERS_SEED.map((s) => ({
    id: s.id,
    fullName: s.fullName,
    email: s.email,
    studioOrUniversity: s.studioOrUniversity,
    role: s.role,
    systemRole: s.systemRole,
    status: s.status,
    joinedAt: new Date(now - s.daysAgoJoined * 86_400_000).toISOString(),
    lastActiveAt: new Date(now - s.hoursAgoActive * 3_600_000).toISOString(),
    passwordHash: hashPassword(s.demoPassSeed),
    isDemo: true,
  }));
  writeUsersRaw(seeded);
  return seeded;
}

function writeSessionUserId(userId: string | null): void {
  try {
    if (userId) {
      localStorage.setItem(SESSION_STORAGE_KEY, userId);
    } else {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function readSessionUserId(): string | null {
  try {
    return localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Returns all registered users with password hashes stripped. */
export function listUsers(): PublicUser[] {
  return ensureUsersSeeded()
    .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))
    .map(toPublicUser);
}

/** Returns a single user by id (public projection). */
export function getUserById(id: string): PublicUser | null {
  const found = ensureUsersSeeded().find((u) => u.id === id);
  return found ? toPublicUser(found) : null;
}

/** Returns the currently signed-in active user, automatically clearing suspended/deleted sessions. */
export function getCurrentUser(): PublicUser | null {
  const sessionId = readSessionUserId();
  if (!sessionId) return null;
  const users = ensureUsersSeeded();
  const found = users.find((u) => u.id === sessionId);
  if (!found || found.status === 'suspended') {
    writeSessionUserId(null);
    return null;
  }
  return toPublicUser(found);
}

/** Returns true if the provided user currently holds admin privileges. */
export function isAdminUser(user: PublicUser | null | undefined): boolean {
  return Boolean(user && user.systemRole === 'admin' && user.status === 'active');
}

function requireAdminActor(actorId: string | null | undefined): AuthResult<User> {
  if (!actorId) return { ok: false, error: 'Administrator sign-in is required.' };
  const users = ensureUsersSeeded();
  const actor = users.find((u) => u.id === actorId);
  if (!actor || actor.status !== 'active' || actor.systemRole !== 'admin') {
    return { ok: false, error: 'Permission denied: admin access required.' };
  }
  return { ok: true, data: actor };
}

/** Register a new account. Grants admin automatically if no admin exists yet. */
export function registerUser(input: {
  fullName: string;
  email: string;
  password: string;
  studioOrUniversity?: string;
  role: StudioRole;
}): AuthResult<PublicUser> {
  const fullName = input.fullName.trim();
  const email = normalizeEmail(input.email);
  const studio = (input.studioOrUniversity ?? '').trim() || 'Independent Studio';

  if (fullName.length < 2) {
    return { ok: false, error: 'Please enter your full name.' };
  }
  if (!isValidEmail(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (input.password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const users = ensureUsersSeeded();
  if (users.some((u) => normalizeEmail(u.email) === email)) {
    return { ok: false, error: 'An account with this email already exists.' };
  }

  const hasActiveAdmin = users.some(
    (u) => u.systemRole === 'admin' && u.status === 'active'
  );
  const now = new Date().toISOString();
  const newUser: User = {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fullName,
    email,
    studioOrUniversity: studio,
    role: input.role,
    systemRole: hasActiveAdmin ? 'user' : 'admin',
    status: 'active',
    joinedAt: now,
    lastActiveAt: now,
    passwordHash: hashPassword(input.password),
  };

  writeUsersRaw([newUser, ...users]);
  writeSessionUserId(newUser.id);
  return { ok: true, data: toPublicUser(newUser) };
}

/** Authenticate an existing user by email and password. Blocks suspended accounts. */
export function loginUser(emailRaw: string, password: string): AuthResult<PublicUser> {
  const email = normalizeEmail(emailRaw);
  if (!isValidEmail(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  const users = ensureUsersSeeded();
  const found = users.find((u) => normalizeEmail(u.email) === email);
  if (!found || !verifyPassword(password, found.passwordHash)) {
    return { ok: false, error: 'Invalid email or password.' };
  }
  if (found.status === 'suspended') {
    return {
      ok: false,
      error: 'This account has been suspended by an administrator.',
    };
  }
  const now = new Date().toISOString();
  const updatedUsers = users.map((u) =>
    u.id === found.id ? { ...u, lastActiveAt: now } : u
  );
  writeUsersRaw(updatedUsers);
  writeSessionUserId(found.id);
  return { ok: true, data: toPublicUser({ ...found, lastActiveAt: now }) };
}

/** Quick one-click demo login into the seeded Administrator account. */
export function loginAsAdminDemo(): AuthResult<PublicUser> {
  const users = ensureUsersSeeded();
  let admin = users.find(
    (u) => normalizeEmail(u.email) === DEMO_ADMIN_EMAIL || u.systemRole === 'admin'
  );
  if (!admin) {
    const now = new Date().toISOString();
    admin = {
      id: 'user-admin-demo',
      fullName: 'Elena Vance',
      email: DEMO_ADMIN_EMAIL,
      studioOrUniversity: 'Driftcad Studio HQ',
      role: 'Architect',
      systemRole: 'admin',
      status: 'active',
      joinedAt: now,
      lastActiveAt: now,
      passwordHash: hashPassword('admin123'),
      isDemo: true,
    };
    writeUsersRaw([admin, ...users]);
  }
  if (admin.status === 'suspended') {
    return { ok: false, error: 'The demo administrator account is currently suspended.' };
  }
  const now = new Date().toISOString();
  const ensuredAdmin: User = { ...admin, systemRole: 'admin', lastActiveAt: now };
  writeUsersRaw(users.map((u) => (u.id === admin!.id ? ensuredAdmin : u)));
  writeSessionUserId(ensuredAdmin.id);
  return { ok: true, data: toPublicUser(ensuredAdmin) };
}

/** Clears the current signed-in session (returns to Guest view). */
export function logoutUser(): void {
  writeSessionUserId(null);
}

/** Admin action: promote or demote a user's systemRole while keeping at least one active admin. */
export function setUserSystemRole(
  actorId: string,
  targetId: string,
  nextRole: SystemRole
): AuthResult<PublicUser> {
  const auth = requireAdminActor(actorId);
  if (!auth.ok) return auth;

  const users = ensureUsersSeeded();
  const target = users.find((u) => u.id === targetId);
  if (!target) return { ok: false, error: 'User not found.' };

  if (target.systemRole === 'admin' && nextRole === 'user') {
    const activeAdmins = users.filter(
      (u) => u.systemRole === 'admin' && u.status === 'active'
    );
    if (activeAdmins.length <= 1 && activeAdmins[0]?.id === target.id) {
      return {
        ok: false,
        error: 'Cannot demote the last active administrator.',
      };
    }
  }

  const updated: User = { ...target, systemRole: nextRole };
  writeUsersRaw(users.map((u) => (u.id === targetId ? updated : u)));
  return { ok: true, data: toPublicUser(updated) };
}

/** Admin action: suspend or reactivate a user account. */
export function setUserStatus(
  actorId: string,
  targetId: string,
  nextStatus: AccountStatus
): AuthResult<PublicUser> {
  const auth = requireAdminActor(actorId);
  if (!auth.ok) return auth;

  const users = ensureUsersSeeded();
  const target = users.find((u) => u.id === targetId);
  if (!target) return { ok: false, error: 'User not found.' };

  if (nextStatus === 'suspended') {
    if (target.id === actorId) {
      return { ok: false, error: 'You cannot suspend your own account.' };
    }
    const activeAdmins = users.filter(
      (u) => u.systemRole === 'admin' && u.status === 'active'
    );
    if (
      target.systemRole === 'admin' &&
      activeAdmins.length <= 1 &&
      activeAdmins[0]?.id === target.id
    ) {
      return {
        ok: false,
        error: 'Cannot suspend the last active administrator.',
      };
    }
  }

  const updated: User = { ...target, status: nextStatus };
  writeUsersRaw(users.map((u) => (u.id === targetId ? updated : u)));
  if (nextStatus === 'suspended' && readSessionUserId() === targetId) {
    writeSessionUserId(null);
  }
  return { ok: true, data: toPublicUser(updated) };
}

/** Admin action: edit a user's profile details. */
export function updateUserDetails(
  actorId: string,
  targetId: string,
  patch: {
    fullName?: string;
    email?: string;
    studioOrUniversity?: string;
    role?: StudioRole;
  }
): AuthResult<PublicUser> {
  const auth = requireAdminActor(actorId);
  if (!auth.ok) return auth;

  const users = ensureUsersSeeded();
  const target = users.find((u) => u.id === targetId);
  if (!target) return { ok: false, error: 'User not found.' };

  const nextName = patch.fullName !== undefined ? patch.fullName.trim() : target.fullName;
  const nextEmail = patch.email !== undefined ? normalizeEmail(patch.email) : target.email;
  const nextStudio =
    patch.studioOrUniversity !== undefined
      ? patch.studioOrUniversity.trim()
      : target.studioOrUniversity;

  if (nextName.length < 2) {
    return { ok: false, error: 'Full name must be at least 2 characters.' };
  }
  if (!isValidEmail(nextEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (users.some((u) => u.id !== targetId && normalizeEmail(u.email) === nextEmail)) {
    return { ok: false, error: 'Another user already uses that email address.' };
  }

  const updated: User = {
    ...target,
    fullName: nextName,
    email: nextEmail,
    studioOrUniversity: nextStudio || 'Independent Studio',
    role: patch.role ?? target.role,
  };
  writeUsersRaw(users.map((u) => (u.id === targetId ? updated : u)));
  return { ok: true, data: toPublicUser(updated) };
}

/** Admin action: reset a user's password (stored securely as a salted hash). */
export function resetUserPassword(
  actorId: string,
  targetId: string,
  newPassword: string
): AuthResult<PublicUser> {
  const auth = requireAdminActor(actorId);
  if (!auth.ok) return auth;

  if (newPassword.length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters.' };
  }
  const users = ensureUsersSeeded();
  const target = users.find((u) => u.id === targetId);
  if (!target) return { ok: false, error: 'User not found.' };

  const updated: User = {
    ...target,
    passwordHash: hashPassword(newPassword),
  };
  writeUsersRaw(users.map((u) => (u.id === targetId ? updated : u)));
  return { ok: true, data: toPublicUser(updated) };
}

/** Admin action: delete a user account (guards self-deletion & last active admin). */
export function deleteUserAccount(
  actorId: string,
  targetId: string
): AuthResult<{ deletedId: string }> {
  const auth = requireAdminActor(actorId);
  if (!auth.ok) return auth;

  const users = ensureUsersSeeded();
  const target = users.find((u) => u.id === targetId);
  if (!target) return { ok: false, error: 'User not found.' };

  if (target.id === actorId) {
    return { ok: false, error: 'You cannot delete your own account.' };
  }
  if (target.systemRole === 'admin' && target.status === 'active') {
    const activeAdmins = users.filter(
      (u) => u.systemRole === 'admin' && u.status === 'active'
    );
    if (activeAdmins.length <= 1) {
      return { ok: false, error: 'Cannot delete the last active administrator.' };
    }
  }

  writeUsersRaw(users.filter((u) => u.id !== targetId));
  if (readSessionUserId() === targetId) {
    writeSessionUserId(null);
  }
  return { ok: true, data: { deletedId: targetId } };
}
