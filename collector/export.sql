SELECT
  s.form,
  s.receipt AS anonymous_session,
  s.age_band,
  s.device,
  s.pauses,
  json_extract(r.value, '$.question') AS question,
  json_extract(r.value, '$.task') AS task,
  json_extract(r.value, '$.correct') AS correct,
  json_extract(r.value, '$.skipped') AS skipped,
  json_extract(r.value, '$.ms') AS time_ms,
  json_extract(r.value, '$.moves') AS moves,
  json_extract(r.value, '$.invalid_pairs') AS invalid_pairs,
  json_extract(r.value, '$.interrupted') AS interrupted
FROM submissions AS s, json_each(s.rounds_json) AS r
ORDER BY form, anonymous_session, question;
