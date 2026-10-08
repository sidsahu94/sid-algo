/**
 * Killzones Engine
 * Identifies institutional trading windows (Asia, London Open, NY AM, NY PM).
 * Section 6.4 Specification
 */

export const KILLZONES = {
  ASIA: { name: 'Asia Session', startHourUTC: 0, endHourUTC: 8 },
  LONDON_OPEN: { name: 'London Open Killzone', startHourUTC: 7, endHourUTC: 10 },
  NY_AM: { name: 'New York AM Killzone', startHourUTC: 12, endHourUTC: 15 },
  NY_PM: { name: 'New York PM Killzone', startHourUTC: 18, endHourUTC: 20 }
};

/**
 * Returns active killzone for a given UTC timestamp.
 * @param {number} timestamp - Epoch ms
 * @returns {object|null}
 */
export function getActiveKillzone(timestamp) {
  const date = new Date(timestamp);
  const hour = date.getUTCHours();

  for (const [key, kz] of Object.entries(KILLZONES)) {
    if (hour >= kz.startHourUTC && hour < kz.endHourUTC) {
      return { id: key, ...kz };
    }
  }

  return null;
}
