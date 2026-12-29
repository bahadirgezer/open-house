-- An optional reading of a stored ad, kept separately from the verdict. New ads carry parking_said.
CREATE TABLE ad_parking (
  key TEXT PRIMARY KEY REFERENCES listings(key),
  kind TEXT CHECK (kind IS NULL OR kind IN ('closed', 'unsaid', 'open')),      -- the best place it names: inside, not said which, outside
  how TEXT CHECK (how IS NULL OR how IN ('included', 'extra', 'unsaid', 'none')),      -- 'none': the ad says there is none; NULL: it says nothing of one
  price INTEGER CHECK (price IS NULL OR price > 0),
  quote TEXT,                                 -- the ad's own words it rests on
  chars INTEGER NOT NULL,                     -- how long the text was that was read: the answer counts only while the ad's text is that long
  edition INTEGER NOT NULL,                   -- of the question
  at INTEGER NOT NULL,
  CHECK ((kind IS NULL) = (how IS NULL OR how = 'none')), CHECK (price IS NULL OR how = 'extra' OR how = 'unsaid')
);
