CREATE TABLE submissions (
  form TEXT NOT NULL,
  receipt TEXT NOT NULL,
  age_band TEXT NOT NULL,
  device TEXT NOT NULL,
  pauses INTEGER NOT NULL CHECK (pauses >= 0),
  rounds_json TEXT NOT NULL CHECK (json_valid(rounds_json)),
  PRIMARY KEY (form, receipt)
) STRICT;
