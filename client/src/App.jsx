import React, { useState } from 'react';
import { AlertCircle, Bell, Smartphone } from 'lucide-react';
import { SocketProvider, useSocket } from './context/SocketContext';
import { Header } from './components/Header';
import { ClinicDesk } from './components/clinic/ClinicDesk';
import { PatientMobileView } from './components/patient/PatientMobileView';

const AppContent = () => {
  const [activeView, setActiveView] = useState('split');
  const { toastNotification, isConnected, queueIsLive } = useSocket();
  const patientOnly = activeView === 'patient';
  return (
    <div className="workspace">
      <Header activeView={activeView} setActiveView={setActiveView} />
      <main className="workspace-main">
        <div className="workspace-title">
          <p>{patientOnly ? 'Patient experience' : 'Clinic operations'}</p>
          <h1>{patientOnly ? 'Your visit' : 'Patient flow'}</h1>
          <div>{patientOnly ? 'Track your token, estimated wait, and check-in.' : 'Manage today’s queue, consultations, and arrivals.'}</div>
        </div>
        <div role="status" aria-live="polite">
          {!queueIsLive && (
            <div className="workspace-warning">
              <AlertCircle size={18} aria-hidden="true" />
              <div>
                <strong>{isConnected ? 'Reconnecting to the live queue…' : 'Connection lost. Reconnecting…'}</strong>
                <p>Clinic actions are unavailable until the queue is up to date.</p>
              </div>
            </div>
          )}
        </div>
        <div className={`workspace-layout workspace-${activeView}`}>
          {!patientOnly && <section className="workspace-desk" aria-label="Clinic desk"><ClinicDesk /></section>}
          {activeView !== 'desk' && (
            <aside className="workspace-patient" aria-label={patientOnly ? 'Patient status' : 'Patient preview'}>
              {!patientOnly && <h2><Smartphone size={17} aria-hidden="true" /> Patient preview</h2>}
              <PatientMobileView />
            </aside>
          )}
        </div>
      </main>
      {toastNotification && (
        <div role="status" className="workspace-toast" data-danger={toastNotification.type === 'danger'}>
          <Bell size={18} aria-hidden="true" />
          <div><strong>{toastNotification.title}</strong><p>{toastNotification.message}</p></div>
        </div>
      )}
    </div>
  );
};

export default function App() {
  return <SocketProvider><AppContent /></SocketProvider>;
}
