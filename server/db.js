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
];

export function openDb(file){
  const db=new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL;');
  const {user_version:v}=db.prepare('PRAGMA user_version').get();
  for(let i=v;i<MIGRATIONS.length;i++) tx(db,()=>{db.exec(MIGRATIONS[i]); db.exec(`PRAGMA user_version=${i+1}`);});
  return db;
}

export function tx(db,fn){
  db.exec('BEGIN IMMEDIATE');
  try{ const r=fn(); db.exec('COMMIT'); return r; }
  catch(e){ db.exec('ROLLBACK'); throw e; }
}
