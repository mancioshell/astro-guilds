import { Coins, Dices, GraduationCap, Hammer, Medal, Satellite, Scale, Shield, type LucideIcon } from "lucide-react";
import { BOT_DIFFICULTIES, BOT_PERSONALITIES, type BotProfileChoice } from "../../../shared/bots.js";

export const BOT_DIFFICULTY_CHOICES = { ...BOT_DIFFICULTIES, random: "Casuale" };
export const BOT_PERSONALITY_CHOICES = {
  ...BOT_PERSONALITIES,
  random: { name: "Casuale", description: "La personalità viene sorteggiata all’avvio della partita." },
};

export const BOT_DIFFICULTY_ICONS = {
  cadet: GraduationCap,
  standard: Shield,
  expert: Medal,
  random: Dices,
} satisfies Record<BotProfileChoice["difficulty"], LucideIcon>;

export const BOT_PERSONALITY_ICONS = {
  balanced: Scale,
  shipping: Satellite,
  trade: Coins,
  building: Hammer,
  random: Dices,
} satisfies Record<BotProfileChoice["personality"], LucideIcon>;

export function BotProfileMarks({ profile }: { profile: BotProfileChoice }) {
  const Difficulty = BOT_DIFFICULTY_ICONS[profile.difficulty];
  const Personality = BOT_PERSONALITY_ICONS[profile.personality];
  const difficulty = BOT_DIFFICULTY_CHOICES[profile.difficulty];
  const personality = BOT_PERSONALITY_CHOICES[profile.personality].name;
  return <span className="bot-profile-marks" title={`${difficulty} · ${personality}`}>
    <span><Difficulty size={12} aria-hidden="true" />{difficulty}</span>
    <span><Personality size={12} aria-hidden="true" />{personality}</span>
  </span>;
}
