-- ====================================================================
-- TRADING PLATFORM RELATIONAL DATABASE SCHEMA (PostgreSQL / Timescale)
-- ====================================================================

-- 1. USERS & CONFIGURATION
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(100) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
    user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    trading_style VARCHAR(50) DEFAULT 'INTRADAY',
    default_risk_pct NUMERIC(5, 2) DEFAULT 1.00,
    max_daily_loss_r NUMERIC(5, 2) DEFAULT 3.00,
    theme VARCHAR(20) DEFAULT 'dark',
    ai_enabled BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. FEEDS & SYMBOL SPECS
CREATE TABLE IF NOT EXISTS feeds (
    id VARCHAR(50) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    provider_type VARCHAR(50) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    volume_type VARCHAR(20) DEFAULT 'TICK',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS symbol_specs (
    symbol VARCHAR(30) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    asset_class VARCHAR(50) NOT NULL,
    contract_size NUMERIC(18, 6) NOT NULL,
    tick_size NUMERIC(18, 6) NOT NULL,
    tick_value_per_lot NUMERIC(18, 6) NOT NULL,
    min_lot NUMERIC(10, 4) NOT NULL,
    lot_step NUMERIC(10, 4) NOT NULL,
    max_lot NUMERIC(10, 4) NOT NULL,
    price_precision INT NOT NULL,
    default_leverage INT NOT NULL,
    margin_rate NUMERIC(6, 4) NOT NULL,
    volume_type VARCHAR(20) NOT NULL
);

-- 3. WATCHLISTS
CREATE TABLE IF NOT EXISTS watchlists (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    symbol VARCHAR(30) NOT NULL,
    display_order INT DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, symbol)
);

-- 4. MARKET DATA (TICKS & CANDLES)
CREATE TABLE IF NOT EXISTS ticks (
    id BIGSERIAL PRIMARY KEY,
    feed_id VARCHAR(50) REFERENCES feeds(id),
    symbol VARCHAR(30) NOT NULL,
    price NUMERIC(18, 6) NOT NULL,
    bid NUMERIC(18, 6),
    ask NUMERIC(18, 6),
    size NUMERIC(18, 6) DEFAULT 0,
    timestamp BIGINT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ticks_symbol_ts ON ticks(symbol, timestamp DESC);

CREATE TABLE IF NOT EXISTS candles (
    id BIGSERIAL PRIMARY KEY,
    feed_id VARCHAR(50) REFERENCES feeds(id),
    symbol VARCHAR(30) NOT NULL,
    timeframe VARCHAR(10) NOT NULL,
    timestamp BIGINT NOT NULL,
    open NUMERIC(18, 6) NOT NULL,
    high NUMERIC(18, 6) NOT NULL,
    low NUMERIC(18, 6) NOT NULL,
    close NUMERIC(18, 6) NOT NULL,
    volume NUMERIC(24, 6) NOT NULL,
    tick_count INT DEFAULT 0,
    state VARCHAR(20) DEFAULT 'CLOSED', -- FORMING, CLOSED, REVISED
    revision INT DEFAULT 0,
    close_time BIGINT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(feed_id, symbol, timeframe, timestamp)
);
CREATE INDEX IF NOT EXISTS idx_candles_lookup ON candles(symbol, timeframe, timestamp DESC);

CREATE TABLE IF NOT EXISTS candle_revisions (
    id BIGSERIAL PRIMARY KEY,
    candle_id BIGINT REFERENCES candles(id) ON DELETE CASCADE,
    revision INT NOT NULL,
    previous_close NUMERIC(18, 6),
    new_close NUMERIC(18, 6),
    reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS quarantine (
    id BIGSERIAL PRIMARY KEY,
    feed_id VARCHAR(50),
    symbol VARCHAR(30),
    payload JSONB NOT NULL,
    reason_code VARCHAR(100) NOT NULL,
    rejected_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. FEATURES, SIGNALS & IMMUTABLE LEDGER
CREATE TABLE IF NOT EXISTS features (
    id VARCHAR(100) PRIMARY KEY,
    symbol VARCHAR(30) NOT NULL,
    timeframe VARCHAR(10) NOT NULL,
    kind VARCHAR(50) NOT NULL,
    direction VARCHAR(20) NOT NULL,
    event_time BIGINT NOT NULL,
    known_at BIGINT NOT NULL,
    confirmed_later BOOLEAN DEFAULT FALSE,
    price NUMERIC(18, 6),
    zone_high NUMERIC(18, 6),
    zone_low NUMERIC(18, 6),
    strength NUMERIC(5, 4) DEFAULT 1.0,
    state VARCHAR(30) DEFAULT 'ACTIVE',
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_features_time ON features(symbol, timeframe, known_at DESC);

CREATE TABLE IF NOT EXISTS signals (
    id VARCHAR(100) PRIMARY KEY,
    symbol VARCHAR(30) NOT NULL,
    timeframe VARCHAR(10) NOT NULL,
    direction VARCHAR(20) NOT NULL,
    state VARCHAR(30) NOT NULL, -- NO_TRADE, WATCH, POTENTIAL, CONFIRMED, INVALIDATED, EXPIRED
    score NUMERIC(5, 2) NOT NULL,
    confidence NUMERIC(5, 2) NOT NULL,
    data_mode VARCHAR(20) NOT NULL,
    data_health INT NOT NULL,
    explanation JSONB NOT NULL,
    config_hash VARCHAR(64) NOT NULL,
    timestamp BIGINT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Immutable Append-Only Signal Ledger
CREATE TABLE IF NOT EXISTS signal_events (
    seq BIGSERIAL PRIMARY KEY,
    signal_id VARCHAR(100) REFERENCES signals(id),
    symbol VARCHAR(30) NOT NULL,
    timeframe VARCHAR(10) NOT NULL,
    transition VARCHAR(50) NOT NULL,
    bar_close_time BIGINT NOT NULL,
    config_hash VARCHAR(64) NOT NULL,
    data_window_hash VARCHAR(64) NOT NULL,
    previous_hash VARCHAR(64) NOT NULL,
    event_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_signal_events_seq ON signal_events(seq);

-- 6. TRADES & JOURNAL
CREATE TABLE IF NOT EXISTS trades (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id),
    symbol VARCHAR(30) NOT NULL,
    timeframe VARCHAR(10) NOT NULL,
    direction VARCHAR(10) NOT NULL,
    entry NUMERIC(18, 6) NOT NULL,
    stop_loss NUMERIC(18, 6) NOT NULL,
    take_profit NUMERIC(18, 6) NOT NULL,
    position_size NUMERIC(18, 6) NOT NULL,
    lots NUMERIC(10, 4) NOT NULL,
    risk_amount NUMERIC(18, 2) NOT NULL,
    reward_amount NUMERIC(18, 2) NOT NULL,
    rrr NUMERIC(6, 2) NOT NULL,
    result VARCHAR(20) DEFAULT 'OPEN', -- WIN, LOSS, BREAKEVEN, OPEN
    exit_price NUMERIC(18, 6),
    pnl NUMERIC(18, 2),
    r_multiple NUMERIC(6, 2),
    mae NUMERIC(18, 6),
    mfe NUMERIC(18, 6),
    setup_type VARCHAR(100),
    source VARCHAR(20) DEFAULT 'MANUAL', -- MANUAL, REPLAY, BACKTEST, PAPER
    decision_snapshot JSONB,
    data_mode VARCHAR(20) DEFAULT 'LIVE',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP WITH TIME ZONE,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS trade_screenshots (
    id SERIAL PRIMARY KEY,
    trade_id INT REFERENCES trades(id) ON DELETE CASCADE,
    file_path VARCHAR(500) NOT NULL,
    caption VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS trade_notes (
    id SERIAL PRIMARY KEY,
    trade_id INT REFERENCES trades(id) ON DELETE CASCADE,
    what_i_saw TEXT,
    why_i_entered TEXT,
    what_happened TEXT,
    what_i_did_wrong TEXT,
    what_i_learned TEXT,
    what_i_will_do_next TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mistakes (
    id SERIAL PRIMARY KEY,
    trade_id INT REFERENCES trades(id) ON DELETE CASCADE,
    category VARCHAR(100) NOT NULL,
    estimated_r_impact NUMERIC(6, 2) DEFAULT 0.00,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 7. BACKTESTS & RESEARCH EXPERIMENTS
CREATE TABLE IF NOT EXISTS backtests (
    id VARCHAR(100) PRIMARY KEY,
    user_id INT REFERENCES users(id),
    symbol VARCHAR(30) NOT NULL,
    timeframe VARCHAR(10) NOT NULL,
    strategy VARCHAR(100) NOT NULL,
    params JSONB NOT NULL,
    metrics JSONB NOT NULL,
    config_hash VARCHAR(64) NOT NULL,
    data_window_hash VARCHAR(64) NOT NULL,
    seed INT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS backtest_trades (
    id BIGSERIAL PRIMARY KEY,
    backtest_id VARCHAR(100) REFERENCES backtests(id) ON DELETE CASCADE,
    entry_time BIGINT NOT NULL,
    exit_time BIGINT NOT NULL,
    direction VARCHAR(10) NOT NULL,
    entry_price NUMERIC(18, 6) NOT NULL,
    exit_price NUMERIC(18, 6) NOT NULL,
    pnl NUMERIC(18, 2) NOT NULL,
    r_multiple NUMERIC(6, 2) NOT NULL
);

-- 8. ECONOMIC CALENDAR & MACRO
CREATE TABLE IF NOT EXISTS economic_events (
    id VARCHAR(100) PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    country VARCHAR(10) NOT NULL,
    currency VARCHAR(10) NOT NULL,
    scheduled_at BIGINT NOT NULL,
    impact VARCHAR(20) NOT NULL, -- Low, Medium, High
    previous VARCHAR(50),
    forecast VARCHAR(50),
    actual VARCHAR(50),
    unit VARCHAR(20),
    fetched_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS macro_observations (
    id BIGSERIAL PRIMARY KEY,
    series_id VARCHAR(50) NOT NULL,
    observation_date DATE NOT NULL,
    value NUMERIC(18, 6) NOT NULL,
    known_at BIGINT NOT NULL,
    vintage VARCHAR(50) DEFAULT 'FIRST_REPORTED',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 9. AUDIT LOG
CREATE TABLE IF NOT EXISTS audit_log (
    id BIGSERIAL PRIMARY KEY,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(100),
    payload JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
