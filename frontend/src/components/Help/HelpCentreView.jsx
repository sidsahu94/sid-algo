import React, { useState, useEffect } from 'react';

const JOURNEY_STEPS = [
  '1. Select Market',
  '2. Select Instrument',
  '3. Select Timeframe',
  '4. View Live Chart',
  '5. Run Analysis',
  '6. Review AI Findings',
  '7. Check Technicals',
  '8. Inspect Structure',
  '9. Evaluate Setup',
  '10. Calculate Size',
  '11. Check Risk/Reward',
  '12. Backtest / Replay',
  '13. Execution Settings',
  '14. Confirm Action',
  '15. Monitor Trades',
  '16. Journal Results'
];

export function HelpCentreView({ onNavigate, initialTopicId = null, onReplayOnboarding }) {
  const [topics, setTopics] = useState([]);
  const [glossary, setGlossary] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTopicId, setActiveTopicId] = useState(initialTopicId || 'navigation-command');
  const [question, setQuestion] = useState('');
  const [qaResult, setQaResult] = useState(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    fetch('/api/help/overview')
      .then((r) => r.json())
      .then((j) => {
        if (j.data?.topics) setTopics(j.data.topics);
        if (j.data?.glossary) setGlossary(j.data.glossary);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialTopicId) setActiveTopicId(initialTopicId);
  }, [initialTopicId]);

  const submitQuestion = async (qText) => {
    const clean = String(qText ?? question).trim();
    if (!clean) return;
    setQuestion(clean);
    setAsking(true);
    try {
      const res = await fetch('/api/help/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: clean })
      });
      const json = await res.json();
      if (json.data) {
        setQaResult(json.data);
        if (json.data.topicId && topics.some((t) => t.id === json.data.topicId)) {
          setActiveTopicId(json.data.topicId);
        }
      }
    } catch {
      setQaResult({
        found: false,
        answer: 'Unable to reach Help service right now. Browse the visual guides below.'
      });
    } finally {
      setAsking(false);
    }
  };

  const filteredTopics = topics.filter((t) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      t.title.toLowerCase().includes(q) ||
      t.summary.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      (t.keywords || []).some((k) => k.includes(q))
    );
  });

  const activeTopic = topics.find((t) => t.id === activeTopicId) || filteredTopics[0] || topics[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px 20px', overflowY: 'auto', height: '100%' }}>
      {/* Top Ask-a-Question Visual Help Assistant */}
      <div className="card" style={{ borderColor: 'var(--accent-gold)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
              SID ALGO Interactive Visual Help Assistant
            </div>
            <h2 style={{ fontSize: '16px', fontWeight: 800, marginTop: '2px' }}>
              Ask Any Question About Using SID ALGO
            </h2>
          </div>
          {onReplayOnboarding && (
            <button type="button" onClick={onReplayOnboarding} className="btn btn-gold" style={{ fontSize: '11px' }}>
              ↻ Replay Guided Onboarding Tour
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
          style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}
        >
          <input
            aria-label="Ask a question about SID ALGO"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask e.g.: How do I resize workspace panels? What is a Liquidity Sweep? How does Risk Firewall work? How to install PWA?"
            style={{ flex: '1 1 280px', padding: '9px 12px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontSize: '13px' }}
          />
          <button type="submit" disabled={asking} className="btn btn-primary" style={{ padding: '9px 16px' }}>
            {asking ? 'Searching Guide...' : 'Get Visual Answer'}
          </button>
        </form>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '11px' }}>
          {[
            'How do I resize panels in Trading Workspace?',
            'How does the 13-Gate Risk Firewall work?',
            'What is BOS, CHoCH, and FVG?',
            'Why does it show STALE or CLOSED?',
            'How do I install on Android or iPhone?'
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => submitQuestion(preset)}
              className="btn"
              style={{ fontSize: '10px', padding: '3px 8px', color: 'var(--accent-silver)' }}
            >
              {preset}
            </button>
          ))}
        </div>

        {/* Visual Q&A Response */}
        {qaResult && (
          <div
            style={{
              padding: '14px',
              background: 'var(--bg-secondary)',
              borderRadius: '6px',
              borderLeft: `4px solid ${qaResult.found ? 'var(--accent-cyan)' : 'var(--accent-red)'}`,
              display: 'grid',
              gridTemplateColumns: qaResult.imageUrl ? 'minmax(260px, 1.15fr) minmax(240px, 1fr)' : '1fr',
              gap: '16px',
              alignItems: 'start'
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '14px', fontWeight: 800, color: qaResult.found ? 'var(--accent-cyan)' : 'var(--accent-red)' }}>
                {qaResult.found ? qaResult.title : 'Answer Not Available in Guide'}
              </div>
              <p style={{ fontSize: '13px', lineHeight: 1.55, color: 'var(--text-main)' }}>
                {qaResult.answer}
              </p>
              {qaResult.note && (
                <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{qaResult.note}</p>
              )}
              {Array.isArray(qaResult.steps) && qaResult.steps.length > 0 && (
                <ol style={{ paddingLeft: '18px', fontSize: '12px', lineHeight: 1.6, color: 'var(--accent-silver)' }}>
                  {qaResult.steps.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>
              )}
              {qaResult.limitations && (
                <div style={{ fontSize: '11px', color: 'var(--accent-gold)' }}>
                  <strong>Note / Limitation:</strong> {qaResult.limitations}
                </div>
              )}
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                {qaResult.targetRoute && (
                  <button type="button" onClick={() => onNavigate(qaResult.targetRoute)} className="btn btn-primary" style={{ fontSize: '11px' }}>
                    Open Related Workspace →
                  </button>
                )}
                {!qaResult.found && Array.isArray(qaResult.suggestions) && qaResult.suggestions.map((sg) => (
                  <button key={sg.id} type="button" onClick={() => setActiveTopicId(sg.id)} className="btn" style={{ fontSize: '11px' }}>
                    View: {sg.title}
                  </button>
                ))}
              </div>
            </div>

            {qaResult.imageUrl && (
              <div style={{ background: '#101316', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '8px' }}>
                <img src={qaResult.imageUrl} alt={qaResult.imageAlt || qaResult.title} style={{ width: '100%', height: 'auto', display: 'block', borderRadius: '4px' }} />
              </div>
            )}
          </div>
        )}
      </div>

      {/* End-to-End 16-Step Trading Journey Map */}
      <div className="card">
        <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase', marginBottom: '8px' }}>
          Complete Guided Trading Workflow (Analysis Signals ≠ Automatic Execution)
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {JOURNEY_STEPS.map((st) => (
            <span key={st} style={{ padding: '4px 8px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px', color: 'var(--accent-silver)' }}>
              {st}
            </span>
          ))}
        </div>
      </div>

      {/* Visual Guides Library */}
      <div className="responsive-2col" style={{ alignItems: 'start' }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
              Visual User Guide Topics ({filteredTopics.length})
            </h3>
            <input
              aria-label="Filter user guide topics"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter topics..."
              style={{ width: '150px', padding: '4px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {filteredTopics.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTopicId(t.id)}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: '5px',
                  border: `1px solid ${activeTopic?.id === t.id ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                  background: activeTopic?.id === t.id ? 'rgba(32, 201, 166, 0.08)' : 'var(--bg-secondary)',
                  cursor: 'pointer'
                }}
              >
                <div style={{ fontSize: '10px', color: 'var(--accent-gold)', fontWeight: 700 }}>{t.category}</div>
                <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)', marginTop: '2px' }}>{t.title}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{t.summary}</div>
              </button>
            ))}
          </div>
        </div>

        {activeTopic && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 800, color: 'var(--accent-cyan)' }}>{activeTopic.title}</h3>
              <button type="button" onClick={() => onNavigate(activeTopic.targetRoute)} className="btn btn-primary" style={{ fontSize: '11px' }}>
                Go to Feature →
              </button>
            </div>
            <div style={{ background: '#101316', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '8px' }}>
              <img src={activeTopic.imageUrl} alt={activeTopic.imageAlt} style={{ width: '100%', height: 'auto', display: 'block', borderRadius: '4px' }} />
            </div>
            <div style={{ fontSize: '12px', lineHeight: 1.55, color: 'var(--accent-silver)' }}>
              <strong>What it does:</strong> {activeTopic.whatItDoes}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '11px' }}>
              <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>
                <strong style={{ color: 'var(--accent-cyan)', display: 'block', marginBottom: '2px' }}>Inputs Required</strong>
                {activeTopic.inputsRequired}
              </div>
              <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>
                <strong style={{ color: 'var(--accent-green)', display: 'block', marginBottom: '2px' }}>Expected Output</strong>
                {activeTopic.expectedOutput}
              </div>
            </div>
            <ol style={{ paddingLeft: '18px', fontSize: '12px', lineHeight: 1.65, color: 'var(--text-main)' }}>
              {activeTopic.steps.map((st, idx) => <li key={idx}>{st}</li>)}
            </ol>
            <div style={{ fontSize: '11px', color: 'var(--accent-gold)', background: 'rgba(214, 180, 106, 0.08)', padding: '8px 10px', borderRadius: '5px' }}>
              <strong>Limitations &amp; Safety:</strong> {activeTopic.limitations}
            </div>
          </div>
        )}
      </div>

      {/* Trading & Quantitative Glossary */}
      <div className="card">
        <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-gold)', marginBottom: '10px' }}>
          Trading &amp; Quantitative Glossary ({glossary.length} Terms)
        </h3>
        <div className="responsive-3col">
          {glossary.map((g) => (
            <div key={g.term} style={{ padding: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '5px', fontSize: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ color: 'var(--accent-cyan)' }}>{g.term}</strong>
                <button type="button" onClick={() => submitQuestion(`What is ${g.term}?`)} style={{ background: 'none', border: 'none', color: 'var(--accent-gold)', fontSize: '10px', cursor: 'pointer' }}>
                  Visual Guide →
                </button>
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>{g.fullName}</div>
              <p style={{ fontSize: '11px', color: 'var(--accent-silver)', marginTop: '4px', lineHeight: 1.45 }}>{g.summary}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
