import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADMIN_CUSTOM_TEMPLATES_KEY,
  ADMIN_EVENTS_KEY,
  ADMIN_SETTINGS_KEY,
  deleteCustomStarterTemplate,
  formatSiteArea,
  getPlatformSettings,
  listActivityEvents,
  listCustomStarterTemplates,
  moveTemplateConfig,
  promoteProjectToTemplate,
  recordActivityEvent,
  toggleTemplateConfig,
  updatePlatformSettings,
} from './adminService';
import {
  DEMO_ADMIN_EMAIL,
  USERS_STORAGE_KEY,
  deleteUserAccount,
  getCurrentUser,
  hashPassword,
  isAdminUser,
  listUsers,
  loginAsAdminDemo,
  loginUser,
  logoutUser,
  registerUser,
  resetUserPassword,
  setUserStatus,
  setUserSystemRole,
  updateUserDetails,
  verifyPassword,
} from './authService';
import { serializeProjectFile } from './projectStorage';
import {
  applyUserDeletionToProjects,
  listRecentProjects,
  saveRecentProject,
  seedDemoProjectsIfMissing,
} from './recentProjects';
import { INITIAL_LAYERS, INITIAL_LEVELS, INITIAL_STRUCTURAL_GRID } from '../data/seedProject';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return store;
}

function makeSampleSnapshot(title = 'Test Courtyard House') {
  return serializeProjectFile({
    projectTitle: title,
    pixelsPerMeter: 20,
    levels: INITIAL_LEVELS,
    activeLevelId: INITIAL_LEVELS[0].id,
    structuralGrid: INITIAL_STRUCTURAL_GRID,
    layers: INITIAL_LAYERS,
    baseMap: null,
    entities: [
      {
        id: 'site-1',
        type: 'zone',
        layerId: 'site-analysis',
        levelId: 'level-0',
        label: 'Site Plot',
        locked: false,
        isSiteBoundary: true,
        points: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 15 },
          { x: 0, y: 15 },
        ],
        style: {
          fill: 'rgba(219, 234, 254, 0.35)',
          stroke: '#0f172a',
          strokeWidth: 2,
          opacity: 1,
        },
        metrics: {
          areaSqM: 300,
          lengthM: 20,
          widthM: 15,
          heightM: 0,
        },
      },
    ],
  });
}

test('authService hashes passwords with salt and never persists plaintext', () => {
  installMemoryLocalStorage();
  const h1 = hashPassword('studioPass99');
  const h2 = hashPassword('studioPass99');
  assert.notEqual(h1, h2, 'each hash should use a unique random salt');
  assert.ok(!h1.includes('studioPass99'));
  assert.equal(verifyPassword('studioPass99', h1), true);
  assert.equal(verifyPassword('wrongPass', h1), false);

  const users = listUsers();
  const admin = users.find((u) => u.email === DEMO_ADMIN_EMAIL);
  assert.ok(admin, 'default admin account should be seeded');
  assert.equal(admin.systemRole, 'admin');
  assert.equal('passwordHash' in admin, false, 'PublicUser must strip passwordHash');

  const raw = localStorage.getItem(USERS_STORAGE_KEY) ?? '';
  assert.ok(!raw.includes('admin123'), 'raw storage must never contain plaintext demo password');
});

test('authService login, logout, suspended rejection, and admin demo switch', () => {
  installMemoryLocalStorage();

  const demoLogin = loginAsAdminDemo();
  assert.equal(demoLogin.ok, true);
  assert.equal(isAdminUser(getCurrentUser()), true);
  logoutUser();
  assert.equal(getCurrentUser(), null);

  const badLogin = loginUser(DEMO_ADMIN_EMAIL, 'incorrect');
  assert.equal(badLogin.ok, false);

  const goodLogin = loginUser(DEMO_ADMIN_EMAIL, 'admin123');
  assert.equal(goodLogin.ok, true);

  // Seeded suspended account cannot log in
  const suspended = loginUser('l.brooks@metrodesign.edu', 'metro2027');
  assert.equal(suspended.ok, false);
  if (!suspended.ok) {
    assert.match(suspended.error, /suspended/i);
  }
});

test('authService enforces role guards and prevents deleting/demoting last active admin', () => {
  installMemoryLocalStorage();
  const admin = loginAsAdminDemo();
  assert.equal(admin.ok, true);
  if (!admin.ok) return;

  const reg = registerUser({
    fullName: 'Noah Alvarez',
    email: 'noah@studio.test',
    password: 'password123',
    studioOrUniversity: 'Studio Test',
    role: 'Architect',
  });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  assert.equal(reg.data.systemRole, 'user');

  // Non-admin actor cannot execute admin mutations
  assert.equal(setUserSystemRole(reg.data.id, reg.data.id, 'admin').ok, false);
  assert.equal(setUserStatus(reg.data.id, admin.data.id, 'suspended').ok, false);
  assert.equal(deleteUserAccount(reg.data.id, admin.data.id).ok, false);

  // Last active admin cannot be demoted, suspended, or deleted
  assert.equal(setUserSystemRole(admin.data.id, admin.data.id, 'user').ok, false);
  assert.equal(setUserStatus(admin.data.id, admin.data.id, 'suspended').ok, false);
  assert.equal(deleteUserAccount(admin.data.id, admin.data.id).ok, false);

  // Admin can promote, edit, reset password, suspend, and delete another user
  const promoted = setUserSystemRole(admin.data.id, reg.data.id, 'admin');
  assert.equal(promoted.ok, true);
  assert.equal(promoted.ok && promoted.data.systemRole, 'admin');

  const edited = updateUserDetails(admin.data.id, reg.data.id, {
    fullName: 'Noah R. Alvarez',
    role: 'Urban Planner',
  });
  assert.equal(edited.ok, true);
  assert.equal(edited.ok && edited.data.role, 'Urban Planner');

  const reset = resetUserPassword(admin.data.id, reg.data.id, 'newStrongPass1');
  assert.equal(reset.ok, true);
  assert.equal(loginUser('noah@studio.test', 'password123').ok, false);
  assert.equal(loginUser('noah@studio.test', 'newStrongPass1').ok, true);

  // Suspending the active session clears current user
  const susp = setUserStatus(admin.data.id, reg.data.id, 'suspended');
  assert.equal(susp.ok, true);
  assert.equal(getCurrentUser(), null);

  const del = deleteUserAccount(admin.data.id, reg.data.id);
  assert.equal(del.ok, true);
});

test('adminService manages events, settings clamping, template promotion, ordering, and units', () => {
  installMemoryLocalStorage();

  recordActivityEvent({
    type: 'export',
    actorName: 'Maya Lin',
    exportFormat: 'PDF',
    summary: 'Exported presentation booklet',
  });
  const events = listActivityEvents();
  assert.ok(events.length >= 1);
  assert.equal(events[0].exportFormat, 'PDF');
  assert.ok(localStorage.getItem(ADMIN_EVENTS_KEY));

  const updated = updatePlatformSettings({
    announcementEnabled: true,
    announcementText: 'x'.repeat(300),
    allowGuestMode: false,
    defaultUnitSystem: 'imperial',
    maxUploadSizeMb: 500,
  });
  assert.equal(updated.maxUploadSizeMb, 100);
  assert.equal(updated.announcementText.length, 220);
  assert.equal(updated.allowGuestMode, false);
  assert.equal(updated.defaultUnitSystem, 'imperial');
  assert.ok(localStorage.getItem(ADMIN_SETTINGS_KEY));

  assert.equal(formatSiteArea(100, 'metric'), '100 m²');
  assert.match(formatSiteArea(100, 'imperial'), /ft²/);

  const promoted = promoteProjectToTemplate({
    sourceProjectId: 'proj-1',
    title: 'Featured Civic Plaza',
    ownerName: 'Maya Lin',
    promotedBy: 'Elena Vance',
    snapshot: makeSampleSnapshot('Civic Plaza'),
  });
  assert.equal(listCustomStarterTemplates().length, 1);
  assert.equal(promoted.settings.templateConfigs[0].id, promoted.template.id);
  assert.ok(localStorage.getItem(ADMIN_CUSTOM_TEMPLATES_KEY));

  const movedDown = moveTemplateConfig(promoted.template.id, 'down');
  assert.equal(movedDown.templateConfigs[1].id, promoted.template.id);

  const toggled = toggleTemplateConfig(promoted.template.id, false);
  assert.equal(
    toggled.templateConfigs.find((c) => c.id === promoted.template.id)?.enabled,
    false
  );

  deleteCustomStarterTemplate(promoted.template.id);
  assert.equal(listCustomStarterTemplates().length, 0);
  assert.equal(
    getPlatformSettings().templateConfigs.some((c) => c.id === promoted.template.id),
    false
  );
});

test('recentProjects seeds demo projects once and handles user deletion policies', () => {
  installMemoryLocalStorage();
  const snap = makeSampleSnapshot('Seeded Parcel');
  const seedList = seedDemoProjectsIfMissing([
    {
      id: 'seed-1',
      owner: { id: 'u1', fullName: 'Alice', email: 'alice@test.edu' },
      savedAt: '2027-01-01T00:00:00.000Z',
      snapshot: snap,
    },
  ]);
  assert.equal(seedList.length, 1);
  // Idempotent on second call
  const second = seedDemoProjectsIfMissing([
    {
      id: 'seed-1',
      owner: { id: 'u1', fullName: 'Alice', email: 'alice@test.edu' },
      savedAt: '2027-01-01T00:00:00.000Z',
      snapshot: snap,
    },
  ]);
  assert.equal(second.length, 1);

  saveRecentProject('u2-proj', makeSampleSnapshot('Bob Villa'), {
    id: 'u2',
    fullName: 'Bob',
    email: 'bob@test.edu',
  });
  assert.equal(listRecentProjects().length, 2);

  // Retain projects as unassigned
  const retained = applyUserDeletionToProjects('u1', false);
  const s1 = retained.find((p) => p.id === 'seed-1');
  assert.ok(s1);
  assert.equal(s1.ownerId, undefined);
  assert.equal(s1.ownerName, 'Former User');

  // Delete projects owned by u2
  const deleted = applyUserDeletionToProjects('u2', true);
  assert.equal(deleted.some((p) => p.id === 'u2-proj'), false);
  assert.equal(deleted.some((p) => p.id === 'seed-1'), true);
});
