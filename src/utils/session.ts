const TAB_SESSION_KEY = 'emerald_trick_tab_session_id';
const TAB_ROOM_KEY = 'emerald_trick_tab_room_code';
const PLAYER_NAME_KEY = 'emerald_trick_player_name';
const SOUND_MUTED_KEY = 'emerald_trick_sound_muted';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Stored in sessionStorage so each browser tab on a single PC gets an
 * independent player seat (allowing easy multi-tab testing) while still
 * surviving page reloads in that tab.
 */
export function getTabSessionId(): string {
  try {
    let existing = window.sessionStorage.getItem(TAB_SESSION_KEY);
    if (!existing) {
      existing = generateId();
      window.sessionStorage.setItem(TAB_SESSION_KEY, existing);
    }
    return existing;
  } catch {
    return generateId();
  }
}

export function getSavedRoomCode(): string | null {
  try {
    return window.sessionStorage.getItem(TAB_ROOM_KEY);
  } catch {
    return null;
  }
}

export function saveRoomCode(code: string | null): void {
  try {
    if (code) {
      window.sessionStorage.setItem(TAB_ROOM_KEY, code.toUpperCase());
    } else {
      window.sessionStorage.removeItem(TAB_ROOM_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
}

export function getSavedPlayerName(): string {
  try {
    return window.localStorage.getItem(PLAYER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function savePlayerName(name: string): void {
  try {
    window.localStorage.setItem(PLAYER_NAME_KEY, name.trim().slice(0, 18));
  } catch {
    // Ignore storage restriction
  }
}

export function getSoundMuted(): boolean {
  try {
    return window.localStorage.getItem(SOUND_MUTED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveSoundMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(SOUND_MUTED_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage restriction
  }
}
