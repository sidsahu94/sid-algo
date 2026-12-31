/**
 * Shared Platform Service Container
 * Wires singletons across API routes, Ingestion Pipeline, Live Analyst, AutoTrader, Risk Firewall, Paper Broker, Macro & Calendar.
 */

import { db } from '../database/db.js';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { dataHealthTracker } from '../ingest/DataHealthTracker.js';
import { EmaMarketObserverService } from './emaObserver/EmaMarketObserverService.js';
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
import { AutoTraderService } from './AutoTraderService.js';
import { StrategyService } from './StrategyService.js';
import { ExecutionController } from './ExecutionController.js';
import { VaultService } from './VaultService.js';
import { AuthService } from './AuthService.js';
import { HelpService } from './HelpService.js';
import { KronosService } from './KronosService.js';
import { FootprintService } from './FootprintService.js';
import { CongressTrackerService } from './CongressTrackerService.js';

let broadcastFn = () => {};

export function setBroadcastHandler(fn) {
  broadcastFn = fn || (() => {});
}

export const runtimeState = {
  isReady: false,
  startedAt: Date.now(),
  lastPrefillAt: null,
  lastMacroSyncAt: null,
  lastCalendarSyncAt: null,
  prefillError: null
};

export const journalService = new JournalService(db);
export const macroService = new MacroService();
export const calendarService = new CalendarService();
export const alertService = new AlertService(calendarService, db);
export const strategyService = new StrategyService(db);
export const authService = new AuthService(db);
export const helpService = new HelpService();

if (!alertService.getRule('rule-default-confluence')) {
  alertService.createRule({
    id: 'rule-default-confluence',
    name: 'High Confluence Setup',
    symbol: 'ANY',
    timeframe: null,
    channels: ['IN_APP'],
    urgency: 'HIGH',
    cooldownMinutes: 10,
    conditions: [{ field: 'confluenceScore', operator: '>=', value: 70 }],
    template: 'High confluence setup on {{symbol}} ({{timeframe}}): score {{confluenceScore}}/100 at {{price}}'
  });
}

export const newsIntel = new NewsIntelService({
  yahooProvider: providerRegistry.yahoo
});

export const aiService = new AiService({
  db,
  macroService,
  calendarService,
  alertService,
  newsIntel
});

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

export const executionController = new ExecutionController({
  db,
  providerRegistry,
  broadcast: (evt) => broadcastFn(evt)
});

export const vaultService = new VaultService({ db });

export const paperBroker = new PaperBrokerService({
  db,
  riskFirewall,
  journalService,
  executionController,
  broadcast: (evt) => broadcastFn(evt)
});

export const autoTrader = new AutoTraderService({
  db,
  riskFirewall,
  paperBroker,
  executionController,
  strategyService,
  broadcast: (evt) => broadcastFn(evt)
});

liveAnalyst.setClosedAnalysisHook((analysis) => autoTrader.onClosedAnalysis(analysis));

export const emaObserver = new EmaMarketObserverService({
  db,
  providerRegistry,
  dataHealthTracker,
  broadcast: (evt) => broadcastFn(evt)
});
strategyService.setEmaObserver(emaObserver);

export const kronosService = new KronosService({
  db,
  dataHealthTracker
});

export const footprintService = new FootprintService();
export const congressTracker = new CongressTrackerService();
