import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowUpRight, AudioLines, Bluetooth, Cable, Check, ChevronDown, CircleAlert,
  Clock3, Headphones, Monitor, Play, RefreshCw, Settings, Speaker, Square, Volume2,
} from 'lucide-react';
import './styles.css';

const audio = window.soundwave;
const initialStatus = { devices: [], active: [], failures: {}, running: false, peak: 0 };
const defaults = { enabled: false, volume: 100, delay: 0 };
const barShape = [0.16, 0.29, 0.42, 0.23, 0.51, 0.67, 0.35, 0.55, 0.84, 0.93, 0.61, 0.43, 0.70, 0.88, 1, 0.72, 0.55, 0.81, 0.64, 0.38, 0.51, 0.30, 0.41, 0.23, 0.14];

function readPreferences() {
  try {
    return JSON.parse(localStorage.getItem('soundwave.outputs')) ?? {};
  } catch {
    return {};
  }
}

function deviceIcon(name) {
  if (/virtual cable/i.test(name)) return Cable;
  if (/bluetooth/i.test(name)) return Bluetooth;
  if (/headphone|headset|earbud|airpods|usb audio device/i.test(name)) return Headphones;
  if (/display|monitor|hdmi|nvidia|digital audio/i.test(name)) return Monitor;
  return Speaker;
}

const isCable = device => /\bVB-Audio Virtual Cable\b/i.test(device.name);

function DeviceRow({ device, config, routed, failure, onChange }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = deviceIcon(device.name);
  return (
    <article className={`device ${config.enabled ? 'is-enabled' : ''}`}>
      <div className="device-main">
        <span className="device-icon"><Icon size={20} strokeWidth={1.7} /></span>
        <div className="device-name">
          <h3 title={device.name}>{device.name}</h3>
          <p>{failure || (routed ? 'Receiving system audio' : config.enabled ? 'Selected for mirroring' : 'Available output')}</p>
        </div>
        <button className="icon-button expand" type="button" aria-label={`Adjust ${device.name}`}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ChevronDown size={18} />
        </button>
        <button type="button" className="switch" role="switch" aria-checked={config.enabled}
          aria-label={`Mirror to ${device.name}`} onClick={() => onChange({ enabled: !config.enabled })}>
          <span />
        </button>
      </div>
      {expanded && (
        <div className="device-controls">
          <label><span><Volume2 size={15} /> Volume <output>{config.volume}%</output></span>
            <input type="range" min="0" max="100" value={config.volume} aria-label={`Volume for ${device.name}`}
              onChange={event => onChange({ volume: Number(event.target.value) })} />
          </label>
          <label><span><Clock3 size={15} /> Delay <output>{config.delay} ms</output></span>
            <input type="range" min="0" max="500" step="5" value={config.delay} aria-label={`Delay for ${device.name}`}
              onChange={event => onChange({ delay: Number(event.target.value) })} />
          </label>
        </div>
      )}
    </article>
  );
}

function App() {
  const [status, setStatus] = useState(initialStatus);
  const [prefs, setPrefs] = useState(readPreferences);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const issued = useRef(0);
  const latest = useRef(0);
  const applied = useRef('');
  const source = status.devices.find(device => device.id === status.defaultId);
  const cableInput = status.devices.find(device => /^CABLE Input\b/i.test(device.name) && isCable(device));
  const virtualSource = source && isCable(source);
  const outputs = status.devices.filter(device => device.id !== status.defaultId && !isCable(device));
  const activeIds = status.active;
  const selection = outputs
    .filter(device => prefs[device.id]?.enabled)
    .map(({ id }) => ({ id, volume: prefs[id].volume, delay: prefs[id].delay }));
  const signature = JSON.stringify(selection);
  const selectedAll = outputs.length > 0 && selection.length === outputs.length;

  async function command(action, settings) {
    const id = ++issued.current;
    try {
      const result = await audio[action](settings);
      if (id >= latest.current) {
        latest.current = id;
        setStatus(result);
      }
      if (action !== 'status') setError('');
      return result;
    } catch (issue) {
      if (action !== 'status' || id >= latest.current) {
        setError(issue.message.replace(/^Error invoking remote method 'audio': Error: /, ''));
        if (action === 'status') setStatus(initialStatus);
      }
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    if (!audio) {
      setError('Open Soundwave in its Windows desktop window to access audio devices.');
      setLoaded(true);
      return;
    }
    command('status');
    const timer = setInterval(() => command('status'), 250);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    localStorage.setItem('soundwave.outputs', JSON.stringify(prefs));
  }, [prefs]);

  useEffect(() => {
    if (!status.running || busy || signature === applied.current) return;
    const timer = setTimeout(async () => {
      applied.current = signature;
      const action = selection.length ? 'configure' : 'stop';
      await command(action, selection);
    }, 120);
    return () => clearTimeout(timer);
  }, [status.running, signature, busy]);

  function change(id, values) {
    setPrefs(previous => ({ ...previous, [id]: { ...defaults, ...previous[id], ...values } }));
  }

  function toggleAll() {
    setPrefs(previous => {
      const next = { ...previous };
      for (const { id } of outputs) next[id] = { ...defaults, ...previous[id], enabled: !selectedAll };
      return next;
    });
  }

  async function togglePlayback() {
    const action = status.running ? 'stop' : 'start';
    setBusy(true);
    applied.current = signature;
    await command(action, selection);
    setBusy(false);
  }

  const isLive = status.running && status.peak > 0.0005;
  const routeCount = status.running ? activeIds.length : selection.length;
  const db = isLive ? Math.round(20 * Math.log10(status.peak)) : null;
  const notice = error || status.notice;
  const SourceIcon = source ? deviceIcon(source.name) : AudioLines;

  return (
    <>
      <header className="titlebar">
        <div className="brand"><span className="brand-icon"><AudioLines size={19} strokeWidth={2.2} /></span> Soundwave</div>
        <button type="button" className="icon-button settings" title="Windows sound settings" aria-label="Windows sound settings"
          onClick={() => audio?.settings()}><Settings size={17} /></button>
      </header>
      <div className="workspace">
        <aside className="sidebar" aria-label="Audio source and signal">
          <section>
            <h2>Audio source</h2>
            <div className="source">
              <span className="device-icon"><SourceIcon size={20} strokeWidth={1.7} /></span>
              <div><strong>{source?.name || 'No source detected'}</strong><p>Windows default output</p></div>
            </div>
          </section>
          <section className="signal">
            <h2><Activity size={15} /> Input level</h2>
            <div className={`waveform ${isLive ? 'has-signal' : ''}`} aria-hidden="true">
              {barShape.map((height, index) => <span key={index} style={{
                '--height': `${Math.round(height * 44)}px`,
                '--activity': Math.max(0.18, Math.min(1.1, (db + 60) / 56)),
              }} />)}
            </div>
            <div className="signal-bottom"><span>{db === null ? '−∞' : db} dBFS</span><span className={isLive ? 'live' : ''}>{isLive ? 'Live' : status.running ? 'Listening' : 'Idle'}</span></div>
          </section>
          {loaded && !virtualSource && (
            <section className="virtual-setup">
              <h2>Sync all outputs</h2>
              {cableInput ? (
                <>
                  <p>Set <strong>CABLE Input</strong> as the Windows output. Then select your devices here and start mirroring.</p>
                  <button className="button secondary" type="button" onClick={() => audio?.settings()}>
                    Sound settings <ArrowUpRight size={14} />
                  </button>
                </>
              ) : (
                <>
                  <p>Install VB-CABLE separately and restart Windows to give every physical output its own delay control.</p>
                  <button className="button secondary" type="button" onClick={() => audio?.virtualDeviceSetup()}>
                    Get VB-CABLE <ArrowUpRight size={14} />
                  </button>
                </>
              )}
            </section>
          )}
          <button className="bluetooth" type="button" onClick={() => audio?.bluetooth()}>
            <Bluetooth size={16} /> Pair a device <ArrowUpRight size={14} />
          </button>
        </aside>

        <main>
          <section className="hero" aria-labelledby="app-heading">
            <div className="hero-content">
              <h1 id="app-heading">Output mixer</h1>
              <p>Play the same system audio through multiple devices.</p>
            </div>
          </section>

          {notice && <div className="notice" role="status"><CircleAlert size={17} />{notice}</div>}

          <section className="devices" aria-labelledby="devices-heading">
            <div className="section-header">
              <div><h2 id="devices-heading">Playback devices</h2><p>{loaded ? `${outputs.length} available` : 'Looking for devices…'}</p></div>
              <div className="section-actions">
                <button className="button secondary" type="button" disabled={!outputs.length} onClick={toggleAll}>
                  <Check size={15} />{selectedAll ? 'Clear selection' : 'Select all'}
                </button>
                <button className="button refresh" type="button" title="Refresh devices" aria-label="Refresh devices" onClick={() => command('status')}>
                  <RefreshCw size={16} />
                </button>
              </div>
            </div>
            <div className="device-list">
              {outputs.map(device => <DeviceRow key={device.id} device={device} config={prefs[device.id] || defaults}
                failure={status.failures[device.id]} routed={activeIds.includes(device.id)} onChange={values => change(device.id, values)} />)}
              {loaded && !outputs.length && <p className="empty">Connect another Windows playback device to start mirroring.</p>}
            </div>
          </section>
        </main>
      </div>
      <footer className="transport" aria-label="Mirroring controls">
        <div className="now-playing">
          <span className="cover-thumb"><AudioLines size={23} /></span>
          <div><strong>System audio</strong><p>{status.running ? 'Mirroring on' : 'Mirroring off'}</p></div>
        </div>
        <button type="button" className="primary" disabled={busy || (!status.running && (!source || !selection.length))}
          onClick={togglePlayback}>
          {status.running ? <Square size={14} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          {busy ? 'Working…' : status.running ? 'Stop mirroring' : 'Start mirroring'}
        </button>
        <div className="route-count"><Volume2 size={17} /><span>{routeCount} {status.running ? 'active' : 'selected'} {routeCount === 1 ? 'output' : 'outputs'}</span></div>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
