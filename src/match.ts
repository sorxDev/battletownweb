import type { Game, player, Result, Slot } from './types.js';

export function findMatches(players: player[], games: Game[], slots: Slot[]): Result[] {
    const results: Result[] = [];

    const ordered = [...slots].sort((a, b) => a.start.localeCompare(b.start));

    for (const slot of ordered) {
        const free = players.filter((p) => p.freeSlotIds.includes(slot.id));
    
    for (const game of games) {
        const ids = free.filter((p) => p.ownedGameIds.includes(game.id)).map((p) => p.id);
        if (ids.length < game.minPlayers) continue;
        
        results.push(
            {
                slotId: slot.id,
                gameId: game.id,
                playingIds: ids.slice(0, game.maxPlayers),
                sittingOutIDs: ids.slice(game.maxPlayers),
            }
        );
    }
    }   
    return results.sort(
        (a, b) => 
            b.playingIds.length - a.playingIds.length ||
            a.sittingOutIDs.length - b.sittingOutIDs.length
    );
}
