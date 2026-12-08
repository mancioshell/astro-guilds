import { Check, ChevronRight, Coins, LockKeyhole, Undo2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { ROLE_NAMES, type GameMove, type RoleId } from "../../../shared/types.js";
import type { PublicPlayer, PublicRole } from "../gameView.js";
import { ROLE_VISUALS, tone } from "./GameIcons.js";
import "./roleSelection.css";

interface RoleSelectorProps {
  roles: readonly PublicRole[];
  players: readonly PublicPlayer[];
  available: ReadonlySet<RoleId>;
  onMove: (move: GameMove) => void;
}

export function RoleSelector({ roles, players, available, onMove }: RoleSelectorProps) {
  return <div className="role-list">
    {roles.map(({ id, credits, chosenBy }) => {
      const { icon: Icon, color, base, privilege } = ROLE_VISUALS[id];
      const owner = players.find(({ id: playerId }) => playerId === chosenBy);
      return <button type="button" key={id} className="role-card" style={tone(color)} disabled={!available.has(id)}
        data-picked={Boolean(owner)} onClick={() => onMove({ kind: "chooseRole", role: id })}>
        <span className="role-icon"><Icon size={19} aria-hidden="true" /></span>
        <span className="role-card-copy"><strong>{ROLE_NAMES[id]}{id === "researcher-2" ? " II" : ""}</strong><span>{owner ? `Scelto da ${owner.name}` : base}</span>
          {!owner && <small>{privilege}</small>}</span>
        {credits > 0 ? <span className="role-reward" title="Crediti accumulati"><Coins size={13} aria-hidden="true" />+{credits}</span>
          : owner ? <LockKeyhole size={14} className="shrink-0 text-muted" aria-hidden="true" />
            : <ChevronRight className="role-chevron" size={17} aria-hidden="true" />}
      </button>;
    })}
  </div>;
}

export function RoleConfirmation({ role, ready, onConfirm, onCancel, onWaive }: {
  role: PublicRole; ready: boolean; onConfirm: () => void; onCancel: () => void; onWaive: (() => void) | undefined;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { icon: Icon, color, base, privilege } = ROLE_VISUALS[role.id];
  useEffect(() => { heading.current?.focus(); }, []);

  return <section className="role-confirmation" style={tone(color)} aria-labelledby="role-confirmation-heading">
    <p className="eyebrow">Scelta da confermare</p>
    <div className="role-confirmation-title">
      <span className="role-icon"><Icon size={20} aria-hidden="true" /></span>
      <h3 ref={heading} id="role-confirmation-heading" tabIndex={-1}>{ROLE_NAMES[role.id]}{role.id === "researcher-2" ? " II" : ""}</h3>
      {role.credits > 0 && <span className="role-reward"><Coins size={15} aria-hidden="true" />+{role.credits} Crediti</span>}
    </div>
    <p className="phase-instruction">{base} {privilege}</p>
    {onWaive && <button className="button secondary full" type="button" onClick={onWaive}>
      Conferma rinunciando al Credito extra
    </button>}
    <div className="role-confirmation-actions">
      <button className="button secondary" type="button" disabled={!ready} onClick={onCancel}>
        <Undo2 size={16} aria-hidden="true" /> Torna ai ruoli
      </button>
      <button className="button primary" type="button" disabled={!ready} onClick={onConfirm}>
        <Check size={16} aria-hidden="true" /> Conferma ruolo
      </button>
    </div>
  </section>;
}
