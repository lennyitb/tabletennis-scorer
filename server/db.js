/* SQLite via node:sqlite. Migrations run in order and are tracked with PRAGMA user_version. */
import {DatabaseSync} from 'node:sqlite';

const MIGRATIONS=[
`CREATE TABLE tables(
  code TEXT PRIMARY KEY,
  host_key TEXT NOT NULL,
  key TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE matches(
  id TEXT PRIMARY KEY,
  table_code TEXT NOT NULL,
  names TEXT NOT NULL,
  config TEXT NOT NULL,
  log TEXT NOT NULL,
  rules_version INTEGER NOT NULL,
  games TEXT NOT NULL,
  games_won TEXT NOT NULL,
  winner INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL
);
CREATE INDEX matches_finished ON matches(finished_at);`,
// Accounts, the player roster, and ranked matches with ratings.
`CREATE TABLE players(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  hidden INTEGER NOT NULL DEFAULT 0,
  rating REAL NOT NULL DEFAULT 1500,
  created_at INTEGER NOT NULL,
  created_by INTEGER REFERENCES accounts(id)
);
CREATE TABLE accounts(
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL,
  username_key TEXT NOT NULL UNIQUE,
  pw_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  must_change_pw INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
  player_id INTEGER REFERENCES players(id),
  created_at INTEGER NOT NULL,
  created_by INTEGER REFERENCES accounts(id)
);
CREATE TABLE sessions(
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_account ON sessions(account_id);
ALTER TABLE matches ADD COLUMN ranked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN void INTEGER NOT NULL DEFAULT 0;
ALTER TABLE matches ADD COLUMN created_by INTEGER REFERENCES accounts(id);
CREATE TABLE match_players(
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  side INTEGER NOT NULL,
  player_id INTEGER NOT NULL REFERENCES players(id),
  won INTEGER NOT NULL,
  games_won INTEGER NOT NULL,
  games_lost INTEGER NOT NULL,
  points_won INTEGER NOT NULL,
  points_lost INTEGER NOT NULL,
  PRIMARY KEY(match_id, side)
);
CREATE INDEX match_players_player ON match_players(player_id);
CREATE TABLE ratings(
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES players(id),
  before REAL NOT NULL,
  after REAL NOT NULL,
  PRIMARY KEY(match_id, player_id)
);
CREATE INDEX ratings_player ON ratings(player_id);`,
];

export function openDb(file){
  const db=new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;');
  const {user_version:v}=db.prepare('PRAGMA user_version').get();
  for(let i=v;i<MIGRATIONS.length;i++) tx(db,()=>{db.exec(MIGRATIONS[i]); db.exec(`PRAGMA user_version=${i+1}`);});
  return db;
}

export function tx(db,fn){
  db.exec('BEGIN IMMEDIATE');
  try{ const r=fn(); db.exec('COMMIT'); return r; }
  catch(e){ db.exec('ROLLBACK'); throw e; }
}

// Trimmed, single-spaced, NFC, lower case: "Bob", " bob " and "BOB" collide.
export const nameKey=s=>String(s).normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
