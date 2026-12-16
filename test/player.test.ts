import { describe, expect, it, vi } from "vitest";
import { PlayerManager } from "../src/player";
import type { AppSettings, QueueItem } from "../shared/protocol";

function item(id: number, duration = 100): QueueItem {
  return {
    key: `k${id}`,
    workId: 1,
    workTitle: "work",
    trackTitle: `t${id}`,
    url: `http://127.0.0.1/${id}.mp3`,
    remoteUrl: `https://x/${id}.mp3`,
    duration,
    coverUrl: "",
    coverRemoteUrl: "",
    folder: "all",
    sourceId: "RJ000001",
    mediaKind: "audio",
  };
}

function fakeStore() {
  return {
    saved: undefined,
    savePlayer: vi.fn(),
    addHistory: vi.fn(),
    recordPlay: vi.fn(),
    addListening: vi.fn(),
  };
}

const settings = {
  defaultVolume: 80,
  defaultSpeed: 1,
  autoNext: true,
} as AppSettings;

function makePlayer(store = fakeStore()) {
  const library = {
    cachedWorkList: [],
    getDetail: vi.fn().mockRejectedValue(new Error("offline")),
  } as never;
  const player = new PlayerManager(
    library,
    store as never,
    () => settings,
    () => {},
  );
  player.setSender(() => {});
  return { player, store };
}

describe("PlayerManager", () => {
  it("plays items and moves through the queue", () => {
    const { player } = makePlayer();
    const state = player.playItems([item(1), item(2), item(3)]);
    expect(state.index).toBe(0);
    expect(state.current?.trackTitle).toBe("t1");
    expect(player.next().index).toBe(1);
    expect(player.previous().index).toBe(0);
  });

  it("wraps with repeat all and repeats the current item", () => {
    const { player } = makePlayer();
    player.playItems([item(1), item(2)]);
    player.jumpTo(1);
    player.setRepeat("all");
    expect(player.next().index).toBe(0);
    player.setRepeat("one");
    player.handleClientEvent({ type: "ended" });
    expect(player.snapshot().index).toBe(0);
  });

  it("removes the current item and clears the queue", () => {
    const { player } = makePlayer();
    player.playItems([item(1), item(2)]);
    player.removeFromQueue(0);
    expect(player.snapshot().queueLength).toBe(1);
    player.clearQueue();
    expect(player.snapshot().current).toBeNull();
    expect(player.snapshot().queueLength).toBe(0);
  });

  it("enqueues items into the queue", () => {
    const { player } = makePlayer();
    player.playItems([item(1)]);
    const state = player.enqueueItems([item(2), item(3)]);
    expect(state.items).toHaveLength(3);
  });

  it("accumulates listening time from position events", () => {
    const store = fakeStore();
    const { player } = makePlayer(store);
    player.playItems([item(1)]);
    player.handleClientEvent({ type: "position", position: 3, duration: 100 });
    expect(store.addListening).toHaveBeenCalledWith(3, 1, "t1");
    player.handleClientEvent({ type: "position", position: 4, duration: 100 });
    expect(store.addListening).toHaveBeenLastCalledWith(1, 1, "t1");
  });

  it("ignores large position jumps (seeking)", () => {
    const store = fakeStore();
    const { player } = makePlayer(store);
    player.playItems([item(1)]);
    player.handleClientEvent({ type: "position", position: 3, duration: 100 });
    store.addListening.mockClear();
    player.handleClientEvent({ type: "position", position: 60, duration: 100 });
    expect(store.addListening).not.toHaveBeenCalled();
  });
});
