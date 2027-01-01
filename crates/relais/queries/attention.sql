WITH eligible AS (
      SELECT t.id,t.project,t.rev,t.updated,t.data,
        json_extract(t.data,'$.state') AS state,
        json_extract(t.data,'$.point.kind') AS point
      FROM tickets t
      WHERE t.project IN (SELECT value FROM json_each(?))
        AND (CASE
          WHEN json_extract(t.data,'$.point.kind')='request' OR json_extract(t.data,'$.point.audience')='manager' THEN t.project IN (SELECT value FROM json_each(?))
          WHEN json_extract(t.data,'$.point.audience')='holder' THEN (json_extract(t.data,'$.claim.account')=? OR (json_extract(t.data,'$.offered')=1
            AND (t.author=? OR t.project IN (SELECT value FROM json_each(?)))))
          ELSE ((t.author=? OR json_extract(t.data,'$.assignee')=? OR json_extract(t.data,'$.claim.account')=?) OR (json_extract(t.data,'$.point.kind') IN ('question','return')
            AND t.project IN (SELECT value FROM json_each(?)))) END)
        AND (json_extract(t.data,'$.point') IS NOT NULL
          OR (json_extract(t.data,'$.state')='paused' AND json_extract(t.data,'$.point') IS NULL AND json_extract(t.data,'$.claim.account')=?)
          OR (json_extract(t.data,'$.state')='delivered' AND t.updated>=?
            AND (SELECT max(e.at) FROM events e WHERE e.ticket=t.id AND e.action NOT IN ('note','usage','attest'))>=?)
          OR (json_extract(t.data,'$.state')='open' AND json_array_length(t.data,'$.depends')>0))
    ), signals AS (
      SELECT t.id,t.project,t.rev,t.updated,
        json_extract(t.data,'$.topic') AS topic,json_extract(t.data,'$.title') AS title,
        max(coalesce(json_extract(t.data,'$.point.news'),0),coalesce((SELECT max(e.rev) FROM events e WHERE e.ticket=t.id AND e.action NOT IN ('note','usage','attest')
          AND (e.action!='launch' OR state!='paused' OR t.point IS NOT NULL)),t.rev)) AS revision,
        CASE WHEN json_extract(t.data,'$.point.until')>unixepoch()*1000 THEN json_extract(t.data,'$.point.until') END AS later,
        CASE
        WHEN t.point IS NOT NULL THEN t.point
        WHEN state='delivered' THEN 'delivered'
        WHEN state='paused' AND json_extract(t.data,'$.lastAnswer') IS NOT NULL THEN 'answered'
        WHEN (state='open' OR json_extract(t.data,'$.waitingOnRequest')=1) AND EXISTS (SELECT 1 FROM json_each(t.data,'$.depends') d JOIN tickets p ON p.id=d.value WHERE json_extract(p.data,'$.state')='retired') THEN 'blocked'
        WHEN (state='open' OR json_extract(t.data,'$.waitingOnRequest')=1) AND NOT EXISTS (SELECT 1 FROM json_each(t.data,'$.depends') d LEFT JOIN tickets p ON p.id=d.value
  WHERE p.id IS NULL OR json_extract(p.data,'$.state')!='delivered'
    OR EXISTS (SELECT 1 FROM json_each(t.data,'$.conditions') c
      WHERE json_extract(c.value,'$.id')=d.value
      AND NOT (json_extract(c.value,'$.stage')='merged' AND json_extract(p.data,'$.link') IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM json_each(p.data,'$.milestones') m
        WHERE json_extract(m.value,'$.stage')=json_extract(c.value,'$.stage')))) THEN 'ready'
        END AS kind,
        CASE WHEN json_extract(t.data,'$.claim.device')=? AND json_extract(t.data,'$.resumeRequested')=1 THEN 1 ELSE 0 END AS resume,
        CASE WHEN t.point='question' AND ?=1 THEN json_object(
          'point',json_extract(t.data,'$.point'),
          'owner',json_extract(t.data,'$.claim.account'),
          'machine',json_extract(t.data,'$.claim.label'),
          'offered',json_extract(t.data,'$.offered'),
          'managed',json_extract(t.data,'$.claim.managed')
        ) END AS payload
      FROM eligible t
    ), changes AS (
      SELECT s.*, CASE WHEN kind IN ('ready','blocked') THEN (
       SELECT MAX(e.at) FROM tickets t,json_each(t.data,'$.depends') d JOIN events e ON e.ticket=d.value
        WHERE t.id=s.id AND (e.action IN ('land','merged','retire','migrate') OR
          (e.action='attest' AND EXISTS (SELECT 1 FROM json_each(t.data,'$.conditions') c
            WHERE json_extract(c.value,'$.id')=d.value AND instr(e.detail,json_extract(c.value,'$.stage')||' · ')=1)))
      ) END AS upstream FROM signals s WHERE kind IS NOT NULL
    ) SELECT id,project,rev,topic,title,kind,resume,payload,later,max(updated,coalesce(upstream,0)) AS updated,
       coalesce(upstream,revision) AS revision FROM changes
    ORDER BY CASE WHEN kind='delivered' THEN 2 WHEN kind='ready' THEN 1 ELSE 0 END,updated DESC,id LIMIT 501
