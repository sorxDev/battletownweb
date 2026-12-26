import { test, expect } from "vitest";
import { findMatches } from "./match.js";
import type { Game, player, Slot } from "./types.js";

const early: Slot = { id: "early", start: "2027-01-08T19:00:00Z" };
const late: Slot = { id: "late", start: "2027-01-09T19:00:00Z" };
const game: Game = { id: "game", title: "testGame", minPlayers: 2, maxPlayers: 4 };


const player = (id: string, freeSlotIds: string[]): player => ({
  id,
  name: id,
  ownedGameIds: ["game"],
  freeSlotIds,
});

test("include everyone who fits", () => {
    const players = [player("p1", ["early"]), player("p2", ["early"]), player("p3", ["early"])];
    expect(findMatches(players, game, [early])).toEqual(
        { slotId: "early", gameId: "game", playingIds: ["p1", "p2", "p3"], sittingOutIDs: [] },
    );
});

test("returns empty if no one fits", () => {
    const players = [player("p1", ["late"]), player("p2", ["late"]), player("p3", ["late"])];
    expect(findMatches(players, game, [early])).toEqual(
        { slotId: "early", gameId: "game", playingIds: [], sittingOutIDs: ["p1", "p2", "p3"] },
    );
});

test("reutrns nothing below the minimum", () => {
    expect(findMatches([player("p1", ["early"])], game, [early])).toEqual([]);
});

test("ranks the bigger group first", () => {
    const players = [
        player("p1", ["early"]),
        player("p2", ["early", "late"]),
        player("p3", ["early", "late"]),
    ];
    const results = findMatches(players, game, [early, late]);
    expect(results.map((r) => r.slotId)).toEqual(["early", "late"]);
});

test("extra players sit out", () => {
  const players = ["p1", "p2", "p3", "p4", "p5"].map((id) => player(id, ["early"]));
  const [result] = findMatches(players, game, [early]);
  expect(result?.playingIds).toEqual(["p1", "p2", "p3", "p4"]);
  expect(result?.sittingOutIDs).toEqual(["p5"]);
});


