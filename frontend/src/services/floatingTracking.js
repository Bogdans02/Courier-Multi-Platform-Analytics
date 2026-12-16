import { Capacitor, registerPlugin } from '@capacitor/core';
import { deleteShift } from './api/shifts.js';
import { activePlatformList } from '../utils/platformEntries.js';

const plugin = registerPlugin('FloatingTracking');
const unavailable = { available: false, active: false, hasDraft: false, orderEvents: [] };

export function sessionExpiry(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
    return Number.isFinite(payload.exp) ? payload.exp * 1000 : 0;
  } catch { return 0; }
}

export function createFloatingTracking({ platform = Capacitor, native = plugin } = {}) {
  const available = platform.isNativePlatform() && platform.getPlatform() === 'android';
  return {
    available,
    async canDrawOverlays() { return available ? native.canDrawOverlays() : { granted: false }; },
    async requestOverlayPermission() { if (available) await native.requestOverlayPermission(); },
    async startTracking(session, shiftId, activePlatforms = null) {
      if (!available) return { ...unavailable };
      // null/nieustawione = wszystkie platformy, żeby licznik zachował się jak dotąd dla niefiltrujących.
      const platforms = activePlatformList(activePlatforms).map(({ value }) => value);
      return native.startTracking({ userId: session.user.id, shiftId, expiresAt: sessionExpiry(session.token), platforms });
    },
    async stopTracking() { if (available) await native.stopTracking(); },
    // Zapis ekranu do autoodczytu zamówień — zgoda brana raz na całą zmianę, jak GPS.
    async startScreenCapture(session, shiftId) {
      if (!available) return { active: false };
      return native.startScreenCapture({ userId: session.user.id, shiftId, expiresAt: sessionExpiry(session.token) });
    },
    async stopScreenCapture() { if (available) await native.stopScreenCapture(); },
    async getTrackingState(userId, shiftId) {
      return available ? { available: true, ...await native.getTrackingState({ userId, shiftId }) } : { ...unavailable };
    },
    async clearTrackingDraft(userId, shiftId) {
      if (available) await native.clearTrackingDraft({ userId, shiftId });
    },
    // GPS kilometrażu zmiany — osobne od licznika zamówień, startuje razem ze zmianą.
    async canUseLocation() { return available ? native.canUseLocation() : { granted: false }; },
    async startGps(session, shiftId) {
      if (!available) return { active: false };
      return native.startGps({ userId: session.user.id, shiftId, expiresAt: sessionExpiry(session.token) });
    },
    async stopGps() { if (available) await native.stopGps(); },
    async getGpsDistance(userId, shiftId) {
      if (!available) return { available: false, km: null, hadFix: false, active: false };
      const { meters, hadFix, active } = await native.getDistance({ userId, shiftId });
      // Metry z Haversine → kilometry z dwoma miejscami, dokładnie jak przyjmuje pole dystansu.
      return { available: true, km: hadFix ? (meters / 1000).toFixed(2) : null, hadFix, active };
    },
    async clearGpsDistance(userId, shiftId) {
      if (available) await native.clearDistance({ userId, shiftId });
    },
  };
}

export const floatingTracking = createFloatingTracking();

export async function deleteShiftWithDraft(session, shiftId) {
  await deleteShift(session.token, shiftId);
  await floatingTracking.clearTrackingDraft(session.user.id, shiftId);
}
