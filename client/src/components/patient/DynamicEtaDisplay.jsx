import React from 'react';
import { Clock, Sparkles } from 'lucide-react';
import { formatTimeShort } from '../../utils/formatters';

export const DynamicEtaDisplay = ({ selectedToken, queueStatus }) => {
  if (!selectedToken) return null;

  if (selectedToken.status === 'BOOKED') {
    return <div className="glass-card-amber p-4 text-sm font-semibold">Check in to get your wait estimate.</div>;
  }

  if (selectedToken.status === 'COMPLETED') {
    return (
      <div className="bg-slate-900/60 p-4 rounded-2xl border border-slate-800 text-center">
        <div className="text-emerald-400 font-bold text-sm">Consultation Finished</div>
        <p className="text-xs text-slate-400 mt-1">Thank you for visiting Apollo Health Clinic!</p>
      </div>
    );
  }

  if (selectedToken.status === 'IN_CONSULTATION') {
    return (
      <div className="bg-emerald-500/10 border border-emerald-500/30 p-5 rounded-2xl text-center animate-pulse">
        <div className="text-emerald-300 font-extrabold text-base flex items-center justify-center gap-2">
          <Sparkles className="h-5 w-5 text-emerald-400" />
          <span>It's Your Turn! Please enter Room 3</span>
        </div>
        <p className="text-xs text-emerald-200 mt-1">Your care team is ready for your consultation.</p>
      </div>
    );
  }

  if (queueStatus === 'PAUSED' || selectedToken.isQueuePaused) {
    return <div className="glass-card-amber p-4 text-sm">Queue paused. A wait estimate will return when the queue resumes.</div>;
  }
  if (selectedToken.estimatedWaitMinutes == null) {
    return <div className="glass-panel p-4 text-sm">Wait estimate unavailable.</div>;
  }

  return (
    <div className="glass-card-cyan p-5">
      <div className="flex items-center gap-2 text-slate-500">
        <Clock className="h-4 w-4" aria-hidden="true" />
        <span className="text-xs font-semibold uppercase tracking-wider">Estimated Wait Time</span>
      </div>
      <div className="text-3xl font-extrabold text-emerald-400 font-mono-num mt-1">
        ~{selectedToken.estimatedWaitMinutes} mins
      </div>
      {selectedToken.projectedTime && (
        <p className="text-xs text-slate-500 mt-1">Estimated call: {formatTimeShort(selectedToken.projectedTime)}</p>
      )}
    </div>
  );
};
