-- Bring existing homes into line with joins.ts ASKS, including ads that have not changed since the update.
WITH asking AS (
  SELECT property_id,
         COALESCE(MIN(CASE WHEN COALESCE(json_extract(data, '$.detail'), '') <> 'mail' THEN price END), MIN(price)) AS price
  FROM listings WHERE gone = 0 AND price > 0 GROUP BY property_id
)
UPDATE properties SET price = asking.price FROM asking
WHERE properties.id = asking.property_id AND merged_into IS NULL AND properties.price IS NOT asking.price;

UPDATE data_version SET data = data + 1 WHERE changes() > 0;
