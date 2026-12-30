-- One answer per ad. EXTRAS uses the percentage at the current asking price.
CREATE TABLE ad_vat (
  key TEXT PRIMARY KEY REFERENCES listings(key),
  vat TEXT NOT NULL CHECK (vat IN ('on_top', 'in_price', 'none', 'unsaid')),
  rate INTEGER CHECK (rate IN (6, 12, 21)),
  lower INTEGER CHECK (lower IN (6, 12)),
  part TEXT NOT NULL CHECK (part IN ('whole', 'building', 'unsaid')),
  per_cent REAL CHECK (per_cent > 0 AND per_cent < 22),  -- VAT as a percentage of the asking price
  most INTEGER NOT NULL DEFAULT 0 CHECK (most IN (0, 1)),  -- 1 for an upper bound
  quote TEXT NOT NULL,
  chars INTEGER NOT NULL,
  edition INTEGER NOT NULL,
  box INTEGER CHECK (box > 0),
  said_by TEXT NOT NULL,
  at INTEGER NOT NULL
);
