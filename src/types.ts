export type Slot = {
    id: string;
    start: string;
};

export type Game = {
    id: string;
    title: string;
    minPlayers: number;
    maxPlayers: number;
};

export type Player = {
    id: string;
    name: string;
    ownedGameIds: string[];
    freeSlotIds: string[];
};

export type Result = {
    slotId: string;
    gameId: string;
    playingIds: string[];
    sittingOutIDs: string[];
};


