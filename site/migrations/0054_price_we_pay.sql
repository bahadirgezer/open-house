-- The ad's price box stays in price. EXTRAS in lib/price.ts updates these amounts from live ads.
ALTER TABLE properties ADD COLUMN extra INTEGER NOT NULL DEFAULT 0;       -- added to the price on the list
ALTER TABLE properties ADD COLUMN extra_must INTEGER NOT NULL DEFAULT 0;  -- compulsory purchases only
ALTER TABLE properties ADD COLUMN extras TEXT;                            -- JSON breakdown, or NULL

-- An optional separate reading, as for ad_parking. Setup and runs write on_top in the ad itself.
CREATE TABLE ad_on_top (
  key TEXT PRIMARY KEY REFERENCES listings(key),
  on_top TEXT NOT NULL CHECK (json_valid(on_top)),
  quote TEXT,              -- words from the description, if supplied
  chars INTEGER NOT NULL,  -- the length and any quoted words must still match
  edition INTEGER NOT NULL,
  at INTEGER NOT NULL
);
