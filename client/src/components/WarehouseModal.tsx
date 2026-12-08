import { Check, Package } from "lucide-react";
import { useState } from "react";
import { RESOURCE_IDS, RESOURCE_NAMES, type GameMove, type Inventory, type Resource } from "../../../shared/types.js";
import { ResourceIcon } from "./GameIcons.js";
import { Modal } from "./Modal.js";

type StorageMove = Extract<GameMove, { kind: "store" }>;

interface WarehouseModalProps {
  choices: readonly StorageMove[];
  goods: Inventory;
  capacity: number;
  busy: boolean;
  onMove: (move: GameMove) => void;
  onClose: () => void;
}

export function WarehouseModal({ choices, goods, capacity, busy, onMove, onClose }: WarehouseModalProps) {
  const held = RESOURCE_IDS.filter((resource) => goods[resource] > 0);
  const required = Math.min(capacity, held.length);
  const best = choices.reduce<StorageMove | undefined>((top, candidate) => {
    const units = (move: StorageMove) => move.keepTypes.reduce((sum, type) => sum + goods[type], 0) + Number(move.keepOne !== null);
    return !top || units(candidate) > units(top) ? candidate : top;
  }, undefined);
  const [whole, setWhole] = useState<readonly Resource[]>(best?.keepTypes ?? []);
  const [preferredSingle, setPreferredSingle] = useState<Resource | null>(best?.keepOne ?? null);
  const remaining = held.filter((resource) => !whole.includes(resource));
  const single = preferredSingle && remaining.includes(preferredSingle) ? preferredSingle : remaining[0] ?? null;
  const chosen = choices.find((move) => move.keepOne === single && move.keepTypes.length === whole.length
    && move.keepTypes.every((resource) => whole.includes(resource)));
  const kept = whole.reduce((sum, resource) => sum + goods[resource], 0) + Number(single !== null);
  const discarded = held.reduce((sum, resource) => sum + goods[resource], 0) - kept;

  function toggle(resource: Resource): void {
    if (whole.includes(resource)) setWhole(whole.filter((item) => item !== resource));
    else if (whole.length < required) setWhole([...whole, resource]);
  }

  return <Modal title="Organizza il magazzino" onClose={onClose}>
    <div className="modal-body warehouse-modal">
      {held.length === 0 ? <p className="empty-note"><Package size={18} aria-hidden="true" /> La tua stiva è vuota.</p> : <>
        {required > 0 && <fieldset className="warehouse-choices"><legend>Tipi da conservare per intero ({whole.length}/{required})</legend>
          {held.map((resource) => <label className="warehouse-option" key={resource}>
            <input type="checkbox" checked={whole.includes(resource)} disabled={busy || (!whole.includes(resource) && whole.length >= required)} onChange={() => toggle(resource)} />
            <ResourceIcon resource={resource} /><span>{RESOURCE_NAMES[resource]}</span><strong>×{goods[resource]}</strong>
          </label>)}
        </fieldset>}
        {whole.length < required ? <p className="phase-instruction">Completa la scelta dei tipi da tenere in magazzino.</p>
          : remaining.length > 0 && <>
            <label className="field-label" htmlFor="warehouse-single">Stiva base · 1 unità</label>
            <select id="warehouse-single" value={single ?? ""} disabled={busy} onChange={(event) => {
              const resource = remaining.find((item) => item === event.currentTarget.value);
              if (resource) setPreferredSingle(resource);
            }}>
              {remaining.map((resource) => <option value={resource} key={resource}>{RESOURCE_NAMES[resource]}</option>)}
            </select>
          </>}
      </>}
      {whole.length === required && <div className="warehouse-summary" aria-live="polite"><span><strong>{kept}</strong> conservate</span><span><strong>{discarded}</strong> scartate</span></div>}
      <button className="button primary full" type="button" disabled={!chosen || busy} onClick={() => chosen && onMove(chosen)}>
        <Check size={18} aria-hidden="true" /> Conferma magazzino
      </button>
    </div>
  </Modal>;
}
