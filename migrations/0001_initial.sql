CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'administration', 'agent')),
  province TEXT,
  must_change INTEGER NOT NULL DEFAULT 1 CHECK (must_change IN (0, 1))
);

CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('menage', 'ilot', 'batiment', 'vehicule', 'signalement', 'cadastre', 'lits', 'zone')),
  status TEXT NOT NULL CHECK (status IN ('complet', 'en_pause', 'valide', 'archive', 'ouvert', 'resolu')),
  province TEXT,
  created_by TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);

CREATE INDEX IF NOT EXISTS records_province_created_at_idx
  ON records (province, created_at DESC);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT PRIMARY KEY,
  window_started INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 0)
);
