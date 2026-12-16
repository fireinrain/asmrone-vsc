import { describe, expect, it } from "vitest";
import { Store } from "../src/store";

interface FakeMemento {
  data: Map<string, unknown>;
  get: <T>(key: string, fallback?: T) => T | undefined;
  update: (key: string, value: unknown) => Promise<void>;
  keys: () => string[];
}

function memento(): FakeMemento {
  const data = new Map<string, unknown>();
  return {
    data,
    get: <T>(key: string, fallback?: T): T | undefined =>
      data.has(key) ? (data.get(key) as T) : fallback,
    update: async (key: string, value: unknown) => {
      data.set(key, value);
    },
    keys: () => [...data.keys()],
  };
}

function context(storage: FakeMemento): never {
  return { globalState: storage } as never;
}

const media = {
  streamUrl: (url: string) => url,
  imageUrl: (url: string) => url,
  localUrl: (url: string) => url,
} as never;

describe("Store", () => {
  it("persists history, player and stats under separate keys", async () => {
    const storage = memento();
    const store = new Store(context(storage));
    store.load();
    store.addHistory(
      { id: 1, title: "w", coverUrl: "", coverRemoteUrl: "" } as never,
      "track",
    );
    store.savePlayer({
      queue: [],
      index: -1,
      position: 0,
      repeat: "off",
      shuffle: false,
      volume: 80,
      speed: 1,
    });
    store.recordPlay(
      { id: 1, title: "w", circleName: "c", vas: [], coverUrl: "" },
      "track",
    );
    store.addListening(10, 1, "track");
    await store.flush();

    expect(storage.data.has("asmrOne.store.history.v1")).toBe(true);
    expect(storage.data.has("asmrOne.store.player.v1")).toBe(true);
    expect(storage.data.has("asmrOne.store.stats.v1")).toBe(true);

    const reloaded = new Store(context(storage));
    reloaded.load();
    expect(reloaded.listHistory(media)).toHaveLength(1);
    expect(reloaded.saved?.volume).toBe(80);
    expect(reloaded.getStats().totalSeconds).toBe(10);
  });

  it("migrates the legacy combined key", () => {
    const storage = memento();
    storage.data.set("asmrOne.store.v2", {
      history: [
        {
          work: { id: 2, title: "legacy", coverUrl: "" },
          trackTitle: "t",
          playedAt: 1,
        },
      ],
      player: {
        queue: [],
        index: -1,
        position: 3,
        repeat: "off",
        shuffle: false,
        volume: 50,
        speed: 1,
      },
      stats: { totalSeconds: 42 },
    });
    const store = new Store(context(storage));
    store.load();
    expect(store.listHistory(media)[0].work.title).toBe("legacy");
    expect(store.saved?.position).toBe(3);
    expect(store.getStats().totalSeconds).toBe(42);
  });
});
