export const OFFICIAL_PACKAGE_GUIDANCE = Object.freeze({
  "card-evolution-auditor": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Writer agents for Roleplay mode.",
  },
  continuity: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Writer agents for Roleplay mode.",
  },
  "knowledge-retrieval": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Writer agents for Roleplay mode.",
  },
  "knowledge-router": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Writer agents for Roleplay mode.",
  },
  director: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Writer agents for Roleplay mode.",
  },
  "prose-guardian": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Writer agents for Roleplay mode.",
  },
  background: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  beholder: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  "character-tracker": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  "custom-tracker": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  expression: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  "hierarchical-maps": {
    modes: ["roleplay", "game"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay and Game modes.",
  },
  "inventory-tracker": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  "memory-nag": {
    modes: ["roleplay"],
    activation:
      "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode. Once active, configure it in its standalone Memory Nag section.",
  },
  "persona-stats": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  quartermaster: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  "relationship-tracker": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  quest: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  "world-state": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Tracker agents for Roleplay mode.",
  },
  eightball: {
    modes: ["conversation"],
    activation:
      "Install to use /8ball manually in any Conversation chat. Add under Chat settings → Agents → Commands only to let characters initiate it.",
  },
  chess: {
    modes: ["conversation"],
    activation:
      "Install to use /chess manually in any Conversation chat. Add under Chat settings → Agents → Commands only to let characters initiate it.",
  },
  combat: {
    modes: ["roleplay"],
    activation: "Add as an agent in Chat settings → Agents → Misc agents for Roleplay mode.",
  },
  "conversation-calls": {
    modes: ["conversation"],
    activation: "Add as both a command and an agent in Chat settings → Agents → Commands/Calls for Conversation mode.",
  },
  cyoa: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Misc agents for Roleplay mode.",
  },
  "echo-chamber": {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Misc agents for Roleplay mode.",
  },
  haptic: {
    modes: ["conversation", "roleplay", "game"],
    activation:
      "Add as both a command and an agent in Chat settings → Agents → Commands/Misc agents for Conversation, Roleplay, and Game modes.",
  },
  illustrator: {
    modes: ["conversation", "roleplay", "game"],
    activation:
      "Add as both a command and an agent in Chat settings → Agents → Commands/Misc agents/Illustrator for Conversation, Roleplay, and Game modes.",
  },
  storyboard: {
    modes: ["roleplay", "game"],
    activation: "Add the agent in Chat settings → Agents → Misc agents/Storyboard for Roleplay and Game modes.",
  },
  "2d-avatars": {
    modes: ["roleplay", "game"],
    activation:
      "Set up each avatar on the agent's page in Agents, then add the agent in Chat settings → Agents → Misc agents for Roleplay and Game modes.",
  },
  "3d-avatars": {
    modes: ["roleplay", "game"],
    activation:
      "Set up each avatar on the agent's page in Agents, then add the agent in Chat settings → Agents → Misc agents for Roleplay and Game modes.",
  },
  html: {
    modes: ["roleplay"],
    activation: "Add the agent in Chat settings → Agents → Misc agents for Roleplay mode.",
  },
  "lorebook-keeper": {
    modes: ["roleplay", "game"],
    activation: "Add the agent in Chat settings → Agents → Misc agents/Lorebook Keeper for Roleplay and Game modes.",
  },
  "long-term-memory": {
    modes: ["conversation", "roleplay", "game"],
    activation:
      "Enable it per chat from Chat settings → Agents → Long-Term Memory. In Roleplay and Game, you can also add it from Chat settings → Agents → Misc agents.",
  },
  noodle: {
    modes: ["conversation", "roleplay", "game"],
    activation: "Install it, restart Marinara Engine when prompted, then open Home → Noodle.",
  },
  slurp2: {
    modes: ["conversation", "roleplay", "game"],
    activation: "Install it, restart Marinara Engine when prompted, then open Home → Slurp.",
  },
  "gacha-forge": {
    modes: ["conversation", "roleplay", "game"],
    activation: "Install it, restart Marinara Engine when prompted, then open Home → Gacha Forge.",
  },
  "modern-life-sim": {
    modes: ["conversation", "roleplay", "game"],
    activation: "Install it, restart Marinara Engine when prompted, then open Home → Life Sim.",
  },
  saucelings: {
    modes: ["conversation", "roleplay", "game"],
    activation: "Install it, restart Marinara Engine when prompted, then open Home → Saucelings.",
  },
  "story-writer": {
    modes: ["conversation", "roleplay", "game"],
    activation: "Install it, restart Marinara Engine when prompted, then open Home → Story Writer.",
  },
  "otome-forge": {
    modes: ["conversation", "roleplay", "game"],
    activation: "Install it, restart Marinara Engine when prompted, then open Home → Otome Hearth.",
  },
  pixelforge: {
    modes: ["game"],
    activation: "Install it, then choose Pixelforge as the Experience when creating a Game mode chat.",
  },
  // A ruleset is data, not an Agent: nothing is added under Chat settings and
  // nothing runs. It becomes selectable in the Game mode setup wizard instead.
  "ruleset-5e-2014": {
    modes: ["game"],
    activation: "After installing, choose it under Rules in the Game mode setup wizard when you create a new game.",
  },
  "ruleset-2e-remaster-orc": {
    modes: ["game"],
    activation: "After installing, choose it under Rules in the Game mode setup wizard when you create a new game.",
  },
  spotify: {
    modes: ["conversation", "roleplay", "game"],
    activation:
      "Enable the music player in Settings → General. Add both as a command and an agent in Chat settings → Agents → Commands/Misc agents/Music DJ for Conversation, Roleplay, and Game modes.",
  },
  "procedural-music": {
    modes: ["conversation", "roleplay", "game"],
    activation:
      "Enable the music player in Settings → General and choose Procedural as the music source. Add Music DJ as a command and an agent in Chat settings → Agents → Commands/Misc agents/Music DJ to let it pick the mood for Conversation, Roleplay, and Game modes.",
  },
  // Package games get a Chat settings command switch from Capability API 1.827 (Marinara-Engine#9266); an older Engine
  // shows none, so the text names the switch rather than a version. Typing "let's play blackjack" opens the setup on
  // either: the Engine's input matches play/start/deal plus any installed game's name or aliases (ConversationInput).
  blackjack: {
    modes: ["conversation"],
    activation:
      'Install to use /blackjack manually in any Conversation chat, or type a message like "let\'s play blackjack" to open the table setup. Where Chat settings → Agents → Commands lists Blackjack, characters can start a game while its switch is on.',
  },
  // Same as Blackjack. A character's start goes through Wordle's own hook, so it gets this chat's word and lock.
  wordle: {
    modes: ["conversation"],
    activation:
      "Install to use /fiveletters manually in any Conversation chat, or type a message like \"let's play Five Letters\" to open today's game. Where Chat settings → Agents → Commands lists Five Letters, characters can start today's game while its switch is on.",
  },
  poker: {
    modes: ["conversation"],
    activation:
      "Install to use /poker manually in any Conversation chat. Add under Chat settings → Agents → Commands only to let characters initiate it.",
  },
  "rock-paper-scissors": {
    modes: ["conversation"],
    activation:
      "Install to use /rps manually in any Conversation chat. Add under Chat settings → Agents → Commands only to let characters initiate it.",
  },
  "tic-tac-toe": {
    modes: ["conversation"],
    activation:
      "Install to use /tictactoe manually in any Conversation chat. Add under Chat settings → Agents → Commands only to let characters initiate it.",
  },
  uno: {
    modes: ["conversation"],
    activation:
      "Install to use /lastcard manually in any Conversation chat. Add under Chat settings → Agents → Commands only to let characters initiate it.",
  },
});

export function withPackageActivationGuidance(packageId, description) {
  const normalized = String(description || "").trim();
  const activation = OFFICIAL_PACKAGE_GUIDANCE[packageId]?.activation;
  if (!activation || normalized.endsWith(activation)) return normalized;
  return `${normalized} ${activation}`;
}

export function withoutPackageActivationGuidance(packageId, description) {
  const normalized = String(description || "").trim();
  const activation = OFFICIAL_PACKAGE_GUIDANCE[packageId]?.activation;
  if (!activation || !normalized.endsWith(activation)) return normalized;
  return normalized.slice(0, -activation.length).trim();
}
