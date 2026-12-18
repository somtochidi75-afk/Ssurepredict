import React from 'react';
import { X, FileText, ShieldCheck } from 'lucide-react';

interface TermsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccept?: () => void;
  showAcceptButton?: boolean;
}

export default function TermsModal({
  isOpen,
  onClose,
  onAccept,
  showAcceptButton = false,
}: TermsModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
      <div className="relative w-full max-w-2xl max-h-[85vh] flex flex-col bg-zinc-950 border border-zinc-800 rounded-3xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <FileText className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">Terms &amp; Conditions</h2>
              <p className="text-xs text-zinc-400">Global Football Intelligence Platform Usage Policy</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900 transition"
            aria-label="Close terms modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs text-zinc-300 leading-relaxed flex-1">
          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-white">1. Statistical Information &amp; Disclaimer</h3>
            <p>
              All match forecasts, odds calculations, estimated ticket success rates, and accumulator slips generated on Global Football Intelligence are statistical projections derived from live sports feeds and mathematical models. They are provided strictly for informational and entertainment purposes and do not constitute financial or betting advice.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-white">2. Age &amp; Responsible Use</h3>
            <p>
              By creating an account or accessing platform tools, you confirm that you meet the minimum legal age requirement in your jurisdiction (18+ in most regions) and agree to use sports analytics responsibly without wagering funds you cannot afford to lose.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-white">3. Account Security, Password &amp; OTP Verification</h3>
            <p>
              Every user account—including accounts created via Google Sign-In—must maintain a strong local password (at least 8 characters including letters and numbers) and complete 6-digit One-Time Password (OTP) verification via Gmail or Phone Number. One unique display name and Gmail address may be registered per user.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-white">4. Account Moderation &amp; Access Control</h3>
            <p>
              Platform administrators reserve the right to deactivate accounts or block Gmail addresses that engage in abuse, automated scraping, duplicate account evasion, or violations of these Terms.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-bold text-white">5. Saved Tickets &amp; Data Privacy</h3>
            <p>
              Saved game tickets, custom slips, and account metadata are stored securely in your private account space. You may delete your saved tickets at any time from the Saved Slips view.
            </p>
          </section>
        </div>

        <div className="px-6 py-4 border-t border-zinc-800 bg-zinc-950/90 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-bold transition"
          >
            Close
          </button>
          {showAcceptButton && onAccept && (
            <button
              type="button"
              onClick={() => {
                onAccept();
                onClose();
              }}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-extrabold transition shadow-md shadow-emerald-500/20"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>I Accept Terms &amp; Conditions</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
