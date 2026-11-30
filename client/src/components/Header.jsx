import React from 'react';
import { Activity, LayoutGrid, RefreshCw, Smartphone, Stethoscope } from 'lucide-react';
import { useSocket } from '../context/SocketContext';

const views = [
  ['desk', 'Clinic desk', Stethoscope],
  ['patient', 'Patient view', Smartphone],
  ['split', 'Split view', LayoutGrid],
];

export const Header = ({ activeView, setActiveView }) => {
  const { queueIsLive, isConnected, doctorId, setDoctorId, refreshState } = useSocket();
  return (
    <header className="workspace-header">
      <div className="workspace-header-inner">
        <div className="workspace-brand"><Activity aria-hidden="true" size={21} /><span>MediQ</span></div>
        <nav className="workspace-nav" aria-label="Workspace views">
          {views.map(([id, label, Icon]) => (
            <button key={id} type="button" aria-pressed={activeView === id} onClick={() => setActiveView(id)}>
              <Icon aria-hidden="true" size={16} />{label}
            </button>
          ))}
        </nav>
        <div className="workspace-tools">
          <label className="sr-only" htmlFor="workspace-doctor">Doctor</label>
          <select id="workspace-doctor" value={doctorId} onChange={(event) => setDoctorId(event.target.value)}>
            <option value="dr_sharma_01">Dr. Ananya Sharma</option>
            <option value="dr_mehta_02">Dr. Rajesh Mehta</option>
          </select>
          <span className="workspace-connection" data-live={queueIsLive}>
            <i aria-hidden="true" />{queueIsLive ? 'Live' : isConnected ? 'Syncing' : 'Offline'}
          </span>
          <button className="workspace-refresh" type="button" onClick={refreshState} aria-label="Refresh queue state" title="Refresh queue state">
            <RefreshCw aria-hidden="true" size={17} />
          </button>
        </div>
      </div>
    </header>
  );
};
