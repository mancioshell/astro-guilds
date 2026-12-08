import { Check } from "lucide-react";
import { useId, useState } from "react";
import { BUILDINGS, validBuildingArrangement } from "../../../shared/buildings.js";
import { BOARD_COLUMNS, BOARD_SLOTS, type BuildingTile, type GameMove } from "../../../shared/types.js";
import { BuildingIcon } from "./GameIcons.js";
import { Modal } from "./Modal.js";

type Construction = Extract<GameMove, { kind: "build" }>;
const slots = Array.from({ length: BOARD_SLOTS }, (_, slot) => slot);

function slotLabel(slot: number, size: 1 | 2): string {
  return size === 2 ? `Slot ${slot + 1} e ${slot + 2}` : `Slot ${slot + 1}`;
}

interface RearrangeProps {
  buildings: readonly BuildingTile[];
  choices: readonly Construction[];
  busy: boolean;
  onMove: (move: Construction) => void;
  onClose: () => void;
}

export function RearrangeModal({ buildings, choices, busy, onMove, onClose }: RearrangeProps) {
  const formId = useId();
  const [positions, setPositions] = useState(() => buildings.map(({ slot }) => slot));
  const [target, setTarget] = useState(() => (
    choices.find(({ slot }) => validBuildingArrangement(buildings, positions, slot)) ?? choices[0]!
  ).slot);
  const move = choices.find(({ slot }) => slot === target)!;
  const valid = validBuildingArrangement(buildings, positions, target);
  const occupants = slots.map(() => [] as string[]);
  occupants[target]!.push("Nuova");
  occupants[target + 1]!.push("Nuova");
  for (const [index, { id }] of buildings.entries()) {
    const slot = positions[index]!;
    const { name, slots: size } = BUILDINGS[id];
    occupants[slot]!.push(name);
    if (size === 2) occupants[slot + 1]!.push(name);
  }

  return <Modal title="Ridisponi le Strutture" onClose={onClose}>
    <div className="modal-body rearrange-modal">
      <div className="rearrange-control">
        <label htmlFor={`${formId}-target`}>Destinazione di {BUILDINGS[move.building].name}</label>
        <select id={`${formId}-target`} value={target} disabled={busy} onChange={(event) => setTarget(Number(event.currentTarget.value))}>
          {choices.map(({ slot }) => <option key={slot} value={slot}>{slotLabel(slot, 2)}</option>)}
        </select>
      </div>
      <ol className="rearrange-grid" aria-label="Anteprima disposizione">
        {slots.map((slot) => {
          const names = occupants[slot]!;
          return <li key={slot} data-conflict={names.length > 1} data-target={slot === target || slot === target + 1}>
            <small>{slot + 1}</small>
            <span title={names.join(", ")}>{names.length ? names.join(", ") : "Libero"}</span>
          </li>;
        })}
      </ol>
      <fieldset className="rearrange-list"><legend>Sposta le Strutture esistenti</legend>
        {buildings.map(({ id }, index) => {
          const { name, slots: size } = BUILDINGS[id];
          const fieldId = `${formId}-${id}`;
          return <div className="rearrange-control" key={id}>
            <label htmlFor={fieldId}><BuildingIcon building={id} size={16} />{name}</label>
            <select id={fieldId} value={positions[index]} disabled={busy} onChange={(event) => {
              const slot = Number(event.currentTarget.value);
              setPositions((current) => current.map((value, i) => i === index ? slot : value));
            }}>
              {slots.filter((slot) => size === 1 || (slot + 1) % BOARD_COLUMNS !== 0)
                .map((slot) => <option key={slot} value={slot}>{slotLabel(slot, size)}</option>)}
            </select>
          </div>;
        })}
      </fieldset>
      {!valid && <p className="phase-instruction" role="status">Sposta le Strutture sovrapposte per liberare entrambi gli slot della nuova costruzione.</p>}
      <button type="button" className="button primary full" disabled={!valid || busy}
        onClick={() => onMove({ ...move, positions })}><Check size={18} aria-hidden="true" /> Conferma costruzione</button>
    </div>
  </Modal>;
}
