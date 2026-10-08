-- Default Seed Data for Trading Platform

INSERT INTO feeds (id, name, provider_type, is_active, volume_type)
VALUES
    ('binance-spot', 'Binance Spot Live', 'BINANCE', TRUE, 'REAL'),
    ('synthetic-demo', 'Deterministic Synthetic Feed', 'SYNTHETIC', TRUE, 'TICK'),
    ('oanda-practice', 'OANDA Practice FX & Metals', 'OANDA', FALSE, 'TICK')
ON CONFLICT (id) DO NOTHING;

INSERT INTO symbol_specs (symbol, name, asset_class, contract_size, tick_size, tick_value_per_lot, min_lot, lot_step, max_lot, price_precision, default_leverage, margin_rate, volume_type)
VALUES
    ('BTCUSDT', 'Bitcoin / Tether USD', 'CRYPTO', 1.0, 0.1, 0.1, 0.001, 0.001, 100.0, 2, 5, 0.2, 'REAL'),
    ('ETHUSDT', 'Ethereum / Tether USD', 'CRYPTO', 1.0, 0.01, 0.01, 0.01, 0.01, 1000.0, 2, 5, 0.2, 'REAL'),
    ('XAUUSD', 'Spot Gold / US Dollar', 'COMMODITY_METALS', 100, 0.01, 1.0, 0.01, 0.01, 50.0, 2, 20, 0.05, 'TICK'),
    ('EURUSD', 'Euro / US Dollar', 'FOREX', 100000, 0.00001, 1.0, 0.01, 0.01, 100.0, 5, 30, 0.0333, 'TICK'),
    ('GBPUSD', 'British Pound / US Dollar', 'FOREX', 100000, 0.00001, 1.0, 0.01, 0.01, 100.0, 5, 30, 0.0333, 'TICK'),
    ('USDJPY', 'US Dollar / Japanese Yen', 'FOREX', 100000, 0.001, 0.67, 0.01, 0.01, 100.0, 3, 30, 0.0333, 'TICK'),
    ('AUDUSD', 'Australian Dollar / US Dollar', 'FOREX', 100000, 0.00001, 1.0, 0.01, 0.01, 100.0, 5, 30, 0.0333, 'TICK')
ON CONFLICT (symbol) DO NOTHING;

INSERT INTO users (id, username, email, password_hash)
VALUES
    (1, 'trader', 'trader@antigravity.market', '$2b$10$wT0lQn87mO.QfHSm0f3PVuK5nJ9tWvC1uJ1nN9q9z5e2x0y7g9w8a')
ON CONFLICT (id) DO NOTHING;

INSERT INTO settings (user_id, trading_style, default_risk_pct, max_daily_loss_r, theme, ai_enabled)
VALUES
    (1, 'INTRADAY', 1.00, 3.00, 'dark', FALSE)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO watchlists (user_id, symbol, display_order)
VALUES
    (1, 'BTCUSDT', 1),
    (1, 'ETHUSDT', 2),
    (1, 'XAUUSD', 3),
    (1, 'EURUSD', 4),
    (1, 'GBPUSD', 5),
    (1, 'USDJPY', 6),
    (1, 'AUDUSD', 7)
ON CONFLICT DO NOTHING;
