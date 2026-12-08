import { Bot, Crown, Layers3, MessageCircle, Satellite, ScrollText, Send, Sparkles, Trophy, Users, Warehouse } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CHAT_MAX_LENGTH } from "../../../shared/protocol.js";
import { STANDARD_BOT_PROFILE } from "../../../shared/bots.js";
import { PLAYER_COUNT_RULES, RESOURCE_IDS, ROLE_NAMES, availableGoods, isPlayerCount, type GameMotion, type RoleId } from "../../../shared/types.js";
import { END_REASON_NAMES, isSimultaneousPhase, simultaneousRevision, type GameView } from "../gameView.js";
import { PlayerMetrics, ResourceChip, ROLE_VISUALS, tone } from "./GameIcons.js";
import { BotProfileMarks } from "./BotProfiles.js";

const PLAYER_COLORS = ["#8bf5d4", "#99b6ff", "#d2afff", "#ffbd91", "#ff9bbd"] as const;
const LOGGED_ROLES = Object.keys(ROLE_NAMES) as RoleId[];

export function Fleet({ game, selfId, myPrestige, selected, motions, onSelect }: {
  game: GameView; selfId: string; myPrestige: number; selected: string; motions: readonly GameMotion[]; onSelect: (id: string) => void;
}) {
  const recent = new Map(motions.map((motion) => [motion.playerId, motion]));
  const simultaneous = isSimultaneousPhase(game);
  const parallelAction = game.phase === "warehouse" ? "Organizza il magazzino" : "Assegna i Droni";
  return <section className="panel fleet-panel" aria-labelledby="fleet-title">
    <div className="panel-heading"><div><Users size={18} aria-hidden="true" /><h2 id="fleet-title">Gilde</h2></div><span className="mono-counter">{game.players.length}</span></div>
    <div className="fleet-list">
      {game.players.map((player, index) => {
        const active = simultaneous ? simultaneousRevision(player) > 0 : player.id === game.activePlayerId;
        const officer = player.id === game.firstOfficerId;
        const profile = game.botProfiles?.find(({ playerId }) => playerId === player.id) ?? STANDARD_BOT_PROFILE;
        const motion = recent.get(player.id);
        const MotionIcon = motion?.kind === "droneTransferred" ? Bot : motion?.kind === "cargoLoaded" ? Satellite : Layers3;
        return <button type="button" className="fleet-player" key={player.id} style={tone(PLAYER_COLORS[index] ?? PLAYER_COLORS[0])}
          aria-pressed={selected === player.id} data-active={active} onClick={() => onSelect(player.id)}>
          <span className="fleet-token">{player.isBot ? <Bot size={19} aria-hidden="true" /> : player.name.slice(0, 2).toLocaleUpperCase("it")}
            {motion && <span className="fleet-motion" key={motion.id} data-motion={motion.kind} aria-hidden="true"><MotionIcon size={11} /></span>}
          </span>
          <span className="fleet-copy"><strong>{player.name}{player.id === selfId && <small> Tu</small>}</strong>
            <span>{active ? simultaneous ? parallelAction : "Di turno" : simultaneous ? "Ha confermato" : player.isBot ? "Bot" : player.connected ? "Connesso" : "In riconnessione"}</span>
            {player.isBot && <BotProfileMarks profile={profile} />}
          </span>
          {officer && <span className="officer-icon" title="Primo Ufficiale"><Crown size={15} aria-label="Primo Ufficiale" /></span>}
          <PlayerMetrics credits={player.credits} prestige={player.id === selfId && game.phase !== "finished" ? myPrestige : player.prestige} />
          <span className="fleet-resources" role="group" aria-label="Risorse">
            {RESOURCE_IDS.map((resource) => <ResourceChip key={resource} resource={resource} amount={player.goods[resource]} />)}
          </span>
        </button>;
      })}
    </div>
  </section>;
}

export function Supplies({ game }: { game: GameView }) {
  const available = availableGoods(game.players, game.market, game.ships, game.goodsSupply);
  return <section className="panel supplies-panel" aria-labelledby="supplies-title">
    <div className="panel-heading"><div><Layers3 size={17} aria-hidden="true" /><h2 id="supplies-title">Riserve</h2></div></div>
    <dl className="supplies-list">
      <div><dt><Trophy size={15} aria-hidden="true" /> Prestigio</dt><dd>{game.prestigeReserve}</dd></div>
      <div><dt><Bot size={15} aria-hidden="true" /> Droni in riserva</dt><dd>{game.droneReserve}</dd></div>
      <div><dt><Warehouse size={15} aria-hidden="true" /> Nave Coloniale</dt><dd>{game.colonyDrones}</dd></div>
      <div><dt><Layers3 size={15} aria-hidden="true" /> Mazzo Settori</dt><dd>{game.sectorDeckSize}</dd></div>
    </dl>
    <div className="fleet-resources" role="group" aria-label="Risorse nella riserva comune">
      {RESOURCE_IDS.map((resource) => <ResourceChip key={resource} resource={resource} amount={available[resource]} />)}
    </div>
  </section>;
}

const clock = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });

function eventRows(game: GameView) {
  const guilds = new Map(game.players.map((player, index) => [player.id, { name: player.name, color: PLAYER_COLORS[index] ?? PLAYER_COLORS[0] }]));
  const benefitsByRole = new Map<string, string[]>();
  const eventKey = (round: number, role: RoleId, playerId: string) => `${round}/${role}/${playerId}`;
  for (const event of game.events) {
    if (!event.role || !event.roleBenefit || !event.playerId) continue;
    const key = eventKey(event.round, event.role, event.playerId);
    const benefits = benefitsByRole.get(key) ?? [];
    benefits.push(event.roleBenefit);
    benefitsByRole.set(key, benefits);
  }
  let round = 0;
  let previousRole: RoleId | undefined;
  return game.events.map((event) => {
    if (round !== event.round) {
      round = event.round;
      previousRole = undefined;
    }
    const actor = guilds.get(event.playerId);
    const prefix = actor ? `${actor.name} ` : "";
    const message = prefix && event.message.startsWith(prefix) ? event.message.slice(prefix.length) : event.message;
    const selected = actor && LOGGED_ROLES.find((role) => message.startsWith(`sceglie ${ROLE_NAMES[role]}`));
    if (event.role || selected) previousRole = event.role || selected;
    const role = event.role || (actor && prefix && event.message.startsWith(prefix) ? previousRole : undefined);
    const appearance = role ? ROLE_VISUALS[role] : undefined;
    const Icon = appearance?.icon;
    const choice = Boolean(event.roleChoice || selected);
    const benefits = choice && role ? benefitsByRole.get(eventKey(event.round, role, event.playerId)) ?? []
      : event.roleBenefit ? [event.roleBenefit] : [];
    return <div className="event-row" key={event.id} data-role-choice={choice} style={choice && appearance ? tone(appearance.color) : undefined}>
      <span className="event-round">R{event.round}</span>
      <div className="event-action">
        {(actor || role) && <div className="event-tags">
          {actor && <strong className="event-tag" style={tone(actor.color)}>
            {choice && <Crown size={13} aria-hidden="true" />}{actor.name}
          </strong>}
          {role && appearance && <span className="event-tag" style={tone(appearance.color)}>
            {Icon && <Icon size={12} aria-hidden="true" />}{ROLE_NAMES[role]}
          </span>}
        </div>}
        <p>{event.roleChoice ? "Ha scelto il ruolo" : message}</p>
        {benefits.length > 0 && <div className="event-tags" role="group" aria-label="Benefici ottenuti">
          {benefits.map((benefit, index) => <span className="event-tag event-benefit" key={`${benefit}/${index}`}>
            <Sparkles size={12} aria-hidden="true" />{benefit}
          </span>)}
        </div>}
      </div>
    </div>;
  });
}

export function GameActivity({ game, selfId, chatDisabled, onChat }: { game: GameView; selfId: string; chatDisabled: boolean; onChat: (message: string) => Promise<boolean> }) {
  const [channel, setChannel] = useState<"events" | "chat">("events");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const sticky = useRef(true);
  const last = channel === "events" ? game.events.at(-1)?.id : game.chat.at(-1)?.id;

  useEffect(() => {
    if (sticky.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [channel, last]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!message.trim() || sending || chatDisabled) return;
    setSending(true);
    if (await onChat(message.trim())) setMessage("");
    setSending(false);
  }

  return <section className="panel activity-panel" aria-label="Registro e chat">
    <div className="activity-tabs" aria-label="Sezione attività">
      <button type="button" aria-pressed={channel === "events"} onClick={() => { sticky.current = true; setChannel("events"); }}><ScrollText size={16} aria-hidden="true" /> Registro</button>
      <button type="button" aria-pressed={channel === "chat"} onClick={() => { sticky.current = true; setChannel("chat"); }}><MessageCircle size={16} aria-hidden="true" /> Chat</button>
    </div>
    <div className="activity-feed" ref={ref} role="log" aria-label={channel === "events" ? "Eventi della partita" : "Chat della stanza"}
      onScroll={(event) => {
        const area = event.currentTarget;
        sticky.current = area.scrollHeight - area.scrollTop - area.clientHeight < 28;
      }}>
      {channel === "events" ? eventRows(game) : game.chat.length > 0 ? game.chat.map((entry) => <div className="chat-item" key={entry.id} data-self={entry.playerId === selfId}>
        <div><strong>{entry.playerName}</strong><time dateTime={new Date(entry.sentAt).toISOString()}>{clock.format(entry.sentAt)}</time></div><p>{entry.message}</p>
      </div>) : <p className="empty-note">Nessun messaggio nella chat.</p>}
    </div>
    {channel === "chat" && <form className="chat-form" onSubmit={(event) => void send(event)}>
      <input aria-label="Messaggio chat" placeholder="Scrivi un messaggio" value={message} maxLength={CHAT_MAX_LENGTH}
        onChange={(event) => setMessage(event.currentTarget.value)} disabled={chatDisabled || sending} />
      <button className="icon-button" type="submit" aria-label="Invia messaggio" disabled={chatDisabled || sending || !message.trim()}><Send size={17} /></button>
    </form>}
  </section>;
}

export function Results({ game }: { game: GameView }) {
  const winners = game.results.filter(({ rank }) => rank === 1).map(({ playerId }) => game.players.find(({ id }) => id === playerId)?.name ?? playerId);
  return <section className="panel result-panel" aria-labelledby="result-heading">
    <span className="section-icon result-icon"><Trophy size={26} aria-hidden="true" /></span>
    <p className="eyebrow">Partita conclusa</p><h2 id="result-heading">{winners.join(" e ")}</h2>
    <p>{winners.length === 1 ? "Primo posto nella classifica di Prestigio" : "Primo posto a pari merito"}</p>
    <div className="score-table"><table>
      <caption className="sr-only">Punteggio finale per gilda</caption>
      <thead><tr><th scope="col">Gilda</th><th scope="col">Spedizioni</th><th scope="col">Strutture</th><th scope="col">Bonus</th><th scope="col">VP</th><th scope="col" title="Crediti più risorse">Parità</th></tr></thead>
      <tbody>{game.results.map((score) => <tr key={score.playerId} data-winner={score.rank === 1}>
        <th scope="row"><span>{score.rank}</span> {game.players.find(({ id }) => score.playerId === id)?.name}</th>
        <td>{score.shippingPrestige}</td><td>{score.buildingPrestige}</td><td>{score.bonusPrestige}</td><td><strong>{score.totalPrestige}</strong></td><td>{score.tiebreaker}</td>
      </tr>)}</tbody>
    </table></div>
    <div className="end-reasons">{game.endReasons.map((reason) => <span className="status-chip" key={reason}>{END_REASON_NAMES[reason]}</span>)}</div>
  </section>;
}

export function roundLength(capacity: number): number {
  return isPlayerCount(capacity) ? capacity * PLAYER_COUNT_RULES[capacity].rolePicksPerPlayer : capacity;
}
