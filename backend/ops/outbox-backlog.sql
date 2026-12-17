SELECT count(*) AS pending_events,
       EXTRACT(EPOCH FROM statement_timestamp() - min(created_at)) AS oldest_pending_age_seconds
FROM outbox
WHERE published_at IS NULL;
