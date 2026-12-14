const PLACEHOLDER_USER_NAMES = new Set([
  'system',
  'system administrator',
  'admin',
  'administrator',
  'user',
  'test',
]);

/**
 * Returns the trimmed real full name of a user, or null when empty
 * or equal to a known placeholder (case-insensitive).
 */
export function getRealUserName(rawName?: string | null): string | null {
  if (!rawName) return null;
  const normalized = rawName.trim().replace(/\s+/g, ' ');
  if (!normalized) return null;
  if (PLACEHOLDER_USER_NAMES.has(normalized.toLowerCase())) return null;
  return normalized;
}

/**
 * Returns the first name for greeting lines, or null if the name is empty
 * or a placeholder (in which case the greeting should omit both comma and name).
 */
export function getGreetingFirstName(rawName?: string | null): string | null {
  const realName = getRealUserName(rawName);
  if (!realName) return null;
  const firstWord = realName.split(' ')[0];
  if (!firstWord || PLACEHOLDER_USER_NAMES.has(firstWord.toLowerCase())) return null;
  return firstWord;
}

export function getUserRoleLabel(
  role?: string | null,
  managerialAccess?: boolean
): string {
  if (role === 'admin') return 'System Administrator';
  if (role === 'manager' || managerialAccess) return 'Operations Manager';
  return 'Supervisor';
}
