/**
 * Killzones Engine (DST-aware & non-overlapping priority)
 * Checks high-priority open windows (London Open, NY AM, NY PM) before broad Asia range.
 */

export const KILLZONES = {
  LONDON_OPEN: { name: 'London Open Killzone', startHourUTC: 7, endHourUTC: 10 },
  NY_AM: { name: 'New York AM Killzone', startHourNY: 7, endHourNY: 10 },
  NY_PM: { name: 'New York PM Killzone', startHourNY: 13, endHourNY: 16 },
  ASIA: { name: 'Asia Session', startHourUTC: 0, endHourUTC: 7 }
};

function getNewYorkHour(timestamp) {
  try {
    const str = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: 'numeric',
      hour12: false
    }).format(new Date(timestamp));
    return Number(str) % 24;
  } catch {
    return (new Date(timestamp).getUTCHours() + 19) % 24;
  }
}

export function getActiveKillzone(timestamp) {
  const date = new Date(timestamp);
  const utcHour = date.getUTCHours();
  const nyHour = getNewYorkHour(timestamp);

  if (utcHour >= KILLZONES.LONDON_OPEN.startHourUTC && utcHour < KILLZONES.LONDON_OPEN.endHourUTC) {
    return { id: 'LONDON_OPEN', ...KILLZONES.LONDON_OPEN };
  }
  if (nyHour >= KILLZONES.NY_AM.startHourNY && nyHour < KILLZONES.NY_AM.endHourNY) {
    return { id: 'NY_AM', ...KILLZONES.NY_AM };
  }
  if (nyHour >= KILLZONES.NY_PM.startHourNY && nyHour < KILLZONES.NY_PM.endHourNY) {
    return { id: 'NY_PM', ...KILLZONES.NY_PM };
  }
  if (utcHour >= KILLZONES.ASIA.startHourUTC && utcHour < KILLZONES.ASIA.endHourUTC) {
    return { id: 'ASIA', ...KILLZONES.ASIA };
  }
  return null;
}
