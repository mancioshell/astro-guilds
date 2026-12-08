export const BOT_NAMES = ["Vela", "Orione", "Nova", "Altair"] as const;
export const BOT_DIFFICULTIES = { cadet: "Cadetto", standard: "Veterano", expert: "Esperto" } as const;
export const BOT_PERSONALITIES = {
  balanced: { name: "Equilibrato", description: "Adatta la strategia alla plancia e alla fase della partita." },
  shipping: { name: "Spedizioniere", description: "Produce per i Cargo e cerca occasioni per guadagnare Prestigio con le spedizioni." },
  trade: { name: "Mercante", description: "Punta sulle risorse più redditizie, sul Mercato e sulla varietà produttiva." },
  building: { name: "Costruttore", description: "Sfrutta le Miniere e investe nelle Strutture Grandi e nei loro bonus finali." },
} as const;

export type BotDifficulty = keyof typeof BOT_DIFFICULTIES;
export type BotPersonality = keyof typeof BOT_PERSONALITIES;

export interface BotProfile {
  difficulty: BotDifficulty;
  personality: BotPersonality;
}

export interface BotProfileChoice {
  difficulty: BotDifficulty | "random";
  personality: BotPersonality | "random";
}

export interface BotProfileSelection extends BotProfileChoice {
  playerId: string;
}

export interface ResolvedBotProfile extends BotProfile {
  playerId: string;
}

export const STANDARD_BOT_PROFILE: BotProfile = { difficulty: "standard", personality: "balanced" };
const DEFAULT_PERSONALITIES: readonly BotPersonality[] = ["balanced", "shipping", "trade", "building"];
const DIFFICULTIES = Object.keys(BOT_DIFFICULTIES) as BotDifficulty[];
const PERSONALITIES = Object.keys(BOT_PERSONALITIES) as BotPersonality[];

export function defaultLobbyBotProfile(playerId: string): BotProfile {
  const index = BOT_NAMES.findIndex((_, seat) => playerId === `bot:${seat + 1}`);
  return { difficulty: "standard", personality: DEFAULT_PERSONALITIES[index] ?? "balanced" };
}

export function parseBotProfileSelection(payload: unknown, availableBots: number): BotProfileSelection | undefined {
  if (!payload || typeof payload !== "object" || !("playerId" in payload) || !("difficulty" in payload) || !("personality" in payload)) return;
  const { playerId, difficulty, personality } = payload;
  if (typeof playerId !== "string" || !BOT_NAMES.slice(0, availableBots).some((_, index) => playerId === `bot:${index + 1}`)) return;
  if (typeof difficulty !== "string" || (difficulty !== "random" && !Object.hasOwn(BOT_DIFFICULTIES, difficulty))
    || typeof personality !== "string" || (personality !== "random" && !Object.hasOwn(BOT_PERSONALITIES, personality))) return;
  return { playerId, difficulty: difficulty as BotProfileChoice["difficulty"], personality: personality as BotProfileChoice["personality"] };
}

export function resolveBotProfile(choice: BotProfileChoice, draw = (upper: number) => Math.floor(Math.random() * upper)): BotProfile {
  return {
    difficulty: choice.difficulty === "random" ? DIFFICULTIES[draw(DIFFICULTIES.length)]! : choice.difficulty,
    personality: choice.personality === "random" ? PERSONALITIES[draw(PERSONALITIES.length)]! : choice.personality,
  };
}
