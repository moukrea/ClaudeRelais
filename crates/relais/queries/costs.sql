SELECT project,json_extract(data,'$.route') AS route,count(*) AS total,
    sum(json_extract(data,'$.usage.requests')>0 OR json_extract(data,'$.usage.usd')>0) AS measured,
    sum(coalesce(json_extract(data,'$.evidence.inline'),0)=1) AS inline,
    sum(coalesce(json_extract(data,'$.calls.patch'),0)>0) AS tried,
    sum(coalesce(json_extract(data,'$.calls.patch'),0)>0 AND coalesce(json_extract(data,'$.calls.worker'),0)>0) AS fallback,
    sum(coalesce(json_extract(data,'$.calls.partial'),0)>0) AS partial,
    sum(min(coalesce(json_extract(data,'$.questions'),0),coalesce((SELECT questions FROM capacity c WHERE c.project=tickets.project),2))) AS questions,
    sum(json_extract(data,'$.point.kind') IS 'question') AS waiting,
    sum(coalesce(json_extract(data,'$.questions'),0)>coalesce((SELECT questions FROM capacity c WHERE c.project=tickets.project),2)) AS returned,
    sum(json_extract(data,'$.state')='delivered' AND coalesce(json_extract(data,'$.questions'),0)>0) AS deliveredWithQuestion,
    sum(json_extract(data,'$.origin') GLOB 'request-*') AS projectRequests,
    sum(json_extract(data,'$.workspacePlan') IS NOT NULL) AS workspaceSteps,
    sum(coalesce(json_extract(data,'$.afterReply.runs'),0)) AS replyRuns,
    sum(coalesce(json_extract(data,'$.afterReply.partial'),0)) AS replyPartial,
    sum(coalesce(json_extract(data,'$.afterReply.usage.requests'),0)) AS replyRequests,
    sum(coalesce(json_extract(data,'$.afterReply.usage.input'),0)+coalesce(json_extract(data,'$.afterReply.usage.output'),0)+coalesce(json_extract(data,'$.afterReply.usage.read'),0)+coalesce(json_extract(data,'$.afterReply.usage.write5'),0)+coalesce(json_extract(data,'$.afterReply.usage.write60'),0)) AS replyTokens,
    sum(coalesce(json_extract(data,'$.afterReply.usage.read'),0)) AS replyCacheReads,
    sum(coalesce(json_extract(data,'$.afterReply.usage.usd'),0)) AS replyUsd,
    sum(json_extract(data,'$.state')='delivered' AND coalesce(json_extract(data,'$.calls.patch'),0)=1
      AND coalesce(json_extract(data,'$.calls.worker'),0)=0 AND coalesce(json_extract(data,'$.calls.partial'),0)=0
      AND json_extract(data,'$.usage.requests')=1) AS single,
    sum(json_extract(data,'$.state')='delivered') AS delivered,SUM(COALESCE(json_extract(data,'$.usage.requests'),0)) AS requests,SUM(COALESCE(json_extract(data,'$.usage.input'),0)) AS input,SUM(COALESCE(json_extract(data,'$.usage.output'),0)) AS output,SUM(COALESCE(json_extract(data,'$.usage.read'),0)) AS read,SUM(COALESCE(json_extract(data,'$.usage.write5'),0)) AS write5,SUM(COALESCE(json_extract(data,'$.usage.write60'),0)) AS write60,MAX(COALESCE(json_extract(data,'$.usage.peak'),0)) AS peak,SUM(COALESCE(json_extract(data,'$.usage.usd'),0)) AS usd,SUM(COALESCE(json_extract(data,'$.usage.seconds'),0)) AS seconds
    FROM tickets WHERE project IN (SELECT value FROM json_each(?)) AND created>=? GROUP BY project,route ORDER BY usd DESC,project,route
