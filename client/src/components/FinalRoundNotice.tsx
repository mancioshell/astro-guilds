import { AlertTriangle, Bot, Building2, Radar, Trophy, type LucideIcon } from "lucide-react";
import type { EndReason } from "../../../shared/types.js";
import type { GameView } from "../gameView.js";
import { roundLength } from "./GameSidebars.js";
import "./finalRound.css";

const REASONS: Record<EndReason, { icon: LucideIcon; title: string; detail: string }> = {
  prestigeDepleted: { icon: Trophy, title: "Punti Prestigio", detail: "La riserva di Punti Prestigio è esaurita." },
  droneShortage: { icon: Bot, title: "Nave Coloniale", detail: "I Droni in riserva non bastano a ricaricare la Nave Coloniale." },
  buildingBoardFull: { icon: Building2, title: "Strutture", detail: "Una gilda ha occupato tutti i 12 spazi Struttura." },
};

export function isFinalRound(game: Pick<GameView, "phase" | "endReasons">): boolean {
  return game.phase !== "finished" && game.endReasons.length > 0;
}

export function RoundBadge({ round, final }: { round: number; final: boolean }) {
  return <span className="round-chip" data-final={final} aria-label={final ? `Ultimo round, round ${round}` : `Round ${round}`}>
    {final ? <AlertTriangle size={16} aria-hidden="true" /> : <Radar size={16} aria-hidden="true" />}
    <span>{final ? "Ultimo round" : "Round"}</span><strong>{round}</strong>
  </span>;
}

export function FinalRoundNotice({ game }: { game: GameView }) {
  if (!isFinalRound(game)) return null;
  const left = Math.max(0, roundLength(game.capacity) - game.rolePicks);
  const lastChoice = left === 1 && game.phase === "roleSelection";
  const next = lastChoice ? "Ultimo turno di scelta del ruolo."
    : left === 0 ? "Ultimo ruolo in corso. La partita termina dopo le sue azioni."
      : left === 1 ? "Resta 1 scelta di ruolo dopo la fase in corso."
        : `Restano ${left} scelte di ruolo prima della fine.`;

  return <section className="final-round-notice" aria-labelledby="final-round-heading">
    <div className="final-round-intro">
      <span className="final-round-icon"><AlertTriangle size={25} aria-hidden="true" /></span>
      <div>
        <h2 id="final-round-heading">Ultimo round</h2>
        <p role="status">{next}</p>
      </div>
    </div>
    <ul className="final-round-reasons" aria-label="Motivi di fine partita">
      {game.endReasons.map((reason) => {
        const { icon: Icon, title, detail } = REASONS[reason];
        return <li key={reason}><Icon size={17} aria-hidden="true" /><div><strong>{title}</strong><p>{detail}</p></div></li>;
      })}
    </ul>
  </section>;
}
