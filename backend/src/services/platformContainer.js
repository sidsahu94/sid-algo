/**
 * Shared Platform Service Container
 * Ensures API routes, WebSocket ingestion pipeline, and background schedulers share identical live instances.
 */

import { db } from '../database/db.js';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { JournalService } from './JournalService.js';
import { MacroService } from './MacroService.js';
import { CalendarService } from './CalendarService.js';
import { AlertService } from './AlertService.js';
import { AiService } from './AiService.js';
import { LiveAnalystService } from './LiveAnalystService.js';
import { ScannerService } from './ScannerService.js';
import { RiskFirewallService } from './RiskFirewallService.js';
import { PaperBrokerService } from './PaperBrokerService.js';
import { NewsIntelService } from './NewsIntelService.js';

let broadcastFn = () => {};

export function setBroadcastHandler(fn) {
  broadcastFn = fn || (() => {});
}

export const journalService = new JournalService(db);
export const macroService = new MacroService();
export const calendarService = new CalendarService();
export const alertService = new AlertService(calendarService);

alertService.createRule({
  id: 'rule-default-confluence',
  name: 'High Confluence Setup',
  symbol: 'ANY',
  channels: ['IN_APP', 'WEBHOOK'],
  urgency: 'HIGH',
  conditions: [{ field: 'confluenceScore', operator: '>=', value: 75 }],
  template: 'High confluence setup detected on {{symbol}} with score {{confluenceScore}}'
});

export const aiService = new AiService({ db, macroService, calendarService, alertService });

export const liveAnalyst = new LiveAnalystService({
  db,
  calendarService,
  alertService,
  broadcast: (evt) => broadcastFn(evt)
});

export const scannerService = new ScannerService({
  db,
  liveAnalyst
});

export const riskFirewall = new RiskFirewallService({
  db,
  calendarService
});

export const paperBroker = new PaperBrokerService({
  db,
  riskFirewall,
  journalService,
  broadcast: (evt) => broadcastFn(evt)
});

export const newsIntel = new NewsIntelService({
  yahooProvider: providerRegistry.yahoo
});
