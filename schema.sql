CREATE TABLE rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL);

CREATE TABLE players (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES rooms(id),
    name TEXT NOT NULL,
    token TEXT NOT NULL
);

CREATE TABLE games (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES rooms(id),
    title TEXT NOT NULL,
    min_players INTEGER NOT NULL,
    max_players INTEGER NOT NULL
);

CREATE TABLE slots (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL REFERENCES rooms(id),
    start Text NOT NULL
);

CREATE TABLE ownership (
    player_id TEXT NOT NULL REFERENCES players(id),
    game_id TEXT NOT NULL REFERENCES games(id),
    PRIMARY KEY (player_id, game_id)
);

CREATE TABLE availability (
    slot_id TEXT NOT NULL REFERENCES slots(id),
    player_id TEXT NOT NULL REFERENCES players(id),
    PRIMARY KEY (slot_id, player_id)
);