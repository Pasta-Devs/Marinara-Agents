// ─────────────────────────────────────────────────────────────────────────────
// Register the source with the Engine. The host offers it in the music-source
// picker as `package:procedural-music`, feeds Music DJ intents to `play` and
// Game Mode scenes to `setScene`, and shows the shared volume/stop player.
//
// The source id doubles as this package's Music DJ prompt-template id; the
// Music DJ agent's "Procedural DJ" template drives these fields.
// ─────────────────────────────────────────────────────────────────────────────
const PM_SOURCE = {
  id: "procedural-music",
  label: "Procedural",
  play(value) {
    PM.Synth.play(value);
  },
  stop() {
    PM.Synth.stop();
  },
  setVolume(value) {
    PM.Synth.setVolume(value);
  },
  setMuted(value) {
    PM.Synth.setMuted(value);
  },
  setActive(active, chatId) {
    PM.Synth.setActive(active, chatId);
  },
  setScene(scene) {
    PM.Synth.setScene(scene);
  },
};

const PM_AUDIO = globalThis.__MARINARA_HOST__?.services?.audio;
if (PM_AUDIO && typeof PM_AUDIO.registerMusicSource === "function") {
  try {
    PM_AUDIO.registerMusicSource("procedural-music", PM_SOURCE);
  } catch (error) {
    // Another package owns the id, or the host refused it: leave the player on
    // whatever the user had instead of breaking the page.
    globalThis.console?.warn?.("[procedural-music] Music source registration failed", error);
  }
}
